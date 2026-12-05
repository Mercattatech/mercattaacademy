-- 0014 · SMTP próprio por instituição e recursos incluídos em cada plano
--
-- tenant_smtp: servidor de e-mail da instituição. Convites e avisos saem pelo domínio dela;
--   sem linha aqui, a instituição usa o envio padrão da plataforma. A senha fica cifrada
--   (AES-256-GCM, PAYMENT_SECRET), como a chave do Asaas.
-- plan_features: recursos opcionais que o plano já liga ao cadastrar a instituição.
-- Planos: nome único entre os ativos, e três planos iniciais (Bronze, Prata, Ouro).
--   O master mantém de 2 a 4 planos ativos.

create table tenant_smtp (
  tenant_id    uuid primary key references tenants (id) on delete cascade,
  host         text not null,
  port         integer not null check (port between 1 and 65535),
  secure       boolean not null default false,   -- true: SSL direto (porta 465); false: STARTTLS (587)
  username     text,
  password_enc text,
  from_email   text not null,
  from_name    text,
  updated_at   timestamptz not null default now()
);

alter table tenant_smtp enable row level security;
alter table tenant_smtp force row level security;
create policy tenant_smtp_tenant on tenant_smtp for all
  using (tenant_id = app.current_tenant() or app.is_master())
  with check (tenant_id = app.current_tenant() or app.is_master());
grant select, insert, update, delete on tenant_smtp to pos_app;

create table plan_features (
  plan_id     uuid not null references plans (id) on delete cascade,
  feature_key text not null references features (key) on delete cascade,
  primary key (plan_id, feature_key)
);

alter table plan_features enable row level security;
alter table plan_features force row level security;
create policy plan_features_read   on plan_features for select using (true);
create policy plan_features_master on plan_features for all    using (app.is_master()) with check (app.is_master());
grant select, insert, update, delete on plan_features to pos_app;

create unique index plans_name_active_idx on plans (lower(name)) where active;

-- Valores fictícios para modelagem, como o plano que já existia. O master ajusta em Planos e recursos.
update plans set name = 'Bronze' where name like 'Padrão%';
insert into plans (name, price_per_course_cents, included_students, extra_student_cents)
select v.name, v.price, v.students, v.extra
from (values ('Prata', 50000, 200, 250), ('Ouro', 80000, 400, 200)) as v (name, price, students, extra)
where not exists (select 1 from plans p where lower(p.name) = lower(v.name) and p.active);

insert into plan_features (plan_id, feature_key)
select p.id, f.key from plans p join features f on f.kind = 'optional'
where (p.name = 'Prata' and f.key in ('aulas_gravadas', 'forum', 'nps')) or p.name = 'Ouro'
on conflict do nothing;
