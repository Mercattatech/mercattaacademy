import type { PoolClient } from "pg";
import { progressOfUser, type Progress } from "./videos";
import type { VideoMaterial } from "./video-resources";

/** Curso em que o aluno tem matrícula ativa, com o andamento das aulas gravadas. */
export type StudentCourse = {
  id: string; name: string; kind: string; access: string; cover_version: number | null; cohort_name: string;
  stage: "documents" | "payment" | "released"; modules: number; videos: number; watched: number;
};

export async function coursesForStudent(c: PoolClient, userId: string): Promise<StudentCourse[]> {
  const progress = await progressOfUser(c, userId);
  const rows = (await c.query<Omit<StudentCourse, "videos" | "watched"> & { video_ids: string[] | null }>(
    `select p.id, p.name, p.kind, p.access, p.cover_version, co.name as cohort_name, e.stage,
            (select count(*)::int from program_modules m where m.tenant_id = p.tenant_id and m.program_id = p.id) as modules,
            (select array_agg(v.id) from module_videos v join program_modules m on m.tenant_id = v.tenant_id and m.id = v.module_id
              where m.program_id = p.id and v.status = 'ready') as video_ids
       from enrollments e
       join cohorts co on co.tenant_id = e.tenant_id and co.id = e.cohort_id
       join programs p on p.tenant_id = co.tenant_id and p.id = co.program_id
      where e.user_id = $1 and e.status = 'active'
      order by (e.stage = 'released') desc, p.name`,
    [userId],
  )).rows;
  // Uma linha por curso: se o aluno está em duas turmas, vale a que já está liberada (a consulta ordena assim).
  const unique = rows.filter((r, i) => rows.findIndex((x) => x.id === r.id) === i);
  return unique.map(({ video_ids, ...r }) => {
    const ids = r.stage === "released" ? (video_ids ?? []) : [];
    return { ...r, videos: ids.length, watched: ids.filter((id) => progress.get(id)?.completed).length };
  });
}

export type CourseModule = { id: string; name: string; position: number; videos: number; watched: number; lives: number };
export type CourseView = { course: { id: string; name: string; kind: string; cover_version: number | null }; stage: StudentCourse["stage"]; modules: CourseModule[] };

/** Módulos de um curso em que o aluno está matriculado; null se não for aluno dele. */
export async function courseForStudent(c: PoolClient, programId: string, userId: string): Promise<CourseView | null> {
  const enr = (await c.query<{ stage: StudentCourse["stage"] }>(
    `select e.stage from enrollments e join cohorts co on co.tenant_id = e.tenant_id and co.id = e.cohort_id
      where co.program_id = $1 and e.user_id = $2 and e.status = 'active' order by (e.stage = 'released') desc limit 1`,
    [programId, userId],
  )).rows[0];
  if (!enr) return null;
  const course = (await c.query<CourseView["course"]>("select id, name, kind, cover_version from programs where id = $1", [programId])).rows[0];
  if (!course) return null;
  if (enr.stage !== "released") return { course, stage: enr.stage, modules: [] };

  const progress = await progressOfUser(c, userId);
  const mods = (await c.query<{ id: string; name: string; position: number; video_ids: string[] | null; lives: number }>(
    `select m.id, m.name, m.position,
            (select array_agg(v.id) from module_videos v where v.tenant_id = m.tenant_id and v.module_id = m.id and v.status = 'ready') as video_ids,
            (select count(*)::int from lessons l join cohort_modules cm on cm.tenant_id = l.tenant_id and cm.id = l.cohort_module_id
              join enrollments e on e.tenant_id = l.tenant_id and e.cohort_id = l.cohort_id
              where cm.program_module_id = m.id and e.user_id = $2 and e.stage = 'released' and e.status = 'active' and l.status <> 'canceled') as lives
       from program_modules m where m.program_id = $1 order by m.position`,
    [programId, userId],
  )).rows;
  return {
    course, stage: enr.stage,
    modules: mods.map((m) => ({
      id: m.id, name: m.name, position: m.position, lives: m.lives,
      videos: m.video_ids?.length ?? 0, watched: (m.video_ids ?? []).filter((id) => progress.get(id)?.completed).length,
    })),
  };
}

export type ModuleLive = { id: string; title: string; starts_at: Date; duration_minutes: number; status: string; recording_id: string | null };
export type ModuleVideo = { id: string; title: string; description: string; provider: string; progress: Progress | null; materials: VideoMaterial[] };
export type ModuleView = { module: { id: string; name: string; syllabus: string | null }; videos: ModuleVideo[]; lives: ModuleLive[] };

/** Aulas gravadas (com materiais) e ao vivo de um módulo; null se o aluno não tem acesso liberado ao curso. */
export async function moduleForStudent(c: PoolClient, programId: string, moduleId: string, userId: string): Promise<ModuleView | null> {
  const ok = (await c.query(
    `select 1 from enrollments e join cohorts co on co.tenant_id = e.tenant_id and co.id = e.cohort_id
      where co.program_id = $1 and e.user_id = $2 and e.status = 'active' and e.stage = 'released' limit 1`,
    [programId, userId],
  )).rowCount;
  if (!ok) return null;
  const mod = (await c.query<ModuleView["module"]>("select id, name, syllabus from program_modules where id = $1 and program_id = $2", [moduleId, programId])).rows[0];
  if (!mod) return null;
  const progress = await progressOfUser(c, userId);
  const vids = (await c.query<Omit<ModuleVideo, "progress" | "materials">>(
    "select id, title, description, provider from module_videos where module_id = $1 and status = 'ready' order by position", [moduleId],
  )).rows;
  const mats = vids.length
    ? (await c.query<VideoMaterial & { video_id: string }>(
        "select id, video_id, file_name, content_type, size_bytes from video_materials where video_id = any($1::uuid[]) order by created_at", [vids.map((v) => v.id)],
      )).rows
    : [];
  const lives = (await c.query<ModuleLive>(
    `select distinct l.id, l.title, l.starts_at, l.duration_minutes, l.status, l.recording_id
       from lessons l join cohort_modules cm on cm.tenant_id = l.tenant_id and cm.id = l.cohort_module_id
       join enrollments e on e.tenant_id = l.tenant_id and e.cohort_id = l.cohort_id
      where cm.program_module_id = $1 and e.user_id = $2 and e.stage = 'released' and e.status = 'active' and l.status <> 'canceled'
      order by l.starts_at`,
    [moduleId, userId],
  )).rows;
  return {
    module: mod, lives,
    videos: vids.map((v) => ({ ...v, progress: progress.get(v.id) ?? null, materials: mats.filter((m) => m.video_id === v.id) })),
  };
}
