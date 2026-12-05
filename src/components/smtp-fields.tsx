"use client";

import { useState } from "react";
import { cx, fieldCls } from "./ui";

type Initial = { host: string; port: number; secure: boolean; username: string | null; hasPassword: boolean; fromEmail: string; fromName: string | null };

const labelCls = "flex flex-col gap-1.5 text-sm font-semibold";
const hint = "text-[13px] font-normal text-ink-subtle";

/** Servidor de e-mail (SMTP) da instituição. Envia os campos smtp_* (ver parseSmtpForm). */
export function SmtpFields({ initial, placeholderDomain = "instituicao.com.br" }: { initial?: Initial | null; placeholderDomain?: string }) {
  const [on, setOn] = useState(!!initial);
  const [security, setSecurity] = useState<"ssl" | "starttls">(initial?.secure ? "ssl" : "starttls");
  const [port, setPort] = useState(String(initial?.port ?? 587));

  return (
    <div className="flex flex-col gap-4">
      <input type="hidden" name="smtp_enabled" value={on ? "1" : ""} />
      <label className="flex min-h-11 items-center gap-2 text-sm font-semibold">
        <input type="checkbox" checked={on} onChange={(e) => setOn(e.target.checked)} className="size-5" />
        Enviar e-mails pelo servidor da própria instituição
      </label>
      {!on ? (
        <p className="m-0 text-[13px] text-ink-subtle">Desligado: convites e avisos saem pelo envio padrão da Mercatta Academy.</p>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2">
          <label className={labelCls}>
            Servidor SMTP
            <input name="smtp_host" required defaultValue={initial?.host} placeholder={`smtp.${placeholderDomain}`} autoComplete="off" className={fieldCls} />
          </label>
          <div className="grid grid-cols-2 gap-3">
            <label className={labelCls}>
              Segurança
              <select
                name="smtp_security"
                value={security}
                onChange={(e) => {
                  const v = e.target.value as "ssl" | "starttls";
                  setSecurity(v);
                  setPort(v === "ssl" ? "465" : "587");
                }}
                className={cx(fieldCls, "px-2.5")}
              >
                <option value="starttls">STARTTLS</option>
                <option value="ssl">SSL/TLS</option>
              </select>
            </label>
            <label className={labelCls}>
              Porta
              <input name="smtp_port" type="number" min={1} max={65535} required value={port} onChange={(e) => setPort(e.target.value)} className={fieldCls} />
            </label>
          </div>
          <label className={labelCls}>
            Usuário
            <input name="smtp_username" defaultValue={initial?.username ?? ""} autoComplete="off" placeholder={`contato@${placeholderDomain}`} className={fieldCls} />
            <span className={hint}>Deixe vazio se o servidor não pede login.</span>
          </label>
          <label className={labelCls}>
            Senha
            <input name="smtp_password" type="password" autoComplete="new-password" placeholder={initial?.hasPassword ? "•••••••• (deixe vazio para manter)" : ""} className={fieldCls} />
          </label>
          <label className={labelCls}>
            E-mail do remetente
            <input name="smtp_from_email" type="email" required defaultValue={initial?.fromEmail} placeholder={`nao-responda@${placeholderDomain}`} className={fieldCls} />
            <span className={hint}>Aparece como remetente dos convites e avisos.</span>
          </label>
          <label className={labelCls}>
            Nome do remetente
            <input name="smtp_from_name" defaultValue={initial?.fromName ?? ""} placeholder="Opcional (padrão: nome da instituição)" className={fieldCls} />
          </label>
        </div>
      )}
    </div>
  );
}
