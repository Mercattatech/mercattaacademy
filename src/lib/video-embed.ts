/**
 * Vídeo de aula por link externo. Não há upload de vídeo no servidor: o professor cola o link
 * (YouTube não listado, Vimeo, Bunny Stream) ou o código iframe. Guardamos só a URL de
 * incorporação, já validada e normalizada; o iframe é montado por nós, nunca o HTML colado.
 */
export type VideoProvider = "youtube" | "vimeo" | "bunny";
export type ParsedEmbed = { provider: VideoProvider; embedUrl: string };

export const PROVIDER_LABEL: Record<VideoProvider | "file", string> = {
  youtube: "YouTube",
  vimeo: "Vimeo",
  bunny: "Bunny Stream",
  file: "Arquivo",
};

const YT_ID = /^[\w-]{11}$/;
const NUM = /^\d+$/;
const GUID = /^[0-9a-f-]{8,40}$/i;

/** Se colaram um <iframe ... src="...">, devolve o src. Senão, o próprio texto. */
function extractSrc(input: string): string | null {
  const text = input.trim();
  if (!/^<\s*iframe[\s>]/i.test(text)) return text;
  const m = /\ssrc\s*=\s*(?:"([^"]+)"|'([^']+)')/i.exec(text);
  return (m?.[1] ?? m?.[2] ?? null)?.replaceAll("&amp;", "&") ?? null;
}

export function parseVideoLink(input: string): { error: string } | ParsedEmbed {
  if (input.length > 2000) return { error: "O link ou código é grande demais." };
  const raw = extractSrc(input);
  if (!raw) return { error: "Não encontrei o endereço no código iframe." };
  let url: URL;
  try {
    url = new URL(raw.startsWith("//") ? `https:${raw}` : raw);
  } catch {
    return { error: "Cole um link válido (https://...) ou o código iframe." };
  }
  if (url.protocol !== "https:") return { error: "Use um link seguro (https)." };
  const host = url.hostname.toLowerCase().replace(/^www\./, "");
  const parts = url.pathname.split("/").filter(Boolean);

  // YouTube
  if (host === "youtu.be" || host === "youtube.com" || host === "m.youtube.com" || host === "youtube-nocookie.com") {
    let id: string | undefined;
    if (host === "youtu.be") id = parts[0];
    else if (parts[0] === "watch") id = url.searchParams.get("v") ?? undefined;
    else if (parts[0] === "embed" || parts[0] === "shorts" || parts[0] === "live") id = parts[1];
    if (!id || !YT_ID.test(id)) return { error: "Link do YouTube não reconhecido. Use o link do vídeo (youtube.com/watch?v=... ou youtu.be/...)." };
    return { provider: "youtube", embedUrl: `https://www.youtube-nocookie.com/embed/${id}?rel=0` };
  }

  // Vimeo
  if (host === "vimeo.com" || host === "player.vimeo.com") {
    const idx = host === "player.vimeo.com" ? parts.indexOf("video") + 1 : 0;
    const id = host === "player.vimeo.com" ? parts[idx] : parts.find((p) => NUM.test(p));
    if (!id || !NUM.test(id)) return { error: "Link do Vimeo não reconhecido. Use o link do vídeo (vimeo.com/123456789)." };
    // Vídeo não listado leva um código "h" no link (vimeo.com/ID/HASH ou ?h=HASH).
    const after = host === "vimeo.com" ? parts[parts.indexOf(id) + 1] : undefined;
    const hash = url.searchParams.get("h") ?? (after && /^[0-9a-f]{6,}$/i.test(after) ? after : null);
    return { provider: "vimeo", embedUrl: `https://player.vimeo.com/video/${id}${hash && /^[0-9a-f]+$/i.test(hash) ? `?h=${hash}` : ""}` };
  }

  // Bunny Stream: iframe.mediadelivery.net/(embed|play)/<biblioteca>/<video>
  if (host === "iframe.mediadelivery.net") {
    const [kind, lib, vid] = parts;
    if ((kind === "embed" || kind === "play") && lib && vid && NUM.test(lib) && GUID.test(vid)) {
      return { provider: "bunny", embedUrl: `https://iframe.mediadelivery.net/embed/${lib}/${vid}` };
    }
    return { error: "Link do Bunny Stream não reconhecido. Use o link de incorporação do vídeo." };
  }

  return { error: "Só aceitamos YouTube, Vimeo e Bunny Stream. Hospede o vídeo lá e cole o link ou o código iframe." };
}
