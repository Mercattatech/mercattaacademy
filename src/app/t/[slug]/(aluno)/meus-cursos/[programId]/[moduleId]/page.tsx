import { notFound } from "next/navigation";
import { BackHeader, Chip, Group, RowLink, Screen, ScreenTitle, SectionTitle } from "@/components/student-ui";
import { withContext } from "@/lib/db";
import { formatDuration, shortDate } from "@/lib/format";
import { lessonState } from "@/lib/services/lessons";
import { moduleForStudent } from "@/lib/services/student-courses";
import { loadStudent } from "../../../../_shell/student-context";

const UUID = /^[0-9a-f-]{36}$/i;
const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}`;
const size = (b: number) => (b >= 1_048_576 ? `${(b / 1_048_576).toFixed(1).replace(".", ",")} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);
const matIcon = () => "file" as const;

/** Aulas de um módulo (gravadas e ao vivo), cada uma com os seus materiais. */
export default async function StudentModulePage({ params }: { params: Promise<{ slug: string; programId: string; moduleId: string }> }) {
  const { slug, programId, moduleId } = await params;
  if (!UUID.test(programId) || !UUID.test(moduleId)) notFound();
  const ctx = await loadStudent(slug, `/t/${slug}/meus-cursos/${programId}/${moduleId}`);
  const view = await withContext({ tenantId: ctx.tenant.id, userId: ctx.userId }, (c) => moduleForStudent(c, programId, moduleId, ctx.userId));
  if (!view) notFound();
  const { module, lives } = view;
  const videos = ctx.enabled.has("aulas_gravadas") ? view.videos : [];

  return (
    <Screen gap="gap-6">
      <BackHeader href={`/t/${slug}/meus-cursos/${programId}`} title="Módulos" />
      <ScreenTitle sub={module.syllabus || undefined}>{module.name}</ScreenTitle>

      {videos.length === 0 && lives.length === 0 && <p className="m-0 text-ink-muted">Este módulo ainda não tem aulas.</p>}

      {videos.length > 0 && (
        <section className="flex flex-col gap-3">
          <SectionTitle>Aulas gravadas</SectionTitle>
          {videos.map((v) => (
            <Group key={v.id}>
              <RowLink
                href={`/t/${slug}/videos/${v.id}`}
                icon={v.progress?.completed ? "checkCircle" : "playCircle"}
                iconTone={v.progress?.completed ? "success" : undefined}
                title={v.title}
                detail={v.progress?.completed ? "Assistida" : v.progress && v.progress.position > 5 ? `Parou em ${clock(v.progress.position)}` : v.description || undefined}
                detailTone={v.progress?.completed ? "success" : undefined}
              />
              {v.materials.map((m) => (
                <RowLink key={m.id} href={`/t/${slug}/video-materiais/${m.id}`} external icon={matIcon()} title={m.file_name} detail={`Material · ${size(m.size_bytes)}`} />
              ))}
            </Group>
          ))}
        </section>
      )}

      {lives.length > 0 && (
        <section className="flex flex-col gap-3">
          <SectionTitle>Aulas ao vivo</SectionTitle>
          <Group>
            {lives.map((l) => {
              const st = lessonState(l);
              return (
                <RowLink
                  key={l.id}
                  href={`/t/${slug}/aula/${l.id}`}
                  icon={st === "recorded" ? "playCircle" : "video"}
                  title={l.title}
                  detail={`${shortDate(l.starts_at)} · ${formatDuration(l.duration_minutes * 60)}`}
                  trailing={st === "live" ? <Chip tone="brand" small>Ao vivo agora</Chip> : st === "recorded" ? <Chip tone="success" small>Gravada</Chip> : undefined}
                />
              );
            })}
          </Group>
        </section>
      )}
    </Screen>
  );
}
