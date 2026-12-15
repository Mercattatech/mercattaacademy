-- Foto do professor: guardada no perfil dele; no convite, fica pendente até a pessoa aceitar.
alter table teacher_profiles add column photo_key text;
alter table teacher_profiles add column photo_version bigint;
alter table invites add column photo_key text;
