import { notFound } from "next/navigation";
import { BackHeader, Chip, Empty, Group, RowLink, Screen, ScreenTitle } from "@/components/student-ui";
import { withContext } from "@/lib/db";
import { kindLabel } from "@/lib/program-kinds";
import { courseForStudent } from "@/lib/services/student-courses";
import { loadStudent } from "../../../_shell/student-context";

/** Módulos de um curso do aluno. */
export default async function StudentCoursePage({ params }: { params: Promise<{ slug: string; programId: string }> }) {
  const { slug, programId } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(programId)) notFound();
  const ctx = await loadStudent(slug, `/t/${slug}/meus-cursos/${programId}`);
  const view = await withContext({ tenantId: ctx.tenant.id, userId: ctx.userId }, (c) => courseForStudent(c, programId, ctx.userId));
  if (!view) notFound();

  return (
    <Screen gap="gap-5">
      <BackHeader href={`/t/${slug}/meus-cursos`} title="Cursos" />
      <ScreenTitle sub={kindLabel(view.course.kind)}>{view.course.name}</ScreenTitle>
      {view.stage !== "released" ? (
        <Empty icon="clock" title="Acesso ainda não liberado">
          Conclua {view.stage === "payment" ? "o pagamento" : "o envio dos documentos"} da matrícula para ver os módulos e as aulas.
        </Empty>
      ) : view.modules.length === 0 ? (
        <Empty icon="school" title="Nenhum módulo por enquanto">Os módulos aparecem aqui quando a coordenação cadastrar.</Empty>
      ) : (
        <Group>
          {view.modules.map((m) => (
            <RowLink
              key={m.id}
              href={`/t/${slug}/meus-cursos/${programId}/${m.id}`}
              icon="folder"
              title={`${m.position}. ${m.name}`}
              detail={[
                m.videos ? `${m.watched} de ${m.videos} gravadas assistidas` : null,
                m.lives ? `${m.lives} ao vivo` : null,
              ].filter(Boolean).join(" · ") || "Sem aulas ainda"}
              trailing={m.videos > 0 && m.watched === m.videos ? <Chip tone="success" icon="checkCircle" small>Concluído</Chip> : undefined}
            />
          ))}
        </Group>
      )}
    </Screen>
  );
}
