BEGIN;

-- Completa o catálogo comercial que já é consumido pelo TI e pela política de acesso.
INSERT INTO platform.feature_catalog (code, name, description, module)
VALUES
  ('ATIVOS', 'Ativos e componentes', 'Cadastro, consulta e histórico técnico de ativos e componentes.', 'CMMS'),
  ('MATERIAIS', 'Materiais e estoque', 'Consulta e gestão de materiais e estoque de manutenção.', 'CMMS'),
  ('PARAMETROS', 'Parâmetros e leituras', 'Parâmetros técnicos, limites e leituras operacionais.', 'CMMS'),
  ('PLANOS', 'Planos de manutenção', 'Planos recorrentes e programação de ordens de serviço.', 'MANUTENCAO'),
  ('SUPORTE', 'Suporte da Plataforma', 'Chamados e respostas de suporte entre empresa e Plataforma.', 'SUPORTE')
ON CONFLICT (code) DO UPDATE
SET name=EXCLUDED.name, description=EXCLUDED.description, module=EXCLUDED.module,
    status='ACTIVE', updated_at=clock_timestamp()
WHERE platform.feature_catalog.status <> 'RETIRED';

-- Plano Completo inclui as features adicionadas nesta reconciliação.
INSERT INTO platform.commercial_plan_features (commercial_plan_id, feature_id, enabled)
SELECT plan.id, feature.id, true
FROM platform.commercial_plans plan
CROSS JOIN platform.feature_catalog feature
WHERE plan.code='COMPLETO'
  AND plan.status='ACTIVE'
  AND feature.code IN ('ATIVOS','MATERIAIS','PARAMETROS','PLANOS','SUPORTE')
  AND feature.status='ACTIVE'
ON CONFLICT (commercial_plan_id, feature_id)
DO UPDATE SET enabled=true;

-- Alinha metadados legados de rota com o catálogo de features real.
UPDATE iam.capabilities capability
SET ui_metadata = capability.ui_metadata || jsonb_build_object('feature', mapped.feature_code),
    updated_at=clock_timestamp()
FROM (
  SELECT 'ATIVOS'::text AS feature_code, 'access.get.cmms.assets%'::text AS pattern
  UNION ALL SELECT 'ATIVOS', 'access.post.cmms.assets%'
  UNION ALL SELECT 'ATIVOS', 'access.patch.cmms.assets%'
  UNION ALL SELECT 'ATIVOS', 'access.get.cmms.components%'
  UNION ALL SELECT 'ATIVOS', 'access.post.cmms.components%'
  UNION ALL SELECT 'ATIVOS', 'access.patch.cmms.components%'
  UNION ALL SELECT 'MATERIAIS', 'access.get.cmms.materials%'
  UNION ALL SELECT 'MATERIAIS', 'access.post.cmms.materials%'
  UNION ALL SELECT 'MATERIAIS', 'access.patch.cmms.materials%'
  UNION ALL SELECT 'PARAMETROS', 'access.%cmms.parameters%'
  UNION ALL SELECT 'PARAMETROS', 'access.%parameter_action_requests%'
  UNION ALL SELECT 'PLANOS', 'access.%maintenance.plans%'
) mapped
WHERE capability.code LIKE mapped.pattern
  AND capability.ui_metadata->>'feature' IS DISTINCT FROM mapped.feature_code;

UPDATE iam.capabilities
SET ui_metadata=ui_metadata || jsonb_build_object('feature','PARAMETROS')
WHERE code='access.post.cmms.assets.assetId.readings';

-- Leitura de melhorias é separada da permissão de gestão de OS.
INSERT INTO iam.capabilities (code, name, description, module, parent_code, ui_metadata)
VALUES (
  'access.get.maintenance.improvement_requests',
  'Consultar melhorias próprias e da equipe',
  'Técnicos consultam suas melhorias; PCM consulta a fila da equipe.',
  'Melhorias',
  'maintenance.improvements.read',
  '{"grupo":"Melhorias","acao":"Consulta","impacto":"Técnicos consultam suas melhorias; PCM consulta a fila da equipe.","critico":false,"dependencias":[],"feature":"ORDENS_SERVICO","reconciliacao":"CATALOGO_CANONICO"}'::jsonb
)
ON CONFLICT (code) DO UPDATE
SET name=EXCLUDED.name, description=EXCLUDED.description, module=EXCLUDED.module,
    parent_code=EXCLUDED.parent_code,
    ui_metadata=iam.capabilities.ui_metadata || EXCLUDED.ui_metadata;

INSERT INTO iam.capabilities (code, name, description, module, parent_code, ui_metadata)
VALUES (
  'access.get.maintenance.asset_documents',
  'Consultar documentos dos equipamentos',
  'Consulta documentos vigentes somente para equipamentos no escopo autorizado.',
  'Documentos',
  'admin.governance.read',
  '{"grupo":"Documentos","acao":"Consulta","impacto":"Consulta documentos vigentes somente para equipamentos no escopo autorizado.","critico":false,"dependencias":[],"feature":"DOCUMENTOS","reconciliacao":"CATALOGO_CANONICO"}'::jsonb
), (
  'access.get.maintenance.asset_documents.documentId.file',
  'Abrir documentos dos equipamentos',
  'Abre o arquivo vigente após validar o escopo autorizado do equipamento.',
  'Documentos',
  'admin.governance.read',
  '{"grupo":"Documentos","acao":"Consulta","impacto":"Abre o arquivo vigente após validar o escopo autorizado do equipamento.","critico":false,"dependencias":[],"feature":"DOCUMENTOS","reconciliacao":"CATALOGO_CANONICO"}'::jsonb
)
ON CONFLICT (code) DO UPDATE
SET name=EXCLUDED.name, description=EXCLUDED.description, module=EXCLUDED.module,
    parent_code=EXCLUDED.parent_code,
    ui_metadata=iam.capabilities.ui_metadata || EXCLUDED.ui_metadata;

-- Mantém o ID legado de consulta de melhorias, mas passa a exigi-lo por acesso próprio.
UPDATE iam.capabilities
SET parent_code='maintenance.improvements.read',
    ui_metadata=ui_metadata || jsonb_build_object(
      'grupo','Melhorias','acao','Consulta','feature','ORDENS_SERVICO',
      'reconciliacao','CATALOGO_CANONICO'
    )
WHERE code='access.get.maintenance.improvement_requests';

ALTER TABLE maintenance.improvement_requests
  ADD COLUMN IF NOT EXISTS gain_summary text;
ALTER TABLE maintenance.improvement_requests
  ADD CONSTRAINT improvement_requests_gain_summary_check
  CHECK (gain_summary IS NULL OR length(btrim(gain_summary)) BETWEEN 3 AND 2000) NOT VALID;
ALTER TABLE maintenance.improvement_requests
  VALIDATE CONSTRAINT improvement_requests_gain_summary_check;

-- Código histórico sem rota operacional: preservado para compatibilidade, sem ser exposto como toggle.
UPDATE iam.capabilities
SET ui_metadata=ui_metadata || jsonb_build_object(
      'reconciliacao','LEGADO_SEM_ROTA_API',
      'motivo','A abertura de workspace não concede dados nem ações; cada rota segue protegida por sua capability específica.'
    )
WHERE code='workspace.pcm.open';

COMMIT;
