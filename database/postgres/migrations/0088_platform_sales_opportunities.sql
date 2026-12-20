BEGIN;

CREATE TABLE platform.sales_opportunities (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_name text NOT NULL,
  contact_name text NOT NULL,
  contact_email text,
  city text NOT NULL DEFAULT '',
  state_code text NOT NULL DEFAULT '',
  plan_name text NOT NULL DEFAULT '',
  monthly_revenue numeric(12,2) NOT NULL DEFAULT 0,
  user_count integer NOT NULL DEFAULT 0,
  equipment_count integer NOT NULL DEFAULT 0,
  summary text NOT NULL DEFAULT '',
  stage text NOT NULL DEFAULT 'NEW',
  owner_operator_id uuid REFERENCES platform.platform_operators(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT sales_opportunities_company_check CHECK (length(trim(company_name)) BETWEEN 2 AND 160),
  CONSTRAINT sales_opportunities_contact_check CHECK (length(trim(contact_name)) BETWEEN 2 AND 120),
  CONSTRAINT sales_opportunities_email_check CHECK (contact_email IS NULL OR length(contact_email) <= 254),
  CONSTRAINT sales_opportunities_state_check CHECK (state_code = '' OR state_code ~ '^[A-Z]{2}$'),
  CONSTRAINT sales_opportunities_revenue_check CHECK (monthly_revenue >= 0),
  CONSTRAINT sales_opportunities_users_check CHECK (user_count >= 0),
  CONSTRAINT sales_opportunities_equipment_check CHECK (equipment_count >= 0),
  CONSTRAINT sales_opportunities_stage_check CHECK (stage IN ('NEW', 'ANALYSIS', 'PROPOSAL', 'CLOSED_TO_ACTIVATE', 'ACTIVATED', 'LOST')),
  CONSTRAINT sales_opportunities_summary_check CHECK (octet_length(summary) <= 4000)
);

CREATE INDEX sales_opportunities_stage_created_idx
  ON platform.sales_opportunities (stage, created_at DESC);

CREATE TABLE platform.sales_opportunity_stage_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  opportunity_id uuid NOT NULL REFERENCES platform.sales_opportunities(id) ON DELETE CASCADE,
  from_stage text,
  to_stage text NOT NULL,
  operator_id uuid REFERENCES platform.platform_operators(id) ON DELETE SET NULL,
  changed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT sales_opportunity_stage_events_from_check CHECK (from_stage IS NULL OR from_stage IN ('NEW', 'ANALYSIS', 'PROPOSAL', 'CLOSED_TO_ACTIVATE', 'ACTIVATED', 'LOST')),
  CONSTRAINT sales_opportunity_stage_events_to_check CHECK (to_stage IN ('NEW', 'ANALYSIS', 'PROPOSAL', 'CLOSED_TO_ACTIVATE', 'ACTIVATED', 'LOST'))
);

CREATE INDEX sales_opportunity_stage_events_monthly_idx
  ON platform.sales_opportunity_stage_events (to_stage, changed_at DESC);

ALTER TABLE platform.sales_opportunities ENABLE ROW LEVEL SECURITY;
ALTER TABLE platform.sales_opportunities FORCE ROW LEVEL SECURITY;
ALTER TABLE platform.sales_opportunity_stage_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE platform.sales_opportunity_stage_events FORCE ROW LEVEL SECURITY;

CREATE POLICY sales_opportunities_reader_scope
  ON platform.sales_opportunities FOR SELECT TO vorqix_platform_reader USING (true);
CREATE POLICY sales_opportunities_writer_scope
  ON platform.sales_opportunities TO vorqix_platform_support_writer
  USING (true) WITH CHECK (true);
CREATE POLICY sales_opportunity_stage_events_reader_scope
  ON platform.sales_opportunity_stage_events FOR SELECT TO vorqix_platform_reader USING (true);
CREATE POLICY sales_opportunity_stage_events_writer_scope
  ON platform.sales_opportunity_stage_events TO vorqix_platform_support_writer
  USING (true) WITH CHECK (true);

GRANT SELECT ON platform.sales_opportunities TO vorqix_platform_reader;
GRANT SELECT, INSERT, UPDATE ON platform.sales_opportunities TO vorqix_platform_support_writer;
GRANT SELECT ON platform.sales_opportunity_stage_events TO vorqix_platform_reader;
GRANT INSERT ON platform.sales_opportunity_stage_events TO vorqix_platform_support_writer;
GRANT SELECT (id, login_name, display_name, status, last_login_at)
  ON platform.platform_operators TO vorqix_platform_reader;

CREATE OR REPLACE FUNCTION platform.list_console_operators()
RETURNS TABLE (
  operator_id uuid,
  login_name text,
  display_name text,
  status text,
  last_login_at timestamptz
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, platform
AS $$
  SELECT operator.id, operator.login_name, operator.display_name,
         operator.status, operator.last_login_at
  FROM platform.platform_operators operator
  WHERE operator.status = 'ACTIVE'
  ORDER BY operator.display_name
$$;

CREATE OR REPLACE FUNCTION platform.list_console_sales_opportunities()
RETURNS TABLE (
  opportunity_id uuid,
  company_name text,
  contact_name text,
  contact_email text,
  city text,
  state_code text,
  plan_name text,
  monthly_revenue numeric,
  user_count integer,
  equipment_count integer,
  summary text,
  stage text,
  owner_operator_id uuid,
  owner_name text,
  activated_at timestamptz,
  created_at timestamptz,
  updated_at timestamptz
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, platform
AS $$
  SELECT opportunity.id, opportunity.company_name, opportunity.contact_name,
         opportunity.contact_email, opportunity.city, opportunity.state_code,
         opportunity.plan_name, opportunity.monthly_revenue,
         opportunity.user_count, opportunity.equipment_count, opportunity.summary,
         opportunity.stage, opportunity.owner_operator_id, owner.display_name,
         (SELECT max(event.changed_at)
            FROM platform.sales_opportunity_stage_events event
           WHERE event.opportunity_id = opportunity.id AND event.to_stage = 'ACTIVATED'),
         opportunity.created_at, opportunity.updated_at
  FROM platform.sales_opportunities opportunity
  LEFT JOIN platform.platform_operators owner ON owner.id = opportunity.owner_operator_id
  ORDER BY opportunity.updated_at DESC, opportunity.created_at DESC
  LIMIT 500
$$;

CREATE OR REPLACE FUNCTION platform.create_console_sales_opportunity(
  p_operator_id uuid,
  p_company_name text,
  p_contact_name text,
  p_contact_email text,
  p_city text,
  p_state_code text,
  p_plan_name text,
  p_monthly_revenue numeric,
  p_user_count integer,
  p_equipment_count integer,
  p_summary text,
  p_request_id text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, platform
AS $$
DECLARE
  created_id uuid;
BEGIN
  INSERT INTO platform.sales_opportunities (
    company_name, contact_name, contact_email, city, state_code, plan_name,
    monthly_revenue, user_count, equipment_count, summary, owner_operator_id
  ) VALUES (
    trim(p_company_name), trim(p_contact_name), NULLIF(trim(p_contact_email), ''),
    trim(p_city), upper(trim(p_state_code)), trim(p_plan_name),
    p_monthly_revenue, p_user_count, p_equipment_count, trim(p_summary), p_operator_id
  ) RETURNING id INTO created_id;

  INSERT INTO platform.sales_opportunity_stage_events (opportunity_id, from_stage, to_stage, operator_id)
  VALUES (created_id, NULL, 'NEW', p_operator_id);

  INSERT INTO platform.platform_audit_events (
    operator_id, action, entity_type, entity_id, request_id, after_state
  ) VALUES (
    p_operator_id, 'PLATFORM_SALES_OPPORTUNITY_CREATED', 'SALES_OPPORTUNITY',
    created_id::text, p_request_id,
    jsonb_build_object('company_name', trim(p_company_name), 'stage', 'NEW',
                       'monthly_revenue', p_monthly_revenue)
  );
  RETURN created_id;
END;
$$;

CREATE OR REPLACE FUNCTION platform.update_console_sales_opportunity_stage(
  p_operator_id uuid,
  p_opportunity_id uuid,
  p_stage text,
  p_request_id text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, platform
AS $$
DECLARE
  before_stage text;
  opportunity platform.sales_opportunities%ROWTYPE;
BEGIN
  IF p_stage NOT IN ('NEW', 'ANALYSIS', 'PROPOSAL', 'CLOSED_TO_ACTIVATE', 'ACTIVATED', 'LOST') THEN
    RAISE EXCEPTION 'Etapa comercial inválida.' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO opportunity
  FROM platform.sales_opportunities
  WHERE id = p_opportunity_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Oportunidade comercial não encontrada.' USING ERRCODE = 'P0002';
  END IF;

  before_stage := opportunity.stage;
  UPDATE platform.sales_opportunities
     SET stage = p_stage, updated_at = clock_timestamp()
   WHERE id = p_opportunity_id;

  IF before_stage IS DISTINCT FROM p_stage THEN
    INSERT INTO platform.sales_opportunity_stage_events (opportunity_id, from_stage, to_stage, operator_id)
    VALUES (p_opportunity_id, before_stage, p_stage, p_operator_id);
  END IF;

  INSERT INTO platform.platform_audit_events (
    operator_id, action, entity_type, entity_id, request_id, before_state, after_state
  ) VALUES (
    p_operator_id, 'PLATFORM_SALES_OPPORTUNITY_STAGE_CHANGED', 'SALES_OPPORTUNITY',
    p_opportunity_id::text, p_request_id,
    jsonb_build_object('stage', before_stage), jsonb_build_object('stage', p_stage)
  );
  RETURN true;
END;
$$;

ALTER FUNCTION platform.list_console_sales_opportunities() OWNER TO vorqix_platform_reader;
ALTER FUNCTION platform.list_console_operators() OWNER TO vorqix_platform_reader;
ALTER FUNCTION platform.create_console_sales_opportunity(uuid, text, text, text, text, text, text, numeric, integer, integer, text, text) OWNER TO vorqix_platform_support_writer;
ALTER FUNCTION platform.update_console_sales_opportunity_stage(uuid, uuid, text, text) OWNER TO vorqix_platform_support_writer;

REVOKE ALL ON FUNCTION platform.list_console_sales_opportunities() FROM PUBLIC;
REVOKE ALL ON FUNCTION platform.list_console_operators() FROM PUBLIC;
REVOKE ALL ON FUNCTION platform.create_console_sales_opportunity(uuid, text, text, text, text, text, text, numeric, integer, integer, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION platform.update_console_sales_opportunity_stage(uuid, uuid, text, text) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION platform.list_console_sales_opportunities() TO fab_control_runtime;
GRANT EXECUTE ON FUNCTION platform.list_console_operators() TO fab_control_runtime;
GRANT EXECUTE ON FUNCTION platform.create_console_sales_opportunity(uuid, text, text, text, text, text, text, numeric, integer, integer, text, text) TO fab_control_runtime;
GRANT EXECUTE ON FUNCTION platform.update_console_sales_opportunity_stage(uuid, uuid, text, text) TO fab_control_runtime;

COMMIT;
