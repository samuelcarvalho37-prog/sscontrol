BEGIN;

ALTER TABLE platform.platform_operators
  ADD COLUMN must_change_password boolean NOT NULL DEFAULT false,
  ADD COLUMN temporary_password_expires_at timestamptz,
  ADD COLUMN temporary_password_used_at timestamptz;

ALTER TABLE platform.platform_operators
  ADD CONSTRAINT platform_operator_temporary_password_state_check
  CHECK (
    (must_change_password AND temporary_password_expires_at IS NOT NULL)
    OR (NOT must_change_password AND temporary_password_expires_at IS NULL AND temporary_password_used_at IS NULL)
  );

CREATE OR REPLACE FUNCTION platform.create_break_glass_operator(
  p_login_name text,
  p_display_name text,
  p_password_hash text,
  p_totp_secret_ciphertext text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, platform
AS $$
DECLARE
  created_id uuid;
BEGIN
  IF p_login_name IS NULL OR lower(trim(p_login_name)) !~ '^[^\s@]{3,120}$'
     OR p_display_name IS NULL OR length(trim(p_display_name)) NOT BETWEEN 2 AND 120
     OR p_password_hash IS NULL OR length(p_password_hash) < 20
     OR p_totp_secret_ciphertext IS NULL OR length(p_totp_secret_ciphertext) < 20 THEN
    RAISE EXCEPTION 'Dados do quebra-vidro inválidos.' USING ERRCODE = '22023';
  END IF;

  INSERT INTO platform.platform_operators (
    login_name, display_name, password_hash, totp_secret_ciphertext,
    must_change_password, temporary_password_expires_at
  ) VALUES (
    lower(trim(p_login_name)), trim(p_display_name), p_password_hash,
    p_totp_secret_ciphertext, true, clock_timestamp() + interval '20 minutes'
  ) RETURNING id INTO created_id;

  UPDATE platform.platform_sessions
     SET status = 'REVOKED', revoked_at = clock_timestamp()
   WHERE status = 'ACTIVE';

  INSERT INTO platform.platform_audit_events (
    operator_id, action, entity_type, entity_id, before_state, after_state
  ) VALUES (
    created_id, 'PLATFORM_BREAK_GLASS_OPERATOR_CREATED', 'PLATFORM_OPERATOR', created_id::text,
    jsonb_build_object('active_sessions_revoked', true),
    jsonb_build_object('temporary_password_expires_in_minutes', 20, 'change_required', true)
  );

  RETURN created_id;
END;
$$;

CREATE OR REPLACE FUNCTION platform.consume_platform_login_password(p_operator_id uuid)
RETURNS TABLE (accepted boolean, password_change_required boolean)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, platform
AS $$
DECLARE
  required_change boolean;
  expires_at timestamptz;
  used_at timestamptz;
BEGIN
  SELECT operator.must_change_password,
         operator.temporary_password_expires_at,
         operator.temporary_password_used_at
    INTO required_change, expires_at, used_at
    FROM platform.platform_operators operator
   WHERE operator.id = p_operator_id
   FOR UPDATE;

  IF NOT FOUND THEN
    RETURN QUERY SELECT false, false;
    RETURN;
  END IF;

  IF NOT required_change THEN
    RETURN QUERY SELECT true, false;
    RETURN;
  END IF;

  IF expires_at IS NULL OR expires_at <= clock_timestamp() OR used_at IS NOT NULL THEN
    RETURN QUERY SELECT false, true;
    RETURN;
  END IF;

  UPDATE platform.platform_operators
     SET temporary_password_used_at = clock_timestamp(), updated_at = clock_timestamp()
   WHERE id = p_operator_id AND must_change_password AND temporary_password_used_at IS NULL;

  RETURN QUERY SELECT FOUND, true;
END;
$$;

CREATE OR REPLACE FUNCTION platform.platform_password_change_required(p_operator_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, platform
AS $$
  SELECT COALESCE((
    SELECT operator.must_change_password
    FROM platform.platform_operators operator
    WHERE operator.id = p_operator_id AND operator.status = 'ACTIVE'
  ), false)
$$;

CREATE OR REPLACE FUNCTION platform.complete_platform_password_change(
  p_operator_id uuid,
  p_password_hash text,
  p_current_session_hash text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, platform
AS $$
DECLARE
  changed boolean := false;
BEGIN
  IF p_password_hash IS NULL OR length(p_password_hash) < 20
     OR p_current_session_hash IS NULL OR length(p_current_session_hash) <> 64 THEN
    RAISE EXCEPTION 'Dados de troca de senha inválidos.' USING ERRCODE = '22023';
  END IF;

  UPDATE platform.platform_operators
     SET password_hash = p_password_hash,
         must_change_password = false,
         temporary_password_expires_at = NULL,
         temporary_password_used_at = NULL,
         updated_at = clock_timestamp()
   WHERE id = p_operator_id
     AND status = 'ACTIVE'
     AND must_change_password
     AND temporary_password_used_at IS NOT NULL
     AND temporary_password_expires_at > clock_timestamp();
  changed := FOUND;
  IF NOT changed THEN RETURN false; END IF;

  UPDATE platform.platform_sessions
     SET status = 'REVOKED', revoked_at = clock_timestamp()
   WHERE operator_id = p_operator_id
     AND status = 'ACTIVE'
     AND token_hash_sha256 <> p_current_session_hash;

  INSERT INTO platform.platform_audit_events (
    operator_id, action, entity_type, entity_id, after_state
  ) VALUES (
    p_operator_id, 'PLATFORM_BREAK_GLASS_PASSWORD_CHANGED', 'PLATFORM_OPERATOR', p_operator_id::text,
    jsonb_build_object('change_required', false, 'other_sessions_revoked', true)
  );

  RETURN true;
END;
$$;

ALTER FUNCTION platform.create_break_glass_operator(text, text, text, text) OWNER TO vorqix_platform_auth;
ALTER FUNCTION platform.consume_platform_login_password(uuid) OWNER TO vorqix_platform_auth;
ALTER FUNCTION platform.platform_password_change_required(uuid) OWNER TO vorqix_platform_auth;
ALTER FUNCTION platform.complete_platform_password_change(uuid, text, text) OWNER TO vorqix_platform_auth;

REVOKE ALL ON FUNCTION platform.create_break_glass_operator(text, text, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION platform.consume_platform_login_password(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION platform.platform_password_change_required(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION platform.complete_platform_password_change(uuid, text, text) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION platform.create_break_glass_operator(text, text, text, text) TO CURRENT_USER;
GRANT EXECUTE ON FUNCTION platform.consume_platform_login_password(uuid) TO fab_control_runtime;
GRANT EXECUTE ON FUNCTION platform.platform_password_change_required(uuid) TO fab_control_runtime;
GRANT EXECUTE ON FUNCTION platform.complete_platform_password_change(uuid, text, text) TO fab_control_runtime;

COMMIT;
