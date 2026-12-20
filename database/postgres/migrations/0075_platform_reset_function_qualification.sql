BEGIN;

CREATE OR REPLACE FUNCTION platform.reset_console_tenant_initial_admin(
  p_operator_id uuid,
  p_tenant_id uuid,
  p_password_hash text,
  p_request_id text
)
RETURNS TABLE(user_id uuid, employee_number text, user_name text, email text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, platform, iam, pg_temp
AS $$
DECLARE
  tenant_status text;
  target_user iam.users%ROWTYPE;
  revoked_sessions integer;
BEGIN
  IF p_operator_id IS NULL OR p_tenant_id IS NULL
     OR p_password_hash IS NULL OR length(p_password_hash) < 32
     OR p_request_id IS NULL OR length(p_request_id) NOT BETWEEN 1 AND 160 THEN
    RAISE EXCEPTION 'Dados para redefinir o acesso TI inválidos.' USING ERRCODE = '22023';
  END IF;

  PERFORM pg_advisory_xact_lock(1649959237, hashtext(p_tenant_id::text));

  SELECT status INTO tenant_status
  FROM platform.tenants
  WHERE id = p_tenant_id AND deleted_at IS NULL;
  IF NOT FOUND OR tenant_status <> 'ACTIVE' THEN
    RAISE EXCEPTION 'A empresa não está ativa; o acesso TI não foi alterado.' USING ERRCODE = 'P0002';
  END IF;

  SELECT account.* INTO target_user
  FROM iam.users account
  JOIN iam.user_roles link
    ON link.tenant_id = account.tenant_id AND link.user_id = account.id
  JOIN iam.roles role
    ON role.tenant_id = link.tenant_id AND role.id = link.role_id
  WHERE account.tenant_id = p_tenant_id
    AND account.deleted_at IS NULL
    AND account.metadata ->> 'created_by_platform' = 'true'
    AND account.metadata ->> 'initial_access' = 'true'
    AND role.code = 'ADMIN'
    AND role.status = 'ACTIVE'
    AND role.deleted_at IS NULL
    AND link.valid_from <= clock_timestamp()
    AND (link.valid_until IS NULL OR link.valid_until > clock_timestamp())
  ORDER BY account.created_at ASC
  LIMIT 1
  FOR UPDATE OF account;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'A empresa não tem um acesso TI inicial elegível para redefinição.' USING ERRCODE = 'P0002';
  END IF;

  UPDATE iam.credentials AS credential
  SET algorithm = 'ARGON2ID', password_hash = p_password_hash,
      legacy_hash = NULL, legacy_algorithm = NULL,
      legacy_migration_status = 'REHASHED', revoked_at = NULL,
      updated_at = clock_timestamp()
  WHERE credential.tenant_id = p_tenant_id AND credential.user_id = target_user.id
    AND credential.credential_type = 'PASSWORD';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'A credencial de senha do TI não existe; nenhum acesso foi alterado.' USING ERRCODE = 'P0002';
  END IF;

  UPDATE iam.users AS account
  SET first_access_required = true,
      password_changed_at = clock_timestamp(),
      failed_login_attempts = 0,
      locked_until = NULL,
      recovery_reference = NULL,
      recovery_requested_at = NULL,
      status = CASE WHEN status = 'BLOCKED' THEN 'ACTIVE' ELSE status END,
      updated_at = clock_timestamp()
  WHERE account.tenant_id = p_tenant_id AND account.id = target_user.id;

  UPDATE iam.sessions AS session
  SET status = 'REVOKED', revoked_at = clock_timestamp(),
      revocation_reason = 'PLATFORM_INITIAL_ADMIN_PASSWORD_RESET'
  WHERE session.tenant_id = p_tenant_id AND session.user_id = target_user.id
    AND session.status = 'ACTIVE' AND session.expires_at > clock_timestamp();
  GET DIAGNOSTICS revoked_sessions = ROW_COUNT;

  INSERT INTO platform.platform_audit_events
    (operator_id, action, entity_type, entity_id, tenant_id, request_id, before_state, after_state)
  VALUES (
    p_operator_id, 'PLATFORM_TENANT_INITIAL_ADMIN_PASSWORD_RESET', 'IAM_USER', target_user.id::text,
    p_tenant_id, p_request_id,
    jsonb_build_object('employee_number', target_user.employee_number, 'email', target_user.email),
    jsonb_build_object('profile', 'ADMIN', 'first_access_required', true, 'sessions_revoked', revoked_sessions)
  );

  RETURN QUERY SELECT target_user.id, target_user.employee_number, target_user.name, target_user.email;
END;
$$;

ALTER FUNCTION platform.reset_console_tenant_initial_admin(uuid, uuid, text, text)
  OWNER TO vorqix_platform_support_writer;
REVOKE ALL ON FUNCTION platform.reset_console_tenant_initial_admin(uuid, uuid, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION platform.reset_console_tenant_initial_admin(uuid, uuid, text, text)
  TO fab_control_runtime;

COMMIT;
