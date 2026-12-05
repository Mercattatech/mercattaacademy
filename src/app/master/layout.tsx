import { MercattaLogo } from "@/components/mercatta-logo";
import { PanelShell, type NavGroup } from "@/components/panel-shell";
import { withContext } from "@/lib/db";
import { requireMaster } from "@/lib/guards";
import { PLATFORM_NAME } from "@/lib/platform";
import { masterAlerts } from "./data";

/** Painel master: mesma casca do painel da instituição, com a identidade da Mercatta Academy. */
export default async function MasterLayout({ children }: { children: React.ReactNode }) {
  const { userId, name } = await requireMaster();
  const alerts = (await withContext({ userId, master: true }, (c) => masterAlerts(c))).length;
  const initials = name.split(" ").filter(Boolean).slice(0, 2).map((n) => n[0]?.toUpperCase()).join("");

  const groups: NavGroup[] = [
    {
      title: "",
      items: [
        { href: "", label: "Visão geral", icon: "chart", badge: alerts || undefined, urgent: true },
        { href: "/instituicoes", label: "Instituições", icon: "building", also: ["/nova"], fallback: true },
        { href: "/planos", label: "Planos e recursos", icon: "toggle" },
        { href: "/cobrancas", label: "Cobranças", icon: "receipt" },
      ],
    },
  ];

  return (
    <div data-theme="ssd">
      <PanelShell
        base="/master"
        storageKey="master-nav-collapsed"
        groups={groups}
        brand={
          <span className="flex flex-col gap-1">
            <MercattaLogo />
            <span className="px-1 text-xs font-semibold text-ink-subtle">Painel master</span>
          </span>
        }
        brandShort={<MercattaLogo variant="mark" />}
        search={{ action: "/master/instituicoes", name: "q", label: "Buscar instituição", placeholder: "Buscar instituição ou endereço" }}
        userName={name}
        initials={initials}
        roleLabel={`${PLATFORM_NAME} · Master`}
        maxWidth="max-w-[1160px]"
      >
        {children}
      </PanelShell>
    </div>
  );
}
