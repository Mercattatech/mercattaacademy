"use client";

import { useEffect, useState } from "react";
import { PROGRAM_KINDS } from "@/lib/program-kinds";
import { SelectField } from "./ui";

const MAX_COVER = 2 * 1024 * 1024;

/**
 * Tipo do curso, acesso (gratuito ou pago) e capa. Os campos de valor (children)
 * só aparecem quando o acesso é pago. Envia kind, access, cover e removeCover.
 */
export function ProgramTypeFields({ initial, children }: { initial?: { kind?: string; access?: string; coverUrl?: string | null }; children?: React.ReactNode }) {
  const [access, setAccess] = useState(initial?.access === "free" ? "free" : "paid");
  const [preview, setPreview] = useState<string | null>(null);
  const [removed, setRemoved] = useState(false);
  const [error, setError] = useState<string>();
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);
  const src = preview ?? (removed ? null : initial?.coverUrl ?? null);

  return (
    <>
      <input type="hidden" name="removeCover" value={removed && !preview ? "1" : ""} />
      <SelectField label="Tipo do curso" id="program-kind" name="kind" defaultValue={initial?.kind ?? "pos_graduacao"}>
        {PROGRAM_KINDS.map((k) => <option key={k.value} value={k.value}>{k.label}</option>)}
      </SelectField>
      <SelectField label="Acesso" id="program-access" name="access" value={access} onChange={(e) => setAccess(e.target.value)}>
        <option value="paid">Pago</option>
        <option value="free">Gratuito</option>
      </SelectField>
      {access === "paid" ? children : <p className="m-0 text-sm text-ink-muted sm:col-span-2">Curso gratuito: o aluno se inscreve sem cobrança.</p>}
      <div className="flex flex-col gap-2 sm:col-span-2">
        <span className="text-sm font-semibold">Capa (obrigatória para publicar)</span>
        <div className="flex flex-wrap items-center gap-4">
          {src && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={src} alt="Capa do curso" className="aspect-[16/10] w-40 rounded-xl border border-line object-cover" />
          )}
          <div className="flex flex-col gap-2">
            <input
              name="cover"
              type="file"
              accept="image/png,image/jpeg"
              aria-label="Enviar capa"
              onChange={(e) => {
                const f = e.target.files?.[0];
                setError(undefined);
                if (!f) return setPreview(null);
                if (f.size > MAX_COVER) {
                  e.target.value = "";
                  setPreview(null);
                  return setError("A capa deve ter até 2 MB.");
                }
                setRemoved(false);
                setPreview(URL.createObjectURL(f));
              }}
              className="text-sm file:mr-3 file:h-11 file:cursor-pointer file:rounded-[10px] file:border file:border-line-strong file:bg-surface file:px-4 file:text-sm file:font-semibold"
            />
            {initial?.coverUrl && !removed && (
              <button type="button" onClick={() => { setRemoved(true); setPreview(null); }} className="self-start text-sm font-semibold text-danger">Remover capa atual</button>
            )}
          </div>
        </div>
        <span className="text-[13px] text-ink-subtle">PNG ou JPG, até 2 MB, proporção 16:10. Aparece na vitrine.</span>
        {error && <span role="alert" className="text-sm font-semibold text-danger">{error}</span>}
      </div>
    </>
  );
}
