# Levantamento — permissões e API do Técnico v18

Consulta: 19/12/2026 (America/Sao_Paulo). Escopo somente leitura: código do checkout e PostgreSQL de homologação. Nenhuma permissão, usuário, seed, migration ou dado operacional foi alterado. Não foi aberto navegador nem executado teste/build.

Tenant: `vorqix-homologacao`. Banco: `fab_control_node_test_20261027_010804`, PostgreSQL na porta 55432. Plano lido: Plano Completo (`COMPLETO`, ACTIVE). Usuário: MECANICO01 (`employee_number=MEC`, ACTIVE), perfil Técnico de manutenção (`TECNICO`). O acesso individual é herdado do papel; não há grants individuais vigentes. Especialidades do usuário estão vazias (`[]`). Há atribuição técnica ativa e primária à área Mecânica (`MECANICA`), mas sem cargo técnico associado (`technical_role_id` nulo).

## 1. Catálogo completo

O catálogo de permissões versionado no código e a matriz agregada não possuem o mesmo tamanho do catálogo persistido. `capability-catalog.ts` contém 201 definições base; `DETAILED_PERMISSION_CATALOG` adiciona intents/acompanhamentos e totaliza 218; `iam.capabilities` tem 260 registros ativos. A matriz gera 64 combinações possíveis (16 recursos × 4 níveis), exclui 9 capacidades sem operação própria e expõe 55. A tabela gerada abaixo traz para cada capacidade de operação: código, nome TI, categoria TI, feature requerida, módulo correspondente no catálogo ativo da Plataforma e rota associada. Feature inexistente é marcada literalmente como ausente.

### Capacidades detalhadas do catálogo/API

| Código | Nome amigável no TI | Categoria | Feature | Módulo Plataforma | Rota API |
|---|---|---|---|---|---|
| `access.get.admin.users` | Consultar contas | Pessoas e acesso | `CADASTROS` | Cadastros (CMMS) | `GET /v1/admin/users` |
| `access.post.admin.users` | Criar contas | Pessoas e acesso | `CADASTROS` | Cadastros (CMMS) | `POST /v1/admin/users` |
| `access.post.admin.users.import` | Importar equipe | Pessoas e acesso | `CADASTROS` | Cadastros (CMMS) | `POST /v1/admin/users/import` |
| `access.patch.admin.users.userId` | Editar contas | Pessoas e acesso | `CADASTROS` | Cadastros (CMMS) | `PATCH /v1/admin/users/:userId` |
| `access.post.admin.users.userId.unlock` | Desbloquear contas | Pessoas e acesso | `CADASTROS` | Cadastros (CMMS) | `POST /v1/admin/users/:userId/unlock` |
| `access.post.admin.users.userId.reset_password` | Redefinir senhas | Pessoas e acesso | `CADASTROS` | Cadastros (CMMS) | `POST /v1/admin/users/:userId/reset-password` |
| `access.post.admin.users.userId.revoke_sessions` | Encerrar sessões | Pessoas e acesso | `CADASTROS` | Cadastros (CMMS) | `POST /v1/admin/users/:userId/revoke-sessions` |
| `access.get.admin.technical_areas` | Consultar áreas técnicas | Equipes técnicas | `GESTAO_TECNICA` | Gestão técnica (GESTAO_TECNICA) | `GET /v1/admin/technical-areas` |
| `access.post.admin.technical_areas` | Criar áreas técnicas | Equipes técnicas | `GESTAO_TECNICA` | Gestão técnica (GESTAO_TECNICA) | `POST /v1/admin/technical-areas` |
| `access.patch.admin.technical_areas.areaId` | Editar áreas técnicas | Equipes técnicas | `GESTAO_TECNICA` | Gestão técnica (GESTAO_TECNICA) | `PATCH /v1/admin/technical-areas/:areaId` |
| `access.get.admin.technical_roles` | Consultar cargos técnicos | Equipes técnicas | `GESTAO_TECNICA` | Gestão técnica (GESTAO_TECNICA) | `GET /v1/admin/technical-roles` |
| `access.post.admin.technical_roles` | Criar cargos técnicos | Equipes técnicas | `GESTAO_TECNICA` | Gestão técnica (GESTAO_TECNICA) | `POST /v1/admin/technical-roles` |
| `access.patch.admin.technical_roles.roleId` | Editar cargos técnicos | Equipes técnicas | `GESTAO_TECNICA` | Gestão técnica (GESTAO_TECNICA) | `PATCH /v1/admin/technical-roles/:roleId` |
| `access.get.admin.permissions` | Consultar perfis de acesso | Permissões | `CADASTROS` | Cadastros (CMMS) | `GET /v1/admin/permissions` |
| `access.post.admin.permissions.profiles.defaults` | Preparar perfis padrão | Permissões | `CADASTROS` | Cadastros (CMMS) | `POST /v1/admin/permissions/profiles/defaults` |
| `access.post.admin.permissions.profiles` | Criar perfis de acesso | Permissões | `CADASTROS` | Cadastros (CMMS) | `POST /v1/admin/permissions/profiles` |
| `access.patch.admin.permissions.profile` | Editar perfis de acesso | Permissões | `CADASTROS` | Cadastros (CMMS) | `PATCH /v1/admin/permissions/:profile` |
| `access.get.admin.company` | Consultar dados da empresa | Empresa | `CADASTROS` | Cadastros (CMMS) | `GET /v1/admin/company` |
| `access.patch.admin.company` | Editar dados da empresa | Empresa | `CADASTROS` | Cadastros (CMMS) | `PATCH /v1/admin/company` |
| `access.get.admin.commercial_access` | Consultar recursos contratados | Empresa | `CADASTROS` | Cadastros (CMMS) | `GET /v1/admin/commercial-access` |
| `access.get.admin.configuration` | Consultar configurações do sistema | Configurações | `MOTOR_LIMITADO` | Motor limitado (MOTOR) | `GET /v1/admin/configuration` |
| `access.post.admin.configuration.validate` | Verificar configurações do sistema | Configurações | `MOTOR_LIMITADO` | Motor limitado (MOTOR) | `POST /v1/admin/configuration/validate` |
| `access.post.admin.configuration.drafts` | Salvar rascunho de configuração | Configurações | `MOTOR_LIMITADO` | Motor limitado (MOTOR) | `POST /v1/admin/configuration/drafts` |
| `access.get.admin.configuration.versions` | Consultar versões de configuração | Configurações | `MOTOR_LIMITADO` | Motor limitado (MOTOR) | `GET /v1/admin/configuration/versions` |
| `access.post.admin.configuration.publish` | Publicar configurações do sistema | Configurações | `MOTOR_LIMITADO` | Motor limitado (MOTOR) | `POST /v1/admin/configuration/publish` |
| `access.post.admin.configuration.rollback` | Desfazer configurações do sistema | Configurações | `MOTOR_LIMITADO` | Motor limitado (MOTOR) | `POST /v1/admin/configuration/rollback` |
| `access.get.platform.motor.catalog` | Consultar catálogo do sistema | Configurações | `MOTOR_LIMITADO` | Motor limitado (MOTOR) | `GET /v1/platform/motor/catalog` |
| `access.post.platform.motor.catalog.validate` | Verificar catálogo do sistema | Configurações | `MOTOR_LIMITADO` | Motor limitado (MOTOR) | `POST /v1/platform/motor/catalog/validate` |
| `access.post.platform.motor.catalog.drafts` | Salvar rascunho do catálogo | Configurações | `MOTOR_LIMITADO` | Motor limitado (MOTOR) | `POST /v1/platform/motor/catalog/drafts` |
| `access.get.platform.motor.catalog.versions` | Consultar versões do catálogo | Configurações | `MOTOR_LIMITADO` | Motor limitado (MOTOR) | `GET /v1/platform/motor/catalog/versions` |
| `access.post.platform.motor.catalog.publish` | Publicar catálogo do sistema | Configurações | `MOTOR_LIMITADO` | Motor limitado (MOTOR) | `POST /v1/platform/motor/catalog/publish` |
| `access.post.platform.motor.catalog.rollback` | Desfazer catálogo do sistema | Configurações | `MOTOR_LIMITADO` | Motor limitado (MOTOR) | `POST /v1/platform/motor/catalog/rollback` |
| `access.get.admin.audit` | Consultar auditoria | Auditoria | `AUDITORIA` | Auditoria (GOVERNANCA) | `GET /v1/admin/audit` |
| `access.get.admin.monitoring` | Consultar integridade do sistema | Integridade | `AUDITORIA` | Auditoria (GOVERNANCA) | `GET /v1/admin/monitoring` |
| `access.get.admin.technical_analyses` | Consultar análises técnicas | Acompanhamento | `GESTAO_TECNICA` | Gestão técnica (GESTAO_TECNICA) | `GET /v1/admin/technical-analyses` |
| `access.get.admin.technical_demands` | Consultar demandas administrativas | Revisão técnica | `GESTAO_TECNICA` | Gestão técnica (GESTAO_TECNICA) | `GET /v1/admin/technical-demands` |
| `access.get.cmms.structure` | Consultar estrutura da empresa | Estrutura | `CADASTROS` | Cadastros (CMMS) | `GET /v1/cmms/structure` |
| `access.post.cmms.plants` | Criar plantas | Estrutura | `CADASTROS` | Cadastros (CMMS) | `POST /v1/cmms/plants` |
| `access.patch.cmms.plants.plantId` | Editar plantas | Estrutura | `CADASTROS` | Cadastros (CMMS) | `PATCH /v1/cmms/plants/:plantId` |
| `access.post.cmms.sectors` | Criar setores | Estrutura | `CADASTROS` | Cadastros (CMMS) | `POST /v1/cmms/sectors` |
| `access.patch.cmms.sectors.sectorId` | Editar setores | Estrutura | `CADASTROS` | Cadastros (CMMS) | `PATCH /v1/cmms/sectors/:sectorId` |
| `access.post.cmms.lines` | Criar linhas | Estrutura | `CADASTROS` | Cadastros (CMMS) | `POST /v1/cmms/lines` |
| `access.patch.cmms.lines.lineId` | Editar linhas | Estrutura | `CADASTROS` | Cadastros (CMMS) | `PATCH /v1/cmms/lines/:lineId` |
| `access.get.cmms.assets` | Consultar ativos | Ativos e componentes | `CADASTROS` | Cadastros (CMMS) | `GET /v1/cmms/assets` |
| `access.get.cmms.assets.resolve.code` | Localizar equipamento por TAG | Ativos e componentes | `CADASTROS` | Cadastros (CMMS) | `GET /v1/cmms/assets/resolve/:code` |
| `access.get.cmms.qr_context.code` | Ler QR Code | Identificação | `CADASTROS` | Cadastros (CMMS) | `GET /v1/cmms/qr-context/:code` |
| `access.get.cmms.assets.assetId` | Consultar detalhes de ativos | Ativos e componentes | `CADASTROS` | Cadastros (CMMS) | `GET /v1/cmms/assets/:assetId` |
| `access.get.cmms.assets.assetId.history` | Consultar histórico do ativo | Ativos e componentes | `CADASTROS` | Cadastros (CMMS) | `GET /v1/cmms/assets/:assetId/history` |
| `access.post.cmms.assets` | Criar ativos | Ativos e componentes | `CADASTROS` | Cadastros (CMMS) | `POST /v1/cmms/assets` |
| `access.post.cmms.assets.assetId.readings` | Registrar leituras | Ativos e componentes | `CADASTROS` | Cadastros (CMMS) | `POST /v1/cmms/assets/:assetId/readings` |
| `access.patch.cmms.assets.assetId` | Editar ativos | Ativos e componentes | `CADASTROS` | Cadastros (CMMS) | `PATCH /v1/cmms/assets/:assetId` |
| `access.get.cmms.assets.assetId.components` | Consultar componentes do ativo | Ativos e componentes | `CADASTROS` | Cadastros (CMMS) | `GET /v1/cmms/assets/:assetId/components` |
| `access.get.cmms.components` | Consultar componentes | Ativos e componentes | `CADASTROS` | Cadastros (CMMS) | `GET /v1/cmms/components` |
| `access.post.cmms.components` | Criar componentes | Ativos e componentes | `CADASTROS` | Cadastros (CMMS) | `POST /v1/cmms/components` |
| `access.patch.cmms.components.componentId` | Editar componentes | Ativos e componentes | `CADASTROS` | Cadastros (CMMS) | `PATCH /v1/cmms/components/:componentId` |
| `access.get.cmms.materials` | Consultar materiais | Materiais | `CADASTROS` | Cadastros (CMMS) | `GET /v1/cmms/materials` |
| `access.post.cmms.materials` | Criar materiais | Materiais | `CADASTROS` | Cadastros (CMMS) | `POST /v1/cmms/materials` |
| `access.patch.cmms.materials.materialId` | Editar materiais | Materiais | `CADASTROS` | Cadastros (CMMS) | `PATCH /v1/cmms/materials/:materialId` |
| `access.post.cmms.parameters` | Criar parâmetros | Parâmetros e leituras | `CADASTROS` | Cadastros (CMMS) | `POST /v1/cmms/parameters` |
| `access.patch.cmms.parameters.parameterId` | Editar parâmetros | Parâmetros e leituras | `CADASTROS` | Cadastros (CMMS) | `PATCH /v1/cmms/parameters/:parameterId` |
| `access.post.cmms.parameters.parameterId.policies` | Publicar limites de parâmetros | Parâmetros e leituras | `CADASTROS` | Cadastros (CMMS) | `POST /v1/cmms/parameters/:parameterId/policies` |
| `access.get.cmms.parameters.parameterId.readings` | Consultar parâmetros | Parâmetros e leituras | `CADASTROS` | Cadastros (CMMS) | `GET /v1/cmms/parameters/:parameterId/readings` |
| `access.post.cmms.parameters.parameterId.readings` | Registrar leituras | Parâmetros e leituras | `CADASTROS` | Cadastros (CMMS) | `POST /v1/cmms/parameters/:parameterId/readings` |
| `access.get.admin.documents` | Consultar documentos | Documentos | `DOCUMENTOS` | Documentos (DOCUMENTOS) | `GET /v1/admin/documents` |
| `access.get.admin.documents.documentId` | Consultar detalhes de documentos | Documentos | `DOCUMENTOS` | Documentos (DOCUMENTOS) | `GET /v1/admin/documents/:documentId` |
| `access.post.admin.documents` | Criar documentos | Documentos | `DOCUMENTOS` | Documentos (DOCUMENTOS) | `POST /v1/admin/documents` |
| `access.patch.admin.documents.documentId` | Editar documentos | Documentos | `DOCUMENTOS` | Documentos (DOCUMENTOS) | `PATCH /v1/admin/documents/:documentId` |
| `access.get.admin.document_files.objectId` | Abrir arquivo de documento | Documentos | `DOCUMENTOS` | Documentos (DOCUMENTOS) | `GET /v1/admin/document-files/:objectId` |
| `access.get.pcm.imports.models` | Consultar modelos de importação do PCM | Importação | `IMPORTACOES` | Importações (GOVERNANCA) | `GET /v1/pcm/imports/models` |
| `access.post.pcm.imports.validate` | Verificar importações | Importação | `IMPORTACOES` | Importações (GOVERNANCA) | `POST /v1/pcm/imports/validate` |
| `access.post.pcm.imports.batchId.confirm` | Confirmar importação | Importação | `IMPORTACOES` | Importações (GOVERNANCA) | `POST /v1/pcm/imports/:batchId/confirm` |
| `access.get.admin.imports.models` | Consultar modelos de importação | Importação | `IMPORTACOES` | Importações (GOVERNANCA) | `GET /v1/admin/imports/models` |
| `access.get.admin.imports` | Consultar importações | Importação | `IMPORTACOES` | Importações (GOVERNANCA) | `GET /v1/admin/imports` |
| `access.get.admin.imports.batchId` | Consultar detalhes de importações | Importação | `IMPORTACOES` | Importações (GOVERNANCA) | `GET /v1/admin/imports/:batchId` |
| `access.post.admin.imports.validate` | Verificar importações | Importação | `IMPORTACOES` | Importações (GOVERNANCA) | `POST /v1/admin/imports/validate` |
| `access.post.admin.imports.batchId.confirm` | Confirmar importação | Importação | `IMPORTACOES` | Importações (GOVERNANCA) | `POST /v1/admin/imports/:batchId/confirm` |
| `access.post.admin.imports.batchId.rollback` | Desfazer importações | Importação | `IMPORTACOES` | Importações (GOVERNANCA) | `POST /v1/admin/imports/:batchId/rollback` |
| `access.post.admin.imports.batchId.dismiss` | Arquivar importações | Importação | `IMPORTACOES` | Importações (GOVERNANCA) | `POST /v1/admin/imports/:batchId/dismiss` |
| `access.get.admin.backups` | Consultar cópias de segurança | Cópias e restauração | `CONTINUIDADE` | Continuidade (ADMINISTRACAO) | `GET /v1/admin/backups` |
| `access.post.admin.backups` | Criar cópias de segurança | Cópias e restauração | `CONTINUIDADE` | Continuidade (ADMINISTRACAO) | `POST /v1/admin/backups` |
| `access.post.admin.backups.backupId.prepare` | Preparar restauração | Cópias e restauração | `CONTINUIDADE` | Continuidade (ADMINISTRACAO) | `POST /v1/admin/backups/:backupId/prepare` |
| `access.post.admin.backups.backupId.restore` | Restaurar cópia de segurança | Cópias e restauração | `CONTINUIDADE` | Continuidade (ADMINISTRACAO) | `POST /v1/admin/backups/:backupId/restore` |
| `access.get.admin.backups.backupId.file` | Baixar cópia de segurança | Cópias e restauração | `CONTINUIDADE` | Continuidade (ADMINISTRACAO) | `GET /v1/admin/backups/:backupId/file` |
| `access.post.maintenance.occurrences.occurrenceId.decision` | Decidir tratamento da ocorrência | Ocorrências | `ORDENS_SERVICO` | Ordens de serviço (MANUTENCAO) | `POST /v1/maintenance/occurrences/:occurrenceId/decision` |
| `access.get.maintenance.occurrences` | Consultar ocorrências | Ocorrências | `ORDENS_SERVICO` | Ordens de serviço (MANUTENCAO) | `GET /v1/maintenance/occurrences` |
| `access.post.maintenance.occurrences` | Criar ocorrências | Ocorrências | `ORDENS_SERVICO` | Ordens de serviço (MANUTENCAO) | `POST /v1/maintenance/occurrences` |
| `access.get.maintenance.occurrences.occurrenceId` | Consultar detalhes de ocorrências | Ocorrências | `ORDENS_SERVICO` | Ordens de serviço (MANUTENCAO) | `GET /v1/maintenance/occurrences/:occurrenceId` |
| `access.post.maintenance.occurrences.occurrenceId.technical_analysis` | Registrar análise técnica | Ocorrências | `ORDENS_SERVICO` | Ordens de serviço (MANUTENCAO) | `POST /v1/maintenance/occurrences/:occurrenceId/technical-analysis` |
| `access.post.monitoring.parameter_action_requests` | Criar solicitações sobre parâmetros | Parâmetros e leituras | `CADASTROS` | Cadastros (CMMS) | `POST /v1/monitoring/parameter-action-requests` |
| `access.get.maintenance.stops` | Consultar paradas | Paradas | `ORDENS_SERVICO` | Ordens de serviço (MANUTENCAO) | `GET /v1/maintenance/stops` |
| `access.post.maintenance.stops` | Criar paradas | Paradas | `ORDENS_SERVICO` | Ordens de serviço (MANUTENCAO) | `POST /v1/maintenance/stops` |
| `access.get.maintenance.stops.stopId` | Consultar detalhes de paradas | Paradas | `ORDENS_SERVICO` | Ordens de serviço (MANUTENCAO) | `GET /v1/maintenance/stops/:stopId` |
| `access.post.maintenance.stops.stopId.transition` | Atualizar situação da parada | Paradas | `ORDENS_SERVICO` | Ordens de serviço (MANUTENCAO) | `POST /v1/maintenance/stops/:stopId/transition` |
| `access.post.maintenance.stops.stopId.create_treatment` | Criar tratamento da parada | Paradas | `ORDENS_SERVICO` | Ordens de serviço (MANUTENCAO) | `POST /v1/maintenance/stops/:stopId/create-treatment` |
| `access.get.maintenance.alerts` | Consultar alertas | Avisos | `—` |  | `GET /v1/maintenance/alerts` |
| `access.post.maintenance.alerts.alertId.acknowledge` | Reconhecer alerta | Avisos | `—` |  | `POST /v1/maintenance/alerts/:alertId/acknowledge` |
| `access.post.maintenance.alerts.alertId.create_occurrence` | Criar ocorrência a partir do alerta | Avisos | `—` |  | `POST /v1/maintenance/alerts/:alertId/create-occurrence` |
| `access.get.notifications` | Consultar avisos | Avisos | `—` |  | `GET /v1/notifications` |
| `access.patch.notifications.notificationId.read` | Marcar aviso como lido | Avisos | `—` |  | `PATCH /v1/notifications/:notificationId/read` |
| `access.patch.notifications.notificationId.dismiss` | Dispensar aviso | Avisos | `—` |  | `PATCH /v1/notifications/:notificationId/dismiss` |
| `access.post.notifications.read_all` | Marcar todos os avisos como lidos | Avisos | `—` |  | `POST /v1/notifications/read-all` |
| `access.get.analytics.technical_summary` | Consultar indicadores técnicos | Indicadores | `INDICADORES` | Indicadores (ANALYTICS) | `GET /v1/analytics/technical-summary` |
| `access.get.workflow.technical_context` | Consultar habilitação para revisão | Revisão técnica | `—` |  | `GET /v1/workflow/technical-context` |
| `access.get.workflow.technical_demands` | Consultar fila de revisão | Revisão técnica | `GESTAO_TECNICA` | Gestão técnica (GESTAO_TECNICA) | `GET /v1/workflow/technical-demands` |
| `access.get.workflow.technical_reports` | Consultar pareceres técnicos | Revisão técnica | `—` |  | `GET /v1/workflow/technical-reports` |
| `access.post.workflow.technical_demands.demandId.assume` | Assumir demanda de revisão | Revisão técnica | `GESTAO_TECNICA` | Gestão técnica (GESTAO_TECNICA) | `POST /v1/workflow/technical-demands/:demandId/assume` |
| `access.get.maintenance.actions` | Consultar ações de manutenção | Ordens de serviço | `ORDENS_SERVICO` | Ordens de serviço (MANUTENCAO) | `GET /v1/maintenance/actions` |
| `access.get.maintenance.technicians` | Consultar responsáveis disponíveis | Ordens de serviço | `ORDENS_SERVICO` | Ordens de serviço (MANUTENCAO) | `GET /v1/maintenance/technicians` |
| `access.put.maintenance.actions.actionId.assignment` | Atribuir responsável | Ordens de serviço | `ORDENS_SERVICO` | Ordens de serviço (MANUTENCAO) | `PUT /v1/maintenance/actions/:actionId/assignment` |
| `access.get.maintenance.actions.actionId` | Consultar detalhes de ações de manutenção | Ordens de serviço | `ORDENS_SERVICO` | Ordens de serviço (MANUTENCAO) | `GET /v1/maintenance/actions/:actionId` |
| `access.post.maintenance.actions.actionId.review` | Revisar ações de manutenção | Ordens de serviço | `ORDENS_SERVICO` | Ordens de serviço (MANUTENCAO) | `POST /v1/maintenance/actions/:actionId/review` |
| `access.post.maintenance.work_orders.workOrderId.followup` | Solicitar justificativa de atraso | Ordens de serviço | `ORDENS_SERVICO` | Ordens de serviço (MANUTENCAO) | `POST /v1/maintenance/work-orders/:workOrderId/followup` |
| `access.get.maintenance.work_orders` | Consultar ordens de serviço | Ordens de serviço | `ORDENS_SERVICO` | Ordens de serviço (MANUTENCAO) | `GET /v1/maintenance/work-orders` |
| `access.post.maintenance.work_orders` | Criar ordens de serviço | Ordens de serviço | `ORDENS_SERVICO` | Ordens de serviço (MANUTENCAO) | `POST /v1/maintenance/work-orders` |
| `access.get.maintenance.work_orders.workOrderId` | Consultar detalhes de ordens de serviço | Ordens de serviço | `ORDENS_SERVICO` | Ordens de serviço (MANUTENCAO) | `GET /v1/maintenance/work-orders/:workOrderId` |
| `access.get.maintenance.work_orders.workOrderId.external_services` | Consultar serviços externos da OS | Ordens de serviço | `ORDENS_SERVICO` | Ordens de serviço (MANUTENCAO) | `GET /v1/maintenance/work-orders/:workOrderId/external-services` |
| `access.post.maintenance.work_orders.workOrderId.external_services` | Registrar serviço externo | Ordens de serviço | `ORDENS_SERVICO` | Ordens de serviço (MANUTENCAO) | `POST /v1/maintenance/work-orders/:workOrderId/external-services` |
| `access.patch.maintenance.material_usage.materialUsageId.cost` | Editar custo de material consumido | Materiais | `CADASTROS` | Cadastros (CMMS) | `PATCH /v1/maintenance/material-usage/:materialUsageId/cost` |
| `access.get.maintenance.improvement_requests` | Consultar solicitações de melhoria | Melhorias | `ORDENS_SERVICO` | Ordens de serviço (MANUTENCAO) | `GET /v1/maintenance/improvement-requests` |
| `access.post.maintenance.improvement_requests` | Criar solicitações de melhoria | Melhorias | `ORDENS_SERVICO` | Ordens de serviço (MANUTENCAO) | `POST /v1/maintenance/improvement-requests` |
| `access.patch.maintenance.work_orders.workOrderId` | Editar ordens de serviço | Ordens de serviço | `ORDENS_SERVICO` | Ordens de serviço (MANUTENCAO) | `PATCH /v1/maintenance/work-orders/:workOrderId` |
| `access.post.maintenance.work_orders.workOrderId.cancel` | Cancelar ordens de serviço | Ordens de serviço | `ORDENS_SERVICO` | Ordens de serviço (MANUTENCAO) | `POST /v1/maintenance/work-orders/:workOrderId/cancel` |
| `access.post.maintenance.work_orders.workOrderId.submit_review` | Solicitar revisão da OS | Ordens de serviço | `ORDENS_SERVICO` | Ordens de serviço (MANUTENCAO) | `POST /v1/maintenance/work-orders/:workOrderId/submit-review` |
| `access.post.workflow.technical_demands.demandId.sign` | Assinar demanda técnica | Revisão técnica | `GESTAO_TECNICA` | Gestão técnica (GESTAO_TECNICA) | `POST /v1/workflow/technical-demands/:demandId/sign` |
| `access.post.workflow.technical_demands.demandId.request_changes` | Solicitar correções | Revisão técnica | `GESTAO_TECNICA` | Gestão técnica (GESTAO_TECNICA) | `POST /v1/workflow/technical-demands/:demandId/request-changes` |
| `access.post.maintenance.work_orders.workOrderId.release` | Liberar ordem para execução | Ordens de serviço | `ORDENS_SERVICO` | Ordens de serviço (MANUTENCAO) | `POST /v1/maintenance/work-orders/:workOrderId/release` |
| `access.get.maintenance.operator_actions` | Consultar trabalhos atribuídos | Execução técnica | `ORDENS_SERVICO` | Ordens de serviço (MANUTENCAO) | `GET /v1/maintenance/operator-actions` |
| `access.get.maintenance.operator_actions.actionId` | Consultar detalhes de trabalhos atribuídos | Execução técnica | `ORDENS_SERVICO` | Ordens de serviço (MANUTENCAO) | `GET /v1/maintenance/operator-actions/:actionId` |
| `access.get.maintenance.operator_actions.actionId.participants` | Consultar participantes da execução | Execução técnica | `ORDENS_SERVICO` | Ordens de serviço (MANUTENCAO) | `GET /v1/maintenance/operator-actions/:actionId/participants` |
| `access.post.maintenance.operator_actions.actionId.collaborators` | Convidar colaborador | Execução técnica | `ORDENS_SERVICO` | Ordens de serviço (MANUTENCAO) | `POST /v1/maintenance/operator-actions/:actionId/collaborators` |
| `access.post.maintenance.operator_actions.actionId.collaborators.participantId.accept` | Aceitar convite | Execução técnica | `ORDENS_SERVICO` | Ordens de serviço (MANUTENCAO) | `POST /v1/maintenance/operator-actions/:actionId/collaborators/:participantId/accept` |
| `access.post.maintenance.operator_actions.actionId.collaborators.participantId.decline` | Recusar convite | Execução técnica | `ORDENS_SERVICO` | Ordens de serviço (MANUTENCAO) | `POST /v1/maintenance/operator-actions/:actionId/collaborators/:participantId/decline` |
| `access.post.maintenance.operator_actions.actionId.start` | Iniciar execução | Execução técnica | `ORDENS_SERVICO` | Ordens de serviço (MANUTENCAO) | `POST /v1/maintenance/operator-actions/:actionId/start` |
| `access.put.maintenance.operator_actions.actionId.responses` | Preencher checklist | Execução técnica | `ORDENS_SERVICO` | Ordens de serviço (MANUTENCAO) | `PUT /v1/maintenance/operator-actions/:actionId/responses` |
| `access.get.maintenance.operator_actions.actionId.materials` | Consultar materiais para execução | Materiais | `ORDENS_SERVICO` | Ordens de serviço (MANUTENCAO) | `GET /v1/maintenance/operator-actions/:actionId/materials` |
| `access.post.maintenance.operator_actions.actionId.materials` | Registrar consumo de material | Materiais | `ORDENS_SERVICO` | Ordens de serviço (MANUTENCAO) | `POST /v1/maintenance/operator-actions/:actionId/materials` |
| `access.get.maintenance.operator_actions.actionId.validation` | Conferir preenchimento da execução | Execução técnica | `ORDENS_SERVICO` | Ordens de serviço (MANUTENCAO) | `GET /v1/maintenance/operator-actions/:actionId/validation` |
| `access.post.maintenance.operator_actions.actionId.complete` | Concluir execução | Execução técnica | `ORDENS_SERVICO` | Ordens de serviço (MANUTENCAO) | `POST /v1/maintenance/operator-actions/:actionId/complete` |
| `access.post.maintenance.operator_actions.actionId.assume` | Assumir trabalho | Execução técnica | `ORDENS_SERVICO` | Ordens de serviço (MANUTENCAO) | `POST /v1/maintenance/operator-actions/:actionId/assume` |
| `access.post.maintenance.operator_actions.actionId.transfer` | Transferir execução para outro técnico | Execução técnica | `ORDENS_SERVICO` | Ordens de serviço (MANUTENCAO) | `POST /v1/maintenance/operator-actions/:actionId/transfer` |
| `access.get.maintenance.executions.executionId` | Consultar detalhes de execuções | Execução técnica | `ORDENS_SERVICO` | Ordens de serviço (MANUTENCAO) | `GET /v1/maintenance/executions/:executionId` |
| `access.get.maintenance.executions.executionId.validation` | Conferir respostas e evidências | Execução técnica | `ORDENS_SERVICO` | Ordens de serviço (MANUTENCAO) | `GET /v1/maintenance/executions/:executionId/validation` |
| `access.post.maintenance.executions.executionId.start` | Iniciar execução | Execução técnica | `ORDENS_SERVICO` | Ordens de serviço (MANUTENCAO) | `POST /v1/maintenance/executions/:executionId/start` |
| `access.post.maintenance.executions.executionId.pause` | Pausar execução | Execução técnica | `ORDENS_SERVICO` | Ordens de serviço (MANUTENCAO) | `POST /v1/maintenance/executions/:executionId/pause` |
| `access.post.maintenance.executions.executionId.resume` | Retomar execução | Execução técnica | `ORDENS_SERVICO` | Ordens de serviço (MANUTENCAO) | `POST /v1/maintenance/executions/:executionId/resume` |
| `access.post.maintenance.work_orders.workOrderId.executions.executionId.resume` | Retomar execução | Ordens de serviço | `ORDENS_SERVICO` | Ordens de serviço (MANUTENCAO) | `POST /v1/maintenance/work-orders/:workOrderId/executions/:executionId/resume` |
| `access.get.maintenance.executions.executionId.part_shortages` | Consultar peças pendentes da execução | Materiais | `ORDENS_SERVICO` | Ordens de serviço (MANUTENCAO) | `GET /v1/maintenance/executions/:executionId/part-shortages` |
| `access.post.maintenance.executions.executionId.part_shortages` | Registrar falta de peça | Materiais | `ORDENS_SERVICO` | Ordens de serviço (MANUTENCAO) | `POST /v1/maintenance/executions/:executionId/part-shortages` |
| `access.post.maintenance.executions.executionId.shift_handoffs` | Registrar passagem de turno | Execução técnica | `ORDENS_SERVICO` | Ordens de serviço (MANUTENCAO) | `POST /v1/maintenance/executions/:executionId/shift-handoffs` |
| `access.get.maintenance.work_orders.workOrderId.part_shortages` | Consultar peças pendentes da OS | Materiais | `ORDENS_SERVICO` | Ordens de serviço (MANUTENCAO) | `GET /v1/maintenance/work-orders/:workOrderId/part-shortages` |
| `access.get.maintenance.part_shortages` | Consultar faltas de peças | Materiais | `CADASTROS` | Cadastros (CMMS) | `GET /v1/maintenance/part-shortages` |
| `access.get.maintenance.part_shortages.shortageId` | Consultar detalhes de faltas de peças | Materiais | `CADASTROS` | Cadastros (CMMS) | `GET /v1/maintenance/part-shortages/:shortageId` |
| `access.post.maintenance.work_orders.workOrderId.part_shortages.shortageId.resolve` | Resolver pendência de peça | Materiais | `ORDENS_SERVICO` | Ordens de serviço (MANUTENCAO) | `POST /v1/maintenance/work-orders/:workOrderId/part-shortages/:shortageId/resolve` |
| `access.post.maintenance.work_orders.workOrderId.part_shortages.shortageId.cancel` | Cancelar pendência de peça | Materiais | `ORDENS_SERVICO` | Ordens de serviço (MANUTENCAO) | `POST /v1/maintenance/work-orders/:workOrderId/part-shortages/:shortageId/cancel` |
| `access.post.maintenance.executions.executionId.sessions.start` | Iniciar execução individual | Execução técnica | `ORDENS_SERVICO` | Ordens de serviço (MANUTENCAO) | `POST /v1/maintenance/executions/:executionId/sessions/start` |
| `access.post.maintenance.executions.executionId.sessions.pause` | Pausar execução individual | Execução técnica | `ORDENS_SERVICO` | Ordens de serviço (MANUTENCAO) | `POST /v1/maintenance/executions/:executionId/sessions/pause` |
| `access.post.maintenance.executions.executionId.sessions.resume` | Retomar execução individual | Execução técnica | `ORDENS_SERVICO` | Ordens de serviço (MANUTENCAO) | `POST /v1/maintenance/executions/:executionId/sessions/resume` |
| `access.post.maintenance.executions.executionId.sessions.end` | Encerrar sessão de execução individual | Execução técnica | `ORDENS_SERVICO` | Ordens de serviço (MANUTENCAO) | `POST /v1/maintenance/executions/:executionId/sessions/end` |
| `access.put.maintenance.executions.executionId.items.itemId.response` | Responder etapa | Execução técnica | `ORDENS_SERVICO` | Ordens de serviço (MANUTENCAO) | `PUT /v1/maintenance/executions/:executionId/items/:itemId/response` |
| `access.post.maintenance.executions.executionId.items.itemId.evidence` | Registrar evidência | Execução técnica | `ORDENS_SERVICO` | Ordens de serviço (MANUTENCAO) | `POST /v1/maintenance/executions/:executionId/items/:itemId/evidence` |
| `access.post.maintenance.executions.executionId.items.itemId.evidence_file` | Enviar arquivo de evidência | Execução técnica | `ORDENS_SERVICO` | Ordens de serviço (MANUTENCAO) | `POST /v1/maintenance/executions/:executionId/items/:itemId/evidence-file` |
| `access.get.maintenance.evidence_files.objectId` | Consultar detalhes de evidências | Execução técnica | `ORDENS_SERVICO` | Ordens de serviço (MANUTENCAO) | `GET /v1/maintenance/evidence-files/:objectId` |
| `access.post.maintenance.executions.executionId.complete` | Concluir execução | Execução técnica | `ORDENS_SERVICO` | Ordens de serviço (MANUTENCAO) | `POST /v1/maintenance/executions/:executionId/complete` |
| `access.get.maintenance.checklist_item_types` | Consultar tipos de etapas | Checklists | `CHECKLISTS` | Checklists (MANUTENCAO) | `GET /v1/maintenance/checklist-item-types` |
| `access.get.maintenance.checklists` | Consultar checklists | Checklists | `CHECKLISTS` | Checklists (MANUTENCAO) | `GET /v1/maintenance/checklists` |
| `access.post.maintenance.checklists` | Criar checklists | Checklists | `CHECKLISTS` | Checklists (MANUTENCAO) | `POST /v1/maintenance/checklists` |
| `access.get.maintenance.checklists.checklistId` | Consultar detalhes de checklists | Checklists | `CHECKLISTS` | Checklists (MANUTENCAO) | `GET /v1/maintenance/checklists/:checklistId` |
| `access.patch.maintenance.checklists.checklistId` | Editar checklists | Checklists | `CHECKLISTS` | Checklists (MANUTENCAO) | `PATCH /v1/maintenance/checklists/:checklistId` |
| `access.post.maintenance.checklists.checklistId.items` | Adicionar etapa ao checklist | Checklists | `CHECKLISTS` | Checklists (MANUTENCAO) | `POST /v1/maintenance/checklists/:checklistId/items` |
| `access.put.maintenance.checklists.checklistId.items.itemId` | Editar etapa do checklist | Checklists | `CHECKLISTS` | Checklists (MANUTENCAO) | `PUT /v1/maintenance/checklists/:checklistId/items/:itemId` |
| `access.delete.maintenance.checklists.checklistId.items.itemId` | Remover etapa do checklist | Checklists | `CHECKLISTS` | Checklists (MANUTENCAO) | `DELETE /v1/maintenance/checklists/:checklistId/items/:itemId` |
| `access.post.maintenance.checklists.checklistId.items.reorder` | Reordenar etapas | Checklists | `CHECKLISTS` | Checklists (MANUTENCAO) | `POST /v1/maintenance/checklists/:checklistId/items/reorder` |
| `access.post.maintenance.checklists.checklistId.submit` | Solicitar revisão do checklist | Checklists | `CHECKLISTS` | Checklists (MANUTENCAO) | `POST /v1/maintenance/checklists/:checklistId/submit` |
| `access.post.maintenance.checklists.checklistId.submit_configured` | Enviar checklist com opções de assinatura | Checklists | `CHECKLISTS` | Checklists (MANUTENCAO) | `POST /v1/maintenance/checklists/:checklistId/submit-configured` |
| `access.post.maintenance.checklists.checklistId.review` | Revisar checklists | Checklists | `CHECKLISTS` | Checklists (MANUTENCAO) | `POST /v1/maintenance/checklists/:checklistId/review` |
| `access.post.maintenance.checklists.checklistId.publish` | Publicar checklists | Checklists | `CHECKLISTS` | Checklists (MANUTENCAO) | `POST /v1/maintenance/checklists/:checklistId/publish` |
| `access.post.maintenance.checklists.checklistId.revisions` | Criar nova revisão do checklist | Checklists | `CHECKLISTS` | Checklists (MANUTENCAO) | `POST /v1/maintenance/checklists/:checklistId/revisions` |
| `access.delete.maintenance.checklists.checklistId` | Excluir rascunho de checklist | Checklists | `CHECKLISTS` | Checklists (MANUTENCAO) | `DELETE /v1/maintenance/checklists/:checklistId` |
| `access.get.maintenance.plans` | Consultar planos | Planos de manutenção | `GESTAO_TECNICA` | Gestão técnica (GESTAO_TECNICA) | `GET /v1/maintenance/plans` |
| `access.post.maintenance.plans` | Criar planos | Planos de manutenção | `GESTAO_TECNICA` | Gestão técnica (GESTAO_TECNICA) | `POST /v1/maintenance/plans` |
| `access.post.maintenance.work_orders.workOrderId.promote_to_plan` | Promover OS encerrada para plano | Planos de manutenção | `GESTAO_TECNICA` | Gestão técnica (GESTAO_TECNICA) | `POST /v1/maintenance/work-orders/:workOrderId/promote-to-plan` |
| `access.get.maintenance.plans.planId` | Consultar detalhe do plano | Planos de manutenção | `GESTAO_TECNICA` | Gestão técnica (GESTAO_TECNICA) | `GET /v1/maintenance/plans/:planId` |
| `access.patch.maintenance.plans.planId` | Editar planos | Planos de manutenção | `GESTAO_TECNICA` | Gestão técnica (GESTAO_TECNICA) | `PATCH /v1/maintenance/plans/:planId` |
| `access.post.maintenance.plans.planId.publish` | Publicar planos | Planos de manutenção | `GESTAO_TECNICA` | Gestão técnica (GESTAO_TECNICA) | `POST /v1/maintenance/plans/:planId/publish` |
| `access.post.maintenance.plans.planId.revisions` | Criar nova revisão do plano | Planos de manutenção | `GESTAO_TECNICA` | Gestão técnica (GESTAO_TECNICA) | `POST /v1/maintenance/plans/:planId/revisions` |
| `workspace.tracking.open` | Abrir acompanhamento | Áreas do sistema | `GESTAO_TECNICA` | Gestão técnica (GESTAO_TECNICA) | `intenção sem rota REST` |
| `workspace.maintenance.open` | Abrir manutenção | Áreas do sistema | `GESTAO_TECNICA` | Gestão técnica (GESTAO_TECNICA) | `intenção sem rota REST` |
| `access.get.pcm.tracking` | Consultar fila de acompanhamento | Acompanhamento | `GESTAO_TECNICA` | Gestão técnica (GESTAO_TECNICA) | `GET /v1/pcm/tracking` |
| `access.get.shared.assets` | Selecionar equipamentos para solicitação | Solicitações e histórico | `ORDENS_SERVICO` | Ordens de serviço (MANUTENCAO) | `GET /v1/shared/assets` |
| `access.get.shared.resolve_code` | Identificar equipamento da solicitação por código | Solicitações e histórico | `ORDENS_SERVICO` | Ordens de serviço (MANUTENCAO) | `GET /v1/shared/resolve-code` |
| `access.post.shared.requests` | Criar solicitação | Solicitações e histórico | `ORDENS_SERVICO` | Ordens de serviço (MANUTENCAO) | `POST /v1/shared/requests` |
| `access.get.shared.requests` | Consultar solicitações | Solicitações e histórico | `ORDENS_SERVICO` | Ordens de serviço (MANUTENCAO) | `GET /v1/shared/requests` |
| `access.get.shared.requests.id` | Consultar detalhes de solicitação | Solicitações e histórico | `ORDENS_SERVICO` | Ordens de serviço (MANUTENCAO) | `GET /v1/shared/requests/:id` |
| `access.put.shared.requests.id` | Editar solicitação | Solicitações e histórico | `ORDENS_SERVICO` | Ordens de serviço (MANUTENCAO) | `PUT /v1/shared/requests/:id` |
| `access.get.shared.orders` | Consultar histórico de ordens | Solicitações e histórico | `ORDENS_SERVICO` | Ordens de serviço (MANUTENCAO) | `GET /v1/shared/orders` |
| `access.get.shared.orders.id` | Consultar detalhes da ordem no histórico | Solicitações e histórico | `ORDENS_SERVICO` | Ordens de serviço (MANUTENCAO) | `GET /v1/shared/orders/:id` |
| `access.post.shared.orders.id.observations` | Registrar observação na ordem | Solicitações e histórico | `ORDENS_SERVICO` | Ordens de serviço (MANUTENCAO) | `POST /v1/shared/orders/:id/observations` |
| `access.patch.admin.configuration.workflow_policy` | Definir política imediata de validação | Configurações | `MOTOR_LIMITADO` | Motor limitado (MOTOR) | `PATCH /v1/admin/configuration/workflow-policy` |
| `access.post.platform.support_requests` | Solicitar suporte à Plataforma | Empresa | `SUPORTE` | NÃO CADASTRADO na Plataforma | `POST /v1/platform/support-requests` |
| `access.get.platform.my_support_requests` | Consultar chamados de suporte | Empresa | `SUPORTE` | NÃO CADASTRADO na Plataforma | `GET /v1/platform/my-support-requests` |
| `access.patch.cmms.plants.plantId.status` | Ativar, desativar ou alterar situação de plantas | Estrutura | `CADASTROS` | Cadastros (CMMS) | `intenção sem rota REST` |
| `access.patch.cmms.plants.plantId.archive` | Arquivar ou restaurar plantas | Estrutura | `CADASTROS` | Cadastros (CMMS) | `intenção sem rota REST` |
| `access.patch.cmms.sectors.sectorId.status` | Ativar, desativar ou alterar situação de setores | Estrutura | `CADASTROS` | Cadastros (CMMS) | `intenção sem rota REST` |
| `access.patch.cmms.sectors.sectorId.archive` | Arquivar ou restaurar setores | Estrutura | `CADASTROS` | Cadastros (CMMS) | `intenção sem rota REST` |
| `access.patch.cmms.lines.lineId.status` | Ativar, desativar ou alterar situação de linhas | Estrutura | `CADASTROS` | Cadastros (CMMS) | `intenção sem rota REST` |
| `access.patch.cmms.lines.lineId.archive` | Arquivar ou restaurar linhas | Estrutura | `CADASTROS` | Cadastros (CMMS) | `intenção sem rota REST` |
| `access.patch.cmms.assets.assetId.status` | Ativar, desativar ou alterar situação de ativos | Ativos e componentes | `CADASTROS` | Cadastros (CMMS) | `intenção sem rota REST` |
| `access.patch.cmms.assets.assetId.archive` | Arquivar ou restaurar ativos | Ativos e componentes | `CADASTROS` | Cadastros (CMMS) | `intenção sem rota REST` |
| `access.patch.cmms.components.componentId.status` | Ativar, desativar ou alterar situação de componentes | Ativos e componentes | `CADASTROS` | Cadastros (CMMS) | `intenção sem rota REST` |
| `access.patch.cmms.components.componentId.archive` | Arquivar ou restaurar componentes | Ativos e componentes | `CADASTROS` | Cadastros (CMMS) | `intenção sem rota REST` |
| `access.patch.cmms.materials.materialId.status` | Ativar, desativar ou alterar situação de materiais | Materiais | `CADASTROS` | Cadastros (CMMS) | `intenção sem rota REST` |
| `access.patch.cmms.materials.materialId.archive` | Arquivar ou restaurar materiais | Materiais | `CADASTROS` | Cadastros (CMMS) | `intenção sem rota REST` |
| `access.patch.cmms.materials.materialId.stock` | Alterar saldo e mínimo de estoque | Materiais | `CADASTROS` | Cadastros (CMMS) | `intenção sem rota REST` |
| `access.patch.cmms.materials.materialId.cost` | Alterar custo de materiais | Materiais | `CADASTROS` | Cadastros (CMMS) | `intenção sem rota REST` |
| `access.patch.maintenance.plans.planId.status` | Ativar, desativar ou alterar situação de planos de manutenção | Planos de manutenção | `GESTAO_TECNICA` | Gestão técnica (GESTAO_TECNICA) | `intenção sem rota REST` |
| `access.patch.maintenance.plans.planId.archive` | Arquivar ou restaurar planos de manutenção | Planos de manutenção | `GESTAO_TECNICA` | Gestão técnica (GESTAO_TECNICA) | `intenção sem rota REST` |
| `maintenance.shared.observe.quality` | Registrar acompanhamento de Qualidade | Solicitações e histórico | `ORDENS_SERVICO` | Ordens de serviço (MANUTENCAO) | `intenção sem rota REST` |
| `maintenance.shared.observe.safety` | Registrar acompanhamento de Segurança | Solicitações e histórico | `ORDENS_SERVICO` | Ordens de serviço (MANUTENCAO) | `intenção sem rota REST` |

### Matriz agregada TI para o perfil Técnico

Estado conforme as regras de renderização da matriz TI: operação com feature ausente/no plano é fora do plano; otherwise leva em conta grants do papel e herança de nível superior.

| Código | Nome | Nível | Feature | Operações associadas | Estado Técnico |
|---|---|---|---|---:|---|
| `cap.pessoas_acesso.ver` | Consultar · Pessoas e acesso | ver | `CADASTROS` | 7 | LIGADA (2/7 grants de operação) |
| `cap.pessoas_acesso.operar` | Operar · Pessoas e acesso | operar | `CADASTROS` | 7 | LIGADA (1/7 grants de operação) |
| `cap.pessoas_acesso.gerenciar` | Gerenciar · Pessoas e acesso | gerenciar | `CADASTROS` | 5 | DESLIGADA (0/5 grants de operação) |
| `cap.pessoas_acesso.sensivel` | Acessar dados e ações sensíveis · Pessoas e acesso | sensivel | `CADASTROS` | 3 | DESLIGADA (0/3 grants de operação) |
| `cap.estrutura.ver` | Consultar · Estrutura | ver | `CADASTROS` | 1 | LIGADA (1/1 grants de operação) |
| `cap.estrutura.operar` | Operar · Estrutura | operar | `CADASTROS` | 4 | LIGADA (1/4 grants de operação) |
| `cap.estrutura.gerenciar` | Gerenciar · Estrutura | gerenciar | `CADASTROS` | 9 | DESLIGADA (0/9 grants de operação) |
| `cap.ativos_componentes.ver` | Consultar · Ativos e componentes | ver | `ATIVOS` | 8 | FORA DO PLANO (7/8 grants de operação) |
| `cap.ativos_componentes.operar` | Operar · Ativos e componentes | operar | `ATIVOS` | 3 | FORA DO PLANO (0/3 grants de operação) |
| `cap.ativos_componentes.gerenciar` | Gerenciar · Ativos e componentes | gerenciar | `ATIVOS` | 6 | FORA DO PLANO (0/6 grants de operação) |
| `cap.materiais_estoque.ver` | Consultar · Materiais e estoque | ver | `MATERIAIS` | 4 | FORA DO PLANO (3/4 grants de operação) |
| `cap.materiais_estoque.operar` | Operar · Materiais e estoque | operar | `MATERIAIS` | 2 | FORA DO PLANO (1/2 grants de operação) |
| `cap.materiais_estoque.gerenciar` | Gerenciar · Materiais e estoque | gerenciar | `MATERIAIS` | 3 | FORA DO PLANO (0/3 grants de operação) |
| `cap.materiais_estoque.sensivel` | Acessar dados e ações sensíveis · Materiais e estoque | sensivel | `MATERIAIS` | 1 | FORA DO PLANO (0/1 grants de operação) |
| `cap.parametros.ver` | Consultar · Parâmetros | ver | `PARAMETROS` | 1 | FORA DO PLANO (0/1 grants de operação) |
| `cap.parametros.operar` | Operar · Parâmetros | operar | `PARAMETROS` | 3 | FORA DO PLANO (0/3 grants de operação) |
| `cap.parametros.gerenciar` | Gerenciar · Parâmetros | gerenciar | `PARAMETROS` | 2 | FORA DO PLANO (0/2 grants de operação) |
| `cap.documentos.ver` | Consultar · Documentos | ver | `DOCUMENTOS` | 7 | DESLIGADA (0/7 grants de operação) |
| `cap.documentos.operar` | Operar · Documentos | operar | `DOCUMENTOS` | 1 | DESLIGADA (0/1 grants de operação) |
| `cap.documentos.gerenciar` | Gerenciar · Documentos | gerenciar | `DOCUMENTOS` | 5 | DESLIGADA (0/5 grants de operação) |
| `cap.documentos.sensivel` | Acessar dados e ações sensíveis · Documentos | sensivel | `DOCUMENTOS` | 2 | DESLIGADA (0/2 grants de operação) |
| `cap.paradas_alertas.ver` | Consultar · Paradas e alertas | ver | `ORDENS_SERVICO` | 6 | LIGADA (1/6 grants de operação) |
| `cap.paradas_alertas.operar` | Operar · Paradas e alertas | operar | `ORDENS_SERVICO` | 10 | LIGADA (2/10 grants de operação) |
| `cap.paradas_alertas.gerenciar` | Gerenciar · Paradas e alertas | gerenciar | `ORDENS_SERVICO` | 1 | LIGADA (1/1 grants de operação) |
| `cap.solicitacoes_os.ver` | Consultar · Solicitações de OS | ver | `ORDENS_SERVICO` | 6 | LIGADA (0/6 grants de operação) |
| `cap.solicitacoes_os.operar` | Operar · Solicitações de OS | operar | `ORDENS_SERVICO` | 5 | LIGADA (1/5 grants de operação) |
| `cap.solicitacoes_os.gerenciar` | Gerenciar · Solicitações de OS | gerenciar | `ORDENS_SERVICO` | 2 | DESLIGADA (0/2 grants de operação) |
| `cap.ordens_servico.ver` | Consultar · Ordens de serviço | ver | `ORDENS_SERVICO` | 7 | LIGADA (6/7 grants de operação) |
| `cap.ordens_servico.operar` | Operar · Ordens de serviço | operar | `ORDENS_SERVICO` | 6 | DESLIGADA (0/6 grants de operação) |
| `cap.ordens_servico.gerenciar` | Gerenciar · Ordens de serviço | gerenciar | `ORDENS_SERVICO` | 3 | DESLIGADA (0/3 grants de operação) |
| `cap.ordens_servico.sensivel` | Acessar dados e ações sensíveis · Ordens de serviço | sensivel | `ORDENS_SERVICO` | 1 | DESLIGADA (0/1 grants de operação) |
| `cap.execucao_checklist.ver` | Consultar · Execução e checklist | ver | `ORDENS_SERVICO` | 10 | LIGADA (8/10 grants de operação) |
| `cap.execucao_checklist.operar` | Operar · Execução e checklist | operar | `ORDENS_SERVICO` | 19 | LIGADA (17/19 grants de operação) |
| `cap.execucao_checklist.gerenciar` | Gerenciar · Execução e checklist | gerenciar | `ORDENS_SERVICO` | 1 | LIGADA (1/1 grants de operação) |
| `cap.execucao_checklist.sensivel` | Acessar dados e ações sensíveis · Execução e checklist | sensivel | `ORDENS_SERVICO` | 3 | LIGADA (1/3 grants de operação) |
| `cap.planos_manutencao.ver` | Consultar · Planos de manutenção | ver | `PLANOS` | 2 | FORA DO PLANO (0/2 grants de operação) |
| `cap.planos_manutencao.operar` | Operar · Planos de manutenção | operar | `PLANOS` | 1 | FORA DO PLANO (0/1 grants de operação) |
| `cap.planos_manutencao.gerenciar` | Gerenciar · Planos de manutenção | gerenciar | `PLANOS` | 5 | FORA DO PLANO (0/5 grants de operação) |
| `cap.planos_manutencao.sensivel` | Acessar dados e ações sensíveis · Planos de manutenção | sensivel | `PLANOS` | 1 | FORA DO PLANO (0/1 grants de operação) |
| `cap.checklists_roteiros.ver` | Consultar · Checklists e roteiros | ver | `CHECKLISTS` | 3 | LIGADA (0/3 grants de operação) |
| `cap.checklists_roteiros.operar` | Operar · Checklists e roteiros | operar | `CHECKLISTS` | 2 | LIGADA (1/2 grants de operação) |
| `cap.checklists_roteiros.gerenciar` | Gerenciar · Checklists e roteiros | gerenciar | `CHECKLISTS` | 10 | DESLIGADA (0/10 grants de operação) |
| `cap.indicadores_custos.ver` | Consultar · Indicadores e custos | ver | `INDICADORES` | 1 | DESLIGADA (0/1 grants de operação) |
| `cap.indicadores_custos.sensivel` | Acessar dados e ações sensíveis · Indicadores e custos | sensivel | `INDICADORES` | 2 | DESLIGADA (0/2 grants de operação) |
| `cap.auditoria_integridade.ver` | Consultar · Auditoria e integridade | ver | `CADASTROS` | 4 | DESLIGADA (0/4 grants de operação) |
| `cap.auditoria_integridade.operar` | Operar · Auditoria e integridade | operar | `CADASTROS` | 1 | DESLIGADA (0/1 grants de operação) |
| `cap.auditoria_integridade.gerenciar` | Gerenciar · Auditoria e integridade | gerenciar | `CADASTROS` | 2 | DESLIGADA (0/2 grants de operação) |
| `cap.configuracao_ti.ver` | Consultar · Configuração do TI | ver | `MOTOR_LIMITADO` | 3 | LIGADA (1/3 grants de operação) |
| `cap.configuracao_ti.operar` | Operar · Configuração do TI | operar | `MOTOR_LIMITADO` | 1 | DESLIGADA (0/1 grants de operação) |
| `cap.configuracao_ti.gerenciar` | Gerenciar · Configuração do TI | gerenciar | `MOTOR_LIMITADO` | 3 | DESLIGADA (0/3 grants de operação) |
| `cap.configuracao_ti.sensivel` | Acessar dados e ações sensíveis · Configuração do TI | sensivel | `MOTOR_LIMITADO` | 2 | DESLIGADA (0/2 grants de operação) |
| `cap.suporte_plataforma.ver` | Consultar · Suporte da Plataforma | ver | `SUPORTE` | 5 | FORA DO PLANO (0/5 grants de operação) |
| `cap.suporte_plataforma.operar` | Operar · Suporte da Plataforma | operar | `SUPORTE` | 1 | FORA DO PLANO (0/1 grants de operação) |
| `cap.suporte_plataforma.gerenciar` | Gerenciar · Suporte da Plataforma | gerenciar | `SUPORTE` | 4 | FORA DO PLANO (0/4 grants de operação) |
| `cap.suporte_plataforma.sensivel` | Acessar dados e ações sensíveis · Suporte da Plataforma | sensivel | `SUPORTE` | 1 | FORA DO PLANO (0/1 grants de operação) |

### Capacidades ativas no banco ausentes do catálogo detalhado atual

| Código | Nome persistido | Módulo IAM |
|---|---|---|
| `admin.configuration.manage` | Gerenciar configuração | ADMIN |
| `admin.governance.manage` | Gerenciar governança | ADMIN |
| `admin.governance.read` | Consultar governança | ADMIN |
| `admin.identity.manage` | Gerenciar identidades | ADMIN |
| `admin.identity.read` | Consultar identidades | ADMIN |
| `admin.technical-structure.manage` | Gerenciar áreas e cargos técnicos | ADMIN |
| `analytics.technical.read` | Consultar indicadores técnicos | ANALYTICS |
| `cmms.assets.manage` | Gerenciar ativos técnicos | CMMS |
| `cmms.assets.read` | Consultar ativos técnicos | CMMS |
| `cmms.imports.manage` | Importar cadastros da manutenção | cmms |
| `cmms.materials.manage` | Gerenciar materiais | CMMS |
| `cmms.materials.read` | Consultar materiais | CMMS |
| `cmms.parameters.manage` | Gerenciar parâmetros técnicos | CMMS |
| `cmms.parameters.read` | Consultar parâmetros técnicos | CMMS |
| `cmms.readings.create` | Registrar leituras técnicas | CMMS |
| `cmms.structure.manage` | Gerenciar estrutura fabril | CMMS |
| `cmms.structure.read` | Consultar estrutura fabril | CMMS |
| `maintenance.actions.assign` | Atribuir ações de manutenção | MAINTENANCE |
| `maintenance.alerts.manage` | Tratar alertas | MAINTENANCE |
| `maintenance.alerts.read` | Consultar alertas | MAINTENANCE |
| `maintenance.checklists.manage` | Gerenciar checklists | MAINTENANCE |
| `maintenance.checklists.publish` | Publicar checklists | MAINTENANCE |
| `maintenance.checklists.read` | Consultar checklists | MAINTENANCE |
| `maintenance.checklists.review` | Revisar checklists | MAINTENANCE |
| `maintenance.executions.perform` | Executar ordens de serviço | MAINTENANCE |
| `maintenance.executions.read` | Consultar execuções | MAINTENANCE |
| `maintenance.occurrences.read` | Consultar ocorrências | MAINTENANCE |
| `maintenance.occurrences.report` | Registrar ocorrências | MAINTENANCE |
| `maintenance.occurrences.triage` | Tratar ocorrências | MAINTENANCE |
| `maintenance.plans.manage` | Gerenciar planos de manutenção | MAINTENANCE |
| `maintenance.plans.publish` | Publicar planos de manutenção | MAINTENANCE |
| `maintenance.plans.read` | Consultar planos de manutenção | MAINTENANCE |
| `maintenance.shared.read` | Acompanhar manutenção da unidade | MAINTENANCE |
| `maintenance.shared.request` | Solicitar OS | MAINTENANCE |
| `maintenance.stops.manage` | Gerenciar paradas | MAINTENANCE |
| `maintenance.stops.read` | Consultar paradas | MAINTENANCE |
| `maintenance.work-orders.manage` | Gerenciar ordens de serviço | MAINTENANCE |
| `maintenance.work-orders.read` | Consultar ordens de serviço | MAINTENANCE |
| `maintenance.work-orders.release` | Liberar ordens de serviço | MAINTENANCE |
| `maintenance.work-orders.review` | Validar ordens de serviço | MAINTENANCE |
| `workflow.notifications.read` | Consultar notificações | WORKFLOW |
| `workspace.pcm.open` | Abrir lousa do PCM | Áreas do sistema |

## 2. O que está ligado, desligado e fora do plano

Os valores da matriz completa aparecem na tabela acima. Capacidades efetivas essenciais da sessão MECANICO01:

| Código | Estado efetivo | Observação |
|---|---|---|
| `maintenance.executions.perform` | Ligada | Operação de OS; o front também usa como gate de Melhorias. |
| `maintenance.executions.read` | Ligada | Leitura de execução. |
| `maintenance.work-orders.read` | Ligada | Leitura de ordens. |
| `cmms.assets.read` | Ligada | Lista/dossiê de ativos. |
| `workflow.notifications.read` | Ligada | Lista e badge de notificações. |
| `cmms.readings.read` | Ausente/desligada | Leitura de parâmetros/leituras. |
| `cmms.readings.create` | Ausente/desligada | Registro de leitura. |
| `maintenance.plans.read` | Ausente/desligada | Além disso, feature `PLANOS` não existe no catálogo da Plataforma. |
| `maintenance.occurrences.read` | Ausente/desligada | Gate usado no front para exibir consulta de ocorrências. |
| `maintenance.occurrences.report` | Ausente/desligada | Gate/fallback do front para exibir ocorrência e registrar. |
| `maintenance.occurrences.triage` | Ausente/desligada | Triagem/decisão. |
| `maintenance.checklists.read` | Ausente/desligada | Leitura do roteiro. |
| `documents.library.read` | Não encontrado | Usado como legacy no front, ausente do catálogo atual consultado. |
| `maintenance.work-orders.manage` | Ausente | Necessário para a listagem de melhorias no endpoint atual. |
| `access.get.shared.orders` / `access.post.shared.orders` | Ausentes na sessão consultada | Não aparecem nas capacidades efetivas de MECANICO01 nesta leitura. |

O Plano Completo permite 10 features cadastradas. A política de autorização do tenant não as converte em outros códigos: `ATIVOS`, `MATERIAIS`, `PARAMETROS`, `PLANOS` e `SUPORTE`, referenciados pela matriz, não estão em `platform.feature_catalog`. Assim essas capacidades ficam fora do plano/indisponíveis apesar do rótulo comercial Plano Completo. O catálogo real tem `CADASTROS`, `ORDENS_SERVICO`, `CHECKLISTS`, `GESTAO_TECNICA`, `INDICADORES`, `DOCUMENTOS`, `IMPORTACOES`, `AUDITORIA`, `CONTINUIDADE`, `MOTOR_LIMITADO`.

## 3. Tela e bloco do mockup v18 — capacidade e estado

| Tela/bloco | Capacidade/gate no código atual | Estado MECANICO01 | O que falta |
|---|---|---|---|
| Início, fila e contadores | `maintenance.executions.perform`; `operator-actions.list` | Ligado | A API não entrega turno preenchido nem um agregado com AGORA/programadas/já executadas; `turno` volta com nome/início/fim vazios. |
| Minhas OS | `maintenance.executions.perform`, `maintenance.executions.read`, `maintenance.work-orders.read` | Ligado | A listagem é derivada da fila e do histórico de ações; contagens dependem desse mesmo recorte. |
| Detalhe e execução da OS | capacidades de OS/execução acima | Ligado | Payload não expõe triagem completa, sugestão do PCM separada do relato, dados de assinatura pendente consolidados, nem todos os campos do mockup. |
| Planos preventivos | `maintenance.plans.read` + feature `PLANOS` | Desligada e feature ausente | Cadastrar/mapeiar feature Plataforma e prover fila de OS programadas elegíveis ao técnico. Não conceder por contorno. |
| Ocorrências / consultar | `maintenance.occurrences.read` (gate do app) | Desligada | Aba some. O gate não reconhece os controles agregados de Solicitações de OS da matriz. |
| Ocorrências / registrar | `maintenance.occurrences.report` | Desligada | Endpoint POST existe, mas permissão não está efetiva para MECANICO01. |
| Equipamentos | `cmms.assets.read` | Ligada | Lista usa ativos; horímetro, preventiva do dia e contagens de OS podem não estar no payload resumido. |
| Melhorias / lista | Gate do front `maintenance.executions.perform`; GET exige `maintenance.work-orders.manage` | Parcial | A UI aparece, mas GET não está autorizado ao Técnico; painel do front fixa `melhorias: []`. Falta capacidade de leitura própria e filtro de escopo. |
| Melhorias / registrar | `maintenance.executions.perform`; POST melhoria | Ligada para operar | POST existe. Payload/modelo não devolve foto/ganho para o cartão. |
| Histórico / OS | Histórico de `operator-actions.list` | Ligado | Não há feed unificado de todas transições documentais e eventos. |
| Histórico / atividades de ocorrência | `maintenance.occurrences.read` | Desligada | Sem esta capacidade, a lista de atividade não é carregada. |
| Documentos | Front espera `documents.library.read`; o ativo também pode conter documentos embutidos via `cmms.assets.read` | Gate de biblioteca desligado/inexistente | O legacy de front não foi encontrado como capability efetiva; falta decidir entre biblioteca e documentos do dossiê e ter download seguro. |
| Parâmetros / leitura | `cmms.readings.read` e `cmms.readings.create` | Desligada | `PARAMETROS` não existe como feature da Plataforma; API precisa fornecer leituras/nominal/faixa/tendência ao Técnico. |
| Guia/checklist | `maintenance.checklists.read` | Desligada | Detalhe da ação pode carregar itens; front oculta guia se o gate de leitura está desligado. |
| Notificações | `workflow.notifications.read` | Ligada | GET e marcar leitura existem; filtros de Hoje/Críticas/N/Lidas e resumo completo precisam do contrato correspondente. |
| Perfil | Sessão Gestão; sem capability separada | Visível | Especialidade/turno não estão preenchidos para este usuário na consulta. |

## 4. Defeitos conhecidos, confirmados no código/estado

1. **Features vs módulos:** `capability-matrix.ts` usa `ATIVOS`, `MATERIAIS`, `PARAMETROS`, `PLANOS`, `SUPORTE`, mas o catálogo ativo da Plataforma tem dez features diferentes e não contém esses códigos. Por isso Planos e Parâmetros aparecem fora do plano no TI mesmo com Plano Completo.
2. **Ocorrências:** `api/tecnico.ts` expõe `modulos.ocorrencias` só com `maintenance.occurrences.read` ou `.report`. A UI esconde a aba conforme esse booleano. Permissões agregadas de Solicitações de OS não são consideradas no gate. Para MECANICO01, no snapshot consultado, também não há concessão efetiva `access.get.shared.orders` nem `access.post.shared.orders`.
3. **Melhorias:** não existe capacidade de leitura/consulta própria na matriz; GET está protegido por `maintenance.work-orders.manage`; POST está protegido por `maintenance.executions.perform`; o painel do Técnico retorna `melhorias: []`.
4. **Dados ausentes para o mockup:** não existe triagem estruturada no tipo `OrdemServico`; cartão de melhoria não recebe ganho/foto; resumo não recebe contagem consolidada de assinatura/pendências.
5. **Banco vs código:** 42 capabilities ativas em `iam.capabilities` não aparecem em `DETAILED_PERMISSION_CATALOG`; estão enumeradas na tabela da seção 1. Algumas podem ser legado ou compatibilidade; não são automaticamente removíveis.
6. **Matriz:** nove itens são exclusões deliberadas na fonte (sem operação autônoma). Assim são 55 linhas visíveis, não 64.

## 5. Front/API: o que existe e o que falta

| Bloco | Endpoint/capacidade encontrado | Limite ou falta |
|---|---|---|
| Sessão/perfil | Sessão Gestão contém nome, matrícula, perfil e capabilities | Sem endpoint Técnico agregado de turno/especialidade/atribuição; cadastro consultado tem especialidades vazias e nenhuma atribuição ativa. |
| Fila OS | GET `/v1/maintenance/operator-actions`; GET detalhe da ação | Lista/detalhe existem; falta endpoint de resumo diário que alimente grupos e contagens coerentes da tela inicial. |
| Execução | Rotas de assumir, iniciar, pausar, retomar, concluir, material, evidência, repasse e equipe | Faltam dados separados de relato, sugestão, triagem, especialidade da origem e quadro agregado de assinatura no payload usado pelo Técnico. |
| Planos | Rotas `/v1/maintenance/plans` para operações administrativas | Falta feed de programação elegível do Técnico; `PLANOS` também não existe no catálogo da Plataforma. |
| Ocorrências | GET/POST e detalhe em `/v1/maintenance/occurrences` | GET exige `maintenance.occurrences.read`; não há integração do gate com Solicitações de OS nem payload agregado para abas/contadores do Técnico. |
| Equipamentos | GET de ativos/admin list e dossiê; POST de leitura | Falta lista resumida para técnico com estado, horímetro, preventiva e OS abertas. Leitura usa capacidades/features atualmente não ligadas. |
| Melhorias | GET/POST `/v1/maintenance/improvement-requests` | GET route exige `maintenance.work-orders.manage`; POST exige `maintenance.executions.perform`. Falta leitura própria limitada por autor/equipe/escopo e schema de ganho/foto. |
| Histórico e documentação | Histórico via ações; documentos podem estar embutidos no dossiê | Falta feed unificado e endpoint de documento/URL segura; `enviarDocumentoEmail` no front lança `TECHNICIAN_DOCUMENT_EMAIL_UNAVAILABLE`; não foi localizado endpoint de envio pelo Técnico. |
| Parâmetros | Dossiê pode incluir parâmetros; POST `/v1/cmms/assets/:assetId/readings` | Falta API de leituras atuais/histórico com nominal, faixa e tendência autorizada por capability de leitura; feature `PARAMETROS` ausente. |
| Roteiros | Detalhe da ação pode carregar checklist e itens | Falta contrato explícito compartilhado do snapshot e a sessão não tem `maintenance.checklists.read`. |
| Notificações | GET `/v1/notifications`, PATCH lida/dismiss | Existem; não foi localizada central com filtros de hoje/críticas/não lidas completos do mockup. |

## 6. Ordem recomendada para TI/Plataforma

### Pode ligar depois de confirmar necessidade e dependências

1. **Execução/OS:** manter `cap.execucao_checklist.ver` e `.operar`/legacies `maintenance.executions.read` e `maintenance.executions.perform`; já estão efetivos nesta sessão. Não conceder gerenciar/sensível ao técnico sem necessidade operacional.
2. **Ativos:** `cap.ativos_componentes.ver` só depois de reconciliar o feature `ATIVOS` com o código real Plataforma (`CADASTROS` ou feature aprovada/cadastrada). `cmms.assets.read` já está ligado para MECANICO01.
3. **Notificações:** já efetiva com `workflow.notifications.read`; não precisa alteração.
4. **Ocorrências:** corrigir primeiro o gate da interface/API para Solicitações de OS. Depois, se o técnico deve consultar ocorrência, ligar `cap.paradas_alertas.ver`/`cap.solicitacoes_os.ver`; ligar `.operar` somente se ele também puder criar solicitação. Hoje o usuário não tem occurrence.read/report nem shared-order read/operate.
5. **Guia/checklist:** se o Técnico precisa ler o roteiro, ligar `cap.checklists_roteiros.ver`; `CHECKLISTS` existe e está no plano, mas `maintenance.checklists.read` está ausente na sessão.
6. **Parâmetros:** antes, corrigir o feature `PARAMETROS` e a autorização/endpoints de leitura. Depois ligar `.ver`; `.operar` somente se for registrar leitura. Ambos os legacy codes estão ausentes.

### Não ligar antes de corrigir Plataforma/backend

1. **Planos:** não há toggle válido enquanto a matriz usa feature `PLANOS` inexistente. Cadastrar/mapeiar a feature Plataforma, alinhar política do plano e criar feed de planos/OS programadas elegíveis do Técnico. Deixar fora até essas correções; não forçar concessão por outro código.
2. **Melhorias:** criar capacidade explícita de leitura no TI/matriz e restringir o GET de melhoria para Técnico por escopo/autor/equipe; manter POST em operar se fluxo for aprovado; acrescentar campos ganho/foto e adaptar a API do painel. Não ligar `work-orders.manage` ao técnico para contornar.
3. **Documentos:** substituir/alinha `documents.library.read` com capability que exista, decidir biblioteca vs documentos do ativo, fornecer endpoint de leitura/download com autorização.
4. **Perfil/turno e Início:** preencher atribuição técnica/turno por fluxo próprio e criar contrato de resumo diário; não ligar permissões para fabricar dados.
5. **Assinaturas/contadores:** acrescentar payload consistente de assinaturas e pendências/histórico, sem ampliar permissões como workaround.

## Evidências no código

- `backend/node-api/src/modules/auth/capability-catalog.ts`, `permission-catalog.ts`, `capability-matrix.ts`, `permission-policy.ts`, `auth.repository.ts`.
- `backend/node-api/src/modules/admin/admin.service.ts` e `admin.repository.ts` calculam a matriz do TI.
- `backend/node-api/src/modules/operations/operations.routes.ts`, `operations.controller.ts`, `operations.repository.ts` (melhorias/OS); `monitoring.routes.ts` (ocorrências); `catalog.routes.ts` (ativos/parâmetros).
- `frontend-gestor/src/tecnico-v18/api/tecnico.ts`, `components/layout.tsx`, `pages/MinhasOS.tsx`, `pages/OrdemDetalhe.tsx`, `pages/Equipamento.tsx`, `pages/Planos.tsx`, `pages/Historico.tsx` e `components/modals.tsx`.
- Banco consultado em transação `READ ONLY`: `platform.current_permission_policy()`, `platform.feature_catalog`, `iam.capabilities`, `iam.roles`, `iam.role_capabilities`, `iam.user_roles`, `iam.user_capabilities`, `iam.users`, `iam.user_technical_assignments`.
