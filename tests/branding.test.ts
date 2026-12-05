import { describe, expect, it } from "vitest";
import { brandStyle, contrastWithWhite, onColor } from "@/lib/branding";
import { parseBrandForm } from "@/lib/services/branding";

const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);

function form(fields: Record<string, string | File>) {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.set(k, v);
  return f;
}

describe("paleta da instituição", () => {
  it("escolhe texto branco em cor escura e escuro em cor clara", () => {
    expect(onColor("#2B3A67")).toBe("#FFFFFF");
    expect(onColor("#F2D338")).toBe("#16171A");
  });

  it("gera as variáveis CSS só para cores válidas", () => {
    expect(brandStyle({ primary: "#1E5F74", header: "#16171A" })).toEqual({
      "--color-brand": "#1E5F74",
      "--color-on-brand": "#FFFFFF",
      "--color-header": "#16171A",
      "--color-on-header": "#FFFFFF",
    });
    expect(brandStyle({ primary: "azul" })).toBeUndefined();
    expect(brandStyle(null)).toBeUndefined();
  });

  it("mede o contraste com branco", () => {
    expect(contrastWithWhite("#000000")).toBeCloseTo(21, 0);
    expect(contrastWithWhite("zzz")).toBeNull();
  });
});

describe("formulário de identidade visual", () => {
  it("aceita cores sem logo e trata cabeçalho vazio como branco", async () => {
    const out = await parseBrandForm(form({ primary: "#1E5F74", header: "" }));
    expect(out).toEqual({ value: { primary: "#1E5F74", header: null, logo: null, removeLogo: false } });
  });

  it("recusa cor fora do formato", async () => {
    expect(await parseBrandForm(form({ primary: "azul" }))).toHaveProperty("error");
    expect(await parseBrandForm(form({ primary: "#1E5F74", header: "#12" }))).toHaveProperty("error");
  });

  it("aceita PNG, descobrindo o tipo pelo conteúdo", async () => {
    const out = await parseBrandForm(form({ primary: "#1E5F74", logo: new File([PNG], "x.jpg") }));
    expect("value" in out && out.value.logo?.contentType).toBe("image/png");
  });

  it("recusa arquivo que não é imagem, PDF e logo grande demais", async () => {
    const txt = new File(["<svg onload=alert(1)>"], "logo.png");
    expect(await parseBrandForm(form({ primary: "#1E5F74", logo: txt }))).toHaveProperty("error");
    const pdf = new File([Uint8Array.from([0x25, 0x50, 0x44, 0x46, 0x2d, 1, 2])], "logo.png");
    expect(await parseBrandForm(form({ primary: "#1E5F74", logo: pdf }))).toHaveProperty("error");
    const big = new File([new Uint8Array(1024 * 1024 + 1)], "logo.png");
    expect(await parseBrandForm(form({ primary: "#1E5F74", logo: big }))).toHaveProperty("error");
  });
});
