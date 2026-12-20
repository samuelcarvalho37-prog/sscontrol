BEGIN;

-- A fila do Técnico inclui as OS elegíveis; escopo de ativo continua filtrado pela API.
INSERT INTO iam.role_capabilities (tenant_id, role_id, capability_id, effect)
SELECT role.tenant_id, role.id, capability.id, 'ALLOW'
FROM iam.roles role
JOIN iam.capabilities capability ON capability.code = 'maintenance.work-orders.read'
WHERE role.code = 'TECNICO'
  AND role.status = 'ACTIVE'
  AND role.deleted_at IS NULL
  AND capability.status = 'ACTIVE'
ON CONFLICT (tenant_id, role_id, capability_id) DO NOTHING;

COMMIT;
