BEGIN;

-- Habilita leitura e execução cotidiana do Técnico, mantendo os limites de
-- tenant, plano, atribuição técnica e escopo aplicados pelos serviços.
WITH technician_roles AS (
  SELECT role.tenant_id, role.id AS role_id
  FROM iam.roles role
  WHERE role.code = 'TECNICO'
    AND role.status = 'ACTIVE'
    AND role.deleted_at IS NULL
), operational_capabilities(code) AS (
  VALUES
    ('cmms.structure.read'),
    ('cmms.assets.read'),
    ('cmms.parameters.read'),
    ('cmms.readings.create'),
    ('maintenance.work-orders.read'),
    ('maintenance.executions.read'),
    ('maintenance.executions.perform'),
    ('maintenance.checklists.read'),
    ('maintenance.plans.read'),
    ('maintenance.occurrences.read'),
    ('maintenance.occurrences.report'),
    ('maintenance.improvements.read'),
    ('maintenance.asset-documents.read'),
    ('workflow.notifications.read')
)
INSERT INTO iam.role_capabilities (tenant_id, role_id, capability_id, effect)
SELECT technician.tenant_id, technician.role_id, capability.id, 'ALLOW'
FROM technician_roles technician
CROSS JOIN operational_capabilities requested
JOIN iam.capabilities capability
  ON capability.code = requested.code
 AND capability.status = 'ACTIVE'
ON CONFLICT (tenant_id, role_id, capability_id)
DO UPDATE SET effect = 'ALLOW';

COMMIT;
