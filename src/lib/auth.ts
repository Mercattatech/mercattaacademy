import { betterAuth } from "better-auth";
import { nextCookies } from "better-auth/next-js";
import { pool } from "./db";
import { sendEmail } from "./email";
import { sendTenantEmail } from "./tenant-email";
import { resolveTenant } from "./tenant";

const rootDomain = process.env.ROOT_DOMAIN ?? "localhost:3000";
const isLocal = rootDomain.startsWith("localhost");

/** Subdomínio da instituição (bressane.dominio -> "bressane"); null no domínio raiz ou em endereço reservado. */
function slugFromHost(host: string): string | null {
  const h = host.toLowerCase();
  if (!h.endsWith(`.${rootDomain}`)) return null;
  const sub = h.slice(0, -(rootDomain.length + 1));
  return sub && !sub.includes(".") && !["www", "app", "master", "api", "arquivos"].includes(sub) ? sub : null;
}

/**
 * Login por e-mail e senha. As tabelas do Better Auth (user, session,
 * account, verification) são globais: uma pessoa pode ter papéis em várias
 * instituições, definidos em `memberships`.
 */
export const auth = betterAuth({
  database: pool,
  secret: process.env.BETTER_AUTH_SECRET,
  baseURL: process.env.BETTER_AUTH_URL,
  emailAndPassword: {
    enabled: true,
    minPasswordLength: 8,
    resetPasswordTokenExpiresIn: 60 * 60,
    async sendResetPassword({ user, url }, request) {
      // Sem await: o envio não atrasa a resposta, que não pode revelar se a conta existe.
      const first = user.name.split(" ")[0];
      void (async () => {
        // Pedido vindo do endereço de uma instituição: o e-mail sai pelo SMTP dela, se tiver.
        const slug = slugFromHost(new URL(request?.headers.get("origin") ?? url).host);
        const tenant = slug ? await resolveTenant(slug) : null;
        const send = tenant ? (m: Parameters<typeof sendEmail>[0]) => sendTenantEmail(tenant.id, { ...m, fromName: tenant.name }) : sendEmail;
        await send({
        to: user.email,
        subject: "Crie uma nova senha",
        html: `<p>Olá, ${first}.</p><p>Use o link abaixo para criar uma nova senha. Ele vale por 1 hora.</p><p><a href="${url}">Criar nova senha</a></p><p>Se você não pediu, ignore este e-mail.</p>`,
        text: `Olá, ${first}. Crie uma nova senha (vale por 1 hora): ${url}\nSe você não pediu, ignore este e-mail.`,
        });
      })().catch((e) => console.error("[auth] falha ao enviar e-mail de redefinição", e));
    },
  },
  trustedOrigins: [`http://*.${rootDomain}`, `https://*.${rootDomain}`, `http://${rootDomain}`, `https://${rootDomain}`],
  advanced: {
    // Em produção a sessão vale para todos os subdomínios das instituições.
    crossSubDomainCookies: isLocal
      ? { enabled: false }
      : { enabled: true, domain: `.${rootDomain.split(":")[0]}` },
  },
  plugins: [nextCookies()],
});

export type Session = typeof auth.$Infer.Session;
