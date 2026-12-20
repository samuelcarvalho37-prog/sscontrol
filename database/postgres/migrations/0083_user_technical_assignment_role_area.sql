BEGIN;

-- O cargo e a atribuição do usuário precisam pertencer à mesma área técnica.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid='iam.technical_roles'::regclass
      AND conname='technical_roles_tenant_area_id_id_key'
  ) THEN
    ALTER TABLE iam.technical_roles
      ADD CONSTRAINT technical_roles_tenant_area_id_id_key
      UNIQUE (tenant_id, technical_area_id, id);
  END IF;
END
$$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid='iam.user_technical_assignments'::regclass
      AND conname='user_technical_assignments_role_area_fk'
  ) THEN
    ALTER TABLE iam.user_technical_assignments
      ADD CONSTRAINT user_technical_assignments_role_area_fk
      FOREIGN KEY (tenant_id, technical_area_id, technical_role_id)
      REFERENCES iam.technical_roles (tenant_id, technical_area_id, id)
      NOT VALID;
  END IF;
END
$$;

COMMIT;
