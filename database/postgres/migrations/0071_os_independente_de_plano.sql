BEGIN;

-- OS concreta, roteiro opcional congelado na liberação e plano derivado de OS.
ALTER TABLE maintenance.work_orders
  ALTER COLUMN maintenance_plan_version_id DROP NOT NULL,
  ADD COLUMN origin text NOT NULL DEFAULT 'MANUAL_PCM',
  ADD COLUMN checklist_template_version_id uuid,
  ADD COLUMN checklist_snapshot jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD CONSTRAINT work_orders_origin_check
    CHECK (origin IN ('SOLICITACAO','OCORRENCIA','QR_CODE','PROGRAMACAO','MANUAL_PCM','PARAMETRO_FORA_DA_FAIXA')),
  ADD CONSTRAINT work_orders_checklist_snapshot_check
    CHECK (jsonb_typeof(checklist_snapshot) = 'array'),
  ADD CONSTRAINT work_orders_checklist_version_fk
    FOREIGN KEY (tenant_id, checklist_template_version_id)
    REFERENCES maintenance.checklist_template_versions(tenant_id, id)
    ON DELETE RESTRICT;

-- Preserve provenance for historical orders without rewriting their legacy origin fields.
UPDATE maintenance.work_orders
SET origin = CASE
  WHEN maintenance_plan_version_id IS NOT NULL AND scheduled_for IS NOT NULL THEN 'PROGRAMACAO'
  WHEN upper(origin_type) IN ('PLAN','PLANO','PROGRAMACAO','PROGRAMMED')
    AND maintenance_plan_version_id IS NOT NULL THEN 'PROGRAMACAO'
  WHEN upper(origin_type) IN ('OCCURRENCE','OCORRENCIA','SHARED_REQUEST','SOLICITACAO') THEN 'OCORRENCIA'
  WHEN upper(origin_type) IN ('QR','QR_CODE','TAG') THEN 'QR_CODE'
  ELSE 'MANUAL_PCM'
END;

CREATE OR REPLACE FUNCTION maintenance.validate_work_order_plan_origin()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT'
     OR NEW.origin IS DISTINCT FROM OLD.origin
     OR NEW.maintenance_plan_version_id IS DISTINCT FROM OLD.maintenance_plan_version_id
     OR NEW.scheduled_for IS DISTINCT FROM OLD.scheduled_for THEN
    IF NEW.origin = 'PROGRAMACAO' AND NEW.maintenance_plan_version_id IS NULL THEN
      RAISE EXCEPTION 'Programmed work orders require a maintenance plan'
        USING ERRCODE = '23514', CONSTRAINT = 'work_orders_programming_plan_check';
    END IF;
    IF NEW.origin = 'PROGRAMACAO' AND NEW.scheduled_for IS NULL THEN
      RAISE EXCEPTION 'Programmed work orders require a due date'
        USING ERRCODE = '23514', CONSTRAINT = 'work_orders_programming_due_date_check';
    END IF;
    IF NEW.origin <> 'PROGRAMACAO' AND NEW.maintenance_plan_version_id IS NOT NULL THEN
      RAISE EXCEPTION 'Only programmed work orders may reference a maintenance plan'
        USING ERRCODE = '23514', CONSTRAINT = 'work_orders_non_programmed_plan_check';
    END IF;
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER work_orders_plan_origin_guard
BEFORE INSERT OR UPDATE OF origin, maintenance_plan_version_id, scheduled_for
ON maintenance.work_orders
FOR EACH ROW EXECUTE FUNCTION maintenance.validate_work_order_plan_origin();

ALTER TABLE maintenance.work_order_actions
  ALTER COLUMN maintenance_plan_version_id DROP NOT NULL,
  ADD COLUMN checklist_template_version_id uuid,
  ADD COLUMN checklist_snapshot jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD CONSTRAINT work_order_actions_checklist_snapshot_check
    CHECK (jsonb_typeof(checklist_snapshot) = 'array'),
  ADD CONSTRAINT work_order_actions_checklist_version_fk
    FOREIGN KEY (tenant_id, checklist_template_version_id)
    REFERENCES maintenance.checklist_template_versions(tenant_id, id)
    ON DELETE RESTRICT;

ALTER TABLE maintenance.maintenance_plan_versions
  ALTER COLUMN checklist_template_version_id DROP NOT NULL;

ALTER TABLE maintenance.maintenance_plans
  ADD COLUMN origin_work_order_id uuid,
  ADD COLUMN is_synthetic boolean NOT NULL DEFAULT false,
  ADD CONSTRAINT maintenance_plans_origin_work_order_fk
    FOREIGN KEY (tenant_id, origin_work_order_id)
    REFERENCES maintenance.work_orders(tenant_id, id)
    ON DELETE RESTRICT;

CREATE UNIQUE INDEX maintenance_plans_one_origin_work_order
  ON maintenance.maintenance_plans(tenant_id, origin_work_order_id)
  WHERE origin_work_order_id IS NOT NULL;

CREATE OR REPLACE FUNCTION maintenance.require_closed_work_order_for_new_plan()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE origin_status text;
BEGIN
  IF NEW.is_synthetic THEN
    RETURN NEW;
  END IF;
  IF NEW.origin_work_order_id IS NULL THEN
    RAISE EXCEPTION 'New maintenance plans require a closed source work order'
      USING ERRCODE = '23514', CONSTRAINT = 'maintenance_plan_origin_work_order_required';
  END IF;
  SELECT status INTO origin_status
  FROM maintenance.work_orders
  WHERE tenant_id=NEW.tenant_id AND id=NEW.origin_work_order_id
  FOR KEY SHARE;
  IF origin_status IS DISTINCT FROM 'COMPLETED' THEN
    RAISE EXCEPTION 'Maintenance plan source work order must be COMPLETED'
      USING ERRCODE = '23514', CONSTRAINT = 'maintenance_plan_origin_work_order_closed';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER maintenance_plans_require_closed_origin
BEFORE INSERT OR UPDATE OF origin_work_order_id ON maintenance.maintenance_plans
FOR EACH ROW EXECUTE FUNCTION maintenance.require_closed_work_order_for_new_plan();

UPDATE maintenance.maintenance_plans
SET is_synthetic = true
WHERE code LIKE 'PCM-CHK-%';

CREATE TABLE maintenance.work_order_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES platform.tenants(id) ON DELETE RESTRICT,
  asset_id uuid NOT NULL,
  requested_by uuid NOT NULL,
  request_kind text NOT NULL,
  title text NOT NULL,
  description text NOT NULL,
  priority text NOT NULL DEFAULT 'MEDIUM',
  validator_area_codes text[] NOT NULL DEFAULT '{}',
  status text NOT NULL DEFAULT 'PENDING',
  decision_reason text,
  work_order_id uuid,
  submission_key uuid,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT work_order_requests_tenant_id_id_key UNIQUE (tenant_id, id),
  CONSTRAINT work_order_requests_asset_fk FOREIGN KEY (tenant_id, asset_id)
    REFERENCES cmms.assets(tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT work_order_requests_requester_fk FOREIGN KEY (tenant_id, requested_by)
    REFERENCES iam.users(tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT work_order_requests_work_order_fk FOREIGN KEY (tenant_id, work_order_id)
    REFERENCES maintenance.work_orders(tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT work_order_requests_kind_check
    CHECK (request_kind IN ('CORRECTIVE','PREVENTIVE','LUBRICATION','INSPECTION','IMPROVEMENT')),
  CONSTRAINT work_order_requests_priority_check
    CHECK (priority IN ('LOW','MEDIUM','HIGH','CRITICAL')),
  CONSTRAINT work_order_requests_status_check
    CHECK (status IN ('PENDING','AWAITING_VALIDATION','VALIDATED','REJECTED','APPROVED','CANCELLED')),
  CONSTRAINT work_order_requests_title_check CHECK (length(trim(title)) BETWEEN 3 AND 240),
  CONSTRAINT work_order_requests_description_check CHECK (length(trim(description)) BETWEEN 10 AND 8000),
  CONSTRAINT work_order_requests_validator_areas_check
    CHECK (validator_area_codes <@ ARRAY['QUALITY','SAFETY']::text[])
);

CREATE UNIQUE INDEX work_order_requests_submission_key
  ON maintenance.work_order_requests(tenant_id, requested_by, submission_key)
  WHERE submission_key IS NOT NULL;
CREATE INDEX work_order_requests_tenant_status_created_idx
  ON maintenance.work_order_requests(tenant_id, status, created_at DESC);
CREATE INDEX work_order_requests_asset_created_idx
  ON maintenance.work_order_requests(tenant_id, asset_id, created_at DESC);

CREATE TABLE maintenance.work_order_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES platform.tenants(id) ON DELETE RESTRICT,
  work_order_id uuid,
  request_id uuid,
  actor_id uuid,
  event_type text NOT NULL,
  from_status text,
  to_status text,
  justification text,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT work_order_events_work_order_fk FOREIGN KEY (tenant_id, work_order_id)
    REFERENCES maintenance.work_orders(tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT work_order_events_request_fk FOREIGN KEY (tenant_id, request_id)
    REFERENCES maintenance.work_order_requests(tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT work_order_events_actor_fk FOREIGN KEY (tenant_id, actor_id)
    REFERENCES iam.users(tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT work_order_events_entity_check CHECK (work_order_id IS NOT NULL OR request_id IS NOT NULL),
  CONSTRAINT work_order_events_payload_check CHECK (jsonb_typeof(payload) = 'object')
);
CREATE INDEX work_order_events_order_created_idx
  ON maintenance.work_order_events(tenant_id, work_order_id, created_at, id)
  WHERE work_order_id IS NOT NULL;
CREATE INDEX work_order_events_request_created_idx
  ON maintenance.work_order_events(tenant_id, request_id, created_at, id)
  WHERE request_id IS NOT NULL;

ALTER TABLE maintenance.work_order_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE maintenance.work_order_requests FORCE ROW LEVEL SECURITY;
CREATE POLICY work_order_requests_tenant_policy ON maintenance.work_order_requests
  USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
ALTER TABLE maintenance.work_order_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE maintenance.work_order_events FORCE ROW LEVEL SECURITY;
CREATE POLICY work_order_events_tenant_policy ON maintenance.work_order_events
  USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
GRANT SELECT, INSERT, UPDATE ON maintenance.work_order_requests TO fab_control_runtime;
GRANT SELECT, INSERT ON maintenance.work_order_events TO fab_control_runtime;

-- Historical released orders keep their original checklist version as their immutable source.
UPDATE maintenance.work_orders work_order
SET checklist_template_version_id = plan_version.checklist_template_version_id
FROM maintenance.maintenance_plan_versions plan_version
WHERE work_order.maintenance_plan_version_id = plan_version.id
  AND work_order.tenant_id = plan_version.tenant_id
  AND work_order.status IN ('RELEASED','IN_PROGRESS','BLOCKED','COMPLETED')
  AND work_order.checklist_template_version_id IS NULL;

UPDATE maintenance.work_order_actions action
SET checklist_template_version_id = plan_version.checklist_template_version_id
FROM maintenance.maintenance_plan_versions plan_version
WHERE action.maintenance_plan_version_id = plan_version.id
  AND action.tenant_id = plan_version.tenant_id
  AND action.checklist_template_version_id IS NULL;

UPDATE maintenance.work_orders work_order
SET checklist_snapshot = COALESCE((
  SELECT jsonb_agg(jsonb_build_object(
    'id',item.id,'sequencia',item.sequence,'titulo',item.title,'instrucao',item.instruction,
    'tipo_resposta',item.response_type_code,'categoria',item.category,'obrigatorio',item.required,
    'evidencia_obrigatoria',item.evidence_required,'minimo_evidencias',item.minimum_evidence_photos,
    'bloqueia_conclusao',item.blocks_completion,'parametro_id',item.parameter_definition_id,
    'valor_esperado',item.expected_value,'minimo',item.minimum_value,'maximo',item.maximum_value,
    'unidade',item.unit,'opcoes',item.options,'validation_rule','{}'::jsonb
  ) ORDER BY item.sequence)
  FROM maintenance.checklist_items item
  WHERE item.tenant_id=work_order.tenant_id
    AND item.checklist_template_version_id=work_order.checklist_template_version_id
    AND item.status='ACTIVE'
), '[]'::jsonb)
WHERE work_order.released_at IS NOT NULL
  AND work_order.checklist_template_version_id IS NOT NULL;

UPDATE maintenance.work_order_actions action
SET checklist_snapshot=work_order.checklist_snapshot
FROM maintenance.work_orders work_order
WHERE work_order.tenant_id=action.tenant_id AND work_order.id=action.work_order_id
  AND action.checklist_template_version_id IS NOT NULL;

CREATE OR REPLACE FUNCTION maintenance.prevent_released_checklist_snapshot_change()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.released_at IS NOT NULL AND (
    NEW.checklist_template_version_id IS DISTINCT FROM OLD.checklist_template_version_id
    OR NEW.checklist_snapshot IS DISTINCT FROM OLD.checklist_snapshot
  ) THEN
    RAISE EXCEPTION 'Released work order checklist snapshot is immutable'
      USING ERRCODE = '23514', CONSTRAINT = 'work_orders_released_snapshot_immutable';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER work_orders_released_snapshot_immutable
BEFORE UPDATE ON maintenance.work_orders
FOR EACH ROW EXECUTE FUNCTION maintenance.prevent_released_checklist_snapshot_change();

CREATE OR REPLACE FUNCTION maintenance.prevent_action_checklist_snapshot_change()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.checklist_template_version_id IS DISTINCT FROM OLD.checklist_template_version_id
    OR NEW.checklist_snapshot IS DISTINCT FROM OLD.checklist_snapshot THEN
    RAISE EXCEPTION 'Work order action checklist snapshot is immutable'
      USING ERRCODE = '23514', CONSTRAINT = 'work_order_actions_snapshot_immutable';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER work_order_actions_snapshot_immutable
BEFORE UPDATE ON maintenance.work_order_actions
FOR EACH ROW EXECUTE FUNCTION maintenance.prevent_action_checklist_snapshot_change();

CREATE OR REPLACE FUNCTION maintenance.shared_asset_visible(target_asset uuid, target_user uuid)
RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT EXISTS (
    SELECT 1 FROM cmms.assets asset
    JOIN cmms.lines line ON line.tenant_id=asset.tenant_id AND line.id=asset.line_id
    JOIN cmms.sectors sector ON sector.tenant_id=line.tenant_id AND sector.id=line.sector_id
    WHERE asset.id=target_asset AND asset.deleted_at IS NULL
      AND (
        EXISTS (
          SELECT 1 FROM iam.user_scope_assignments scope
          WHERE scope.tenant_id=asset.tenant_id AND scope.user_id=target_user AND scope.status='ACTIVE'
            AND (scope.scope_type='TENANT'
              OR (scope.scope_type='PLANT' AND scope.plant_id=sector.plant_id)
              OR (scope.scope_type='SECTOR' AND scope.sector_id=sector.id)
              OR (scope.scope_type='LINE' AND scope.line_id=line.id)
              OR (scope.scope_type='ASSET' AND scope.asset_id=asset.id))
        )
        OR (
          NOT EXISTS (SELECT 1 FROM iam.user_scope_assignments scope
            WHERE scope.tenant_id=asset.tenant_id AND scope.user_id=target_user AND scope.status='ACTIVE')
          AND EXISTS (
            SELECT 1 FROM iam.users user_account
            JOIN iam.user_roles user_role ON user_role.tenant_id=user_account.tenant_id
              AND user_role.user_id=user_account.id AND user_role.valid_from<=clock_timestamp()
              AND (user_role.valid_until IS NULL OR user_role.valid_until>clock_timestamp())
            JOIN iam.roles role ON role.tenant_id=user_role.tenant_id AND role.id=user_role.role_id
              AND role.status='ACTIVE' AND role.deleted_at IS NULL
            WHERE user_account.tenant_id=asset.tenant_id AND user_account.id=target_user
              AND user_account.status='ACTIVE' AND user_account.deleted_at IS NULL
              AND role.code IN ('QUALIDADE','PRODUCAO')
          )
        )
      )
  )
$$;

CREATE OR REPLACE FUNCTION maintenance.validate_work_order_release()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  plan_status text;
  plan_lifecycle text;
  plan_is_synthetic boolean;
  checklist_status text;
  checklist_published_at timestamptz;
  checklist_version_id uuid;
  frozen_items jsonb;
  active_item_count integer;
  pending_signature_demand_count integer;
BEGIN
  IF NEW.status = 'RELEASED'
     AND (TG_OP = 'INSERT' OR OLD.status IS DISTINCT FROM NEW.status) THEN
    IF NEW.origin = 'PROGRAMACAO' THEN
      SELECT version.status, plan.lifecycle_status, plan.is_synthetic
      INTO plan_status, plan_lifecycle, plan_is_synthetic
      FROM maintenance.maintenance_plan_versions version
      JOIN maintenance.maintenance_plans plan
        ON plan.tenant_id=version.tenant_id AND plan.id=version.maintenance_plan_id
      WHERE version.tenant_id=NEW.tenant_id
        AND version.id=NEW.maintenance_plan_version_id;
      IF plan_status IS DISTINCT FROM 'PUBLISHED'
         OR plan_lifecycle IS DISTINCT FROM 'ACTIVE'
         OR (plan_is_synthetic IS DISTINCT FROM false AND NEW.legacy_id IS NULL) THEN
        RAISE EXCEPTION 'Liberação bloqueada: a OS programada exige um plano publicado e ativo.'
          USING ERRCODE = '23514';
      END IF;
    END IF;

    IF NEW.checklist_template_version_id IS NULL AND NEW.maintenance_plan_version_id IS NOT NULL THEN
      SELECT version.checklist_template_version_id INTO checklist_version_id
      FROM maintenance.maintenance_plan_versions version
      WHERE version.tenant_id=NEW.tenant_id AND version.id=NEW.maintenance_plan_version_id;
      NEW.checklist_template_version_id := checklist_version_id;
    END IF;

    IF NEW.checklist_template_version_id IS NOT NULL THEN
      SELECT version.status, version.published_at
      INTO checklist_status, checklist_published_at
      FROM maintenance.checklist_template_versions version
      WHERE version.tenant_id=NEW.tenant_id
        AND version.id=NEW.checklist_template_version_id;
      IF checklist_published_at IS NULL OR checklist_status NOT IN ('PUBLISHED','SUPERSEDED') THEN
        RAISE EXCEPTION 'Liberação bloqueada: a revisão de checklist escolhida nunca foi publicada.'
          USING ERRCODE = '23514';
      END IF;

      SELECT count(*) INTO active_item_count
      FROM maintenance.checklist_items item
      WHERE item.tenant_id=NEW.tenant_id
        AND item.checklist_template_version_id=NEW.checklist_template_version_id
        AND item.status='ACTIVE';
      IF active_item_count = 0 THEN
        RAISE EXCEPTION 'Liberação bloqueada: o checklist escolhido não tem etapas ativas.'
          USING ERRCODE = '23514';
      END IF;

      SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'id', item.id,
        'sequencia', item.sequence,
        'titulo', item.title,
        'instrucao', item.instruction,
        'tipo_resposta', item.response_type_code,
        'categoria', item.category,
        'obrigatorio', item.required,
        'evidencia_obrigatoria', item.evidence_required,
        'minimo_evidencias', item.minimum_evidence_photos,
        'bloqueia_conclusao', item.blocks_completion,
        'parametro_id', item.parameter_definition_id,
        'valor_esperado', item.expected_value,
        'minimo', COALESCE(item.minimum_value, policy.warning_min),
        'maximo', COALESCE(item.maximum_value, policy.warning_max),
        'unidade', item.unit,
        'opcoes', item.options,
        'parameter_policy_id', policy.id,
        'validation_rule', COALESCE(rule.rule, '{}'::jsonb)
      ) ORDER BY item.sequence), '[]'::jsonb)
      INTO frozen_items
      FROM maintenance.checklist_items item
      LEFT JOIN LATERAL (
        SELECT parameter_policy.* FROM cmms.parameter_policies parameter_policy
        WHERE parameter_policy.tenant_id=NEW.tenant_id
          AND parameter_policy.parameter_definition_id=item.parameter_definition_id
          AND parameter_policy.status='ACTIVE'
        ORDER BY parameter_policy.version DESC LIMIT 1
      ) policy ON true
      LEFT JOIN maintenance.checklist_validation_rules rule
        ON rule.item_type_code=item.response_type_code AND rule.code=item.validation_rule_code
      WHERE item.tenant_id=NEW.tenant_id
        AND item.checklist_template_version_id=NEW.checklist_template_version_id
        AND item.status='ACTIVE';
      NEW.checklist_snapshot := frozen_items;
    ELSE
      NEW.checklist_snapshot := '[]'::jsonb;
    END IF;

    SELECT count(*) INTO pending_signature_demand_count
    FROM workflow.technical_demands demand
    WHERE demand.tenant_id=NEW.tenant_id
      AND demand.entity_type='WORK_ORDER'
      AND demand.entity_id=NEW.id
      AND demand.signature_required
      AND demand.demand_type <> 'POST_INTERVENTION_RELEASE'
      AND (demand.completed_signature_count < demand.required_signature_count
        OR demand.status NOT IN ('TECHNICALLY_APPROVED','RELEASED_TO_OPERATION','COMPLETED'));
    IF pending_signature_demand_count > 0 THEN
      RAISE EXCEPTION 'Liberação bloqueada: ainda existem validações prévias pendentes.'
        USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION maintenance.record_work_order_transition()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.status IS DISTINCT FROM OLD.status THEN
    INSERT INTO maintenance.work_order_events
      (tenant_id,work_order_id,actor_id,event_type,from_status,to_status,payload)
    VALUES
      (NEW.tenant_id,NEW.id,NULLIF(current_setting('app.user_id',true),'')::uuid,
       'STATUS_TRANSITION',OLD.status,NEW.status,
       jsonb_build_object('origin',NEW.origin,'origin_type',NEW.origin_type));
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER work_orders_record_transition
AFTER UPDATE OF status ON maintenance.work_orders
FOR EACH ROW EXECUTE FUNCTION maintenance.record_work_order_transition();

CREATE OR REPLACE FUNCTION maintenance.validate_action_ready()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  parent_status text;
  plan_status text;
BEGIN
  IF NEW.status = 'READY'
     AND (TG_OP = 'INSERT' OR OLD.status IS DISTINCT FROM NEW.status) THEN
    SELECT work_order.status INTO parent_status
    FROM maintenance.work_orders work_order
    WHERE work_order.tenant_id=NEW.tenant_id AND work_order.id=NEW.work_order_id;
    IF NEW.maintenance_plan_version_id IS NOT NULL THEN
      SELECT status INTO plan_status
      FROM maintenance.maintenance_plan_versions
      WHERE tenant_id=NEW.tenant_id AND id=NEW.maintenance_plan_version_id;
    END IF;
    IF parent_status <> 'RELEASED'
      OR (NEW.maintenance_plan_version_id IS NOT NULL AND plan_status NOT IN ('PUBLISHED','SUPERSEDED')) THEN
      RAISE EXCEPTION 'Ação exige OS liberada; plano publicado só é necessário para OS programada.'
        USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

COMMIT;
