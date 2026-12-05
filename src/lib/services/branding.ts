import type { PoolClient } from "pg";
import { z } from "zod";
import { type Brand, DEFAULT_PRIMARY, HEX_COLOR } from "@/lib/branding";
import { deleteFile, putFile, sniffFile } from "@/lib/storage";

export const MAX_LOGO_BYTES = 1024 * 1024;

const colorSchema = z.object({
  primary: z.string().trim().regex(HEX_COLOR, "Cor principal no formato #RRGGBB."),
  header: z.string().trim().regex(HEX_COLOR, "Cor do cabeçalho no formato #RRGGBB.").or(z.literal("")).default(""),
});

export type BrandInput = {
  primary: string;
  /** Null: cabeçalho branco (padrão). */
  header: string | null;
  logo: { bytes: Buffer; contentType: string; ext: string } | null;
  removeLogo: boolean;
};

/** Lê cores e logo do formulário (campos primary, header, logo, removeLogo). */
export async function parseBrandForm(form: FormData): Promise<{ error: string } | { value: BrandInput }> {
  const colors = colorSchema.safeParse({ primary: form.get("primary") ?? DEFAULT_PRIMARY, header: form.get("header") ?? "" });
  if (!colors.success) return { error: colors.error.issues[0].message };

  let logo: BrandInput["logo"] = null;
  const file = form.get("logo");
  if (file instanceof File && file.size > 0) {
    if (file.size > MAX_LOGO_BYTES) return { error: "O logo deve ter até 1 MB." };
    const bytes = Buffer.from(await file.arrayBuffer());
    const kind = sniffFile(bytes);
    if (!kind || kind.contentType === "application/pdf") return { error: "Envie o logo em PNG ou JPG." };
    logo = { bytes, contentType: kind.contentType, ext: kind.ext };
  }
  return {
    value: { primary: colors.data.primary, header: colors.data.header || null, logo, removeLogo: form.get("removeLogo") === "1" },
  };
}

/** Grava cores e logo da instituição (um logo novo substitui o anterior). */
export async function applyBrand(c: PoolClient, tenant: { id: string; slug: string }, input: BrandInput) {
  const current = (await c.query<{ brand: Brand }>("select brand from tenants where id = $1", [tenant.id])).rows[0]?.brand ?? {};
  const next: Brand = { ...current, primary: input.primary };
  if (input.header) next.header = input.header;
  else delete next.header;

  let oldKey: string | undefined;
  if (input.logo) {
    const key = `brand/${tenant.id}/logo-${Date.now()}.${input.logo.ext}`;
    await putFile(key, input.logo.bytes, input.logo.contentType);
    oldKey = current.logoKey;
    next.logoKey = key;
    next.logoUrl = `/t/${tenant.slug}/marca/logo?v=${Date.now()}`;
  } else if (input.removeLogo) {
    oldKey = current.logoKey;
    delete next.logoKey;
    delete next.logoUrl;
  }

  await c.query("update tenants set brand = $2::jsonb, updated_at = now() where id = $1", [tenant.id, next]);
  if (oldKey) await deleteFile(oldKey).catch(() => {});
}
