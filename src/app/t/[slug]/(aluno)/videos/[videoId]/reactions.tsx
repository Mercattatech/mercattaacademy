"use client";

import { useState, useTransition } from "react";
import { Icon } from "@/components/icon";
import { toggleReactionAction } from "../actions";

type Kind = "like" | "recommend";

/** "Gostei" e "Recomendar aula": contam por aluno, e dá para desfazer. */
export function Reactions({ slug, videoId, initial }: { slug: string; videoId: string; initial: { like: number; recommend: number; mine: Record<Kind, boolean> } }) {
  const [state, setState] = useState(initial);
  const [pending, start] = useTransition();

  function toggle(kind: Kind) {
    const was = state.mine[kind];
    setState((s) => ({ ...s, [kind]: s[kind] + (was ? -1 : 1), mine: { ...s.mine, [kind]: !was } })); // otimista
    start(async () => {
      const r = await toggleReactionAction(slug, videoId, kind).catch(() => null);
      if (!r) setState((s) => ({ ...s, [kind]: s[kind] + (was ? 1 : -1), mine: { ...s.mine, [kind]: was } }));
    });
  }

  const btn = (kind: Kind, label: string, icon: "thumbUp" | "share") => (
    <button
      type="button"
      onClick={() => toggle(kind)}
      disabled={pending}
      aria-pressed={state.mine[kind]}
      className={`flex min-h-11 items-center gap-2 rounded-full border px-4 text-[15px] font-semibold ${state.mine[kind] ? "border-brand bg-brand-soft text-brand-ink" : "border-line-strong bg-surface text-ink hover:bg-canvas"}`}
    >
      <Icon name={icon} size={20} />
      {label}
      <span className="text-sm tabular-nums text-ink-muted">{state[kind]}</span>
    </button>
  );

  return (
    <div className="flex flex-wrap gap-2">
      {btn("like", state.mine.like ? "Gostei!" : "Gostei", "thumbUp")}
      {btn("recommend", state.mine.recommend ? "Recomendada" : "Recomendar aula", "share")}
    </div>
  );
}
