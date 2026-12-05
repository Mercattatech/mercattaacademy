"use client";

import { useState } from "react";
import { Chip } from "@/components/student-ui";
import { saveVideoProgressAction } from "../actions";

/**
 * Vídeo hospedado fora (YouTube, Vimeo, Bunny). O player de fora não conta o tempo para nós,
 * então o aluno marca "Já assisti" para registrar o progresso.
 */
export function VideoEmbed({ slug, videoId, src, title, alreadyWatched, track }: { slug: string; videoId: string; src: string; title: string; alreadyWatched: boolean; track: boolean }) {
  const [watched, setWatched] = useState(alreadyWatched);
  const [busy, setBusy] = useState(false);

  async function mark() {
    setBusy(true);
    const r = await saveVideoProgressAction(slug, videoId, 0, 0, true).catch(() => null);
    if (r?.completed) setWatched(true);
    setBusy(false);
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="overflow-hidden rounded-[18px] bg-black">
        <iframe
          src={src}
          title={title}
          className="aspect-video w-full border-0"
          loading="lazy"
          allow="accelerometer; autoplay; encrypted-media; gyroscope; picture-in-picture; fullscreen"
          allowFullScreen
          referrerPolicy="strict-origin-when-cross-origin"
          sandbox="allow-scripts allow-same-origin allow-presentation allow-popups allow-popups-to-escape-sandbox"
        />
      </div>
      {track &&
        (watched ? (
          <div><Chip tone="success" icon="checkCircle">Assistido</Chip></div>
        ) : (
          <button type="button" onClick={mark} disabled={busy} className="min-h-11 self-start rounded-[12px] border border-line-strong bg-surface px-4 text-[15px] font-semibold hover:bg-canvas disabled:opacity-60">
            {busy ? "Salvando..." : "Já assisti esta aula"}
          </button>
        ))}
    </div>
  );
}
