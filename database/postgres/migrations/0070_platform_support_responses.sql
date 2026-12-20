BEGIN;

ALTER TABLE platform.support_requests
  ADD COLUMN response_note text,
  ADD COLUMN responded_at timestamptz,
  ADD CONSTRAINT support_requests_response_note_length
    CHECK (response_note IS NULL OR char_length(response_note) BETWEEN 1 AND 4000),
  ADD CONSTRAINT support_requests_response_timestamp_pair
    CHECK ((response_note IS NULL) = (responded_at IS NULL));

DROP FUNCTION platform.list_console_support_requests();
CREATE FUNCTION platform.list_console_support_requests()
RETURNS TABLE (
  request_id uuid, tenant_id uuid, tenant_name text, requester_id uuid,
  topic text, module text, summary text, technical_context text,
  request_id_header text, status text, created_at timestamptz,
  updated_at timestamptz, scheduled_at timestamptz, service_mode text,
  response_note text, responded_at timestamptz
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, platform
AS $$
  SELECT request.id, request.tenant_id, tenant.display_name, request.requester_id,
         request.topic, request.module, request.summary, request.technical_context,
         request.request_id, request.status, request.created_at, request.updated_at,
         request.scheduled_at, request.service_mode, request.response_note, request.responded_at
  FROM platform.support_requests request
  JOIN platform.tenants tenant ON tenant.id = request.tenant_id
  ORDER BY CASE request.status WHEN 'OPEN' THEN 0 WHEN 'IN_PROGRESS' THEN 1
           WHEN 'WAITING_CUSTOMER' THEN 2 ELSE 3 END, request.created_at DESC
  LIMIT 500
$$;

DROP FUNCTION platform.update_console_support_request(uuid, uuid, text, timestamptz, text, text);
CREATE FUNCTION platform.update_console_support_request(
  p_operator_id uuid,
  p_request_id uuid,
  p_status text,
  p_scheduled_at timestamptz,
  p_service_mode text,
  p_request_id_header text,
  p_response_note text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, platform
AS $$
DECLARE
  before_row platform.support_requests%ROWTYPE;
  next_response text;
  response_time timestamptz;
BEGIN
  IF p_status NOT IN ('OPEN', 'IN_PROGRESS', 'WAITING_CUSTOMER', 'RESOLVED', 'CLOSED')
     OR p_service_mode NOT IN ('REMOTE', 'ONSITE')
     OR (p_response_note IS NOT NULL AND char_length(btrim(p_response_note)) NOT BETWEEN 1 AND 4000) THEN
    RETURN false;
  END IF;
  IF p_status = 'IN_PROGRESS' AND p_scheduled_at IS NOT NULL
     AND p_scheduled_at <= clock_timestamp() THEN
    RAISE EXCEPTION 'O horário agendado deve estar no futuro.' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO before_row FROM platform.support_requests WHERE id = p_request_id FOR UPDATE;
  IF NOT FOUND OR before_row.status = 'CLOSED' THEN RETURN false; END IF;

  next_response := CASE WHEN p_response_note IS NULL THEN before_row.response_note ELSE btrim(p_response_note) END;
  response_time := CASE WHEN p_response_note IS NULL THEN before_row.responded_at ELSE clock_timestamp() END;
  UPDATE platform.support_requests
     SET status = p_status, scheduled_at = p_scheduled_at,
         service_mode = p_service_mode, updated_at = clock_timestamp(),
         response_note = next_response, responded_at = response_time,
         resolved_at = CASE WHEN p_status IN ('RESOLVED', 'CLOSED')
                            THEN clock_timestamp() ELSE NULL END
   WHERE id = p_request_id;
  INSERT INTO platform.platform_audit_events
    (operator_id, action, entity_type, entity_id, tenant_id, request_id, before_state, after_state)
  VALUES (
    p_operator_id, 'PLATFORM_SUPPORT_REQUEST_UPDATED', 'SUPPORT_REQUEST',
    p_request_id::text, before_row.tenant_id, p_request_id_header,
    jsonb_build_object('status', before_row.status, 'scheduled_at', before_row.scheduled_at,
                       'service_mode', before_row.service_mode, 'response_note', before_row.response_note),
    jsonb_build_object('status', p_status, 'scheduled_at', p_scheduled_at,
                       'service_mode', p_service_mode, 'response_note', next_response)
  );
  RETURN true;
END;
$$;

ALTER FUNCTION platform.list_console_support_requests() OWNER TO vorqix_platform_reader;
ALTER FUNCTION platform.update_console_support_request(uuid, uuid, text, timestamptz, text, text, text)
  OWNER TO vorqix_platform_support_writer;
GRANT UPDATE (response_note, responded_at) ON platform.support_requests TO vorqix_platform_support_writer;
REVOKE ALL ON FUNCTION platform.list_console_support_requests() FROM PUBLIC;
REVOKE ALL ON FUNCTION platform.update_console_support_request(uuid, uuid, text, timestamptz, text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION platform.list_console_support_requests() TO fab_control_runtime;
GRANT EXECUTE ON FUNCTION platform.update_console_support_request(uuid, uuid, text, timestamptz, text, text, text) TO fab_control_runtime;

COMMIT;
