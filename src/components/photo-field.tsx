"use client";

import { useEffect, useState } from "react";

const MAX_PHOTO = 2 * 1024 * 1024;

/** Escolha da foto de uma pessoa, com prévia redonda. Envia photo e removePhoto. */
export function PhotoField({ currentUrl, initials, hint }: { currentUrl?: string | null; initials: string; hint?: string }) {
  const [preview, setPreview] = useState<string | null>(null);
  const [removed, setRemoved] = useState(false);
  const [error, setError] = useState<string>();
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);
  const src = preview ?? (removed ? null : currentUrl ?? null);

  return (
    <div className="flex flex-col gap-2 sm:col-span-2">
      <span className="text-sm font-semibold">Foto</span>
      <input type="hidden" name="removePhoto" value={removed && !preview ? "1" : ""} />
      <div className="flex flex-wrap items-center gap-4">
        {src ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={src} alt="Foto" className="size-20 rounded-full border border-line object-cover" />
        ) : (
          <span aria-hidden="true" className="flex size-20 items-center justify-center rounded-full bg-brand-soft text-xl font-semibold text-brand-ink">{initials || "?"}</span>
        )}
        <div className="flex flex-col gap-2">
          <input
            name="photo"
            type="file"
            accept="image/png,image/jpeg"
            aria-label="Enviar foto"
            onChange={(e) => {
              const f = e.target.files?.[0];
              setError(undefined);
              if (!f) return setPreview(null);
              if (f.size > MAX_PHOTO) {
                e.target.value = "";
                setPreview(null);
                return setError("A foto deve ter até 2 MB.");
              }
              setRemoved(false);
              setPreview(URL.createObjectURL(f));
            }}
            className="text-sm file:mr-3 file:h-11 file:cursor-pointer file:rounded-[10px] file:border file:border-line-strong file:bg-surface file:px-4 file:text-sm file:font-semibold"
          />
          {currentUrl && !removed && (
            <button type="button" onClick={() => { setRemoved(true); setPreview(null); }} className="self-start text-sm font-semibold text-danger">Remover foto atual</button>
          )}
        </div>
      </div>
      <span className="text-[13px] text-ink-subtle">{hint ?? "PNG ou JPG, até 2 MB. Quadrada fica melhor."}</span>
      {error && <span role="alert" className="text-sm font-semibold text-danger">{error}</span>}
    </div>
  );
}
