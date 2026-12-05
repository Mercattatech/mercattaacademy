import Link from "next/link";
import { MercattaLogo } from "@/components/mercatta-logo";
import { Page } from "@/components/ui";
import { PLATFORM_TITLE } from "@/lib/platform";

export default function PlatformHome() {
  return (
    <div data-theme="ssd">
      <Page>
        <MercattaLogo />
        <h1 className="mt-8 text-4xl font-semibold">
          Bem-vindo à {PLATFORM_TITLE}
        </h1>
        <p className="mt-3 max-w-prose text-ink-muted">
          Cada instituição tem o próprio endereço, como
          bressane.seudominio.com.br. A equipe da Mercatta Academy administra
          tudo pelo painel master.
        </p>
        <ul className="mt-8 flex flex-col gap-3">
          <li>
            <Link className="font-bold text-brand underline" href="/master">
              Abrir o painel master
            </Link>
          </li>
          <li>
            <Link className="font-bold text-brand underline" href="/t/bressane">
              Ver a instituição de exemplo (Bressane)
            </Link>
          </li>
        </ul>
      </Page>
    </div>
  );
}
