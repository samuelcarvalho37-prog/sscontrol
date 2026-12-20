BEGIN;

GRANT SELECT (tenant_id, user_id, credential_type)
  ON iam.credentials TO vorqix_platform_support_writer;
GRANT UPDATE (algorithm, password_hash, legacy_hash, legacy_algorithm,
              legacy_migration_status, revoked_at, updated_at)
  ON iam.credentials TO vorqix_platform_support_writer;
CREATE POLICY credentials_platform_writer_reset
  ON iam.credentials FOR UPDATE TO vorqix_platform_support_writer
  USING (true) WITH CHECK (true);

GRANT UPDATE (first_access_required, password_changed_at, failed_login_attempts,
              locked_until, recovery_reference, recovery_requested_at, status, updated_at)
  ON iam.users TO vorqix_platform_support_writer;

GRANT SELECT (tenant_id, user_id, status, expires_at)
  ON iam.sessions TO vorqix_platform_support_writer;
GRANT UPDATE (status, revoked_at, revocation_reason)
  ON iam.sessions TO vorqix_platform_support_writer;
CREATE POLICY sessions_platform_writer_reset
  ON iam.sessions FOR UPDATE TO vorqix_platform_support_writer
  USING (true) WITH CHECK (true);

COMMIT;
