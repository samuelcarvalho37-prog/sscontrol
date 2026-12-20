BEGIN;

CREATE POLICY credentials_platform_writer_reset_read
  ON iam.credentials FOR SELECT TO vorqix_platform_support_writer
  USING (true);
CREATE POLICY sessions_platform_writer_reset_read
  ON iam.sessions FOR SELECT TO vorqix_platform_support_writer
  USING (true);

COMMIT;
