import { NextResponse } from "next/server";
import { safeEqual } from "@/lib/crypto";
import { withContext } from "@/lib/db";
import { applyPlatformEvent, type PlatformWebhook } from "@/lib/services/platform-billing";

/**
 * Webhook do Asaas da Mercatta Academy: baixa as faturas que a plataforma cobra das instituições.
 * (O webhook de cada instituição, que recebe dos alunos, é /api/webhooks/asaas/[slug].)
 * Responde 200 aos eventos válidos, mesmo os ignorados, porque o Asaas pausa a fila quando recebe erro.
 */
export async function POST(request: Request) {
  const expected = await withContext({ master: true }, async (c) =>
    (await c.query<{ webhook_token: string }>("select webhook_token from platform_asaas")).rows[0]?.webhook_token,
  );
  const received = request.headers.get("asaas-access-token") ?? "";
  if (!expected || !safeEqual(received, expected)) return new NextResponse("Token inválido", { status: 401 });

  let body: PlatformWebhook;
  try {
    body = (await request.json()) as PlatformWebhook;
  } catch {
    return new NextResponse("JSON inválido", { status: 400 });
  }
  await withContext({ master: true }, (c) => applyPlatformEvent(c, body));
  return NextResponse.json({ ok: true });
}
