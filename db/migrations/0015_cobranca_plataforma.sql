-- 0015 · Cobrança da plataforma pelo Asaas da Mercatta Academy
--
-- Separada da cobrança dos alunos (payment_settings, uma conta Asaas por instituição):
-- platform_asaas guarda a conta da Mercatta, usada só para cobrar as instituições clientes.
-- Só o master enxerga esta tabela.

create table platform_asaas (
  id            boolean primary key default true check (id),   -- uma linha só
  api_key_enc   text not null,
  environment   text not null default 'sandbox' check (environment in ('sandbox', 'production')),
  webhook_token text not null,
  updated_at    timestamptz not null default now()
);
alter table platform_asaas enable row level security;
alter table platform_asaas force row level security;
create policy platform_asaas_master on platform_asaas for all using (app.is_master()) with check (app.is_master());
grant select, insert, update, delete on platform_asaas to pos_app;

-- Link de pagamento da cobrança no Asaas da Mercatta e identificação de cobrança da instituição.
alter table platform_invoices add column invoice_url text;
create unique index platform_invoices_external_idx on platform_invoices (external_id) where external_id is not null;

-- O Asaas exige CPF ou CNPJ e e-mail do cliente para emitir a cobrança.
-- Ficam em tenants, mas fora de app.resolve_tenant (público).
alter table tenants add column billing_document text;
alter table tenants add column billing_email text;
