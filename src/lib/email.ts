import nodemailer from "nodemailer";

/**
 * Envio de e-mails (convites, avisos, recibos).
 * Com `smtp` (servidor da própria instituição), sai por ele, no domínio dela.
 * Sem `smtp`, usa o envio padrão da plataforma, o Resend: remetente com o nome da
 * instituição e o endereço do domínio da plataforma, resposta para replyTo.
 * Sem RESEND_API_KEY (desenvolvimento), só registra no console e não envia.
 */
export type SmtpConfig = {
  host: string;
  port: number;
  /** true: SSL direto (porta 465). false: STARTTLS (porta 587). */
  secure: boolean;
  username?: string | null;
  password?: string | null;
  fromEmail: string;
  fromName?: string | null;
};

export type EmailMessage = {
  to: string | string[];
  subject: string;
  html: string;
  text?: string;
  /** Nome que aparece como remetente, ex.: "Instituto Bressane". */
  fromName?: string;
  replyTo?: string;
};

export type EmailResult = { id: string; delivered: boolean };

export function smtpTransport(smtp: SmtpConfig) {
  return nodemailer.createTransport({
    host: smtp.host,
    port: smtp.port,
    secure: smtp.secure,
    auth: smtp.username ? { user: smtp.username, pass: smtp.password ?? "" } : undefined,
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 20_000,
  });
}

async function sendViaSmtp(smtp: SmtpConfig, message: EmailMessage): Promise<EmailResult> {
  const info = await smtpTransport(smtp).sendMail({
    from: { name: smtp.fromName || message.fromName || "", address: smtp.fromEmail },
    to: message.to,
    subject: message.subject,
    html: message.html,
    text: message.text,
    replyTo: message.replyTo,
  });
  return { id: info.messageId, delivered: true };
}

export async function sendEmail(message: EmailMessage, smtp?: SmtpConfig | null): Promise<EmailResult> {
  if (smtp) return sendViaSmtp(smtp, message);
  const apiKey = process.env.RESEND_API_KEY;
  const fromAddress = process.env.EMAIL_FROM ?? "nao-responda@localhost";
  const from = message.fromName ? `${message.fromName} <${fromAddress}>` : fromAddress;

  if (!apiKey) {
    console.info("[email:dev] não enviado (sem RESEND_API_KEY)", { from, to: message.to, subject: message.subject });
    return { id: "dev", delivered: false };
  }

  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      from,
      to: message.to,
      subject: message.subject,
      html: message.html,
      text: message.text,
      reply_to: message.replyTo,
    }),
  });

  if (!response.ok) {
    throw new Error(`Falha ao enviar e-mail (Resend ${response.status}): ${await response.text()}`);
  }
  const data = (await response.json()) as { id: string };
  return { id: data.id, delivered: true };
}
