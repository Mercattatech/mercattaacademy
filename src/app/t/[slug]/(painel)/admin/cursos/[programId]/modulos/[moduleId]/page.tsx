import { notFound } from "next/navigation";
import { ActionForm } from "@/components/action-form";
import { btnPrimary, btnText, EmptyBox, inputCls, labelCls, PageHead, panelCls, Tag, type Tone } from "@/components/admin-ui";
import { Icon } from "@/components/icon";
import { cx, Notice, TextareaField, Field } from "@/components/ui";
import { withContext } from "@/lib/db";
import { can, COURSE_EDITORS, requireStaff, STAFF_ROLES } from "@/lib/guards";
import { formatDateTime } from "@/lib/format";
import { lessonState, lessonTone, STATE_LABELS } from "@/lib/services/lessons";
import { moduleReport, videosOfModule } from "@/lib/services/videos";
import { getEnabledFeatures, getLabels } from "@/lib/tenant";
import {
  addVideoLinkAction,
  createModuleAssessmentAction,
  deleteVideoAction,
  deleteVideoMaterialAction,
  moveVideoAction,
  scheduleModuleLessonAction,
  updateVideoAction,
  uploadVideoMaterialAction,
} from "./actions";

const TONE: Record<string, Tone> = { ok: "ok", warn: "warn", muted: "muted", danger: "bad" };
import { MAX_MATERIALS_PER_LESSON } from "@/lib/storage";
import { PROVIDER_LABEL } from "@/lib/video-embed";
import { formatNumber } from "@/lib/format";
import { materialsOfVideo, type VideoMaterial } from "@/lib/services/video-resources";

/** Aulas de um módulo do curso: ao vivo (agendadas por turma) e gravadas (vídeos). */
export default async function ModuleVideosPage({ params }: { params: Promise<{ slug: string; programId: string; moduleId: string }> }) {
  const { slug, programId, moduleId } = await params;
  const ctx = await requireStaff(slug, STAFF_ROLES, `/t/${slug}/admin/cursos/${programId}/modulos/${moduleId}`);
  const [labels, enabled] = await Promise.all([getLabels(ctx.tenant.id), getEnabledFeatures(ctx.tenant.id)]);
  const editable = can(ctx, ...COURSE_EDITORS);

  const data = await withContext({ tenantId: ctx.tenant.id, userId: ctx.userId }, async (c) => {
    const m = (
      await c.query<{ name: string; program_name: string }>(
        `select m.name, p.name as program_name from program_modules m join programs p on p.tenant_id = m.tenant_id and p.id = m.program_id
          where m.id = $1 and m.program_id = $2`,
        [moduleId, programId],
      )
    ).rows[0];
    if (!m) return null;
    const videos = await videosOfModule(c, moduleId);
    const cohorts = (
      await c.query<{ id: string; name: string }>("select id, name from cohorts where program_id = $1 and status <> 'closed' order by starts_on nulls last, created_at", [programId])
    ).rows;
    const teachers = (
      await c.query<{ id: string; name: string }>(
        `select distinct u.id, u.name from memberships mb join "user" u on u.id = mb.user_id where mb.role in ('professor', 'coordenacao', 'admin') order by u.name`,
      )
    ).rows;
    const live = (
      await c.query<{ id: string; title: string; starts_at: Date; duration_minutes: number; status: string; recording_id: string | null; cohort_name: string; teacher_name: string | null }>(
        `select l.id, l.title, l.starts_at, l.duration_minutes, l.status, l.recording_id, co.name as cohort_name, u.name as teacher_name
           from lessons l join cohort_modules cm on cm.tenant_id = l.tenant_id and cm.id = l.cohort_module_id
           join cohorts co on co.tenant_id = l.tenant_id and co.id = l.cohort_id left join "user" u on u.id = l.teacher_id
          where cm.program_module_id = $1 order by l.starts_at`,
        [moduleId],
      )
    ).rows;
    const readyIds = videos.filter((v) => v.status === "ready").map((v) => v.id);
    const materials: Record<string, VideoMaterial[]> = {};
    for (const id of readyIds) materials[id] = await materialsOfVideo(c, id);
    const assessments = (
      await c.query<{ id: string; title: string; weight: string; max_score: string; due_on: string | null; cohort_name: string; after_video_id: string | null; after_lesson_id: string | null }>(
        `select a.id, a.title, a.weight, a.max_score, a.due_on::text, co.name as cohort_name, a.after_video_id, a.after_lesson_id
           from assessments a join cohort_modules cm on cm.tenant_id = a.tenant_id and cm.id = a.cohort_module_id
           join cohorts co on co.tenant_id = a.tenant_id and co.id = a.cohort_id
          where cm.program_module_id = $1 order by co.created_at, a.created_at`,
        [moduleId],
      )
    ).rows;
    return { cohorts, teachers, live, materials, assessments, module: m, videos, report: await moduleReport(c, moduleId, videos.filter((v) => v.status === "ready").map((v) => v.id)) };
  });
  if (!data) notFound();
  const { module: mod, videos, report, cohorts, teachers, live, materials, assessments } = data;
  const ready = videos.filter((v) => v.status === "ready");

  return (
    <div className="flex flex-col gap-8">
      <PageHead
        crumbs={[
          { href: `/t/${slug}/admin/cursos`, label: labels.program.plural },
          { href: `/t/${slug}/admin/cursos/${programId}`, label: data.module.program_name },
        ]}
        title={mod.name}
        tag={<Tag tone="muted">{live.length} ao vivo · {ready.length} {ready.length === 1 ? "gravada" : "gravadas"}</Tag>}
        sub={`Aulas deste ${labels.module.singular.toLowerCase()}: agende aulas ao vivo por ${labels.cohort.singular.toLowerCase()} e envie aulas gravadas.`}
      />

      <section id="ao-vivo" aria-labelledby="ao-vivo-t" className={`${panelCls} flex scroll-mt-4 flex-col gap-3 p-5`}>
        <h2 id="ao-vivo-t" className="m-0 font-sans text-lg font-semibold">Aulas ao vivo</h2>
        {live.length === 0 ? (
          <EmptyBox icon="calendar" title="Nenhuma aula ao vivo agendada">
            {editable ? "Use o formulário abaixo para agendar a primeira, com data e horário." : "A coordenação agenda as aulas ao vivo."}
          </EmptyBox>
        ) : (
          <ol className="m-0 flex list-none flex-col p-0">
            {live.map((l, i) => {
              const st = lessonState(l);
              return (
                <li key={l.id} className={`flex flex-wrap items-center gap-x-4 gap-y-2 py-3 ${i ? "border-t border-line" : ""}`}>
                  <span className="flex min-w-[200px] flex-1 flex-col">
                    <span className="text-[15px] font-semibold">{l.title}</span>
                    <span className="text-[13px] text-ink-subtle">
                      {l.cohort_name} · {formatDateTime(l.starts_at)} · {l.duration_minutes} min · {l.teacher_name ?? "professor a definir"}
                    </span>
                  </span>
                  <Tag tone={TONE[lessonTone(st)] ?? "muted"} small>{STATE_LABELS[st]}</Tag>
                  <a href={`/t/${slug}/admin/aulas/${l.id}`} className={btnText}>
                    <Icon name="edit" size={16} />
                    Editar aula
                  </a>
                </li>
              );
            })}
          </ol>
        )}
        {editable && (
          <details className="group border-t border-line pt-3" open={live.length === 0}>
            <summary className="inline-flex h-11 cursor-pointer list-none items-center gap-1.5 rounded-[10px] border-[1.5px] border-dashed border-line-strong px-4 text-[15px] font-semibold text-brand-ink hover:bg-brand-soft [&::-webkit-details-marker]:hidden">
              <Icon name="plus" size={20} />
              Agendar aula ao vivo
            </summary>
            <div className="mt-3 max-w-xl">
              {cohorts.length === 0 ? (
                <p className="m-0 text-[15px] text-ink-muted">Crie uma {labels.cohort.singular.toLowerCase()} no curso antes de agendar aulas.</p>
              ) : (
                <ActionForm action={scheduleModuleLessonAction.bind(null, slug, programId, moduleId)} submitLabel="Agendar aula" pendingLabel="Agendando..." resetOnSuccess submitClassName={cx(btnPrimary, "self-start")} className="grid gap-4 sm:grid-cols-2">
                  <label className={`${labelCls} sm:col-span-2`}>
                    {labels.cohort.singular}
                    <select name="cohortId" required className={inputCls}>
                      {cohorts.map((co) => <option key={co.id} value={co.id}>{co.name}</option>)}
                    </select>
                  </label>
                  <div className="sm:col-span-2"><Field label="Título da aula" name="title" id="live-title" required maxLength={140} /></div>
                  <Field label="Data e horário (Brasília)" name="startsLocal" type="datetime-local" id="live-start" required />
                  <Field label="Duração (minutos)" name="durationMinutes" type="number" min={15} max={480} defaultValue={120} id="live-dur" required />
                  <label className={`${labelCls} sm:col-span-2`}>
                    Professor
                    <select name="teacherId" className={inputCls}>
                      <option value="">A definir</option>
                      {teachers.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                    </select>
                  </label>
                </ActionForm>
              )}
            </div>
          </details>
        )}
      </section>

      {!enabled.has("aulas_gravadas") && (
        <Notice tone="warn" title="Recurso não ligado.">
          As aulas gravadas ainda não estão ativas para esta instituição. Peça à plataforma para ligar o recurso &quot;Aulas gravadas em blocos&quot;.
        </Notice>
      )}

      <section id="gravadas" aria-labelledby="lista" className={`${panelCls} flex scroll-mt-4 flex-col gap-3 p-5`}>
        <h2 id="lista" className="m-0 font-sans text-lg font-semibold">Aulas gravadas</h2>
        {ready.length === 0 ? (
          <EmptyBox icon="video" title="Nenhuma aula gravada ainda">
            {editable && enabled.has("aulas_gravadas") ? "Crie a primeira aula gravada no formulário abaixo." : "A coordenação envia os vídeos deste módulo."}
          </EmptyBox>
        ) : (
          <ol className="m-0 flex list-none flex-col p-0">
            {ready.map((v, i) => (
              <li key={v.id} className={`py-3 ${i ? "border-t border-line" : ""}`}>
                <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                  <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-sunken text-sm font-semibold text-ink-muted">{i + 1}</span>
                  <span className="flex min-w-[200px] flex-1 flex-col">
                    <span className="text-[15px] font-semibold">{v.title}</span>
                    <span className="text-[13px] text-ink-subtle">{PROVIDER_LABEL[v.provider]} · criada em {formatDateTime(v.created_at)} · {(materials[v.id] ?? []).length} {(materials[v.id] ?? []).length === 1 ? "material" : "materiais"} · assistida por {report.perVideo[v.id]?.done ?? 0} de {report.total} {report.total === 1 ? "aluno" : "alunos"}</span>
                  </span>
                  <a href={`/t/${slug}/videos/${v.id}`} target="_blank" rel="noreferrer" className={btnText}>
                    <Icon name="play" size={16} />
                    Assistir
                  </a>
                  {editable && (
                    <span className="flex gap-1">
                      <form action={moveVideoAction.bind(null, slug, programId, moduleId, v.id, "up")}>
                        <button type="submit" disabled={i === 0} aria-label={`Mover ${v.title} para cima`} className="flex size-10 items-center justify-center rounded-[9px] border border-line-strong bg-surface text-ink-muted hover:bg-sunken disabled:opacity-30">
                          <Icon name="arrowUp" size={18} />
                        </button>
                      </form>
                      <form action={moveVideoAction.bind(null, slug, programId, moduleId, v.id, "down")}>
                        <button type="submit" disabled={i === ready.length - 1} aria-label={`Mover ${v.title} para baixo`} className="flex size-10 items-center justify-center rounded-[9px] border border-line-strong bg-surface text-ink-muted hover:bg-sunken disabled:opacity-30">
                          <Icon name="arrowDown" size={18} />
                        </button>
                      </form>
                    </span>
                  )}
                </div>
                <div className="mt-2 flex flex-col gap-2 pl-12">
                  <h3 className="m-0 font-sans text-sm font-semibold">Materiais de apoio ({(materials[v.id] ?? []).length} de {MAX_MATERIALS_PER_LESSON})</h3>
                  {(materials[v.id] ?? []).length === 0 && <p className="m-0 text-sm text-ink-muted">Nenhum material anexado.</p>}
                  {(materials[v.id] ?? []).map((mt) => (
                    <div key={mt.id} className="flex max-w-xl items-center gap-2 text-sm">
                      <Icon name="file" size={18} className="text-ink-muted" />
                      <span className="min-w-0 flex-1 truncate">{mt.file_name}</span>
                      {editable && (
                        <form action={deleteVideoMaterialAction.bind(null, slug, programId, moduleId, mt.id)}>
                          <button type="submit" className="min-h-9 font-semibold text-danger hover:underline">Apagar</button>
                        </form>
                      )}
                    </div>
                  ))}
                  {editable && (materials[v.id] ?? []).length < MAX_MATERIALS_PER_LESSON && (
                    <ActionForm action={uploadVideoMaterialAction.bind(null, slug, programId, moduleId, v.id)} submitLabel="Anexar material" pendingLabel="Enviando..." resetOnSuccess className="flex max-w-xl flex-col gap-2">
                      <label className="flex flex-col gap-1 text-sm font-semibold">
                        Arquivo (PDF, XLS, XLSX, DOC ou DOCX, até 4 MB)
                        <input name="file" type="file" required accept=".pdf,.xls,.xlsx,.doc,.docx" className="text-sm font-normal file:mr-3 file:h-11 file:cursor-pointer file:rounded-[10px] file:border file:border-line-strong file:bg-surface file:px-4 file:text-sm file:font-semibold" />
                      </label>
                    </ActionForm>
                  )}
                </div>
                {editable && (
                  <details className="group mt-1 pl-12">
                    <summary className={`${btnText} -ml-2.5 cursor-pointer list-none [&::-webkit-details-marker]:hidden`}>Editar</summary>
                    <div className="mt-2 flex max-w-xl flex-col gap-3 rounded-xl bg-canvas p-4">
                      <ActionForm action={updateVideoAction.bind(null, slug, programId, moduleId, v.id)} submitLabel="Salvar" className="flex flex-col gap-3">
                        <Field label="Título" name="title" defaultValue={v.title} required maxLength={160} id={`vt-${v.id}`} />
                        <TextareaField label="Descrição" name="description" rows={2} defaultValue={v.description} maxLength={2000} id={`vd-${v.id}`} />
                        <Field label="Trocar o link do vídeo (opcional)" name="link" id={`vl-${v.id}`} hint={v.provider === "file" ? "Este vídeo foi enviado antes; cole um link para passar a usar o YouTube, Vimeo ou Bunny." : "Deixe vazio para manter o link atual."} />
                      </ActionForm>
                      <form action={deleteVideoAction.bind(null, slug, programId, moduleId, v.id)}>
                        <button type="submit" className="min-h-11 text-sm font-semibold text-danger hover:underline">Excluir esta aula (e os materiais anexados)</button>
                      </form>
                    </div>
                  </details>
                )}
              </li>
            ))}
          </ol>
        )}
      </section>

      {ready.length > 0 && (
        <section aria-labelledby="alunos" className={`${panelCls} flex flex-col gap-3 p-5`}>
          <h2 id="alunos" className="m-0 font-sans text-lg font-semibold">Quem assistiu</h2>
          <p className="m-0 text-sm text-ink-muted">Alunos com acesso liberado. Conta como assistido ao chegar a 90% do vídeo ou ao fim.</p>
          {report.students.length === 0 ? (
            <p className="m-0 text-[15px] text-ink-muted">Nenhum aluno com acesso liberado nas turmas deste curso.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[520px] border-collapse text-sm">
                <thead>
                  <tr className="text-left text-[13px] text-ink-subtle">
                    <th className="py-2 pr-3 font-semibold">Aluno</th>
                    <th className="px-3 py-2 font-semibold">{labels.cohort.singular}</th>
                    <th className="px-3 py-2 font-semibold">Assistidos</th>
                    {ready.map((v, i) => (
                      <th key={v.id} className="px-2 py-2 text-center font-semibold" title={v.title}>{i + 1}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {report.students.map((st) => (
                    <tr key={st.user_id} className="border-t border-line">
                      <td className="py-2.5 pr-3 font-semibold">{st.name}</td>
                      <td className="px-3 py-2.5 text-ink-muted">{st.cohort}</td>
                      <td className="px-3 py-2.5">{st.watched} de {ready.length}</td>
                      {ready.map((v) => {
                        const state = st.perVideo[v.id];
                        return (
                          <td key={v.id} className="px-2 py-2.5 text-center">
                            {state === "done" ? (
                              <Icon name="checkCircle" size={20} className="inline text-success" aria-label="Assistiu" />
                            ) : state === "partial" ? (
                              <span className="text-xs font-semibold text-warning" title="Começou a assistir">…</span>
                            ) : (
                              <span className="text-ink-subtle" aria-label="Não assistiu">-</span>
                            )}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {editable && enabled.has("aulas_gravadas") && (
        <section id="nova-gravada" aria-labelledby="enviar" className={`${panelCls} flex scroll-mt-4 flex-col gap-3 p-5`}>
          <h2 id="enviar" className="m-0 font-sans text-lg font-semibold">Criar aula gravada</h2>
          <p className="m-0 text-sm text-ink-muted">
            O vídeo não é enviado para este sistema. Hospede no YouTube (não listado), Vimeo ou Bunny Stream e cole aqui o link ou o código iframe. Você pode anexar já um material de apoio (PDF, planilha ou documento) e, depois, até {MAX_MATERIALS_PER_LESSON} por aula, direto na lista de aulas gravadas.
          </p>
          <div className="max-w-xl">
            <ActionForm action={addVideoLinkAction.bind(null, slug, programId, moduleId)} submitLabel="Criar aula gravada" pendingLabel="Criando..." resetOnSuccess className="flex flex-col gap-3">
              <Field label="Título da aula" name="title" id="video-title" required maxLength={160} />
              <TextareaField label="Descrição (opcional)" name="description" rows={2} maxLength={2000} id="video-desc" />
              <TextareaField label="Link do vídeo ou código iframe" name="link" rows={3} required id="video-link" hint="Ex.: https://youtu.be/... · https://vimeo.com/... · código <iframe> do Bunny" />
              <label className="flex flex-col gap-1 text-sm font-semibold">
                Material de apoio (opcional · PDF, XLS, XLSX, DOC ou DOCX, até 4 MB)
                <input name="file" type="file" accept=".pdf,.xls,.xlsx,.doc,.docx" className="text-sm font-normal file:mr-3 file:h-11 file:cursor-pointer file:rounded-[10px] file:border file:border-line-strong file:bg-surface file:px-4 file:text-sm file:font-semibold" />
              </label>
            </ActionForm>
          </div>
        </section>
      )}

      <section id="provas" aria-labelledby="provas-t" className={`${panelCls} flex scroll-mt-4 flex-col gap-3 p-5`}>
        <h2 id="provas-t" className="m-0 font-sans text-lg font-semibold">Provas e avaliações</h2>
        <p className="m-0 text-sm text-ink-muted">Escolha em qual aula a prova aparece para o aluno: no fim de uma aula específica ou no fim do módulo.</p>
        {assessments.length === 0 ? (
          <p className="m-0 text-[15px] text-ink-muted">Nenhuma prova neste {labels.module.singular.toLowerCase()} ainda.</p>
        ) : (
          <ul className="m-0 flex list-none flex-col p-0">
            {assessments.map((a, i) => {
              const where = a.after_video_id
                ? `ao final da aula gravada "${ready.find((v) => v.id === a.after_video_id)?.title ?? "(removida)"}"`
                : a.after_lesson_id
                  ? `ao final da aula ao vivo "${live.find((l) => l.id === a.after_lesson_id)?.title ?? "(removida)"}"`
                  : `ao final do ${labels.module.singular.toLowerCase()}`;
              return (
                <li key={a.id} className={`flex flex-wrap items-center gap-x-4 gap-y-1 py-3 ${i ? "border-t border-line" : ""}`}>
                  <span className="flex min-w-[220px] flex-1 flex-col">
                    <span className="text-[15px] font-semibold">{a.title}</span>
                    <span className="text-[13px] text-ink-subtle">{a.cohort_name} · {where} · peso {formatNumber(a.weight, 2)} · nota máx. {formatNumber(a.max_score, 2)}</span>
                  </span>
                  <a href={`/t/${slug}/admin/avaliacoes/${a.id}`} className={btnText}>Lançar notas</a>
                </li>
              );
            })}
          </ul>
        )}
        {editable && (
          <details className="group border-t border-line pt-3">
            <summary className="inline-flex h-11 cursor-pointer list-none items-center gap-1.5 rounded-[10px] border-[1.5px] border-dashed border-line-strong px-4 text-[15px] font-semibold text-brand-ink hover:bg-brand-soft [&::-webkit-details-marker]:hidden">
              <Icon name="plus" size={20} />
              Criar prova
            </summary>
            <div className="mt-3 max-w-xl">
              {cohorts.length === 0 ? (
                <p className="m-0 text-[15px] text-ink-muted">Crie uma {labels.cohort.singular.toLowerCase()} no curso antes.</p>
              ) : (
                <ActionForm action={createModuleAssessmentAction.bind(null, slug, programId, moduleId)} submitLabel="Criar prova" pendingLabel="Criando..." resetOnSuccess submitClassName={cx(btnPrimary, "self-start")} className="grid gap-4 sm:grid-cols-2">
                  <label className={`${labelCls} sm:col-span-2`}>
                    {labels.cohort.singular}
                    <select name="cohortId" required className={inputCls}>
                      {cohorts.map((co) => <option key={co.id} value={co.id}>{co.name}</option>)}
                    </select>
                  </label>
                  <label className={`${labelCls} sm:col-span-2`}>
                    Aparece ao final de
                    <select name="after" required defaultValue="end" className={inputCls}>
                      <option value="end">Fim do {labels.module.singular.toLowerCase()} (depois de todas as aulas)</option>
                      {ready.length > 0 && (
                        <optgroup label="Aulas gravadas">
                          {ready.map((v) => <option key={v.id} value={`video:${v.id}`}>{v.title}</option>)}
                        </optgroup>
                      )}
                      {live.length > 0 && (
                        <optgroup label="Aulas ao vivo">
                          {live.map((l) => <option key={l.id} value={`lesson:${l.id}`}>{l.title} ({l.cohort_name})</option>)}
                        </optgroup>
                      )}
                    </select>
                  </label>
                  <div className="sm:col-span-2"><Field label="Título da prova" name="title" id="as-title" required maxLength={140} placeholder="Ex.: Prova do módulo" /></div>
                  <Field label="Peso" name="weight" id="as-weight" type="number" step="0.01" min="0.01" defaultValue={1} required hint="Quanto vale na média." />
                  <Field label="Nota máxima" name="maxScore" id="as-max" type="number" step="0.01" min="0.01" defaultValue={10} required />
                  <Field label="Data (opcional)" name="dueOn" id="as-due" type="date" />
                </ActionForm>
              )}
            </div>
          </details>
        )}
      </section>
    </div>
  );
}
