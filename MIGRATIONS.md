# Migrations do banco (produção)

Guia para quem vai aplicar as migrations no banco de produção.

## Como funciona

- As migrations ficam em `db/migrations/*.sql` e rodam em ordem alfabética (`0001_...`, `0002_...`).
- Cada arquivo roda uma única vez. O controle fica na tabela `schema_migrations` (colunas `name` e `applied_at`). Rodar de novo é seguro: só as pendentes são aplicadas.
- Cada migration roda dentro de uma transação. Se uma falhar, ela é desfeita e o processo para com `Falha em <arquivo>: <erro>`. As anteriores continuam aplicadas.
- O código está em `db/migrate-lib.ts` e é chamado por `npm run db:migrate` (`scripts/migrate.ts`).
- Precisa do papel `pos_owner` (dono das tabelas), pela variável `DATABASE_OWNER_URL`. O papel `pos_app` não serve para migrar.

## Opção A: redeploy no Coolify (recomendada)

O serviço `migrator` do `docker-compose.yaml` roda `npm run bootstrap` a cada deploy. Esse comando executa, em ordem: `db:ensure`, `storage:init` e `db:migrate`. O `app` só sobe depois que o `migrator` termina com sucesso.

1. Confirmar que o `main` do repositório está no commit mais recente.
2. No Coolify, abrir o projeto e fazer **Redeploy** (ou **Deploy**, se ele não puxar o commit novo).
3. Abrir os logs do serviço `migrator`. Cada migration nova aparece como `aplicada 00NN_nome.sql` e, no fim, `Migrations em dia.`
4. Se o `migrator` falhar, o `app` não sobe. Ler o erro no log, corrigir e fazer um novo deploy.

## Opção B: rodar manualmente

1. Abrir um terminal dentro do container `migrator` (ou `app`), ou numa máquina com o repositório que alcance o banco.
2. Garantir que `DATABASE_OWNER_URL` aponta para o banco de produção com o usuário `pos_owner`, no formato `postgres://pos_owner:SENHA@HOST:5432/pos_saas`.
3. Rodar:

   ```
   npm run db:migrate
   ```

4. Para ver o que já foi aplicado, consultar o banco:

   ```sql
   select name, applied_at from schema_migrations order by name;
   ```

## Migrations recentes (devem estar pendentes se a produção ainda não foi atualizada)

| Arquivo | O que faz |
| --- | --- |
| `0014_smtp_e_planos.sql` | SMTP por instituição e planos |
| `0015_cobranca_plataforma.sql` | Cobrança da plataforma (Asaas) |
| `0016_cursos_tipo_acesso_capa.sql` | Tipo, acesso e capa do curso |
| `0017_recursos_da_aula.sql` | Recursos da aula (links de vídeo, materiais, comentários, provas, certificados) |
| `0018_foto_professor.sql` | Foto do professor (`teacher_profiles.photo_key`, `photo_version`; `invites.photo_key`) |

Para saber quais faltam de fato, compare a lista de arquivos em `db/migrations` com o resultado da consulta do passo 4.

## Como conferir depois

- `select name from schema_migrations order by name;` deve listar até a última migration do repositório.
- A coluna `photo_key` deve existir em `teacher_profiles`:

  ```sql
  select column_name from information_schema.columns
   where table_name = 'teacher_profiles' and column_name = 'photo_key';
  ```

- Na tela: o admin consegue enviar a foto de um professor, e um curso só publica depois de ter capa.

## Cuidados

- **Backup antes.** Confirmar um backup recente do Postgres (o compose tem um serviço de backup).
- **Segredos.** `POS_OWNER_PASSWORD`, `POS_APP_PASSWORD` e as demais senhas ficam nas variáveis do Coolify. Não colocar no repositório nem enviar por chat.
- **Nunca editar uma migration já aplicada.** Qualquer mudança de banco entra como arquivo novo, com o próximo número (`0019_...`).
- **Tabelas têm RLS forçado.** A migration roda com `app.is_master = on` (já feito pelo `migrate-lib`). Ao rodar SQL à mão como `pos_owner`, é preciso `select set_config('app.is_master', 'on', true);` dentro de uma transação, senão as consultas não veem as linhas.
- **Em caso de erro.** Copiar a mensagem `Falha em <arquivo>: ...` do log. A migration que falhou não ficou registrada e será tentada de novo no próximo deploy.
