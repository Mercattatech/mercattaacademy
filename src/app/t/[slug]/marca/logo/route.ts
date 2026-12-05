import { resolveTenant } from "@/lib/tenant";
import { getFile, sniffFile } from "@/lib/storage";

/**
 * Logo da instituição. É público de propósito (aparece no site e no login), diferente dos
 * documentos dos alunos. O endereço leva ?v= e muda a cada troca, então o cache pode ser longo.
 */
export async function GET(_: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const tenant = await resolveTenant(slug);
  const key = tenant?.brand.logoKey;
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
