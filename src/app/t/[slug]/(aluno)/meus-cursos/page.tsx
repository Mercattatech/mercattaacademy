import Link from "next/link";
import { Chip, Empty, Meter, Screen, ScreenTitle } from "@/components/student-ui";
import { Icon } from "@/components/icon";
import { withContext } from "@/lib/db";
import { kindLabel } from "@/lib/program-kinds";
import { coverUrl } from "@/lib/services/program-cover";
import { coursesForStudent } from "@/lib/services/student-courses";
import { loadStudent } from "../../_shell/student-context";

/** Cursos em que o aluno está matriculado. */
export default async function StudentCoursesPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const ctx = await loadStudent(slug, `/t/${slug}/meus-cursos`);
  const courses = await withContext({ tenantId: ctx.tenant.id, userId: ctx.userId }, (c) => coursesForStudent(c, ctx.userId));

  return (
    <Screen gap="gap-5">
      <ScreenTitle sub="Entre em um curso para ver os módulos, as aulas e os materiais.">Cursos</ScreenTitle>
      {courses.length === 0 ? (
        <Empty icon="school" title="Você ainda não está em nenhum curso">
          Quando a sua matrícula for confirmada, o curso aparece aqui.
        </Empty>
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          {courses.map((c) => {
            const cover = coverUrl(slug, c.id, c.cover_version);
            const released = c.stage === "released";
            return (
              <Link key={c.id} href={`/t/${slug}/meus-cursos/${c.id}`} className="flex flex-col overflow-hidden rounded-[18px] bg-surface no-underline hover:bg-white/70">
                {cover && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={cover} alt="" className="aspect-[16/7] w-full object-cover" />
                )}
                <span className="flex flex-col gap-3 p-4">
                  <span className="flex items-start gap-3">
                    <span className="flex min-w-0 flex-1 flex-col gap-1">
                      <span className="text-[17px] font-semibold text-ink">{c.name}</span>
                      <span className="text-[13px] text-ink-muted">{kindLabel(c.kind)} · {c.cohort_name}</span>
                    </span>
                    <Icon name="chevronRight" className="mt-1 text-ink-subtle" />
                  </span>
                  {released ? (
                    c.videos > 0 ? (
                      <Meter percent={Math.round((c.watched / c.videos) * 100)} label={`${c.watched} de ${c.videos} aulas gravadas assistidas`} />
                    ) : (
                      <span className="text-[13px] text-ink-muted">{c.modules} {c.modules === 1 ? "módulo" : "módulos"}</span>
                    )
                  ) : (
                    <Chip tone="warning" icon="clock" small>{c.stage === "payment" ? "Aguardando pagamento" : "Aguardando documentos"}</Chip>
                  )}
                </span>
              </Link>
            );
          })}
        </div>
      )}
    </Screen>
  );
}
