import type { PoolClient } from "pg";
import { deleteFile, putFile, sniffFile } from "@/lib/storage";

export const MAX_COVER_BYTES = 2 * 1024 * 1024;

export type CoverInput = { bytes: Buffer; contentType: string; ext: string } | null;

/** Lê a capa do formulário (campo "cover"). PNG ou JPG até 2 MB; vazio = sem troca. */
export async function parseCover(form: FormData): Promise<{ error: string } | { value: CoverInput }> {
  const file = form.get("cover");
  if (!(file instanceof File) || file.size === 0) return { value: null };
  if (file.size > MAX_COVER_BYTES) return { error: "A capa deve ter até 2 MB." };
  const bytes = Buffer.from(await file.arrayBuffer());
  const kind = sniffFile(bytes);
  if (!kind || kind.contentType === "application/pdf") return { error: "Envie a capa em PNG ou JPG." };
  return { value: { bytes, contentType: kind.contentType, ext: kind.ext } };
}

/** Grava a capa nova e apaga a anterior. */
export async function applyCover(c: PoolClient, tenantId: string, programId: string, cover: NonNullable<CoverInput>) {
  const old = (await c.query<{ cover_key: string | null }>("select cover_key from programs where id = $1", [programId])).rows[0]?.cover_key;
  const key = `covers/${tenantId}/${programId}/capa-${Date.now()}.${cover.ext}`;
  await putFile(key, cover.bytes, cover.contentType);
  await c.query("update programs set cover_key = $2, cover_version = $3 where id = $1", [programId, key, Date.now()]);
  if (old) await deleteFile(old).catch(() => {});
}

export async function removeCover(c: PoolClient, programId: string) {
  const old = (await c.query<{ cover_key: string | null }>("select cover_key from programs where id = $1", [programId])).rows[0]?.cover_key;
  await c.query("update programs set cover_key = null, cover_version = null where id = $1", [programId]);
  if (old) await deleteFile(old).catch(() => {});
}

/** Endereço público da capa (ou null). */
export const coverUrl = (slug: string, programId: string, version: string | number | null) =>
  version == null ? null : `/t/${slug}/cursos/${programId}/capa?v=${version}`;
