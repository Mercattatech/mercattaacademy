import type { PoolClient } from "pg";
import { MAX_MATERIALS_PER_LESSON } from "../storage";

/** Materiais, comentários e reações das aulas gravadas. */

export type VideoMaterial = { id: string; file_name: string; content_type: string; size_bytes: number };

export async function materialsOfVideo(c: PoolClient, videoId: string): Promise<VideoMaterial[]> {
  return (await c.query<VideoMaterial>("select id, file_name, content_type, size_bytes from video_materials where video_id = $1 order by created_at, id", [videoId])).rows;
}

/** Reserva uma vaga de material (máx. 10 por aula). Trava a aula para dois envios juntos não passarem do limite. */
export async function countMaterialsLocked(c: PoolClient, videoId: string): Promise<number | null> {
  const v = await c.query("select 1 from module_videos where id = $1 for update", [videoId]);
  if (!v.rowCount) return null;
  return (await c.query<{ n: number }>("select count(*)::int as n from video_materials where video_id = $1", [videoId])).rows[0].n;
}
export const MATERIALS_FULL = `Cada aula aceita até ${MAX_MATERIALS_PER_LESSON} materiais. Apague um para anexar outro.`;

// ---------------------------------------------------------------- reações
export type Reactions = { like: number; recommend: number; mine: { like: boolean; recommend: boolean } };

export async function reactionsOf(c: PoolClient, videoId: string, userId: string): Promise<Reactions> {
  const rows = (await c.query<{ kind: "like" | "recommend"; n: number; mine: boolean }>(
    "select kind, count(*)::int as n, bool_or(user_id = $2) as mine from video_reactions where video_id = $1 group by kind",
    [videoId, userId],
  )).rows;
  const out: Reactions = { like: 0, recommend: 0, mine: { like: false, recommend: false } };
  for (const r of rows) {
    out[r.kind] = r.n;
    out.mine[r.kind] = r.mine;
  }
  return out;
}

/** Liga/desliga a reação do usuário. Devolve se ficou ligada. */
export async function toggleReaction(c: PoolClient, input: { tenantId: string; videoId: string; userId: string; kind: "like" | "recommend" }): Promise<boolean> {
  const del = await c.query("delete from video_reactions where video_id = $1 and user_id = $2 and kind = $3", [input.videoId, input.userId, input.kind]);
  if (del.rowCount) return false;
  await c.query("insert into video_reactions (tenant_id, video_id, user_id, kind) values ($1, $2, $3, $4) on conflict do nothing", [input.tenantId, input.videoId, input.userId, input.kind]);
  return true;
}

// ---------------------------------------------------------------- comentários
export type VideoComment = { id: string; user_id: string; author: string; body: string; created_at: Date; is_staff: boolean };

export async function listVideoComments(c: PoolClient, videoId: string): Promise<VideoComment[]> {
  return (await c.query<VideoComment>(
    `select vc.id, vc.user_id, u.name as author, vc.body, vc.created_at,
            exists (select 1 from memberships m where m.user_id = vc.user_id and m.tenant_id = vc.tenant_id and m.role in ('professor', 'coordenacao', 'admin')) as is_staff
       from video_comments vc join "user" u on u.id = vc.user_id where vc.video_id = $1 order by vc.created_at`,
    [videoId],
  )).rows;
}

export async function addVideoComment(c: PoolClient, input: { tenantId: string; videoId: string; userId: string; body: string }): Promise<{ ok: boolean; error?: string }> {
  const body = input.body.trim();
  if (!body) return { ok: false, error: "Escreva o comentário." };
  if (body.length > 2000) return { ok: false, error: "O comentário pode ter até 2.000 caracteres." };
  await c.query("insert into video_comments (tenant_id, video_id, user_id, body) values ($1, $2, $3, $4)", [input.tenantId, input.videoId, input.userId, body]);
  return { ok: true };
}

/** O autor apaga o próprio comentário; coordenação e administração apagam qualquer um. */
export async function deleteVideoComment(c: PoolClient, input: { commentId: string; userId: string; moderator: boolean }): Promise<boolean> {
  const n = await c.query("delete from video_comments where id = $1 and ($3::boolean or user_id = $2)", [input.commentId, input.userId, input.moderator]);
  return (n.rowCount ?? 0) > 0;
}
