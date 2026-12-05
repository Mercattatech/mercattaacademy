import { afterEach, describe, expect, it, vi } from "vitest";

const sendMail = vi.fn(async () => ({ messageId: "<id@test>" }));
const createTransport = vi.fn((_options: unknown) => ({ sendMail }));
vi.mock("nodemailer", () => ({ default: { createTransport: (o: unknown) => createTransport(o) } }));

import { sendEmail } from "@/lib/email";
import { parseSmtpForm } from "@/lib/services/smtp";

afterEach(() => vi.clearAllMocks());

function form(fields: Record<string, string>) {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.set(k, v);
  return f;
}

const valid = { smtp_enabled: "1", smtp_host: "smtp.bressani.com.br", smtp_port: "587", smtp_security: "starttls", smtp_username: "contato@bressani.com.br", smtp_password: "segredo", smtp_from_email: "nao-responda@bressani.com.br" };

describe("formulário de SMTP", () => {
  it("desligado: usa o envio padrão da plataforma", () => {
    expect(parseSmtpForm(form({ smtp_enabled: "" }))).toEqual({ enabled: false });
  });

  it("lê servidor, porta, segurança e remetente", () => {
    expect(parseSmtpForm(form(valid))).toEqual({
      enabled: true,
      value: { host: "smtp.bressani.com.br", port: 587, secure: false, username: "contato@bressani.com.br", password: "segredo", fromEmail: "nao-responda@bressani.com.br", fromName: null },
    });
    const ssl = parseSmtpForm(form({ ...valid, smtp_security: "ssl", smtp_port: "465", smtp_password: "" }));
    expect(ssl).toMatchObject({ enabled: true, value: { secure: true, port: 465, password: null } });
  });

  it("recusa servidor, porta e remetente inválidos", () => {
    for (const bad of [{ smtp_host: "smtp.x.com; rm -rf" }, { smtp_host: "" }, { smtp_port: "70000" }, { smtp_port: "abc" }, { smtp_from_email: "sem-arroba" }]) {
      expect(parseSmtpForm(form({ ...valid, ...bad }))).toHaveProperty("error");
    }
  });
});

describe("sendEmail com SMTP da instituição", () => {
  it("envia pelo servidor da instituição, com o remetente dela", async () => {
    const out = await sendEmail(
      { to: "aluno@x.test", subject: "Oi", html: "<p>Oi</p>", fromName: "Instituto Bressani", replyTo: "secretaria@bressani.com.br" },
      { host: "smtp.bressani.com.br", port: 465, secure: true, username: "u", password: "p", fromEmail: "nao-responda@bressani.com.br" },
    );
    expect(out.delivered).toBe(true);
    expect(createTransport).toHaveBeenCalledWith(expect.objectContaining({ host: "smtp.bressani.com.br", port: 465, secure: true, auth: { user: "u", pass: "p" } }));
    expect(sendMail).toHaveBeenCalledWith(expect.objectContaining({ from: { name: "Instituto Bressani", address: "nao-responda@bressani.com.br" }, to: "aluno@x.test" }));
  });

  it("não cai no Resend quando o SMTP próprio falha", async () => {
    sendMail.mockRejectedValueOnce(new Error("535 Authentication failed"));
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    await expect(sendEmail({ to: "a@b.test", subject: "x", html: "x" }, { host: "smtp.x.com", port: 587, secure: false, fromEmail: "a@x.com" })).rejects.toThrow(/535/);
    expect(fetchMock).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });
});
