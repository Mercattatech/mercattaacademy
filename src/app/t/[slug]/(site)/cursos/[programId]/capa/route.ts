import { withContext } from "@/lib/db";
import { getFile, sniffFile } from "@/lib/storage";
import { resolveTenant } from "@/lib/tenant";

/** Capa de um curso publicado. Pública (aparece na vitrine); o endereço leva ?v= e muda a cada troca. */
export async function GET(_: Request, { params }: { params: Promise<{ slug: string; programId: string }> }) {
  const { slug, programId } = await params;
  const tenant = await resolveTenant(slug);
  if (!tenant || !/^[0-9a-f-]{36}$/i.test(programId)) return new Response("Não encontrado", { status: 404 });
  const key = await withContext({ tenantId: tenant.id }, async (c) =>
    (await c.query<{ cover_key: string | null }>("select cover_key from programs where id = $1 and status = 'published'", [programId])).rows[0]?.cover_key,
  );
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
    headers: { "Content-Type": kind.contentType, "Cache-Control": "public, max-age=86400", "X-Content-Type-Options": "nosniff" },
  });
}
