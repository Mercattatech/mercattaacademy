import Link from "next/link";
import { ActionForm } from "@/components/action-form";
import { btnPrimary, btnText, EmptyBox, inputCls, PageHead, Tag, tableCls, tableWrap, tdCls, thCls, trCls } from "@/components/admin-ui";
import { withContext } from "@/lib/db";
import { formatDay } from "@/lib/format";
import { requireMaster } from "@/lib/guards";
import { formatBRL } from "@/lib/services/billing";
import { Icon } from "@/components/icon";
import { chargeInvoiceAction, generateAllInvoicesAction, markInvoicePaidAction, savePlatformAsaasAction } from "../actions";
import { INVOICE, rootDomain } from "../data";
import { cx, Notice } from "@/components/ui";

type Row = { id: string; slug: string; name: string; courses: number; students: number; amount_cents: number; status: "pending" | "paid" | "overdue"; due_date: string; late: boolean; external_id: string | null; invoice_url: string | null };

const monthLabel = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", month: "long", year: "numeric" });

/** Cobranças da plataforma no mês (protótipo): tabela com composição, situação e total. */
export default async function MasterBillingPage() {
  const { userId } = await requireMaster("/master/cobrancas");

  const { rows, missing, asaas } = await withContext({ userId, master: true }, async (c) => ({
    asaas: (await c.query<{ environment: string; webhook_token: string }>("select environment, webhook_token from platform_asaas")).rows[0],
    rows: (
      await c.query<Row>(
        `select i.id, t.slug, t.name, i.courses, i.students, i.amount_cents, i.status, i.due_date::text, i.external_id, i.invoice_url,
                (i.status in ('pending', 'overdue') and i.due_date < current_date) as late
         from platform_invoices i join tenants t on t.id = i.tenant_id
         where i.period_start = date_trunc('month', now())::date and i.status <> 'canceled' and t.status <> 'deleted'
         order by (i.status <> 'paid' and i.due_date < current_date) desc, t.name`,
      )
    ).rows,
    missing: (
      await c.query<{ n: number }>(
        `select count(*)::int as n from tenants t
         where t.status = 'active' and t.plan_id is not null
           and not exists (select 1 from platform_invoices i where i.tenant_id = t.id
                           and i.period_start = date_trunc('month', now())::date and i.status <> 'canceled')`,
      )
    ).rows[0].n,
  }));

  const total = rows.reduce((n, r) => n + r.amount_cents, 0);
  const received = rows.filter((r) => r.status === "paid").reduce((n, r) => n + r.amount_cents, 0);
  const month = monthLabel.format(new Date());
  const root = rootDomain();
  const webhookUrl = `${root.startsWith("localhost") ? "http" : "https"}://${root}/api/webhooks/asaas-plataforma`;
  const unissued = rows.filter((r) => r.status !== "paid" && !r.external_id).length;

  return (
    <div className="flex flex-col gap-5">
      <PageHead
        title="Cobranças"
        sub={`${month.charAt(0).toUpperCase() + month.slice(1)} · vencimento dia 10 do mês seguinte`}
        action={
          missing > 0 ? (
            <ActionForm
              action={generateAllInvoicesAction}
              submitLabel={missing === 1 ? "Gerar a cobrança que falta" : `Gerar as ${missing} cobranças que faltam`}
              pendingLabel="Gerando..."
              submitClassName={btnPrimary}
              className="flex flex-col items-end gap-1.5"
            />
          ) : undefined
        }
      />

      <details className="group rounded-2xl border border-line bg-surface" open={!asaas}>
        <summary className="flex min-h-14 cursor-pointer list-none items-center gap-3 px-5 [&::-webkit-details-marker]:hidden">
          <Icon name="payments" size={20} className="text-ink-muted" />
          <span className="flex-1 text-base font-semibold">Asaas da Mercatta Academy</span>
          <Tag tone={asaas ? "ok" : "warn"} icon={asaas ? "checkCircle" : "warning"}>
            {asaas ? `Conectado · ${asaas.environment === "production" ? "Produção" : "Sandbox"}` : "Não conectado"}
          </Tag>
          <Icon name="chevronRight" size={20} className="text-ink-subtle transition-transform group-open:rotate-90" />
        </summary>
        <div className="flex flex-col gap-5 border-t border-line px-5 py-5">
          <p className="m-0 max-w-[70ch] text-sm text-ink-muted">
            Conta usada <strong>só para a Mercatta cobrar as instituições clientes</strong>. Cada instituição conecta a própria conta Asaas, em Pagamentos no painel dela, para receber dos alunos.
          </p>
          <ActionForm action={savePlatformAsaasAction} submitLabel={asaas ? "Trocar a chave" : "Conectar"} pendingLabel="Testando a chave..." submitClassName={cx(btnPrimary, "self-start")} className="grid max-w-2xl gap-4 sm:grid-cols-[1fr_180px]">
            <label className="flex flex-col gap-1.5 text-sm font-semibold">
              Chave de API
              <input name="apiKey" type="password" required autoComplete="off" placeholder={asaas ? "Cole a chave para trocar" : "$aact_..."} className={inputCls} />
            </label>
            <label className="flex flex-col gap-1.5 text-sm font-semibold">
              Ambiente
              <select name="environment" defaultValue={asaas?.environment ?? "sandbox"} className={cx(inputCls, "px-2.5")}>
                <option value="sandbox">Sandbox (testes)</option>
                <option value="production">Produção</option>
              </select>
            </label>
          </ActionForm>
          {asaas && (
            <div className="flex flex-col gap-2">
              <h3 className="m-0 font-sans text-base font-semibold">Aviso automático de pagamento (webhook)</h3>
              <p className="m-0 text-sm text-ink-muted">No Asaas da Mercatta, em Integrações, Webhooks, crie um webhook de cobranças com estes dados. É assim que a fatura é baixada sozinha quando a instituição paga.</p>
              <dl className="m-0 grid gap-2 text-sm">
                <div><dt className="font-semibold">URL</dt><dd className="m-0"><code className="break-all rounded bg-sunken px-1.5 py-0.5">{webhookUrl}</code></dd></div>
                <div><dt className="font-semibold">Token de autenticação</dt><dd className="m-0"><code className="break-all rounded bg-sunken px-1.5 py-0.5">{asaas.webhook_token}</code></dd></div>
              </dl>
            </div>
          )}
        </div>
      </details>

      {asaas && unissued > 0 && (
        <Notice tone="warn" title={`${unissued} ${unissued === 1 ? "cobrança sem link" : "cobranças sem link"} de pagamento.`}>
          Falta CNPJ/CPF ou e-mail de cobrança da instituição (em Dados e marca), ou o Asaas recusou. Corrija e use “Emitir no Asaas”.
        </Notice>
      )}

      {rows.length === 0 ? (
        <EmptyBox icon="receipt" title="Nenhuma cobrança gerada neste mês">
          Use o botão acima para gerar a cobrança de todas as instituições ativas com plano.
        </EmptyBox>
      ) : (
        <div className={tableWrap}>
          <table className={`${tableCls} min-w-[680px]`}>
            <thead>
              <tr>
                <th scope="col" className={thCls}>Instituição</th>
                <th scope="col" className={thCls}>Composição</th>
                <th scope="col" className={`${thCls} text-right`}>Valor</th>
                <th scope="col" className={thCls}>Situação</th>
                <th scope="col" className={`${thCls} text-right`}>Ação</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const t = INVOICE[r.status === "paid" ? "paid" : r.late ? "late" : "open"];
                return (
                  <tr key={r.id} className={trCls}>
                    <td className={`${tdCls} font-semibold`}>
                      <Link href={`/master/${r.slug}`} className="text-ink no-underline hover:text-ink hover:underline">{r.name}</Link>
                    </td>
                    <td className={`${tdCls} text-ink-muted`}>
                      {r.courses} {r.courses === 1 ? "curso" : "cursos"} · {r.students.toLocaleString("pt-BR")} {r.students === 1 ? "aluno" : "alunos"}
                    </td>
                    <td className={`${tdCls} text-right whitespace-nowrap tabular-nums`}>{formatBRL(r.amount_cents)}</td>
                    <td className={tdCls}>
                      <span className="flex flex-col items-start gap-0.5">
                        <Tag tone={t.tone} icon={t.icon}>{t.label}</Tag>
                        {r.status !== "paid" && <span className="text-xs text-ink-subtle">{r.late ? "venceu" : "vence"} {formatDay(r.due_date)}</span>}
                      </span>
                    </td>
                    <td className={`${tdCls} py-1`}>
                      <div className="flex flex-wrap items-center justify-end gap-x-1">
                      {r.invoice_url && (
                        <a href={r.invoice_url} target="_blank" rel="noopener noreferrer" className={cx(btnText, "h-11 px-3")}>Ver no Asaas</a>
                      )}
                      {r.status !== "paid" && !r.external_id && asaas && (
                        <ActionForm action={chargeInvoiceAction.bind(null, r.id)} submitLabel="Emitir no Asaas" pendingLabel="Emitindo..." submitClassName={btnText} className="flex flex-col items-end" />
                      )}
                      {r.status !== "paid" && (
                        <ActionForm action={markInvoicePaidAction.bind(null, r.slug, r.id)} submitLabel="Marcar como paga" pendingLabel="Salvando..." submitClassName={btnText} className="flex flex-col items-end" />
                      )}
                    </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot>
              <tr className="border-t border-line-strong">
                <td colSpan={2} className="py-3.5 pl-4 font-bold">Total do mês</td>
                <td className="px-2 py-3.5 text-right font-bold whitespace-nowrap tabular-nums">{formatBRL(total)}</td>
                <td colSpan={2} className="py-3.5 pr-4 pl-2 text-ink-muted">{formatBRL(received)} recebidos</td>
              </tr>
            </tfoot>
          </table>
        </div>
      )}
    </div>
  );
}
