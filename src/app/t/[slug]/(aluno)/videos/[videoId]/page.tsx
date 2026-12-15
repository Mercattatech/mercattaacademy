import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm } from "@/components/action-form";
import { Avatar, BackHeader, Group, Screen, ScreenTitle, SectionTitle } from "@/components/student-ui";
import { btn, fieldLargeCls } from "@/components/ui";
import { agoText, formatDay, formatNumber } from "@/lib/format";
import { listVideoComments, materialsOfVideo, reactionsOf } from "@/lib/services/video-resources";
import { PROVIDER_LABEL } from "@/lib/video-embed";
import { Icon } from "@/components/icon";
import { withContext } from "@/lib/db";
import { STAFF_ROLES } from "@/lib/guards";
import { assessmentsAfterVideo, progressOfUser, studentCanWatch, type VideoRow } from "@/lib/services/videos";
import { loadStudent } from "../../../_shell/student-context";
import { addVideoCommentAction, deleteVideoCommentAction } from "../actions";
import { Reactions } from "./reactions";
import { VideoEmbed } from "./video-embed";
import { VideoPlayer } from "./video-player";

/** Player do vídeo gravado, com a lista dos outros vídeos do mesmo módulo. */
export default async function WatchVideoPage({ params }: { params: Promise<{ slug: string; videoId: string }> }) {
  const { slug, videoId } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(videoId)) notFound();
  const ctx = await loadStudent(slug, `/t/${slug}/videos/${videoId}`);
  if (!ctx.enabled.has("aulas_gravadas")) notFound();

  const data = await withContext({ tenantId: ctx.tenant.id, userId: ctx.userId }, async (c) => {
    const v = (await c.query<VideoRow & { module_name: string; program_id: string }>(
      `select v.*, m.name as module_name, m.program_id from module_videos v join program_modules m on m.tenant_id = v.tenant_id and m.id = v.module_id
        where v.id = $1 and v.status = 'ready'`,
      [videoId],
    )).rows[0];
    if (!v) return null;
    const staff = ctx.roles.some((r) => (STAFF_ROLES as readonly string[]).includes(r));
    const student = await studentCanWatch(c, v.module_id, ctx.userId);
    if (!staff && !student) return null;
    const siblings = (await c.query<{ id: string; title: string }>("select id, title from module_videos where module_id = $1 and status = 'ready' order by position", [v.module_id])).rows;
    const isLast = siblings[siblings.length - 1]?.id === v.id;
    return {
      v, siblings, student, staff, progress: await progressOfUser(c, ctx.userId),
      materials: await materialsOfVideo(c, v.id),
      reactions: await reactionsOf(c, v.id, ctx.userId),
      comments: await listVideoComments(c, v.id),
      exams: await assessmentsAfterVideo(c, { videoId: v.id, moduleId: v.module_id, userId: ctx.userId, staff, isLast }),
    };
  });
  if (!data) notFound();
  const { v, siblings, student, staff, progress, materials, reactions, comments, exams } = data;
  const canModerate = ctx.roles.some((r) => r === "admin" || r === "coordenacao" || r === "professor");
  const mine = progress.get(v.id);
  const i = siblings.findIndex((s) => s.id === v.id);
  const next = siblings[i + 1];

  return (
    <Screen gap="gap-5">
      <BackHeader href={`/t/${slug}/meus-cursos/${v.program_id}/${v.module_id}`} title={v.module_name} />
      {v.embed_url ? (
        <VideoEmbed key={v.id} slug={slug} videoId={v.id} src={v.embed_url} title={v.title} alreadyWatched={mine?.completed ?? false} track={student} />
      ) : (
        <VideoPlayer
          key={v.id}
          slug={slug}
          videoId={v.id}
          src={`/t/${slug}/video-arquivo/${v.id}`}
          startAt={mine?.position ?? 0}
          alreadyWatched={mine?.completed ?? false}
          track={student}
        />
      )}

      <ScreenTitle size="md" sub={v.module_name}>{v.title}</ScreenTitle>
      {v.description && <p className="m-0 whitespace-pre-line text-[15px] text-ink-muted">{v.description}</p>}

      <Reactions slug={slug} videoId={v.id} initial={reactions} />

      {materials.length > 0 && (
        <section aria-labelledby="mats" className="flex flex-col gap-2">
          <SectionTitle id="mats">Materiais de apoio</SectionTitle>
          <Group>
            {materials.map((m) => (
              <a key={m.id} href={`/t/${slug}/video-materiais/${m.id}`} download={m.file_name} className="flex min-h-14 items-center gap-3 border-t border-line px-4 py-3 text-[15px] text-ink no-underline first:border-t-0 hover:bg-canvas">
                <Icon name="file" size={20} className="text-ink-muted" />
                <span className="min-w-0 flex-1 truncate">{m.file_name}</span>
                <span className="text-[13px] font-semibold text-brand-ink">Baixar</span>
              </a>
            ))}
          </Group>
        </section>
      )}

      {exams.length > 0 && (
        <section aria-labelledby="provas" className="flex flex-col gap-2">
          <SectionTitle id="provas">Avaliação desta aula</SectionTitle>
          <Group>
            {exams.map((a) => (
              <div key={a.id} className="flex min-h-14 flex-wrap items-center gap-x-4 gap-y-1 border-t border-line px-4 py-3 first:border-t-0">
                <Icon name="grading" size={20} className="text-brand" />
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="text-[15px] font-semibold">{a.title}</span>
                  <span className="text-[13px] text-ink-subtle">
                    {staff ? `${a.cohort_name} · ` : ""}vale até {formatNumber(a.max_score, 2)} pontos{a.due_on ? ` · data: ${formatDay(a.due_on)}` : ""}
                  </span>
                </span>
                {staff ? (
                  <a href={`/t/${slug}/admin/avaliacoes/${a.id}`} className="text-sm font-semibold text-brand-ink">Lançar notas</a>
                ) : (
                  <span className="text-sm font-semibold">{a.score != null ? `Sua nota: ${formatNumber(a.score, 1)}` : "Aguardando nota"}</span>
                )}
              </div>
            ))}
          </Group>
        </section>
      )}

      {siblings.length > 1 && (
        <div className="flex flex-col gap-2">
          <h2 className="m-0 font-sans text-[15px] font-semibold text-ink-muted">Neste módulo</h2>
          <Group>
            {siblings.map((s, n) => (
              <Link
                key={s.id}
                href={`/t/${slug}/videos/${s.id}`}
                aria-current={s.id === v.id ? "page" : undefined}
                className={`flex min-h-14 items-center gap-3 border-t border-line px-4 py-3 text-[15px] no-underline first:border-t-0 hover:bg-canvas ${s.id === v.id ? "font-semibold text-brand-ink" : "text-ink"}`}
              >
                <Icon name={s.id === v.id ? "play" : "playCircle"} size={20} className={s.id === v.id ? "text-brand" : "text-ink-muted"} />
                <span className="flex-1">{n + 1}. {s.title}</span>
                {student && progress.get(s.id)?.completed && <Icon name="checkCircle" size={20} className="text-success" aria-label="Assistido" />}
              </Link>
            ))}
          </Group>
          {next && <Link href={`/t/${slug}/videos/${next.id}`} className="text-sm font-semibold text-brand-ink">Próximo: {next.title}</Link>}
        </div>
      )}

      <section aria-labelledby="coment" className="flex flex-col gap-3.5">
        <SectionTitle id="coment">Comentários{comments.length ? ` · ${comments.length}` : ""}</SectionTitle>
        {comments.length === 0 && <p className="m-0 text-sm text-ink-muted">Ninguém comentou ainda. Tire uma dúvida ou compartilhe o que aprendeu.</p>}
        {comments.map((cm) => (
          <div key={cm.id} className={`flex gap-2.5 ${cm.is_staff ? "pl-[46px]" : ""}`}>
            <Avatar name={cm.author} brand={cm.is_staff} />
            <div className="min-w-0 flex-1">
              <p className="m-0 flex flex-wrap items-center gap-x-1.5">
                <span className="text-sm font-semibold">{cm.author}</span>
                {cm.is_staff && <span className="inline-flex h-5 items-center rounded-[5px] bg-brand-soft px-1.5 text-[11px] font-bold text-brand-ink">EQUIPE</span>}
                <span className="text-[13px] text-ink-subtle">· {agoText(cm.created_at)}</span>
              </p>
              <p className="mt-0.5 mb-0 text-[15px] break-words whitespace-pre-line">{cm.body}</p>
              {(cm.user_id === ctx.userId || canModerate) && (
                <ActionForm
                  action={deleteVideoCommentAction.bind(null, slug, v.id, cm.id)}
                  submitLabel="Apagar"
                  pendingLabel="Apagando..."
                  confirm="Apagar este comentário?"
                  submitClassName="min-h-9 text-[13px] font-semibold text-ink-subtle underline hover:text-danger"
                  className="flex"
                />
              )}
            </div>
          </div>
        ))}
        <ActionForm action={addVideoCommentAction.bind(null, slug, v.id)} submitLabel="Enviar" pendingLabel="..." resetOnSuccess inline submitClassName={btn("primary", "lg", "shrink-0 px-4")} className="mt-1 flex flex-col gap-1.5">
          <label className="flex flex-col gap-1.5 text-sm font-semibold">
            Escreva um comentário
            <input name="body" required maxLength={2000} placeholder="Sua dúvida ou observação" className={fieldLargeCls} />
          </label>
        </ActionForm>
      </section>
    </Screen>
  );
}
