BEGIN;

INSERT INTO iam.capabilities(code,name,description,module,parent_code,ui_metadata)
VALUES
  ('access.patch.admin.configuration.workflow_policy',
   'Aplicar política imediata de validação',
   'Aplica no ato a política de validação e segregação liberada no plano da empresa.',
   'Configurações','admin.configuration.manage',
   '{"grupo":"Configurações","acao":"Operação","impacto":"Aplica política de validação e segregação sem rascunho ou publicação manual.","critico":false,"dependencias":[],"feature":"MOTOR_LIMITADO"}'::jsonb),
  ('access.post.platform.support_requests',
   'Solicitar suporte à Plataforma',
   'Abre chamado do tenant para a equipe da Plataforma.',
   'Empresa','admin.governance.manage',
   '{"grupo":"Empresa","acao":"Cadastro","impacto":"Abre chamado de suporte para a equipe da Plataforma.","critico":false,"dependencias":[],"feature":"SUPORTE"}'::jsonb),
  ('access.get.platform.my_support_requests',
   'Consultar chamados de suporte',
   'Consulta chamados abertos pelo tenant autenticado.',
   'Empresa','admin.governance.read',
   '{"grupo":"Empresa","acao":"Consulta","impacto":"Consulta chamados abertos pela empresa atual.","critico":false,"dependencias":[],"feature":"SUPORTE"}'::jsonb)
ON CONFLICT (code) DO UPDATE
SET name=EXCLUDED.name,description=EXCLUDED.description,module=EXCLUDED.module,
    parent_code=EXCLUDED.parent_code,ui_metadata=EXCLUDED.ui_metadata,
    status='ACTIVE',updated_at=clock_timestamp();

INSERT INTO iam.role_capabilities(tenant_id,role_id,capability_id,effect,conditions)
SELECT parent_grant.tenant_id,parent_grant.role_id,new_capability.id,'ALLOW',parent_grant.conditions
FROM iam.capabilities new_capability
JOIN iam.capabilities parent ON parent.code=new_capability.parent_code
JOIN iam.role_capabilities parent_grant ON parent_grant.capability_id=parent.id
WHERE new_capability.code IN (
  'access.patch.admin.configuration.workflow_policy',
  'access.post.platform.support_requests',
  'access.get.platform.my_support_requests'
)
  AND parent_grant.effect='ALLOW'
ON CONFLICT (tenant_id,role_id,capability_id) DO NOTHING;

COMMIT;
