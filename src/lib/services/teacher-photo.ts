import type { PoolClient } from "pg";
import { deleteFile, putFile, sniffFile } from "@/lib/storage";

export const MAX_PHOTO_BYTES = 2 * 1024 * 1024;

export type PhotoInput = { bytes: Buffer; contentType: string; ext: string } | null;

/** Lê a foto do formulário (campo "photo"). PNG ou JPG até 2 MB; vazio = sem troca. */
export async function parsePhoto(form: FormData): Promise<{ error: string } | { value: PhotoInput }> {
  const file = form.get("photo");
  if (!(file instanceof File) || file.size === 0) return { value: null };
  if (file.size > MAX_PHOTO_BYTES) return { error: "A foto deve ter até 2 MB." };
  const bytes = Buffer.from(await file.arrayBuffer());
  const kind = sniffFile(bytes);
  if (!kind || kind.contentType === "application/pdf") return { error: "Envie a foto em PNG ou JPG." };
  return { value: { bytes, contentType: kind.contentType, ext: kind.ext } };
}

export const photoKeyFor = (tenantId: string, owner: string, ext: string) => `teacher-photos/${tenantId}/${owner}/foto-${Date.now()}.${ext}`;

/** Grava a foto nova no perfil (cria o perfil se faltar) e apaga a anterior. */
export async function applyTeacherPhoto(c: PoolClient, tenantId: string, userId: string, photo: NonNullable<PhotoInput>) {
  const old = (await c.query<{ photo_key: string | null }>("select photo_key from teacher_profiles where user_id = $1", [userId])).rows[0]?.photo_key;
  const key = photoKeyFor(tenantId, userId, photo.ext);
  await putFile(key, photo.bytes, photo.contentType);
  await setPhotoKey(c, tenantId, userId, key);
  if (old) await deleteFile(old).catch(() => {});
}

/** Aponta o perfil para um arquivo que já está guardado (usado ao aceitar o convite). */
export async function setPhotoKey(c: PoolClient, tenantId: string, userId: string, key: string) {
  await c.query(
    `insert into teacher_profiles (tenant_id, user_id, photo_key, photo_version) values ($1, $2, $3, $4)
     on conflict (tenant_id, user_id) do update set photo_key = excluded.photo_key, photo_version = excluded.photo_version, updated_at = now()`,
    [tenantId, userId, key, Date.now()],
  );
}

export async function removeTeacherPhoto(c: PoolClient, userId: string) {
  const old = (await c.query<{ photo_key: string | null }>("select photo_key from teacher_profiles where user_id = $1", [userId])).rows[0]?.photo_key;
  await c.query("update teacher_profiles set photo_key = null, photo_version = null, updated_at = now() where user_id = $1", [userId]);
  if (old) await deleteFile(old).catch(() => {});
}

/** Endereço da foto (ou null). */
export const photoUrl = (slug: string, userId: string, version: string | number | null) =>
  version == null ? null : `/t/${slug}/professores/${userId}/foto?v=${version}`;
