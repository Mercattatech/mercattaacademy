-- Cursos: tipo (pós-graduação, curso livre...), acesso (gratuito ou pago) e capa.
alter table programs
  add column kind text not null default 'pos_graduacao'
    check (kind in ('pos_graduacao', 'mba', 'curso_livre', 'extensao', 'workshop', 'outro')),
  add column access text not null default 'paid' check (access in ('free', 'paid')),
  add column cover_key text,
  add column cover_version bigint;

-- O menu "Pós-graduação" passa a se chamar "Curso" (quem personalizou o rótulo é preservado).
update tenant_labels set singular = 'Curso', plural = 'Cursos'
 where label_key = 'program' and singular = 'Pós-graduação' and plural = 'Pós-graduações';
