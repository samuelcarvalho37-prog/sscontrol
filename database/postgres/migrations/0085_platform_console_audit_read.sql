BEGIN;

CREATE POLICY platform_operators_reader_display_scope
  ON platform.platform_operators
  FOR SELECT TO vorqix_platform_reader
  USING (true);
GRANT SELECT (id, display_name) ON platform.platform_operators TO vorqix_platform_reader;

CREATE FUNCTION platform.list_console_audit_events(p_limit integer DEFAULT 100)
RETURNS TABLE (
  event_id uuid,
  action text,
  entity_type text,
  entity_id text,
  tenant_id uuid,
  tenant_name text,
  operator_name text,
  request_id text,
  created_at timestamptz
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, platform
AS $$
  SELECT event.id, event.action, event.entity_type, event.entity_id,
         event.tenant_id, tenant.display_name, operator.display_name,
         event.request_id, event.created_at
  FROM platform.platform_audit_events event
  LEFT JOIN platform.tenants tenant ON tenant.id = event.tenant_id
  LEFT JOIN platform.platform_operators operator ON operator.id = event.operator_id
  ORDER BY event.created_at DESC, event.id DESC
  LIMIT LEAST(GREATEST(COALESCE(p_limit, 100), 1), 200)
$$;

ALTER FUNCTION platform.list_console_audit_events(integer) OWNER TO vorqix_platform_reader;
REVOKE ALL ON FUNCTION platform.list_console_audit_events(integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION platform.list_console_audit_events(integer) TO fab_control_runtime;

COMMIT;
