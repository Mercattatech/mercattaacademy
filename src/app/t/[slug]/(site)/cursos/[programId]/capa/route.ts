import { withContext } from "@/lib/db";
import { STAFF_ROLES } from "@/lib/guards";
import { getSession } from "@/lib/session";
import { getFile, sniffFile } from "@/lib/storage";
import { getRoles, resolveTenant } from "@/lib/tenant";

/** Capa do curso. Pública quando o curso está publicado (vitrine); em rascunho, só a equipe vê (pré-visualização no painel). */
export async function GET(_: Request, { params }: { params: Promise<{ slug: string; programId: string }> }) {
  const { slug, programId } = await params;
  const tenant = await resolveTenant(slug);
  if (!tenant || !/^[0-9a-f-]{36}$/i.test(programId)) return new Response("Não encontrado", { status: 404 });
  const row = await withContext({ tenantId: tenant.id }, async (c) =>
    (await c.query<{ cover_key: string | null; status: string }>("select cover_key, status from programs where id = $1", [programId])).rows[0],
  );
  let key = row?.cover_key;
  if (key && row.status !== "published") {
    const session = await getSession();
    const staff = session ? (await getRoles(tenant.id, session.user.id)).some((r) => (STAFF_ROLES as readonly string[]).includes(r)) : false;
    if (!staff) key = null;
  }
  if (!key) return new Response("Não encontrado", { status: 404 });
  let bytes: Buffer;
  try {
    bytes = await getFile(key);
  } catch {
    return new Response("Não encontrado", { status: 404 });
  }
  const kind = sniffFile(bytes);
  if (!kind || kind.contentType === "application/pdf") return new Response("Não encontrado", { status: 404 });
  return new Response(new Uint8Array(bytes), {
    headers: { "Content-Type": kind.contentType, "Cache-Control": row.status === "published" ? "public, max-age=86400" : "private, no-store", "X-Content-Type-Options": "nosniff" },
  });
}
