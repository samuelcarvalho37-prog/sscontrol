BEGIN;

-- O criador da solicitação é SECURITY DEFINER e precisa validar o usuário da sessão.
GRANT EXECUTE ON FUNCTION platform.current_user_id()
  TO vorqix_platform_support_writer;

COMMIT;
