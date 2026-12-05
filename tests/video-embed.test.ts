import { describe, expect, it } from "vitest";
import { sniffDocument } from "@/lib/storage";
import { parseVideoLink } from "@/lib/video-embed";

describe("parseVideoLink", () => {
  it("normaliza links do YouTube para o player sem cookies", () => {
    for (const u of ["https://www.youtube.com/watch?v=dQw4w9WgXcQ", "https://youtu.be/dQw4w9WgXcQ", "https://www.youtube.com/embed/dQw4w9WgXcQ", "https://youtube.com/shorts/dQw4w9WgXcQ"]) {
      expect(parseVideoLink(u)).toEqual({ provider: "youtube", embedUrl: "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?rel=0" });
    }
  });

  it("aceita Vimeo, inclusive vídeo não listado com código", () => {
    expect(parseVideoLink("https://vimeo.com/123456789")).toEqual({ provider: "vimeo", embedUrl: "https://player.vimeo.com/video/123456789" });
    expect(parseVideoLink("https://vimeo.com/123456789/abcdef1234")).toEqual({ provider: "vimeo", embedUrl: "https://player.vimeo.com/video/123456789?h=abcdef1234" });
    expect(parseVideoLink("https://player.vimeo.com/video/123456789?h=abcdef1234")).toEqual({ provider: "vimeo", embedUrl: "https://player.vimeo.com/video/123456789?h=abcdef1234" });
  });

  it("aceita Bunny Stream", () => {
    const guid = "1f3c9a4e-2b6d-4c8a-9e1f-0a7b5d3c2e11";
    expect(parseVideoLink(`https://iframe.mediadelivery.net/play/12345/${guid}`)).toEqual({ provider: "bunny", embedUrl: `https://iframe.mediadelivery.net/embed/12345/${guid}` });
  });

  it("extrai só o endereço do código iframe e descarta o resto do HTML", () => {
    const html = `<iframe src="https://iframe.mediadelivery.net/embed/777/1f3c9a4e-2b6d-4c8a-9e1f-0a7b5d3c2e11?autoplay=false&amp;x=1" onload="alert(1)" style="x"></iframe>`;
    const out = parseVideoLink(html);
    expect(out).toEqual({ provider: "bunny", embedUrl: "https://iframe.mediadelivery.net/embed/777/1f3c9a4e-2b6d-4c8a-9e1f-0a7b5d3c2e11" });
  });

  it("recusa outros sites, http, javascript: e iframe de domínio falso", () => {
    expect(parseVideoLink("https://exemplo.com/video.mp4")).toHaveProperty("error");
    expect(parseVideoLink("http://youtu.be/dQw4w9WgXcQ")).toHaveProperty("error");
    expect(parseVideoLink("javascript:alert(1)")).toHaveProperty("error");
    expect(parseVideoLink("https://youtube.com.evil.com/watch?v=dQw4w9WgXcQ")).toHaveProperty("error");
    expect(parseVideoLink('<iframe src="https://evil.com/x"></iframe>')).toHaveProperty("error");
    expect(parseVideoLink("<iframe></iframe>")).toHaveProperty("error");
    expect(parseVideoLink("https://www.youtube.com/watch?v=curto")).toHaveProperty("error");
  });
});

describe("sniffDocument", () => {
  const pdf = Buffer.from("%PDF-1.7\n...");
  const ole = Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0, 0]);
  const zip = (inner: string) => Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.from(`....${inner}....`)]);

  it("aceita PDF, XLS/XLSX e DOC/DOCX quando o conteúdo bate com a extensão", () => {
    expect(sniffDocument(pdf, "Aula 1.pdf")?.ext).toBe("pdf");
    expect(sniffDocument(ole, "notas.xls")?.ext).toBe("xls");
    expect(sniffDocument(ole, "texto.doc")?.ext).toBe("doc");
    expect(sniffDocument(zip("xl/workbook.xml"), "planilha.XLSX")?.ext).toBe("xlsx");
    expect(sniffDocument(zip("word/document.xml"), "texto.docx")?.ext).toBe("docx");
  });

  it("recusa extensão trocada, executável e tipos não permitidos", () => {
    expect(sniffDocument(zip("word/document.xml"), "planilha.xlsx")).toBeNull();
    expect(sniffDocument(Buffer.from("MZ\x90\x00"), "programa.pdf")).toBeNull();
    expect(sniffDocument(pdf, "video.mp4")).toBeNull();
    expect(sniffDocument(pdf, "imagem.png")).toBeNull();
    expect(sniffDocument(pdf, "semextensao")).toBeNull();
  });
});
