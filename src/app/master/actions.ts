"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import type { ActionState } from "@/components/action-form";
import { withContext } from "@/lib/db";
import { sendInviteEmail } from "@/lib/emails";
import { requireMaster } from "@/lib/guards";
import { audit } from "@/lib/services/audit";
import { courseUsage } from "@/lib/services/academic";
import { estimateBilling } from "@/lib/services/billing";
import { applyBrand, parseBrandForm } from "@/lib/services/branding";
import { AsaasError, testConnection } from "@/lib/asaas";
import { parseDocument } from "@/lib/cpf";
import { encryptSecret } from "@/lib/crypto";
import { chargeInvoice } from "@/lib/services/platform-billing";
import { newWebhookToken } from "@/lib/services/payments";
import { createInvite } from "@/lib/services/invites";
import { MAX_PLANS, MIN_PLANS } from "@/lib/services/plans";
import { applySmtp, parseSmtpForm, readSmtp } from "@/lib/services/smtp";
import { sendTenantEmail } from "@/lib/tenant-email";
import { createTenant, setFeature, setTenantStatus, validateSlug } from "@/lib/services/tenants";

const asMaster = (userId: string) => ({ master: true, userId });

async function tenantBySlug(userId: string, slug: string) {
  return withContext(asMaster(userId), async (c) =>
    (await c.query<{ id: string; name: string; slug: string; plan_id: string }>(
      "select id, name, slug, plan_id from tenants where slug = $1 and status <> 'deleted'",
      [slug],
    )).rows[0],
  );
}

const newTenantSchema = z.object({
  name: z.string().trim().min(2, "Informe o nome da instituição."),
  slug: z.string().trim().toLowerCase(),
  planId: z.string().uuid("Escolha um plano."),
  adminName: z.string().trim().optional(),
  adminEmail: z.string().trim().email("Informe um e-mail válido para o administrador."),
});

export async function createTenantAction(_: ActionState, form: FormData): Promise<ActionState> {
  const { userId } = await requireMaster();
  const parsed = newTenantSchema.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const slugError = validateSlug(parsed.data.slug);
  if (slugError) return { error: slugError };
  const brand = await parseBrandForm(form);
  if ("error" in brand) return brand;
  const smtp = parseSmtpForm(form);
  if ("error" in smtp) return smtp;

  let created: { tenantId: string; inviteToken: string };
  try {
    created = await withContext(asMaster(userId), async (c) => {
      const out = await createTenant(c, { ...parsed.data, actorId: userId });
      await applyBrand(c, { id: out.tenantId, slug: parsed.data.slug }, brand.value);
      await applySmtp(c, out.tenantId, smtp);
      return out;
    });
  } catch (error) {
    if ((error as { code?: string }).code === "23505") return { error: "Já existe uma instituição com este endereço." };
    throw error;
  }
  // A instituição já existe: se o SMTP informado falhar, o master reenvia o convite depois de corrigi-lo.
  let emailFailed = false;
  try {
    await sendInviteEmail({
      tenantId: created.tenantId,
      tenantSlug: parsed.data.slug,
      tenantName: parsed.data.name,
      email: parsed.data.adminEmail,
      name: parsed.data.adminName,
      role: "admin",
      token: created.inviteToken,
    });
  } catch (error) {
    console.error("[master] falha ao enviar o convite do administrador", error);
    emailFailed = true;
  }
  revalidatePath("/master", "layout");
  revalidatePath("/master/instituicoes");
  redirect(`/master/${parsed.data.slug}?criada=1${emailFailed ? "&email=falhou" : ""}`);
}

const brandSchema = z.object({
  planId: z.string().uuid("Escolha um plano."),
  billingDocument: z.string().trim(),
  billingEmail: z.string().trim().email("E-mail de cobrança inválido.").or(z.literal("")),
  name: z.string().trim().min(2, "Informe o nome."),
  site: z.string().trim().url("Site inválido.").or(z.literal("")),
  instagram: z.string().trim().url("Link do Instagram inválido.").or(z.literal("")),
});

export async function updateTenantAction(slug: string, _: ActionState, form: FormData): Promise<ActionState> {
  const { userId } = await requireMaster();
  const parsed = brandSchema.safeParse({ planId: form.get("planId"), billingDocument: form.get("billingDocument") ?? "", billingEmail: form.get("billingEmail") ?? "", name: form.get("name"), site: form.get("site"), instagram: form.get("instagram") });
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const brand = await parseBrandForm(form);
  if ("error" in brand) return brand;
  const smtp = parseSmtpForm(form);
  if ("error" in smtp) return smtp;
  const tenant = await tenantBySlug(userId, slug);
  if (!tenant) return { error: "Instituição não encontrada." };
  const { name, site, instagram, planId } = parsed.data;
  const billingDocument = parsed.data.billingDocument ? parseDocument(parsed.data.billingDocument) : null;
  if (parsed.data.billingDocument && !billingDocument) return { error: "CNPJ ou CPF de cobrança inválido." };
  await withContext(asMaster(userId), async (c) => {
    await c.query(
      `update tenants set name = $2, links = $3::jsonb, plan_id = $4, billing_document = $5, billing_email = $6, updated_at = now() where id = $1`,
      [tenant.id, name, Object.fromEntries(Object.entries({ site, instagram }).filter(([, v]) => v)), planId, billingDocument, parsed.data.billingEmail || null],
    );
    if (planId !== tenant.plan_id) {
      await c.query("update subscriptions set plan_id = $2 where tenant_id = $1", [tenant.id, planId]);
      await audit(c, { tenantId: tenant.id, actorUserId: userId, action: "plan_changed", entity: "tenant", entityId: tenant.id, data: { from: tenant.plan_id, to: planId } });
    }
    await applyBrand(c, tenant, brand.value);
    await applySmtp(c, tenant.id, smtp);
    await audit(c, { tenantId: tenant.id, actorUserId: userId, action: "tenant_updated", entity: "tenant", entityId: tenant.id });
  });
  revalidatePath(`/master/${slug}`);
  return { ok: "Dados salvos." };
}

export async function setStatusAction(slug: string, _: ActionState, form: FormData): Promise<ActionState> {
  const { userId } = await requireMaster();
  const tenant = await tenantBySlug(userId, slug);
  if (!tenant) return { error: "Instituição não encontrada." };
  const status = String(form.get("status"));
  const reason = String(form.get("reason") ?? "").trim();

  if (status === "suspended" && reason.length < 3) return { error: "Informe o motivo da suspensão." };
  if (status === "deleted" && String(form.get("confirm") ?? "").trim() !== slug) {
    return { error: `Para excluir, digite exatamente: ${slug}` };
  }
  if (!["active", "suspended", "deleted"].includes(status)) return { error: "Ação inválida." };

  await withContext(asMaster(userId), (c) =>
    setTenantStatus(c, { tenantId: tenant.id, status: status as "active" | "suspended" | "deleted", reason, actorId: userId }),
  );
  revalidatePath("/master", "layout");
  if (status === "deleted") redirect("/master/instituicoes");
  revalidatePath(`/master/${slug}`);
  return { ok: status === "suspended" ? "Instituição suspensa." : "Instituição reativada." };
}

export async function setFeaturesAction(slug: string, _: ActionState, form: FormData): Promise<ActionState> {
  const { userId } = await requireMaster();
  const tenant = await tenantBySlug(userId, slug);
  if (!tenant) return { error: "Instituição não encontrada." };
  const wanted = new Set(form.getAll("features").map(String));
  await withContext(asMaster(userId), async (c) => {
    const current = (await c.query<{ key: string; enabled: boolean }>(
      `select f.key, coalesce(tf.enabled, false) as enabled from features f
       left join tenant_features tf on tf.feature_key = f.key and tf.tenant_id = $1
       where f.kind = 'optional'`,
      [tenant.id],
    )).rows;
    for (const f of current) {
      if (f.enabled !== wanted.has(f.key)) await setFeature(c, { tenantId: tenant.id, key: f.key, enabled: wanted.has(f.key), actorId: userId });
    }
  });
  revalidatePath(`/master/${slug}`);
  return { ok: "Recursos atualizados." };
}

async function createMonthInvoice(userId: string, tenant: { id: string; plan_id: string }): Promise<"created" | "exists"> {
  // Uso medido no contexto da instituição (o modo master enxergaria todas).
  const usage = await withContext({ tenantId: tenant.id }, (c) => courseUsage(c));
  return withContext(asMaster(userId), async (c) => {
    const exists = await c.query(
      `select 1 from platform_invoices where tenant_id = $1 and period_start = date_trunc('month', now())::date and status <> 'canceled'`,
      [tenant.id],
    );
    if (exists.rowCount) return "exists" as const;
    const plan = (await c.query("select * from plans where id = $1", [tenant.plan_id])).rows[0];
    const { totalCents } = estimateBilling(plan, usage);
    await c.query(
      `insert into platform_invoices (tenant_id, period_start, period_end, courses, students, amount_cents, due_date)
       values ($1, date_trunc('month', now())::date, (date_trunc('month', now()) + interval '1 month - 1 day')::date,
               $2, $3, $4, (date_trunc('month', now()) + interval '1 month + 9 days')::date)`,
      [tenant.id, usage.length, usage.reduce((s, u) => s + u.activeStudents, 0), totalCents],
    );
    await audit(c, { tenantId: tenant.id, actorUserId: userId, action: "invoice_created", entity: "platform_invoice", data: { totalCents } });
    return "created" as const;
  }).then(async (result) => {
    // Emite no Asaas da Mercatta, se estiver conectado e a instituição tiver CNPJ/e-mail de cobrança.
    // Se não der, a fatura fica sem link e o master emite depois, na tela de Cobranças.
    if (result === "created") {
      const invoiceId = await withContext(asMaster(userId), async (c) =>
        (await c.query<{ id: string }>(`select id from platform_invoices where tenant_id = $1 and period_start = date_trunc('month', now())::date and status <> 'canceled'`, [tenant.id])).rows[0]?.id,
      );
      if (invoiceId) await chargeInvoice(userId, invoiceId);
    }
    return result;
  });
}

export async function generateInvoiceAction(slug: string, _: ActionState): Promise<ActionState> {
  const { userId } = await requireMaster();
  const tenant = await tenantBySlug(userId, slug);
  if (!tenant) return { error: "Instituição não encontrada." };
  const result = await createMonthInvoice(userId, tenant);
  revalidatePath(`/master/${slug}`);
  revalidatePath("/master/cobrancas");
  return result === "exists" ? { error: "A cobrança deste mês já foi gerada." } : { ok: "Cobrança do mês gerada." };
}

/** Gera a cobrança do mês para toda instituição ativa que ainda não tem. */
export async function generateAllInvoicesAction(_: ActionState): Promise<ActionState> {
  const { userId } = await requireMaster();
  const tenants = await withContext(asMaster(userId), async (c) =>
    (await c.query<{ id: string; plan_id: string }>("select id, plan_id from tenants where status = 'active' and plan_id is not null")).rows,
  );
  let created = 0;
  for (const t of tenants) if ((await createMonthInvoice(userId, t)) === "created") created += 1;
  revalidatePath("/master", "layout");
  revalidatePath("/master/cobrancas");
  return { ok: created === 0 ? "Todas as instituições já têm a cobrança deste mês." : created === 1 ? "1 cobrança gerada." : `${created} cobranças geradas.` };
}

export async function markInvoicePaidAction(slug: string, invoiceId: string, _: ActionState): Promise<ActionState> {
  const { userId } = await requireMaster();
  const tenant = await tenantBySlug(userId, slug);
  if (!tenant) return { error: "Instituição não encontrada." };
  await withContext(asMaster(userId), async (c) => {
    await c.query(`update platform_invoices set status = 'paid', paid_at = now() where id = $1 and tenant_id = $2`, [invoiceId, tenant.id]);
    await audit(c, { tenantId: tenant.id, actorUserId: userId, action: "invoice_paid", entity: "platform_invoice", entityId: invoiceId });
  });
  revalidatePath(`/master/${slug}`);
  revalidatePath("/master/cobrancas");
  revalidatePath("/master", "layout");
  return { ok: "Pagamento registrado." };
}

export async function resendAdminInviteAction(slug: string, _: ActionState, form: FormData): Promise<ActionState> {
  const { userId } = await requireMaster();
  const tenant = await tenantBySlug(userId, slug);
  if (!tenant) return { error: "Instituição não encontrada." };
  const email = z.string().trim().email().safeParse(form.get("email"));
  if (!email.success) return { error: "Informe um e-mail válido." };
  const { token } = await withContext({ master: true, userId, tenantId: tenant.id }, (c) =>
    createInvite(c, { tenantId: tenant.id, email: email.data, role: "admin", createdBy: userId }),
  );
  const sent = await sendInviteEmail({ tenantId: tenant.id, tenantSlug: slug, tenantName: tenant.name, email: email.data, role: "admin", token });
  revalidatePath("/master", "layout");
  return sent.delivered ? { ok: `Convite enviado para ${email.data}.` } : { ok: `E-mail não enviado (servidor de e-mail não configurado). Link: ${sent.url}` };
}

/** Liga ou desliga um recurso opcional de uma instituição (usado pela matriz de planos e recursos). */
export async function toggleFeatureAction(slug: string, key: string, enabled: boolean): Promise<{ ok: boolean }> {
  const { userId } = await requireMaster();
  const tenant = await tenantBySlug(userId, slug);
  if (!tenant) return { ok: false };
  const done = await withContext(asMaster(userId), async (c) => {
    const f = (await c.query("select 1 from features where key = $1 and kind = 'optional'", [key])).rowCount;
    if (!f) return false;
    await setFeature(c, { tenantId: tenant.id, key, enabled, actorId: userId });
    return true;
  });
  revalidatePath("/master/planos");
  revalidatePath(`/master/${slug}`);
  return { ok: done };
}

const planSchema = z.object({
  name: z.string().trim().min(2, "Informe o nome do plano.").max(40, "Nome com até 40 caracteres."),
  price: z.coerce.number().min(0, "Valor por curso inválido."),
  included: z.coerce.number().int("Informe um número inteiro de alunos.").min(0),
  extra: z.coerce.number().min(0, "Valor por aluno extra inválido."),
});

/** Grava os recursos opcionais incluídos no plano (só chaves de recursos opcionais existentes). */
async function setPlanFeatures(c: import("pg").PoolClient, planId: string, keys: string[]) {
  await c.query("delete from plan_features where plan_id = $1", [planId]);
  await c.query(
    `insert into plan_features (plan_id, feature_key) select $1, key from features where kind = 'optional' and key = any($2::text[])`,
    [planId, keys],
  );
}

const DUPLICATE_NAME = "Já existe um plano ativo com este nome.";

export async function createPlanAction(_: ActionState, form: FormData): Promise<ActionState> {
  const { userId } = await requireMaster();
  const parsed = planSchema.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const { name, price, included, extra } = parsed.data;
  try {
    const out = await withContext(asMaster(userId), async (c) => {
      await c.query("lock table plans in share row exclusive mode");
      const active = (await c.query<{ n: number }>("select count(*)::int as n from plans where active")).rows[0].n;
      if (active >= MAX_PLANS) return { error: `A plataforma trabalha com até ${MAX_PLANS} planos ativos. Arquive um para criar outro.` };
      const id = (
        await c.query<{ id: string }>(
          "insert into plans (name, price_per_course_cents, included_students, extra_student_cents) values ($1, $2, $3, $4) returning id",
          [name, Math.round(price * 100), included, Math.round(extra * 100)],
        )
      ).rows[0].id;
      await setPlanFeatures(c, id, form.getAll("features").map(String));
      await audit(c, { tenantId: null, actorUserId: userId, action: "plan_created", entity: "plan", entityId: id, data: { name } });
      return { ok: `Plano ${name} criado.` };
    });
    revalidatePath("/master/planos");
    revalidatePath("/master/nova");
    return out;
  } catch (error) {
    if ((error as { code?: string }).code === "23505") return { error: DUPLICATE_NAME };
    throw error;
  }
}

export async function updatePlanAction(planId: string, _: ActionState, form: FormData): Promise<ActionState> {
  const { userId } = await requireMaster();
  const parsed = planSchema.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const { name, price, included, extra } = parsed.data;
  try {
    const updated = await withContext(asMaster(userId), async (c) => {
      const r = await c.query(
        "update plans set name = $2, price_per_course_cents = $3, included_students = $4, extra_student_cents = $5 where id = $1 and active",
        [planId, name, Math.round(price * 100), included, Math.round(extra * 100)],
      );
      if (!r.rowCount) return 0;
      await setPlanFeatures(c, planId, form.getAll("features").map(String));
      await audit(c, { tenantId: null, actorUserId: userId, action: "plan_updated", entity: "plan", entityId: planId, data: { name, price, included, extra } });
      return r.rowCount;
    });
    if (!updated) return { error: "Plano não encontrado." };
  } catch (error) {
    if ((error as { code?: string }).code === "23505") return { error: DUPLICATE_NAME };
    throw error;
  }
  revalidatePath("/master/planos");
  return { ok: "Plano atualizado. Valores valem para as próximas cobranças; os recursos, para as próximas instituições cadastradas." };
}

/** Arquiva o plano: só sem instituições vinculadas e mantendo ao menos o mínimo de planos ativos. */
export async function archivePlanAction(planId: string, _: ActionState): Promise<ActionState> {
  const { userId } = await requireMaster();
  const out = await withContext(asMaster(userId), async (c) => {
    await c.query("lock table plans in share row exclusive mode");
    const active = (await c.query<{ n: number }>("select count(*)::int as n from plans where active")).rows[0].n;
    if (active <= MIN_PLANS) return { error: `A plataforma precisa de pelo menos ${MIN_PLANS} planos ativos.` };
    const linked = (await c.query<{ n: number }>("select count(*)::int as n from tenants where plan_id = $1 and status <> 'deleted'", [planId])).rows[0].n;
    if (linked) return { error: `${linked} ${linked === 1 ? "instituição usa" : "instituições usam"} este plano. Troque o plano delas antes de arquivar.` };
    const r = await c.query("update plans set active = false where id = $1 and active", [planId]);
    if (!r.rowCount) return { error: "Plano não encontrado." };
    await audit(c, { tenantId: null, actorUserId: userId, action: "plan_archived", entity: "plan", entityId: planId });
    return { ok: "Plano arquivado." };
  });
  revalidatePath("/master/planos");
  return out;
}

/** Envia um e-mail de teste, pelo SMTP da instituição, para quem está logado no master. */
export async function testSmtpAction(slug: string, _: ActionState): Promise<ActionState> {
  const { userId } = await requireMaster();
  const tenant = await tenantBySlug(userId, slug);
  if (!tenant) return { error: "Instituição não encontrada." };
  const smtp = await withContext(asMaster(userId), (c) => readSmtp(c, tenant.id));
  if (!smtp) return { error: "Esta instituição ainda não tem SMTP próprio. Salve a configuração primeiro." };
  const to = await withContext(asMaster(userId), async (c) => (await c.query<{ email: string }>('select email from "user" where id = $1', [userId])).rows[0]?.email);
  if (!to) return { error: "Não encontramos o seu e-mail." };
  try {
    await sendTenantEmail(tenant.id, {
      to,
      subject: `Teste de e-mail: ${tenant.name}`,
      html: `<p>Este é um e-mail de teste do servidor configurado para <b>${tenant.name.replace(/[<>&]/g, "")}</b>. Se você recebeu, o envio está funcionando.</p>`,
      text: `E-mail de teste do servidor configurado para ${tenant.name}. Se você recebeu, o envio está funcionando.`,
      fromName: tenant.name,
    });
  } catch (error) {
    return { error: `Não foi possível enviar: ${(error as Error).message}` };
  }
  return { ok: `E-mail de teste enviado para ${to}.` };
}

// ----------------------------------------------------------------- Asaas da Mercatta (cobrança das instituições)
const platformAsaasSchema = z.object({
  apiKey: z.string().trim().min(10, "Informe a chave de API do Asaas da Mercatta.").max(400),
  environment: z.enum(["sandbox", "production"], { message: "Escolha o ambiente (Sandbox ou Produção)." }),
});

/** Conecta (ou troca) a conta Asaas da Mercatta. A chave é testada antes de salvar. */
export async function savePlatformAsaasAction(_: ActionState, form: FormData): Promise<ActionState> {
  const { userId } = await requireMaster();
  const parsed = platformAsaasSchema.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const { apiKey, environment } = parsed.data;
  try {
    await testConnection(environment, apiKey);
  } catch (error) {
    return { error: error instanceof AsaasError && error.status === 401 ? "O Asaas recusou a chave. Confira se ela é do ambiente escolhido." : "Não consegui falar com o Asaas agora. Tente de novo em instantes." };
  }
  await withContext(asMaster(userId), async (c) => {
    // O token do webhook só é gerado na primeira conexão: trocar a chave não obriga a refazer o webhook no Asaas.
    await c.query(
      `insert into platform_asaas (id, api_key_enc, environment, webhook_token) values (true, $1, $2, $3)
       on conflict (id) do update set api_key_enc = excluded.api_key_enc, environment = excluded.environment, updated_at = now()`,
      [encryptSecret(apiKey), environment, newWebhookToken()],
    );
    await audit(c, { tenantId: null, actorUserId: userId, action: "platform_asaas_saved", entity: "platform_asaas", data: { environment } });
  });
  revalidatePath("/master/cobrancas");
  return { ok: "Asaas da Mercatta conectado." };
}

/** Emite no Asaas a cobrança de uma fatura que ainda não tem link. */
export async function chargeInvoiceAction(invoiceId: string, _: ActionState): Promise<ActionState> {
  const { userId } = await requireMaster();
  const out = await chargeInvoice(userId, invoiceId);
  revalidatePath("/master/cobrancas");
  revalidatePath("/master", "layout");
  return out;
}
