DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM platform.platform_operators
    WHERE must_change_password
  ) THEN
    RAISE EXCEPTION 'Revert 0077 bloqueado: finalize ou revogue a troca pendente da senha de quebra-vidro antes de remover o estado.';
  END IF;
END;
$$;

DROP FUNCTION platform.complete_platform_password_change(uuid, text, text);
DROP FUNCTION platform.platform_password_change_required(uuid);
DROP FUNCTION platform.consume_platform_login_password(uuid);
DROP FUNCTION platform.create_break_glass_operator(text, text, text, text);
ALTER TABLE platform.platform_operators DROP CONSTRAINT platform_operator_temporary_password_state_check;
ALTER TABLE platform.platform_operators
  DROP COLUMN temporary_password_used_at,
  DROP COLUMN temporary_password_expires_at,
  DROP COLUMN must_change_password;
