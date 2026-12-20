BEGIN;

-- Habilita a operação cotidiana sem remover os limites por usuário, escopo ou plano.
WITH operator_roles AS (
  SELECT role.tenant_id, role.id AS role_id
  FROM iam.roles role
  WHERE role.code IN ('OPERATOR', 'OPERADOR', 'PRODUCAO')
    AND role.status = 'ACTIVE'
    AND role.deleted_at IS NULL
), operational_capabilities(code) AS (
  VALUES
    ('cmms.structure.read'),
    ('cmms.assets.read'),
    ('maintenance.work-orders.read'),
    ('maintenance.executions.read'),
    ('maintenance.executions.perform'),
    ('maintenance.checklists.read'),
    ('maintenance.plans.read'),
    ('maintenance.occurrences.read'),
    ('maintenance.occurrences.report'),
    ('maintenance.stops.read'),
    ('maintenance.shared.read'),
    ('workflow.notifications.read')
)
INSERT INTO iam.role_capabilities (tenant_id, role_id, capability_id, effect)
SELECT role.tenant_id, role.role_id, capability.id, 'ALLOW'
FROM operator_roles role
CROSS JOIN operational_capabilities requested
JOIN iam.capabilities capability
  ON capability.code = requested.code
 AND capability.status = 'ACTIVE'
ON CONFLICT (tenant_id, role_id, capability_id)
DO UPDATE SET effect = 'ALLOW';

COMMIT;
