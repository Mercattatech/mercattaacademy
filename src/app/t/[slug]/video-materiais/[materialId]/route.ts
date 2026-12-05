import { NextResponse } from "next/server";
import { withContext } from "@/lib/db";
import { STAFF_ROLES } from "@/lib/guards";
import { canOpenVideo } from "@/lib/services/videos";
import { getSession } from "@/lib/session";
import { getFile } from "@/lib/storage";
import { getRoles, resolveTenant } from "@/lib/tenant";

/** Material de apoio de uma aula gravada: só equipe da instituição e alunos com acesso liberado ao curso. */
export async function GET(_: Request, { params }: { params: Promise<{ slug: string; materialId: string }> }) {
  const { slug, materialId } = await params;
  const tenant = await resolveTenant(slug);
  const session = await getSession();
  if (!tenant || !session || !/^[0-9a-f-]{36}$/i.test(materialId)) return new NextResponse("Não encontrado", { status: 404 });
  const roles = await getRoles(tenant.id, session.user.id);
  const staff = roles.some((r) => (STAFF_ROLES as readonly string[]).includes(r));

  const material = await withContext({ tenantId: tenant.id, userId: session.user.id }, async (c) => {
    const m = (await c.query<{ video_id: string; storage_key: string; file_name: string; content_type: string }>("select video_id, storage_key, file_name, content_type from video_materials where id = $1", [materialId])).rows[0];
    if (!m) return null;
    return (await canOpenVideo(c, m.video_id, session.user.id, staff)) ? m : null;
  });
  if (!material) return new NextResponse("Não encontrado", { status: 404 });

  return new NextResponse(new Uint8Array(await getFile(material.storage_key)), {
    headers: {
      "Content-Type": material.content_type,
      // Planilhas e documentos do Office baixam; só o PDF abre no navegador.
      "Content-Disposition": `${material.content_type === "application/pdf" ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(material.file_name)}`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
