/* eslint-disable @next/next/no-img-element */
import { initials } from "@/components/student-ui";
import { photoUrl } from "@/lib/services/teacher-photo";

/** Foto redonda do professor; sem foto, as iniciais. */
export function TeacherPhoto({ slug, userId, name, version, size = 56 }: { slug: string; userId: string; name: string; version: string | number | null; size?: number }) {
  const src = photoUrl(slug, userId, version);
  return src ? (
    <img src={src} alt={`Foto de ${name}`} width={size} height={size} style={{ width: size, height: size }} className="shrink-0 rounded-full border border-line object-cover" />
  ) : (
    <span aria-hidden="true" style={{ width: size, height: size, fontSize: size * 0.36 }} className="flex shrink-0 items-center justify-center rounded-full bg-brand-soft font-semibold text-brand-ink">
      {initials(name)}
    </span>
  );
}
