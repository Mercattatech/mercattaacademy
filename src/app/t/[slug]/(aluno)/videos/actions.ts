"use server";

import { revalidatePath } from "next/cache";
import type { ActionState } from "@/components/action-form";
import { withContext } from "@/lib/db";
import { memberForAction, STAFF_ROLES } from "@/lib/guards";
import { addVideoComment, deleteVideoComment, toggleReaction } from "@/lib/services/video-resources";
import { canOpenVideo, saveProgress } from "@/lib/services/videos";

const num = (n: unknown) => (typeof n === "number" && Number.isFinite(n) && n >= 0 && n < 1e7 ? n : 0);

/** Guarda onde o aluno parou e se já assistiu. Chamada de tempos em tempos pelo player. */
export async function saveVideoProgressAction(slug: string, videoId: string, position: number, duration: number, ended: boolean): Promise<{ completed: boolean } | null> {
  if (!/^[0-9a-f-]{36}$/i.test(videoId)) return null;
  const m = await memberForAction(slug);
  if ("error" in m) return null;
  return withContext({ tenantId: m.tenant.id, userId: m.userId }, (c) =>
    saveProgress(c, { tenantId: m.tenant.id, userId: m.userId, videoId, position: num(position), duration: num(duration), ended: ended === true }),
  );
}

// ---------------------------------------------------------------- engajamento
async function openable(slug: string, videoId: string) {
  if (!/^[0-9a-f-]{36}$/i.test(videoId)) return { error: "Aula não encontrada." } as const;
  const m = await memberForAction(slug);
  if ("error" in m) return m;
  const staff = m.roles.some((r) => (STAFF_ROLES as readonly string[]).includes(r));
  const ok = await withContext({ tenantId: m.tenant.id, userId: m.userId }, (c) => canOpenVideo(c, videoId, m.userId, staff));
  return ok ? { m, staff } : ({ error: "Você não tem acesso a esta aula." } as const);
}

/** "Gostei" e "Recomendar": liga e desliga. */
export async function toggleReactionAction(slug: string, videoId: string, kind: "like" | "recommend"): Promise<{ on: boolean } | null> {
  if (kind !== "like" && kind !== "recommend") return null;
  const g = await openable(slug, videoId);
  if ("error" in g) return null;
  const on = await withContext({ tenantId: g.m.tenant.id, userId: g.m.userId }, (c) => toggleReaction(c, { tenantId: g.m.tenant.id, videoId, userId: g.m.userId, kind }));
  return { on };
}

export async function addVideoCommentAction(slug: string, videoId: string, _: ActionState, form: FormData): Promise<ActionState> {
  const g = await openable(slug, videoId);
  if ("error" in g) return g;
  const out = await withContext({ tenantId: g.m.tenant.id, userId: g.m.userId }, (c) =>
    addVideoComment(c, { tenantId: g.m.tenant.id, videoId, userId: g.m.userId, body: String(form.get("body") ?? "") }),
  );
  if (!out.ok) return { error: out.error ?? "Não foi possível comentar." };
  revalidatePath(`/t/${slug}/videos/${videoId}`);
  return { ok: "Comentário publicado." };
}

export async function deleteVideoCommentAction(slug: string, videoId: string, commentId: string, _: ActionState): Promise<ActionState> {
  const g = await openable(slug, videoId);
  if ("error" in g) return g;
  const moderator = g.m.roles.some((r) => r === "admin" || r === "coordenacao" || r === "professor");
  const ok = await withContext({ tenantId: g.m.tenant.id, userId: g.m.userId }, (c) => deleteVideoComment(c, { commentId, userId: g.m.userId, moderator }));
  if (!ok) return { error: "Você não pode apagar este comentário." };
  revalidatePath(`/t/${slug}/videos/${videoId}`);
  return { ok: "Comentário apagado." };
}
