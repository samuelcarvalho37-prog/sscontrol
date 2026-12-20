BEGIN;

INSERT INTO iam.capabilities(code,name,description,module,parent_code,ui_metadata)
VALUES (
  'access.post.maintenance.work_orders.workOrderId.promote_to_plan',
  'Promover OS encerrada para plano',
  'Cria um plano recorrente a partir de uma OS encerrada, sem duplicar a promoção.',
  'Planos de manutenção',
  'maintenance.plans.manage',
  '{"grupo":"Planos de manutenção","acao":"Conversão","impacto":"Cria um plano recorrente a partir de uma OS encerrada, sem duplicar a promoção.","critico":true,"dependencias":[],"feature":"GESTAO_TECNICA"}'::jsonb
)
ON CONFLICT(code) DO UPDATE
SET name=EXCLUDED.name,
    description=EXCLUDED.description,
    module=EXCLUDED.module,
    parent_code=EXCLUDED.parent_code,
    ui_metadata=EXCLUDED.ui_metadata;

UPDATE iam.capabilities
SET description='Cria um plano de manutenção a partir de uma ordem de serviço encerrada.',
    ui_metadata=jsonb_set(ui_metadata,'{impacto}',to_jsonb('Cria um plano de manutenção a partir de uma ordem de serviço encerrada.'::text),true)
WHERE code='access.post.maintenance.plans';

UPDATE iam.capabilities
SET description='Publica um plano cuja origem, ativo, frequência e programação foram validados.',
    ui_metadata=jsonb_set(ui_metadata,'{impacto}',to_jsonb('Publica um plano cuja origem, ativo, frequência e programação foram validados.'::text),true)
WHERE code='access.post.maintenance.plans.planId.publish';

INSERT INTO iam.role_capabilities(tenant_id,role_id,capability_id,effect,conditions,granted_by)
SELECT permission.tenant_id,permission.role_id,target.id,permission.effect,permission.conditions,permission.granted_by
FROM iam.capabilities target
JOIN iam.capabilities parent ON parent.code=target.parent_code
JOIN iam.role_capabilities permission ON permission.capability_id=parent.id
JOIN iam.roles role ON role.tenant_id=permission.tenant_id AND role.id=permission.role_id
WHERE target.code='access.post.maintenance.work_orders.workOrderId.promote_to_plan'
  AND role.status='ACTIVE'
  AND role.deleted_at IS NULL
  AND role.code NOT IN ('GESTOR_TECNICO','OPERADOR')
  AND permission.effect='ALLOW'
ON CONFLICT(tenant_id,role_id,capability_id) DO NOTHING;

INSERT INTO iam.user_capabilities(tenant_id,user_id,capability_id,effect,conditions,valid_from,valid_until,granted_by)
SELECT permission.tenant_id,permission.user_id,target.id,permission.effect,permission.conditions,
       permission.valid_from,permission.valid_until,permission.granted_by
FROM iam.capabilities target
JOIN iam.capabilities parent ON parent.code=target.parent_code
JOIN iam.user_capabilities permission ON permission.capability_id=parent.id
WHERE target.code='access.post.maintenance.work_orders.workOrderId.promote_to_plan'
  AND permission.effect='ALLOW'
ON CONFLICT DO NOTHING;

COMMIT;
