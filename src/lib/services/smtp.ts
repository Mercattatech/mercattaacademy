import type { PoolClient } from "pg";
import { z } from "zod";
import { decryptSecret, encryptSecret } from "@/lib/crypto";
import type { SmtpConfig } from "@/lib/email";

/** Servidor de e-mail da instituição: campos smtp_* do formulário. Sem "smtp_enabled", a instituição usa o envio da plataforma. */
const schema = z.object({
  host: z.string().trim().min(3, "Informe o servidor SMTP.").max(255).regex(/^[a-zA-Z0-9.-]+$/, "Servidor SMTP inválido (ex.: smtp.seudominio.com.br)."),
  port: z.coerce.number().int().min(1, "Porta SMTP inválida.").max(65535, "Porta SMTP inválida."),
  security: z.enum(["ssl", "starttls"]),
  username: z.string().trim().max(255),
  password: z.string().max(500),
  fromEmail: z.string().trim().email("Informe um e-mail de remetente válido."),
  fromName: z.string().trim().max(120),
});

export type SmtpForm = { enabled: false } | { enabled: true; value: SmtpConfig };

export function parseSmtpForm(form: FormData): { error: string } | SmtpForm {
  if (form.get("smtp_enabled") !== "1") return { enabled: false };
  const parsed = schema.safeParse({
    host: form.get("smtp_host") ?? "",
    port: form.get("smtp_port") ?? "",
    security: form.get("smtp_security") ?? "starttls",
    username: form.get("smtp_username") ?? "",
    password: form.get("smtp_password") ?? "",
    fromEmail: form.get("smtp_from_email") ?? "",
    fromName: form.get("smtp_from_name") ?? "",
  });
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const d = parsed.data;
  return {
    enabled: true,
    value: {
      host: d.host,
      port: d.port,
      secure: d.security === "ssl",
      username: d.username || null,
      // Vazio na edição = manter a senha já guardada.
      password: d.password || null,
      fromEmail: d.fromEmail,
      fromName: d.fromName || null,
    },
  };
}

/** Grava (ou remove) o SMTP da instituição. */
export async function applySmtp(c: PoolClient, tenantId: string, input: SmtpForm) {
  if (!input.enabled) {
    await c.query("delete from tenant_smtp where tenant_id = $1", [tenantId]);
    return;
  }
  const v = input.value;
  await c.query(
    `insert into tenant_smtp (tenant_id, host, port, secure, username, password_enc, from_email, from_name, updated_at)
     values ($1, $2, $3, $4, $5, $6, $7, $8, now())
     on conflict (tenant_id) do update set host = excluded.host, port = excluded.port, secure = excluded.secure,
       username = excluded.username, from_email = excluded.from_email, from_name = excluded.from_name, updated_at = now(),
       password_enc = case when excluded.username is null then null else coalesce(excluded.password_enc, tenant_smtp.password_enc) end`,
    [tenantId, v.host, v.port, v.secure, v.username, v.password ? encryptSecret(v.password) : null, v.fromEmail, v.fromName],
  );
}

type Row = { host: string; port: number; secure: boolean; username: string | null; password_enc: string | null; from_email: string; from_name: string | null };

export async function readSmtp(c: PoolClient, tenantId: string): Promise<SmtpConfig | null> {
  const r = (await c.query<Row>("select host, port, secure, username, password_enc, from_email, from_name from tenant_smtp where tenant_id = $1", [tenantId])).rows[0];
  if (!r) return null;
  return {
    host: r.host,
    port: r.port,
    secure: r.secure,
    username: r.username,
    password: r.password_enc ? decryptSecret(r.password_enc) : null,
    fromEmail: r.from_email,
    fromName: r.from_name,
  };
}

/** Dados do SMTP para preencher o formulário de edição (nunca devolve a senha). */
export async function readSmtpSummary(c: PoolClient, tenantId: string) {
  const r = (await c.query<Row>("select host, port, secure, username, password_enc, from_email, from_name from tenant_smtp where tenant_id = $1", [tenantId])).rows[0];
  return r ? { host: r.host, port: r.port, secure: r.secure, username: r.username, hasPassword: !!r.password_enc, fromEmail: r.from_email, fromName: r.from_name } : null;
}
export type SmtpSummary = NonNullable<Awaited<ReturnType<typeof readSmtpSummary>>>;
