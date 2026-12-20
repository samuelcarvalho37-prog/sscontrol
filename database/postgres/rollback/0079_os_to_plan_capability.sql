BEGIN;

DELETE FROM iam.user_capabilities permission
USING iam.capabilities capability
WHERE permission.capability_id=capability.id
  AND capability.code='access.post.maintenance.work_orders.workOrderId.promote_to_plan';

DELETE FROM iam.role_capabilities permission
USING iam.capabilities capability
WHERE permission.capability_id=capability.id
  AND capability.code='access.post.maintenance.work_orders.workOrderId.promote_to_plan';

DELETE FROM iam.capabilities
WHERE code='access.post.maintenance.work_orders.workOrderId.promote_to_plan';

UPDATE iam.capabilities
SET description='Cria um plano vinculado a um checklist publicado.',
    ui_metadata=jsonb_set(ui_metadata,'{impacto}',to_jsonb('Cria um plano vinculado a um checklist publicado.'::text),true)
WHERE code='access.post.maintenance.plans';

UPDATE iam.capabilities
SET description='Publica o plano após validar checklist, ativo e disparo.',
    ui_metadata=jsonb_set(ui_metadata,'{impacto}',to_jsonb('Publica o plano após validar checklist, ativo e disparo.'::text),true)
WHERE code='access.post.maintenance.plans.planId.publish';

COMMIT;
