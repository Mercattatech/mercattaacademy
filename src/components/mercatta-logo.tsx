import { PLATFORM_NAME } from "@/lib/platform";

/**
 * Logo da Mercatta Academy. O arquivo tem texto branco, então fica sempre sobre um bloco escuro.
 * "mark" mostra só as barras (menu recolhido, ícones pequenos).
 */
export function MercattaLogo({ variant = "full", className = "" }: { variant?: "full" | "mark"; className?: string }) {
  return variant === "mark" ? (
    <span className={`flex size-11 shrink-0 items-center justify-center rounded-[12px] bg-[#0B1A13] ${className}`}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/brand/mercatta-mark.png" alt={PLATFORM_NAME} className="h-6 w-auto" />
    </span>
  ) : (
    <span className={`inline-flex items-center rounded-[12px] bg-[#0B1A13] px-3 py-2 ${className}`}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/brand/mercatta.png" alt={PLATFORM_NAME} className="h-11 w-auto" />
    </span>
  );
}
