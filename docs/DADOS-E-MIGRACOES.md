# Dados, migrações e capacidades

Auditoria em leitura na base local de teste usada pelo runtime em 14/12/2026. Não é uma declaração do schema de produção.

## Banco ativo

Foram observadas 109 tabelas base em oito schemas:

| Schema | Tabelas | Exemplos / evidência |
| --- | ---: | --- |
| `audit` | 1 | `events` |
| `cmms` | 10 | `assets`, `components`, `materials`, `plants`, `sectors`, parâmetros e leituras |
| `governance` | 6 | documentos, revisões, imports, quarentena e snapshots |
| `iam` | 14 | usuários, sessões, papéis, capacidades, áreas e escopos técnicos |
| `maintenance` | 38 | checklist, planos, OS, execuções, custos, materiais, paradas e histórico |
| `migration` | 7 | runs, snapshots, reconciliação e resultados |
| `platform` | 20 | tenants, planos, configuração, sessões, suporte, auditoria e `schema_migrations` |
| `workflow` | 13 | demandas, notificações, assinaturas, validações, calendários e SLA |

Consulta de exemplo confirmada: `maintenance.work_orders` possui `maintenance_plan_version_id NOT NULL`, `origin_type` obrigatório, `scheduled_for` anulável e a constraint de estados documentada em [Arquitetura e operação](ARQUITETURA-E-OPERACAO.md).

## Divergência de migrations

- Base: 78 registros aplicados em `platform.schema_migrations`; primeiro `0001_platform.sql`, último `0076_platform_reset_row_visibility.sql`.
- Checkout: 77 arquivos SQL, 75 prefixos numéricos únicos; versões 0058 e 0059 têm nomes duplicados.
- Aplicadas na base, sem arquivo local correspondente: `0070_pcm_board_permission.sql`, `0071_scope_pcm_board_permission.sql`, `0072_platform_restore_ti_matrix.sql`.
- Presentes no checkout, mas não aplicadas nesta base: `0070_platform_support_responses.sql`, `0071_os_independente_de_plano.sql`.
- `0073`–`0076` existem localmente e constam como aplicadas.
- A API reporta `schema_version=postgres-0072`, incompatível com o último registro aplicado observado (`0076`).

É divergência de histórico entre base e checkout. Nenhuma migration foi executada nesta auditoria. Não se deve concluir que migrations locais 0070/0071 foram aplicadas; tampouco executar a sequência sem reconciliação.

## Capacidades

No código inspecionado: 197 IDs em `CAPABILITY_CATALOG`, 16 em `INTENT_CAPABILITIES`, 214 em `PERMISSION_CATALOG`, sem duplicatas nos dois catálogos verificados. Esses números medem catálogos diferentes. Não significam capacidade concedida universalmente. A matriz vigente de concessões para cada empresa/usuário não foi exportada nem apresentada aqui; não documentar como padrão de todos os tenants.

## Modelo de dados

Os nomes e quantidades das tabelas acima vieram do catálogo PostgreSQL da base ativa. A lista completa de nomes encontra-se na consulta de auditoria local; ela não é copiada para este documento porque os registros podem divergir entre instalações. Para o esquema versionado do código, consultar `database/postgres/migrations` e modelos SQL. Um dicionário sincronizado com migrações aplicadas por ambiente está **NÃO ENCONTRADO**.
