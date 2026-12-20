BEGIN;

-- A solicitação mantém uma revisão para invalidar pareceres quando o solicitante corrige o pedido.
ALTER TABLE maintenance.operational_occurrences
  ADD COLUMN request_revision integer NOT NULL DEFAULT 1
    CHECK (request_revision >= 1);

CREATE TABLE maintenance.shared_request_validations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES platform.tenants(id),
  occurrence_id uuid NOT NULL REFERENCES maintenance.operational_occurrences(id),
  request_revision integer NOT NULL CHECK (request_revision >= 1),
  area text NOT NULL CHECK (area IN ('QUALITY','SAFETY')),
  decision text NOT NULL CHECK (decision IN ('APPROVED','REJECTED')),
  user_id uuid NOT NULL REFERENCES iam.users(id),
  note text NOT NULL CHECK (length(note) BETWEEN 3 AND 4000),
  decided_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (tenant_id, occurrence_id, request_revision, area)
);

CREATE INDEX shared_request_validations_current
  ON maintenance.shared_request_validations(tenant_id, occurrence_id, request_revision, area);

ALTER TABLE maintenance.shared_request_validations ENABLE ROW LEVEL SECURITY;
ALTER TABLE maintenance.shared_request_validations FORCE ROW LEVEL SECURITY;
CREATE POLICY shared_request_validations_tenant
  ON maintenance.shared_request_validations
  USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
GRANT SELECT, INSERT ON maintenance.shared_request_validations TO fab_control_runtime;

CREATE OR REPLACE FUNCTION maintenance.shared_asset_visible(target_asset uuid, target_user uuid)
RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT EXISTS (
    SELECT 1 FROM cmms.assets asset
    JOIN cmms.lines line ON line.tenant_id=asset.tenant_id AND line.id=asset.line_id
    JOIN cmms.sectors sector ON sector.tenant_id=line.tenant_id AND sector.id=line.sector_id
    WHERE asset.id=target_asset AND asset.deleted_at IS NULL
      AND (
        EXISTS (
          SELECT 1 FROM iam.user_scope_assignments scope
          WHERE scope.tenant_id=asset.tenant_id AND scope.user_id=target_user AND scope.status='ACTIVE'
            AND (scope.scope_type='TENANT'
              OR (scope.scope_type='PLANT' AND scope.plant_id=sector.plant_id)
              OR (scope.scope_type='SECTOR' AND scope.sector_id=sector.id)
              OR (scope.scope_type='LINE' AND scope.line_id=line.id)
              OR (scope.scope_type='ASSET' AND scope.asset_id=asset.id))
        )
        OR (
          NOT EXISTS (SELECT 1 FROM iam.user_scope_assignments scope
            WHERE scope.tenant_id=asset.tenant_id AND scope.user_id=target_user AND scope.status='ACTIVE')
          AND EXISTS (
            SELECT 1 FROM iam.users user_account
            JOIN iam.user_roles user_role ON user_role.tenant_id=user_account.tenant_id
              AND user_role.user_id=user_account.id AND user_role.valid_from<=clock_timestamp()
              AND (user_role.valid_until IS NULL OR user_role.valid_until>clock_timestamp())
            JOIN iam.roles role ON role.tenant_id=user_role.tenant_id AND role.id=user_role.role_id
              AND role.status='ACTIVE' AND role.deleted_at IS NULL
            WHERE user_account.tenant_id=asset.tenant_id AND user_account.id=target_user
              AND user_account.status='ACTIVE' AND user_account.deleted_at IS NULL
              AND role.code IN ('PCM','QUALIDADE','PRODUCAO')
          )
        )
      )
  )
$$;
REVOKE ALL ON FUNCTION maintenance.shared_asset_visible(uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION maintenance.shared_asset_visible(uuid,uuid) TO fab_control_runtime;

COMMIT;
