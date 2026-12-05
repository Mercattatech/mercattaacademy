import { withContext } from "./db";
import { type EmailMessage, type EmailResult, sendEmail } from "./email";
import { readSmtp } from "./services/smtp";

/**
 * Envia pelo SMTP da instituição, se ela tiver um; senão, pelo envio padrão da plataforma.
 * Falha do SMTP próprio NÃO cai para o envio padrão: o remetente seria de outro domínio.
 */
export async function sendTenantEmail(tenantId: string, message: EmailMessage): Promise<EmailResult> {
  const smtp = await withContext({ tenantId }, (c) => readSmtp(c, tenantId));
  return sendEmail(message, smtp);
}
