-- 0017 · Recursos dentro de cada aula gravada
-- 1) Vídeo só por link externo (YouTube não listado, Vimeo, Bunny). Sem arquivo no servidor.
-- 2) Materiais de apoio (até 10 por aula: PDF, XLS/XLSX, DOC/DOCX).
-- 3) Comentários, "Gostei" e "Recomendar".
-- 4) Prova vinculada ao final de uma aula (ou do módulo).
-- 5) Assinatura do certificado por curso.

alter table module_videos
  add column provider  text not null default 'file' check (provider in ('file', 'youtube', 'vimeo', 'bunny')),
  add column embed_url text,
  alter column storage_key drop not null,
  alter column content_type drop not null,
  alter column size_bytes drop not null,
  alter column status set default 'ready';

alter table module_videos
  add constraint module_videos_source check (
    (provider = 'file' and storage_key is not null) or (provider <> 'file' and embed_url is not null)
  );

create table video_materials (
  id           uuid primary key default gen_random_uuid(),
  tenant_id    uuid not null references tenants (id) on delete cascade,
  video_id     uuid not null,
  file_name    text not null,
  storage_key  text not null,
  content_type text not null,
  size_bytes   integer not null check (size_bytes > 0),
  uploaded_by  text references "user" ("id") on delete set null,
  created_at   timestamptz not null default now(),
  foreign key (tenant_id, video_id) references module_videos (tenant_id, id) on delete cascade
);
create index video_materials_video_idx on video_materials (tenant_id, video_id);

create table video_comments (
  id         uuid primary key default gen_random_uuid(),
  tenant_id  uuid not null references tenants (id) on delete cascade,
  video_id   uuid not null,
  user_id    text not null references "user" ("id") on delete cascade,
  body       text not null check (length(body) between 1 and 2000),
  created_at timestamptz not null default now(),
  foreign key (tenant_id, video_id) references module_videos (tenant_id, id) on delete cascade
);
create index video_comments_video_idx on video_comments (tenant_id, video_id, created_at);

create table video_reactions (
  tenant_id  uuid not null references tenants (id) on delete cascade,
  video_id   uuid not null,
  user_id    text not null references "user" ("id") on delete cascade,
  kind       text not null check (kind in ('like', 'recommend')),
  created_at timestamptz not null default now(),
  primary key (video_id, user_id, kind),
  foreign key (tenant_id, video_id) references module_videos (tenant_id, id) on delete cascade
);

-- Prova: aparece ao final desta aula (ao vivo ou gravada). Sem nenhuma das duas, é a prova do fim do módulo.
alter table assessments
  add column after_video_id  uuid,
  add column after_lesson_id uuid,
  add constraint assessments_after_one check (after_video_id is null or after_lesson_id is null),
  add foreign key (tenant_id, after_video_id) references module_videos (tenant_id, id) on delete set null (after_video_id),
  add foreign key (tenant_id, after_lesson_id) references lessons (tenant_id, id) on delete set null (after_lesson_id);

create table program_certificate_settings (
  tenant_id    uuid not null references tenants (id) on delete cascade,
  program_id   uuid not null,
  signer_name  text not null default '',
  signer_title text not null default '',
  footer_text  text not null default '',
  primary key (program_id),
  foreign key (tenant_id, program_id) references programs (tenant_id, id) on delete cascade
);

do $$
declare t text;
begin
  foreach t in array array['video_materials', 'video_comments', 'video_reactions', 'program_certificate_settings'] loop
    execute format('alter table %I enable row level security', t);
    execute format('alter table %I force row level security', t);
    execute format('create policy %I on %I for all using (tenant_id = app.current_tenant() or app.is_master()) with check (tenant_id = app.current_tenant() or app.is_master())', t || '_tenant', t);
    execute format('grant select, insert, update, delete on %I to pos_app', t);
  end loop;
end $$;
