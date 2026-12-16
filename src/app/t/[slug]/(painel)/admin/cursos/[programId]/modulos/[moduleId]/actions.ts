"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { ActionState } from "@/components/action-form";
import { withContext } from "@/lib/db";
import { COURSE_EDITORS, staffForAction } from "@/lib/guards";
import { audit } from "@/lib/services/audit";
import { createAssessment } from "@/lib/services/grades";
import { scheduleLesson } from "@/lib/services/lessons";
import { countMaterialsLocked, MATERIALS_FULL } from "@/lib/services/video-resources";
import type { VideoRow } from "@/lib/services/videos";
import { deleteFile, MAX_FILE_BYTES, MAX_MATERIALS_PER_LESSON, putFile, sniffDocument } from "@/lib/storage";
import { getEnabledFeatures } from "@/lib/tenant";
import { parseVideoLink } from "@/lib/video-embed";

const page = (slug: string, programId: string, moduleId: string) => `/t/${slug}/admin/cursos/${programId}/modulos/${moduleId}`;
const MSG_OFF = "O recurso de aulas gravadas não está ligado para esta instituição. Peça à plataforma para ativar.";

async function guard(slug: string) {
  const s = await staffForAction(slug, COURSE_EDITORS);
  if ("error" in s) return s;
  if (!(await getEnabledFeatures(s.tenant.id)).has("aulas_gravadas")) return { error: MSG_OFF };
  return s;
}
const ctxOf = (s: { tenant: { id: string }; userId: string }) => ({ tenantId: s.tenant.id, userId: s.userId });

// ----------------------------------------------------------------- aula gravada (vídeo por link externo)
const videoSchema = z.object({
  title: z.string().trim().min(2, "Dê um título à aula (mínimo 2 letras).").max(160),
  description: z.string().trim().max(2000).default(""),
  link: z.string().trim().min(1, "Cole o link do vídeo ou o código iframe."),
});

/** Cria a aula gravada. O vídeo fica no YouTube, Vimeo ou Bunny: aqui só guardamos o endereço. */
export async function addVideoLinkAction(slug: string, programId: string, moduleId: string, _: ActionState, form: FormData): Promise<ActionState> {
  const s = await guard(slug);
  if ("error" in s) return s;
  const parsed = videoSchema.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const link = parseVideoLink(parsed.data.link);
  if ("error" in link) return { error: link.error };
  // Material de apoio opcional, anexado já na criação da aula.
  const file = form.get("file");
  let material: { name: string; bytes: Buffer; kind: { ext: string; contentType: string } } | null = null;
  if (file instanceof File && file.size > 0) {
    if (file.size > MAX_FILE_BYTES) return { error: `O arquivo deve ter até ${MAX_FILE_BYTES / 1024 / 1024} MB.` };
    const bytes = Buffer.from(await file.arrayBuffer());
    const kind = sniffDocument(bytes, file.name);
    if (!kind) return { error: "Envie PDF, planilha (XLS, XLSX) ou documento de texto (DOC, DOCX)." };
    material = { name: file.name, bytes, kind };
  }
  const id = await withContext(ctxOf(s), async (c) => {
    if (!(await c.query("select 1 from program_modules where id = $1 and program_id = $2", [moduleId, programId])).rowCount) return null;
    const row = (
      await c.query<{ id: string }>(
        `insert into module_videos (tenant_id, module_id, position, title, description, provider, embed_url, status, uploaded_by)
         values ($1, $2, (select coalesce(max(position), 0) + 1 from module_videos where module_id = $2), $3, $4, $5, $6, 'ready', $7) returning id`,
        [s.tenant.id, moduleId, parsed.data.title, parsed.data.description, link.provider, link.embedUrl, s.userId],
      )
    ).rows[0];
    if (material) {
      const key = `${s.tenant.id}/video-materiais/${row.id}/${randomUUID()}.${material.kind.ext}`;
      await putFile(key, material.bytes, material.kind.contentType);
      await c.query(
        "insert into video_materials (tenant_id, video_id, file_name, storage_key, content_type, size_bytes, uploaded_by) values ($1, $2, $3, $4, $5, $6, $7)",
        [s.tenant.id, row.id, material.name.slice(0, 200), key, material.kind.contentType, material.bytes.length, s.userId],
      );
    }
    await audit(c, { tenantId: s.tenant.id, actorUserId: s.userId, action: "video_added", entity: "module_video", entityId: row.id, data: { title: parsed.data.title, provider: link.provider } });
    return row.id;
  });
  if (!id) return { error: "Módulo não encontrado." };
  revalidatePath(page(slug, programId, moduleId));
  return { ok: "Aula gravada criada e liberada para os alunos." };
}

const editSchema = z.object({
  title: z.string().trim().min(2, "Dê um título à aula.").max(160),
  description: z.string().trim().max(2000).default(""),
  link: z.string().trim().default(""),
});

export async function updateVideoAction(slug: string, programId: string, moduleId: string, videoId: string, _: ActionState, form: FormData): Promise<ActionState> {
  const s = await guard(slug);
  if ("error" in s) return s;
  const parsed = editSchema.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const link = parsed.data.link ? parseVideoLink(parsed.data.link) : null;
  if (link && "error" in link) return { error: link.error };
  await withContext(ctxOf(s), async (c) => {
    await c.query("update module_videos set title = $2, description = $3 where id = $1", [videoId, parsed.data.title, parsed.data.description]);
    // Trocar o link também vale para vídeos antigos (arquivo): a partir daí passam a usar o link.
    if (link) await c.query("update module_videos set provider = $2, embed_url = $3 where id = $1", [videoId, link.provider, link.embedUrl]);
  });
  revalidatePath(page(slug, programId, moduleId));
  return { ok: "Aula salva." };
}

export async function deleteVideoAction(slug: string, programId: string, moduleId: string, videoId: string): Promise<void> {
  const s = await guard(slug);
  if ("error" in s) return;
  const keys = await withContext(ctxOf(s), async (c) => {
    const files = (await c.query<{ storage_key: string }>("select storage_key from video_materials where video_id = $1", [videoId])).rows.map((r) => r.storage_key);
    const v = (await c.query<VideoRow>("delete from module_videos where id = $1 and module_id = $2 returning *", [videoId, moduleId])).rows[0];
    if (!v) return [];
    await c.query("update module_videos set position = position - 1 where module_id = $1 and position > $2", [moduleId, v.position]);
    await audit(c, { tenantId: s.tenant.id, actorUserId: s.userId, action: "video_deleted", entity: "module_video", entityId: videoId, data: { title: v.title } });
    return v.storage_key ? [...files, v.storage_key] : files;
  });
  await Promise.all(keys.map((k) => deleteFile(k).catch(() => {})));
  revalidatePath(page(slug, programId, moduleId));
}

export async function moveVideoAction(slug: string, programId: string, moduleId: string, videoId: string, dir: "up" | "down"): Promise<void> {
  const s = await guard(slug);
  if ("error" in s) return;
  await withContext(ctxOf(s), async (c) => {
    const list = (await c.query<{ id: string; position: number }>("select id, position from module_videos where module_id = $1 order by position", [moduleId])).rows;
    const i = list.findIndex((x) => x.id === videoId);
    const j = dir === "up" ? i - 1 : i + 1;
    if (i < 0 || j < 0 || j >= list.length) return;
    // Troca em duas etapas para não esbarrar em posições repetidas.
    await c.query("update module_videos set position = position + 1000 where id = any($1)", [[list[i].id, list[j].id]]);
    await c.query("update module_videos set position = $2 where id = $1", [list[i].id, list[j].position]);
    await c.query("update module_videos set position = $2 where id = $1", [list[j].id, list[i].position]);
  });
  revalidatePath(page(slug, programId, moduleId));
}

// ----------------------------------------------------------------- materiais de apoio da aula gravada
/** Anexa PDF, planilha (XLS/XLSX) ou texto (DOC/DOCX) à aula. Até 10 por aula. */
export async function uploadVideoMaterialAction(slug: string, programId: string, moduleId: string, videoId: string, _: ActionState, form: FormData): Promise<ActionState> {
  const s = await guard(slug);
  if ("error" in s) return s;
  const file = form.get("file");
  if (!(file instanceof File) || file.size === 0) return { error: "Escolha o arquivo." };
  if (file.size > MAX_FILE_BYTES) return { error: `O arquivo deve ter até ${MAX_FILE_BYTES / 1024 / 1024} MB.` };
  const bytes = Buffer.from(await file.arrayBuffer());
  const kind = sniffDocument(bytes, file.name);
  if (!kind) return { error: "Envie PDF, planilha (XLS, XLSX) ou documento de texto (DOC, DOCX)." };
  const key = `${s.tenant.id}/video-materiais/${videoId}/${randomUUID()}.${kind.ext}`;
  const out = await withContext(ctxOf(s), async (c) => {
    const n = await countMaterialsLocked(c, videoId);
    if (n === null) return { error: "Aula não encontrada." };
    if (n >= MAX_MATERIALS_PER_LESSON) return { error: MATERIALS_FULL };
    await putFile(key, bytes, kind.contentType);
    await c.query(
      "insert into video_materials (tenant_id, video_id, file_name, storage_key, content_type, size_bytes, uploaded_by) values ($1, $2, $3, $4, $5, $6, $7)",
      [s.tenant.id, videoId, file.name.slice(0, 200), key, kind.contentType, bytes.length, s.userId],
    );
    return { ok: "Material anexado." };
  });
  if ("error" in out) return out;
  revalidatePath(page(slug, programId, moduleId));
  return out;
}

export async function deleteVideoMaterialAction(slug: string, programId: string, moduleId: string, materialId: string): Promise<void> {
  const s = await guard(slug);
  if ("error" in s) return;
  const key = await withContext(ctxOf(s), async (c) => (await c.query<{ storage_key: string }>("delete from video_materials where id = $1 returning storage_key", [materialId])).rows[0]?.storage_key);
  if (key) await deleteFile(key).catch(() => {});
  revalidatePath(page(slug, programId, moduleId));
}

// ----------------------------------------------------------------- prova vinculada à aula
const assessmentSchema = z.object({
  cohortId: z.string().regex(/^[0-9a-f-]{36}$/i, "Escolha a turma."),
  title: z.string().trim().min(2, "Informe o título da prova.").max(140),
  weight: z.coerce.number().min(0.01, "O peso precisa ser maior que zero.").max(1000),
  maxScore: z.coerce.number().min(0.01, "A nota máxima precisa ser maior que zero.").max(1000),
  dueOn: z.preprocess((v) => (v === "" || v == null ? null : v), z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Data inválida.").nullable()),
  after: z.string().regex(/^(end|video:[0-9a-f-]{36}|lesson:[0-9a-f-]{36})$/i, "Escolha onde a prova aparece."),
});

/** Cria a prova deste módulo e define depois de qual aula ela aparece (ou no fim do módulo). */
export async function createModuleAssessmentAction(slug: string, programId: string, moduleId: string, _: ActionState, form: FormData): Promise<ActionState> {
  const s = await staffForAction(slug, COURSE_EDITORS);
  if ("error" in s) return s;
  const parsed = assessmentSchema.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const { cohortId, after, ...data } = parsed.data;
  const [kind, id] = after.split(":");
  const out = await withContext(ctxOf(s), async (c) => {
    const cm = (
      await c.query<{ id: string }>(
        `select cm.id from cohort_modules cm join cohorts co on co.tenant_id = cm.tenant_id and co.id = cm.cohort_id
          where cm.program_module_id = $1 and cm.cohort_id = $2 and co.program_id = $3`,
        [moduleId, cohortId, programId],
      )
    ).rows[0];
    if (!cm) return { ok: false as const, error: "Este módulo não está nessa turma." };
    return createAssessment(c, { ...data, tenantId: s.tenant.id, cohortModuleId: cm.id, actorId: s.userId, afterVideoId: kind === "video" ? id : null, afterLessonId: kind === "lesson" ? id : null });
  });
  if (!out.ok) return { error: out.error };
  revalidatePath(page(slug, programId, moduleId));
  revalidatePath(`/t/${slug}/admin/avaliacoes`);
  return { ok: "Prova criada. Os alunos a veem ao final da aula escolhida." };
}

// ----------------------------------------------------------------- aula ao vivo do módulo
const liveSchema = z.object({
  cohortId: z.string().regex(/^[0-9a-f-]{36}$/i, "Escolha a turma da aula."),
  title: z.string().trim().min(2, "Informe o título da aula.").max(140),
  startsLocal: z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/, "Informe a data e a hora."),
  durationMinutes: z.coerce.number().int().min(15, "Mínimo de 15 minutos.").max(480, "Máximo de 8 horas."),
  teacherId: z.preprocess((v) => (v === "" || v == null ? null : v), z.string().nullable()),
});

/** Agenda uma aula ao vivo deste módulo para uma das turmas do curso. */
export async function scheduleModuleLessonAction(slug: string, programId: string, moduleId: string, _: ActionState, form: FormData): Promise<ActionState> {
  const s = await staffForAction(slug, COURSE_EDITORS);
  if ("error" in s) return s;
  const parsed = liveSchema.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const { cohortId, ...lesson } = parsed.data;
  const out = await withContext({ tenantId: s.tenant.id, userId: s.userId }, async (c) => {
    const cm = (
      await c.query<{ id: string }>(
        `select cm.id from cohort_modules cm join cohorts co on co.tenant_id = cm.tenant_id and co.id = cm.cohort_id
          where cm.program_module_id = $1 and cm.cohort_id = $2 and co.program_id = $3 and co.status <> 'closed'`,
        [moduleId, cohortId, programId],
      )
    ).rows[0];
    if (!cm) return { ok: false as const, error: "Este módulo não está nessa turma." };
    return scheduleLesson(c, { ...lesson, tenantId: s.tenant.id, cohortModuleId: cm.id, actorId: s.userId });
  });
  if (!out.ok) return { error: out.error };
  revalidatePath(page(slug, programId, moduleId));
  revalidatePath(`/t/${slug}/admin/aulas`);
  return { ok: "Aula ao vivo agendada." };
}
