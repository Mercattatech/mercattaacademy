import type { CSSProperties } from "react";

/** Identidade visual de uma instituição (guardada em tenants.brand). */
export type Brand = {
  /** Botões, links, item ativo do menu. */
  primary?: string;
  /** Cabeçalhos (site público e barra superior do painel). Sem valor, o cabeçalho fica branco. */
  header?: string;
  /** Chave do arquivo do logo no armazenamento. */
  logoKey?: string;
  /** Endereço público do logo (com ?v= para trocar o cache). */
  logoUrl?: string;
};

export const HEX_COLOR = /^#[0-9a-fA-F]{6}$/;
export const DEFAULT_PRIMARY = "#7B4F72";

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const v = parseInt(hex.slice(i, i + 2), 16) / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Contraste (WCAG) de um texto branco sobre a cor. Null se o código não for #RRGGBB. */
export function contrastWithWhite(hex: string): number | null {
  const h = hex.startsWith("#") ? hex : `#${hex}`;
  return HEX_COLOR.test(h) ? 1.05 / (luminance(h) + 0.05) : null;
}

/** Branco ou quase preto, o que ler melhor sobre a cor. */
export function onColor(hex: string): string {
  return luminance(hex) > 0.4 ? "#16171A" : "#FFFFFF";
}

/**
 * Variáveis CSS da paleta da instituição. Os tokens do tema (bg-brand, text-on-brand,
 * bg-header...) leem estas variáveis, então a interface inteira muda sem tocar nas telas.
 */
export function brandStyle(brand?: Brand | null): CSSProperties | undefined {
  if (!brand) return undefined;
  const vars: Record<string, string> = {};
  if (brand.primary && HEX_COLOR.test(brand.primary)) {
    vars["--color-brand"] = brand.primary;
    vars["--color-on-brand"] = onColor(brand.primary);
  }
  if (brand.header && HEX_COLOR.test(brand.header)) {
    vars["--color-header"] = brand.header;
    vars["--color-on-header"] = onColor(brand.header);
  }
  return Object.keys(vars).length ? (vars as CSSProperties) : undefined;
}
