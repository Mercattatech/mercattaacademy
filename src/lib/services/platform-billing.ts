import type { PoolClient } from "pg";
import { AsaasError, type AsaasEnv, createCharge, createCustomer } from "@/lib/asaas";
import { decryptSecret } from "@/lib/crypto";
import { withContext } from "@/lib/db";
import { audit } from "./audit";

/**
 * Cobrança da plataforma: a Mercatta cobra as instituições clientes pelo Asaas dela (tabela
 * platform_asaas). Não tem relação com payment_settings, a conta Asaas de cada instituição
 * para receber dos alunos.
 */
export async function readPlatformAsaas(c: PoolClient): Promise<{ env: AsaasEnv; apiKey: string; webhookToken: string } | null> {
  const r = (await c.query<{ api_key_enc: string; environment: AsaasEnv; webhook_token: string }>("select api_key_enc, environment, webhook_token from platform_asaas")).rows[0];
  return r ? { env: r.environment, apiKey: decryptSecret(r.api_key_enc), webhookToken: r.webhook_token } : null;
}

type InvoiceForCharge = {
  id: string;
  amount_cents: number;
  due_date: string;
  period_start: string;
  external_id: string | null;
  status: string;
  tenant_id: string;
  tenant_name: string;
  billing_document: string | null;
  billing_email: string | null;
  customer_id: string | null;
};

const today = () => new Date(Date.now() - 3 * 3600_000).toISOString().slice(0, 10); // dia em Brasília

/**
 * Emite a cobrança de uma fatura no Asaas da Mercatta (cria o cliente na primeira vez) e guarda o link.
 * As chamadas ao Asaas ficam fora da transação do banco.
 */
export async function chargeInvoice(userId: string, invoiceId: string): Promise<{ ok: string } | { error: string }> {
  const master = { master: true, userId };
  const loaded = await withContext(master, async (c) => {
    const asaas = await readPlatformAsaas(c);
    const inv = (
      await c.query<InvoiceForCharge>(
        `select i.id, i.amount_cents, i.due_date::text, i.period_start::text, i.external_id, i.status, i.tenant_id,
                t.name as tenant_name, t.billing_document, t.billing_email, s.billing_customer_id as customer_id
         from platform_invoices i join tenants t on t.id = i.tenant_id left join subscriptions s on s.tenant_id = t.id
         where i.id = $1`,
        [invoiceId],
      )
    ).rows[0];
    return { asaas, inv };
  });
  const { asaas, inv } = loaded;
  if (!inv) return { error: "Cobrança não encontrada." };
  if (!asaas) return { error: "Conecte o Asaas da Mercatta Academy em Cobranças antes de emitir." };
  if (inv.external_id) return { error: "Esta cobrança já foi emitida no Asaas." };
  if (inv.status === "paid" || inv.status === "canceled") return { error: "Esta cobrança já foi encerrada." };
  if (inv.amount_cents <= 0) return { error: "Cobrança de R$ 0,00: nada a emitir." };
  if (!inv.billing_document || !inv.billing_email) {
    return { error: `Preencha o CNPJ/CPF e o e-mail de cobrança de ${inv.tenant_name} (Dados e marca) antes de emitir.` };
  }

  try {
    let customerId = inv.customer_id;
    if (!customerId) {
      customerId = await createCustomer(asaas.env, asaas.apiKey, { name: inv.tenant_name, email: inv.billing_email, cpf: inv.billing_document, reference: inv.tenant_id });
      const id = customerId;
      await withContext(master, (c) => c.query("update subscriptions set billing_customer_id = $2 where tenant_id = $1", [inv.tenant_id, id]));
    }
    const month = new Intl.DateTimeFormat("pt-BR", { timeZone: "UTC", month: "long", year: "numeric" }).format(new Date(`${inv.period_start}T00:00:00Z`));
    const charge = await createCharge(asaas.env, asaas.apiKey, {
      customerId,
      totalCents: inv.amount_cents,
      installments: 1,
      dueDate: inv.due_date < today() ? today() : inv.due_date,
      description: `Mercatta Academy · plataforma de cursos · ${month}`,
      reference: inv.id,
    });
    await withContext(master, async (c) => {
      await c.query("update platform_invoices set external_id = $2, invoice_url = $3 where id = $1 and external_id is null", [inv.id, charge.id, charge.invoiceUrl]);
      await audit(c, { tenantId: inv.tenant_id, actorUserId: userId, action: "invoice_charged", entity: "platform_invoice", entityId: inv.id, data: { asaasId: charge.id } });
    });
    return { ok: `Cobrança de ${inv.tenant_name} emitida no Asaas.` };
  } catch (error) {
    if (error instanceof AsaasError) return { error: `O Asaas recusou: ${error.message}` };
    return { error: "Não consegui falar com o Asaas agora. Tente de novo em instantes." };
  }
}

const STATUS_BY_EVENT: Record<string, "paid" | "overdue" | "canceled"> = {
  PAYMENT_CONFIRMED: "paid",
  PAYMENT_RECEIVED: "paid",
  PAYMENT_RECEIVED_IN_CASH: "paid",
  PAYMENT_OVERDUE: "overdue",
  PAYMENT_DELETED: "canceled",
};

export type PlatformWebhook = { event?: string; payment?: { id?: string } };

/** Aplica um evento do Asaas da Mercatta à fatura. Idempotente; fatura já paga não volta atrás. */
export async function applyPlatformEvent(c: PoolClient, body: PlatformWebhook): Promise<boolean> {
  const status = body.event ? STATUS_BY_EVENT[body.event] : undefined;
  const id = body.payment?.id;
  if (!status || !id) return false;
  const r = await c.query<{ id: string; tenant_id: string }>(
    `update platform_invoices set status = $2, paid_at = case when $2 = 'paid' then coalesce(paid_at, now()) else paid_at end
     where external_id = $1 and status <> 'paid' and status <> $2 returning id, tenant_id`,
    [id, status],
  );
  const row = r.rows[0];
  if (!row) return false;
  const action = { paid: "invoice_paid", overdue: "invoice_overdue", canceled: "invoice_canceled" }[status];
  await audit(c, { tenantId: row.tenant_id, actorUserId: null, action, entity: "platform_invoice", entityId: row.id, data: { via: "asaas" } });
  return true;
}
