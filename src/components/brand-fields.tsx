"use client";

import { useEffect, useState } from "react";
import { contrastWithWhite, DEFAULT_PRIMARY, HEX_COLOR, onColor } from "@/lib/branding";
import { Icon } from "./icon";
import { cx, fieldCls } from "./ui";

const SWATCHES = ["#7B4F72", "#1E5F74", "#2F5D3A", "#9A3B26", "#2B3A67"];
const HEADER_SWATCHES = ["#16171A", "#1E5F74", "#2F5D3A", "#2B3A67", "#7B4F72"];
const MAX_LOGO = 1024 * 1024;

const normalize = (v: string) => (v.startsWith("#") ? v : `#${v}`).toUpperCase();

function ColorInput({ label, value, onChange, swatches, valid }: { label: string; value: string; onChange: (v: string) => void; swatches: string[]; valid: boolean }) {
  const hex = valid ? normalize(value) : "#000000";
  return (
    <div className="flex flex-wrap items-end gap-4">
      <div role="radiogroup" aria-label={`Sugestões: ${label}`} className="flex gap-2">
        {swatches.map((s) => {
          const on = valid && hex === s.toUpperCase();
          return (
            <button
              key={s}
              type="button"
              role="radio"
              aria-checked={on}
              aria-label={s}
              onClick={() => onChange(s)}
              style={{ background: s }}
              className={`size-11 rounded-xl ${on ? "ring-2 ring-ink ring-offset-2" : ""}`}
            />
          );
        })}
      </div>
      <label className="flex flex-col gap-1.5 text-sm font-semibold">
        {label}
        <span className="flex items-center gap-2">
          <input value={value} onChange={(e) => onChange(e.target.value)} aria-invalid={!valid} maxLength={7} className={cx(fieldCls, "w-[140px] font-mono text-[15px]")} />
          <input type="color" aria-label={`Escolher ${label.toLowerCase()}`} value={hex} onChange={(e) => onChange(e.target.value.toUpperCase())} className="h-11 w-12 cursor-pointer rounded-[10px] border border-line-strong bg-surface p-1" />
        </span>
      </label>
    </div>
  );
}

/**
 * Identidade visual da instituição: logo, cor principal e cor do cabeçalho, com prévia.
 * Envia os campos primary, header, logo e removeLogo (ver parseBrandForm).
 */
export function BrandFields({ initial, name }: { initial: { primary?: string; header?: string; logoUrl?: string }; name: string }) {
  const [primary, setPrimary] = useState(initial.primary ?? DEFAULT_PRIMARY);
  const [useHeader, setUseHeader] = useState(!!initial.header);
  const [header, setHeader] = useState(initial.header ?? HEADER_SWATCHES[0]);
  const [preview, setPreview] = useState<string | null>(null);
  const [removed, setRemoved] = useState(false);
  const [logoError, setLogoError] = useState<string>();

  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);

  const primaryValid = HEX_COLOR.test(normalize(primary));
  const headerValid = HEX_COLOR.test(normalize(header));
  const ratio = primaryValid ? contrastWithWhite(normalize(primary)) : null;
  const primaryHex = primaryValid ? normalize(primary) : DEFAULT_PRIMARY;
  const headerHex = useHeader && headerValid ? normalize(header) : "#FFFFFF";
  const logoSrc = preview ?? (removed ? null : initial.logoUrl ?? null);

  return (
    <div className="flex flex-col gap-6">
      <input type="hidden" name="primary" value={primaryHex} />
      <input type="hidden" name="header" value={useHeader && headerValid ? headerHex : ""} />
      <input type="hidden" name="removeLogo" value={removed && !preview ? "1" : ""} />

      <div className="flex flex-col gap-2">
        <span className="text-sm font-semibold">Logotipo</span>
        <div className="flex flex-wrap items-center gap-4">
          <span className="flex h-20 min-w-32 items-center justify-center rounded-xl border border-line bg-surface px-4" style={{ background: headerHex }}>
            {logoSrc ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={logoSrc} alt="Logo atual" className="max-h-14 w-auto max-w-[220px] object-contain" />
            ) : (
              <span className="text-sm" style={{ color: onColor(headerHex) }}>{name || "Sem logo"}</span>
            )}
          </span>
          <div className="flex flex-col gap-2">
            <label className="flex flex-col gap-1.5 text-sm font-semibold">
              <span className="sr-only">Enviar logo</span>
              <input
                name="logo"
                type="file"
                accept="image/png,image/jpeg"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  setLogoError(undefined);
                  if (!f) return setPreview(null);
                  if (f.size > MAX_LOGO) {
                    e.target.value = "";
                    setPreview(null);
                    return setLogoError("O logo deve ter até 1 MB.");
                  }
                  setRemoved(false);
                  setPreview(URL.createObjectURL(f));
                }}
                className="text-sm font-normal file:mr-3 file:h-11 file:cursor-pointer file:rounded-[10px] file:border file:border-line-strong file:bg-surface file:px-4 file:text-sm file:font-semibold"
              />
            </label>
            {(initial.logoUrl && !removed) && (
              <button type="button" onClick={() => { setRemoved(true); setPreview(null); }} className="self-start text-sm font-semibold text-danger">
                Remover logo atual
              </button>
            )}
          </div>
        </div>
        <span className="text-[13px] text-ink-subtle">PNG ou JPG com fundo transparente, até 1 MB. Aparece no site, no login e nos painéis.</span>
        {logoError && <span role="alert" className="text-sm font-semibold text-danger">{logoError}</span>}
      </div>

      <div className="flex flex-col gap-2">
        <div>
          <h3 className="m-0 font-sans text-base font-semibold">Cor principal</h3>
          <p className="mt-1 mb-0 text-[13px] text-ink-subtle">Botões, links e item ativo do menu.</p>
        </div>
        <ColorInput label="Código da cor" value={primary} onChange={setPrimary} swatches={SWATCHES} valid={primaryValid} />
        <span className={`flex items-center gap-1.5 text-sm font-semibold ${!primaryValid ? "text-danger" : ratio! >= 4.5 ? "text-success" : "text-warning"}`}>
          <Icon name={!primaryValid ? "error" : ratio! >= 4.5 ? "checkCircle" : "warning"} size={18} />
          {!primaryValid ? "Use o formato #RRGGBB." : ratio! >= 4.5 ? `Boa leitura com texto branco (contraste ${ratio!.toFixed(1)}:1).` : `Pouco contraste com texto branco (${ratio!.toFixed(1)}:1). O texto dos botões ajusta sozinho, mas um tom mais escuro lê melhor.`}
        </span>
      </div>

      <div className="flex flex-col gap-2">
        <div>
          <h3 className="m-0 font-sans text-base font-semibold">Cor do cabeçalho</h3>
          <p className="mt-1 mb-0 text-[13px] text-ink-subtle">Barra superior do site e do painel. Se desligada, o cabeçalho fica branco.</p>
        </div>
        <label className="flex min-h-11 items-center gap-2 text-sm font-semibold">
          <input type="checkbox" checked={useHeader} onChange={(e) => setUseHeader(e.target.checked)} className="size-5" />
          Usar uma cor no cabeçalho
        </label>
        {useHeader && <ColorInput label="Código da cor" value={header} onChange={setHeader} swatches={HEADER_SWATCHES} valid={headerValid} />}
      </div>

      <div aria-label="Prévia" className="overflow-hidden rounded-xl border border-line">
        <div className="flex h-14 items-center justify-between gap-3 border-b border-line px-4" style={{ background: headerHex, color: onColor(headerHex) }}>
          {logoSrc ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={logoSrc} alt="" className="max-h-9 w-auto max-w-[160px] object-contain" />
          ) : (
            <span className="font-display text-base font-semibold">{name || "Instituição"}</span>
          )}
          <span className="text-sm font-medium">Início · Cursos</span>
        </div>
        <div className="flex flex-wrap items-center gap-4 bg-canvas px-4 py-4">
          <span style={{ background: primaryHex, color: onColor(primaryHex) }} className="inline-flex h-11 items-center rounded-[10px] px-[18px] text-[15px] font-semibold">Abrir turma</span>
          <span style={{ color: primaryHex }} className="text-[15px] font-semibold underline">Ver detalhes</span>
        </div>
      </div>
    </div>
  );
}
