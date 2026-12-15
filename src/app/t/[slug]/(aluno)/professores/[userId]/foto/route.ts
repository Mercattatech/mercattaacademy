import { withContext } from "@/lib/db";
import { STAFF_ROLES } from "@/lib/guards";
import { getSession } from "@/lib/session";
import { getFile, sniffFile } from "@/lib/storage";
import { getRoles, resolveTenant } from "@/lib/tenant";

/** Foto do professor: só quem tem perfil na instituição vê; perfil oculto só aparece para a equipe. */
export async function GET(_: Request, { params }: { params: Promise<{ slug: string; userId: string }> }) {
  const { slug, userId } = await params;
  const tenant = await resolveTenant(slug);
  const session = await getSession();
  if (!tenant || !session) return new Response("Não encontrado", { status: 404 });
  const roles = await getRoles(tenant.id, session.user.id);
  if (roles.length === 0) return new Response("Não encontrado", { status: 404 });
  const staff = roles.some((r) => (STAFF_ROLES as readonly string[]).includes(r));
  const row = await withContext({ tenantId: tenant.id, userId: session.user.id }, async (c) =>
    (await c.query<{ photo_key: string | null; visible: boolean }>("select photo_key, visible from teacher_profiles where user_id = $1", [userId])).rows[0],
  );
  if (!row?.photo_key || (!row.visible && !staff && session.user.id !== userId)) return new Response("Não encontrado", { status: 404 });
  let bytes: Buffer;
  try {
    bytes = await getFile(row.photo_key);
  } catch {
    return new Response("Não encontrado", { status: 404 });
  }
  const kind = sniffFile(bytes);
  if (!kind || kind.contentType === "application/pdf") return new Response("Não encontrado", { status: 404 });
  return new Response(new Uint8Array(bytes), {
    headers: { "Content-Type": kind.contentType, "Cache-Control": "private, max-age=3600", "X-Content-Type-Options": "nosniff" },
  });
}
