import type { PoolClient, QueryResultRow } from 'pg';
import { createHash, randomUUID } from 'node:crypto';
import { executionAuxiliariesSql } from './execution-auxiliaries.sql.js';
import { AppError } from '../../core/errors/app-error.js';

import type { StoredObject } from '../../infrastructure/storage/object-storage.js';

import type {
  CompletionInput,
  ExternalServiceInput,
  EvidenceInput,
  ExecutionResponseInput,
  RequestAuditMetadata,
  ReviewSubmissionInput,
  MaintenanceActionListQuery,
  ImprovementRequestInput,
  MaterialCostInput,
  TechnicalDemandListQuery,
  WorkOrderInput,
  WorkOrderCorrectionInput,
  WorkOrderListQuery,
  PartShortageInput,
  ShiftHandoffInput,
} from './operations.types.js';

export interface OperationsRow extends QueryResultRow {
  [column: string]: unknown;
  id: string;
}

function required<T extends QueryResultRow>(rows: readonly T[], message: string): T {
  const row = rows[0];
  if (!row) throw new Error(message);
  return row;
}

function nonEmptyText(value: unknown): string | null {
  return typeof value === 'string' && value.trim() !== '' ? value : null;
}

export class OperationsRepository {
  async ensurePlanFromChecklist(client: PoolClient, tenantId: string, userId: string, checklistVersionId: string): Promise<OperationsRow | null> {
    const checklist = await client.query<OperationsRow>(`SELECT version.id,template.asset_id,template.component_id,template.name,template.checklist_type,
      template.criticality,version.execution_defaults,
      EXISTS (SELECT 1 FROM maintenance.checklist_items item WHERE item.checklist_template_version_id=version.id AND item.status='ACTIVE' AND item.evidence_required) AS evidence_required
      FROM maintenance.checklist_template_versions version JOIN maintenance.checklist_templates template ON template.id=version.checklist_template_id
      WHERE version.id=$1 AND version.status='PUBLISHED' AND template.lifecycle_status='ACTIVE' AND template.deleted_at IS NULL FOR UPDATE OF version`, [checklistVersionId]);
    const source = checklist.rows[0];
    if (!source) return null;
    const code = `PCM-CHK-${checklistVersionId}`;
    const existing = await client.query<{id:string}>(`SELECT version.id FROM maintenance.maintenance_plans plan JOIN maintenance.maintenance_plan_versions version ON version.maintenance_plan_id=plan.id
      WHERE plan.code=$1 AND plan.deleted_at IS NULL AND version.status='PUBLISHED' ORDER BY version.revision DESC LIMIT 1`,[code]);
    if (existing.rows[0]) return this.findPublishedPlanContext(client,existing.rows[0].id);
    const planId = randomUUID(), versionId = randomUUID();
    const hash = createHash('sha256').update(`${tenantId}:${checklistVersionId}:${versionId}`).digest('hex');
    const defaults = source.execution_defaults as Record<string,unknown>;
    const kind = ['PREVENTIVE','PREDICTIVE','INSPECTION','LUBRICATION','CORRECTIVE','CONDITION_BASED','IMPROVEMENT'].includes(String(source.checklist_type)) ? source.checklist_type : 'INSPECTION';
    await client.query(`INSERT INTO maintenance.maintenance_plans (id,tenant_id,code,name,asset_id,component_id,plan_type,lifecycle_status,created_by)
      VALUES ($1,$2,$3,$4,$5,$6,$7,'ACTIVE',$8)`,[planId,tenantId,code,source.name,source.asset_id,source.component_id,kind,userId]);
    await client.query(`INSERT INTO maintenance.maintenance_plan_versions
      (id,tenant_id,maintenance_plan_id,checklist_template_version_id,revision,status,criticality,trigger_type,estimated_duration_minutes,
      lockout_required,evidence_required,maximum_sessions,maintenance_stop_mode,technical_analysis,content_hash_sha256,created_by)
      VALUES ($1,$2,$3,$4,1,'DRAFT',$5,'OCCURRENCE',$6,$7,$12,1,$8,$9::jsonb,$10,$11)`,
      [versionId,tenantId,planId,checklistVersionId,source.criticality,defaults.tempo_estimado_min ?? 60,defaults.requer_bloqueio ?? false,defaults.modo_parada ?? 'EXECUTOR_DECISION',JSON.stringify({auto_generated:true,purpose:'PCM_CHECKLIST_WORK_ORDER'}),hash,userId,source.evidence_required]);
    await client.query("UPDATE maintenance.maintenance_plan_versions SET status='APPROVED',submitted_at=clock_timestamp() WHERE id=$1",[versionId]);
    await client.query("UPDATE maintenance.maintenance_plan_versions SET status='PUBLISHED',published_at=clock_timestamp() WHERE id=$1",[versionId]);
    return this.findPublishedPlanContext(client,versionId);
  }
  async findPublishedPlanContext(
    client: PoolClient,
    versionId: string,
  ): Promise<OperationsRow | null> {
    const result = await client.query<OperationsRow>(
      `
        SELECT version.id, version.status, version.maintenance_stop_mode,
               version.technical_analysis, version.checklist_template_version_id,
               version.estimated_duration_minutes, plan.asset_id, plan.component_id,
               plan.plan_type, plan.lifecycle_status, asset.lifecycle_status AS asset_status,
               checklist.status AS checklist_status,
               (SELECT count(*)::integer FROM maintenance.checklist_items item
                WHERE item.checklist_template_version_id = checklist.id AND item.status = 'ACTIVE') AS total_items
        FROM maintenance.maintenance_plan_versions version
        JOIN maintenance.maintenance_plans plan ON plan.id = version.maintenance_plan_id
        JOIN cmms.assets asset ON asset.id = plan.asset_id
        JOIN maintenance.checklist_template_versions checklist
          ON checklist.id = version.checklist_template_version_id
        WHERE version.id = $1 AND plan.deleted_at IS NULL AND asset.deleted_at IS NULL
      `,
      [versionId],
    );
    return result.rows[0] ?? null;
  }

  async activeUserExists(client: PoolClient, userId: string): Promise<boolean> {
    const result = await client.query<{ exists: boolean }>(
      `SELECT EXISTS (SELECT 1 FROM iam.users WHERE id = $1 AND status = 'ACTIVE' AND deleted_at IS NULL) AS exists`,
      [userId],
    );
    return result.rows[0]?.exists ?? false;
  }

  async listActiveTechnicians(client: PoolClient, actionId?: string, excludedUserId?: string): Promise<readonly OperationsRow[]> {
    const result = await client.query<OperationsRow>(
      `SELECT user_account.id, user_account.name AS nome, user_account.employee_number AS matricula
       FROM iam.users user_account
       JOIN iam.user_roles user_role ON user_role.tenant_id=user_account.tenant_id AND user_role.user_id=user_account.id
       JOIN iam.roles role ON role.tenant_id=user_role.tenant_id AND role.id=user_role.role_id
       JOIN iam.user_technical_assignments technical_assignment
         ON technical_assignment.tenant_id=user_account.tenant_id AND technical_assignment.user_id=user_account.id
       JOIN iam.technical_areas technical_area
         ON technical_area.tenant_id=technical_assignment.tenant_id AND technical_area.id=technical_assignment.technical_area_id
       LEFT JOIN iam.technical_roles technical_role
         ON technical_role.tenant_id=technical_assignment.tenant_id AND technical_role.id=technical_assignment.technical_role_id
       WHERE user_account.status='ACTIVE' AND user_account.deleted_at IS NULL
         AND user_role.valid_from <= clock_timestamp()
         AND (user_role.valid_until IS NULL OR user_role.valid_until > clock_timestamp())
         AND role.code='TECNICO' AND role.status='ACTIVE' AND role.deleted_at IS NULL
         AND technical_assignment.status='ACTIVE' AND technical_assignment.valid_from<=clock_timestamp()
         AND (technical_assignment.valid_until IS NULL OR technical_assignment.valid_until>clock_timestamp())
         AND technical_area.status='ACTIVE' AND technical_area.deleted_at IS NULL
         AND (technical_assignment.technical_role_id IS NULL OR (technical_role.status='ACTIVE' AND technical_role.deleted_at IS NULL))
         AND ($1::uuid IS NULL OR EXISTS (
           SELECT 1
           FROM maintenance.work_order_actions scoped_action
           JOIN cmms.assets scoped_asset ON scoped_asset.tenant_id=scoped_action.tenant_id AND scoped_asset.id=scoped_action.asset_id
           JOIN cmms.lines scoped_line ON scoped_line.tenant_id=scoped_asset.tenant_id AND scoped_line.id=scoped_asset.line_id
           JOIN cmms.sectors scoped_sector ON scoped_sector.tenant_id=scoped_line.tenant_id AND scoped_sector.id=scoped_line.sector_id
           WHERE scoped_action.id=$1 AND EXISTS (
             SELECT 1 FROM iam.user_scope_assignments scope
             WHERE scope.tenant_id=user_account.tenant_id AND scope.user_id=user_account.id AND scope.status='ACTIVE'
               AND ((scope.scope_type='TENANT') OR (scope.scope_type='PLANT' AND scope.plant_id=scoped_sector.plant_id)
                 OR (scope.scope_type='SECTOR' AND scope.sector_id=scoped_sector.id)
                 OR (scope.scope_type='LINE' AND scope.line_id=scoped_line.id)
                 OR (scope.scope_type='ASSET' AND scope.asset_id=scoped_asset.id))
           )
         ))
         AND ($2::uuid IS NULL OR user_account.id<>$2)
       ORDER BY user_account.name, user_account.id`,
      [actionId ?? null, excludedUserId ?? null],
    );
    return result.rows;
  }

  async activeTechnicianExists(client: PoolClient, userId: string, actionId?: string): Promise<boolean> {
    const result = await client.query<{ exists: boolean }>(
      `SELECT EXISTS (
         SELECT 1 FROM iam.users user_account
         JOIN iam.user_roles user_role ON user_role.tenant_id=user_account.tenant_id AND user_role.user_id=user_account.id
         JOIN iam.roles role ON role.tenant_id=user_role.tenant_id AND role.id=user_role.role_id
         JOIN iam.user_technical_assignments assignment
           ON assignment.tenant_id=user_account.tenant_id AND assignment.user_id=user_account.id
         JOIN iam.technical_areas area
           ON area.tenant_id=assignment.tenant_id AND area.id=assignment.technical_area_id
         LEFT JOIN iam.technical_roles technical_role
           ON technical_role.tenant_id=assignment.tenant_id AND technical_role.id=assignment.technical_role_id
         WHERE user_account.id=$1 AND user_account.status='ACTIVE' AND user_account.deleted_at IS NULL
           AND user_role.valid_from <= clock_timestamp()
           AND (user_role.valid_until IS NULL OR user_role.valid_until > clock_timestamp())
           AND role.code='TECNICO' AND role.status='ACTIVE' AND role.deleted_at IS NULL
           AND assignment.status='ACTIVE' AND assignment.valid_from<=clock_timestamp()
           AND (assignment.valid_until IS NULL OR assignment.valid_until>clock_timestamp())
           AND area.status='ACTIVE' AND area.deleted_at IS NULL
           AND (assignment.technical_role_id IS NULL OR (technical_role.status='ACTIVE' AND technical_role.deleted_at IS NULL))
           AND ($2::uuid IS NULL OR EXISTS (
             SELECT 1 FROM maintenance.work_order_actions scoped_action
             JOIN cmms.assets scoped_asset ON scoped_asset.tenant_id=scoped_action.tenant_id AND scoped_asset.id=scoped_action.asset_id
             JOIN cmms.lines scoped_line ON scoped_line.tenant_id=scoped_asset.tenant_id AND scoped_line.id=scoped_asset.line_id
             JOIN cmms.sectors scoped_sector ON scoped_sector.tenant_id=scoped_line.tenant_id AND scoped_sector.id=scoped_line.sector_id
             WHERE scoped_action.id=$2 AND EXISTS (
               SELECT 1 FROM iam.user_scope_assignments scope
               WHERE scope.tenant_id=user_account.tenant_id AND scope.user_id=user_account.id AND scope.status='ACTIVE'
                 AND ((scope.scope_type='TENANT') OR (scope.scope_type='PLANT' AND scope.plant_id=scoped_sector.plant_id)
                   OR (scope.scope_type='SECTOR' AND scope.sector_id=scoped_sector.id)
                   OR (scope.scope_type='LINE' AND scope.line_id=scoped_line.id)
                   OR (scope.scope_type='ASSET' AND scope.asset_id=scoped_asset.id))
             )
           ))
       ) AS exists`,
      [userId, actionId ?? null],
    );
    return result.rows[0]?.exists ?? false;
  }

  async canJoinTenantTechnicianQueue(client: PoolClient, userId: string): Promise<boolean> {
    return this.activeTechnicianExists(client, userId);
  }

  async userCanAccessActionOrTechnicianQueue(
    client: PoolClient,
    actionId: string,
    userId: string,
  ): Promise<boolean> {
    return (await this.activeTechnicianExists(client, userId)) ||
      this.userCanAccessActionPlant(client, actionId, userId);
  }

  async userCanAccessActionPlant(client: PoolClient, actionId: string, userId: string): Promise<boolean> {
    const result = await client.query<{ allowed: boolean }>(
      `SELECT EXISTS (
        SELECT 1 FROM maintenance.work_order_actions action
        JOIN cmms.assets asset ON asset.tenant_id=action.tenant_id AND asset.id=action.asset_id
        JOIN cmms.lines line ON line.tenant_id=asset.tenant_id AND line.id=asset.line_id
        JOIN cmms.sectors sector ON sector.tenant_id=line.tenant_id AND sector.id=line.sector_id
        WHERE action.id=$1 AND EXISTS (
          SELECT 1 FROM iam.user_scope_assignments scope
          WHERE scope.tenant_id=action.tenant_id AND scope.user_id=$2 AND scope.status='ACTIVE'
            AND ((scope.scope_type='TENANT') OR (scope.scope_type='PLANT' AND scope.plant_id=sector.plant_id)
              OR (scope.scope_type='SECTOR' AND scope.sector_id=sector.id)
              OR (scope.scope_type='LINE' AND scope.line_id=line.id)
              OR (scope.scope_type='ASSET' AND scope.asset_id=asset.id))
        )
      ) AS allowed`,
      [actionId, userId],
    );
    return result.rows[0]?.allowed ?? false;
  }

  async claimAction(client: PoolClient, tenantId: string, actionId: string, userId: string): Promise<void> {
    const result = await client.query(
      `UPDATE maintenance.work_order_actions
       SET responsible_id=$3, updated_at=clock_timestamp()
       WHERE tenant_id=$1 AND id=$2 AND status='READY' AND responsible_id IS NULL`,
      [tenantId, actionId, userId],
    );
    if (result.rowCount !== 1) throw new Error('ACTION_CLAIM_CONFLICT');
    await client.query(
      `UPDATE maintenance.work_orders work_order SET responsible_id=$3, updated_at=clock_timestamp()
       FROM maintenance.work_order_actions action
       WHERE action.tenant_id=$1 AND action.id=$2 AND work_order.tenant_id=action.tenant_id
         AND work_order.id=action.work_order_id`,
      [tenantId, actionId, userId],
    );
    await client.query(
      `INSERT INTO maintenance.work_order_action_participants
       (tenant_id,action_id,user_id,participant_role,invitation_status,joined_at)
       VALUES ($1,$2,$3,'PRIMARY','PRIMARY',clock_timestamp())`,
      [tenantId, actionId, userId],
    );
  }

  async findActionParticipant(client: PoolClient, actionId: string, userId: string): Promise<OperationsRow | null> {
    const result = await client.query<OperationsRow>(
      `SELECT * FROM maintenance.work_order_action_participants
       WHERE action_id=$1 AND user_id=$2 AND invitation_status IN ('PRIMARY','INVITED','ACCEPTED')
       ORDER BY created_at DESC LIMIT 1`, [actionId, userId],
    );
    return result.rows[0] ?? null;
  }

  async findPrimaryParticipant(client: PoolClient, actionId: string): Promise<OperationsRow | null> {
    const result = await client.query<OperationsRow>(
      `SELECT * FROM maintenance.work_order_action_participants
       WHERE action_id=$1 AND participant_role='PRIMARY' AND invitation_status='PRIMARY'
       LIMIT 1 FOR UPDATE`, [actionId],
    );
    return result.rows[0] ?? null;
  }

  async findParticipantById(client: PoolClient, actionId: string, participantId: string, userId: string): Promise<OperationsRow | null> {
    const result = await client.query<OperationsRow>(
      `SELECT * FROM maintenance.work_order_action_participants
       WHERE action_id=$1 AND id=$2 AND user_id=$3 FOR UPDATE`, [actionId, participantId, userId],
    );
    return result.rows[0] ?? null;
  }

  async setActionStatus(client: PoolClient, tenantId: string, actionId: string, status: 'IN_PROGRESS'|'BLOCKED'): Promise<void> {
    await client.query(`UPDATE maintenance.work_order_actions SET status=$3,updated_at=clock_timestamp() WHERE tenant_id=$1 AND id=$2`, [tenantId, actionId, status]);
    await client.query(`UPDATE maintenance.work_orders work_order SET status=$3,updated_at=clock_timestamp() FROM maintenance.work_order_actions action WHERE action.tenant_id=$1 AND action.id=$2 AND work_order.tenant_id=action.tenant_id AND work_order.id=action.work_order_id`, [tenantId, actionId, status]);
  }

  async listActionParticipants(client: PoolClient, actionId: string, currentUserId: string): Promise<readonly OperationsRow[]> {
    const result = await client.query<OperationsRow>(
      `SELECT participant.id,participant.user_id,participant.participant_role,
              participant.invitation_status,participant.participant_role AS papel,
              participant.invitation_status AS status,participant.invited_by,participant.invited_at,
              participant.responded_at,participant.joined_at,participant.left_at,
              user_account.name AS nome,user_account.employee_number AS matricula,
              participant.user_id=$2 AS sou_destinatario,
              COALESCE(SUM(EXTRACT(EPOCH FROM (COALESCE(interval.ended_at,clock_timestamp())-interval.started_at)))::bigint,0) AS worked_seconds,
              CASE WHEN bool_or(interval.id IS NOT NULL AND interval.ended_at IS NULL) THEN 'WORKING'
                   WHEN participant.invitation_status='INVITED' THEN 'INVITED'
                   ELSE 'STOPPED' END AS session_status
       FROM maintenance.work_order_action_participants participant
       JOIN iam.users user_account ON user_account.tenant_id=participant.tenant_id AND user_account.id=participant.user_id
       LEFT JOIN maintenance.execution_participant_work_intervals interval
         ON interval.tenant_id=participant.tenant_id AND interval.participant_id=participant.id
       WHERE participant.action_id=$1 AND participant.invitation_status<>'REMOVED'
       GROUP BY participant.id,user_account.id
       ORDER BY CASE participant.participant_role WHEN 'PRIMARY' THEN 0 ELSE 1 END,
                participant.created_at,participant.id`, [actionId,currentUserId],
    );
    return result.rows;
  }

  async createCollaboratorInvite(client: PoolClient, tenantId: string, actionId: string, invitedUserId: string, inviterId: string): Promise<string> {
    const result = await client.query<{ id: string }>(
      `INSERT INTO maintenance.work_order_action_participants
       (tenant_id,action_id,execution_id,user_id,participant_role,invitation_status,invited_by,invited_at)
       VALUES ($1,$2,
         (SELECT execution.id FROM maintenance.executions execution
          WHERE execution.tenant_id=$1 AND execution.work_order_action_id=$2
            AND execution.status IN ('OPEN','IN_PROGRESS','PAUSED','BLOCKED')
          ORDER BY execution.created_at DESC,execution.id DESC LIMIT 1),
         $3,'COLLABORATOR','INVITED',$4,clock_timestamp()) RETURNING id`,
      [tenantId, actionId, invitedUserId, inviterId],
    );
    const participantId = result.rows[0]?.id;
    if (!participantId) throw new Error('O convite não foi persistido.');
    const notification = await client.query<{ id: string }>(
      `INSERT INTO workflow.notifications
       (tenant_id,notification_type,title,message,entity_type,entity_id,priority,action_route,action_payload,audience,deduplication_key)
       SELECT $1,'EXECUTION_COLLABORATOR_INVITED','Convite para equipe de manutenção',
              'Você foi convidado para colaborar em uma ordem de serviço.',
              'WORK_ORDER_ACTION',$2,'MEDIUM','/technician',
              jsonb_build_object('entityType','WORK_ORDER_ACTION','entityId',($2::uuid)::text,'participantId',$3::text),
              jsonb_build_object('userIds',jsonb_build_array($4::text)),
              'execution-collaborator:'||$3::text
       RETURNING id`, [tenantId, actionId, participantId, invitedUserId],
    );
    const notificationId = notification.rows[0]?.id;
    if (notificationId) await client.query(
      `INSERT INTO workflow.notification_recipients
       (tenant_id,notification_id,user_id,delivery_status,delivered_at,last_notified_at,delivery_attempts)
       VALUES ($1,$2,$3,'DELIVERED',clock_timestamp(),clock_timestamp(),1)`, [tenantId, notificationId, invitedUserId],
    );
    return participantId;
  }

  async respondToCollaboratorInvite(client: PoolClient, participantId: string, userId: string, accept: boolean): Promise<boolean> {
    const result = await client.query(
      `UPDATE maintenance.work_order_action_participants
       SET invitation_status=$3,responded_at=clock_timestamp(),joined_at=CASE WHEN $3='ACCEPTED' THEN clock_timestamp() ELSE NULL END,
           updated_at=clock_timestamp()
       WHERE id=$1 AND user_id=$2 AND participant_role='COLLABORATOR' AND invitation_status='INVITED'`,
      [participantId, userId, accept ? 'ACCEPTED' : 'DECLINED'],
    );
    return result.rowCount === 1;
  }

  async setActionParticipantsExecution(client: PoolClient, tenantId: string, actionId: string, executionId: string): Promise<void> {
    await client.query(
      `UPDATE maintenance.work_order_action_participants SET execution_id=$3,updated_at=clock_timestamp()
       WHERE tenant_id=$1 AND action_id=$2 AND invitation_status IN ('PRIMARY','INVITED','ACCEPTED')`,
      [tenantId, actionId, executionId],
    );
  }

  async openParticipantWorkInterval(client: PoolClient, tenantId: string, executionId: string, userId: string): Promise<void> {
    await client.query(
      `INSERT INTO maintenance.execution_participant_work_intervals
       (tenant_id,participant_id,execution_id,user_id)
       SELECT participant.tenant_id,participant.id,$2,participant.user_id
       FROM maintenance.work_order_action_participants participant
       JOIN maintenance.executions execution ON execution.tenant_id=participant.tenant_id
         AND execution.work_order_action_id=participant.action_id AND execution.id=$2
       WHERE participant.tenant_id=$1 AND participant.user_id=$3
         AND participant.invitation_status IN ('PRIMARY','ACCEPTED')
       ON CONFLICT DO NOTHING`, [tenantId, executionId, userId],
    );
  }

  async closeParticipantWorkInterval(client: PoolClient, tenantId: string, executionId: string, userId: string, reason: 'PAUSE'|'GLOBAL_PAUSE'|'COMPLETED'|'LEFT'|'SHIFT_HANDOFF', pauseReason: string | null): Promise<boolean> {
    const result = await client.query(
      `UPDATE maintenance.execution_participant_work_intervals
       SET ended_at=clock_timestamp(),ended_reason=$4,pause_reason=$5
       WHERE tenant_id=$1 AND execution_id=$2 AND user_id=$3 AND ended_at IS NULL`,
      [tenantId, executionId, userId, reason, pauseReason],
    );
    return (result.rowCount ?? 0) > 0;
  }

  async insertPartShortage(client: PoolClient, tenantId: string, execution: OperationsRow, userId: string, input: PartShortageInput, evidenceId: string | null): Promise<OperationsRow> {
    const result = await client.query<OperationsRow>(
      `INSERT INTO maintenance.work_order_part_shortages
       (tenant_id,work_order_id,action_id,execution_id,reported_by,part_code,description,quantity,unit,observation,blocking,evidence_id)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
       RETURNING id,tenant_id,work_order_id,action_id,execution_id,reported_by,part_code,description,
         quantity,unit,observation,blocking,evidence_id,status,created_at`,
      [tenantId,execution.work_order_id,execution.work_order_action_id,execution.id,userId,input.partCode,
        input.description,input.quantity,input.unit,input.observation,input.blocking,evidenceId],
    );
    return required(result.rows, 'A pendência de peça não foi registrada.');
  }

  async listPartShortages(client: PoolClient, tenantId: string, filter: { executionId?: string; workOrderId?: string }): Promise<OperationsRow[]> {
    const result = await client.query<OperationsRow>(
      `SELECT shortage.id,shortage.work_order_id,shortage.action_id,shortage.execution_id,
        shortage.reported_by,reporter.name AS reported_by_name,shortage.part_code,shortage.description,
        shortage.quantity,shortage.unit,shortage.observation,shortage.blocking,shortage.evidence_id,
        shortage.status,shortage.resolution_note,shortage.resolved_by,resolver.name AS resolved_by_name,
        shortage.resolved_at,shortage.created_at,shortage.updated_at,
        storage_object.original_name AS evidence_name,
        CASE WHEN storage_object.provider='LOCAL_PRIVATE'
          THEN '/v1/maintenance/evidence-files/'||storage_object.id::text ELSE NULL END AS evidence_url
       FROM maintenance.work_order_part_shortages shortage
       JOIN iam.users reporter ON reporter.tenant_id=shortage.tenant_id AND reporter.id=shortage.reported_by
       LEFT JOIN iam.users resolver ON resolver.tenant_id=shortage.tenant_id AND resolver.id=shortage.resolved_by
       LEFT JOIN maintenance.evidence evidence ON evidence.tenant_id=shortage.tenant_id AND evidence.id=shortage.evidence_id
       LEFT JOIN platform.storage_objects storage_object ON storage_object.tenant_id=evidence.tenant_id AND storage_object.id=evidence.storage_object_id
       WHERE shortage.tenant_id=$1 AND ($2::uuid IS NULL OR shortage.execution_id=$2)
         AND ($3::uuid IS NULL OR shortage.work_order_id=$3)
       ORDER BY shortage.created_at DESC,shortage.id`,
      [tenantId,filter.executionId ?? null,filter.workOrderId ?? null],
    );
    return result.rows;
  }

  async listPlantPartShortages(client: PoolClient, tenantId: string, userId: string, shortageId?: string): Promise<OperationsRow[]> {
    const result=await client.query<OperationsRow>(
      `SELECT shortage.id,shortage.work_order_id,work_order.operational_code AS work_order_code,
        shortage.action_id,shortage.execution_id,execution.status AS execution_status,
        shortage.reported_by,reporter.name AS reported_by_name,shortage.part_code AS codigo_peca,
        shortage.description AS descricao,shortage.quantity AS quantidade,shortage.unit AS unidade,
        shortage.observation AS observacao,shortage.blocking AS impeditiva,shortage.evidence_id,
        shortage.status,shortage.resolution_note,shortage.resolved_by,resolver.name AS resolved_by_name,
        shortage.resolved_at,shortage.created_at,storage_object.original_name AS evidence_name,
        CASE WHEN storage_object.provider='LOCAL_PRIVATE' THEN '/v1/maintenance/evidence-files/'||storage_object.id::text ELSE NULL END AS evidence_url
       FROM maintenance.work_order_part_shortages shortage
       JOIN maintenance.work_orders work_order ON work_order.tenant_id=shortage.tenant_id AND work_order.id=shortage.work_order_id
       JOIN maintenance.executions execution ON execution.tenant_id=shortage.tenant_id AND execution.id=shortage.execution_id
       JOIN cmms.assets asset ON asset.tenant_id=work_order.tenant_id AND asset.id=work_order.asset_id
       JOIN cmms.lines line ON line.tenant_id=asset.tenant_id AND line.id=asset.line_id
       JOIN cmms.sectors sector ON sector.tenant_id=line.tenant_id AND sector.id=line.sector_id
       JOIN iam.users reporter ON reporter.tenant_id=shortage.tenant_id AND reporter.id=shortage.reported_by
       LEFT JOIN iam.users resolver ON resolver.tenant_id=shortage.tenant_id AND resolver.id=shortage.resolved_by
       LEFT JOIN maintenance.evidence evidence ON evidence.tenant_id=shortage.tenant_id AND evidence.id=shortage.evidence_id
       LEFT JOIN platform.storage_objects storage_object ON storage_object.tenant_id=evidence.tenant_id AND storage_object.id=evidence.storage_object_id
       WHERE shortage.tenant_id=$1 AND ($3::uuid IS NULL OR shortage.id=$3::uuid) AND EXISTS (
         SELECT 1 FROM iam.user_scope_assignments scope
         WHERE scope.tenant_id=$1 AND scope.user_id=$2 AND scope.status='ACTIVE'
           AND ((scope.scope_type='TENANT' AND scope.plant_id IS NULL)
             OR (scope.scope_type='PLANT' AND scope.plant_id=sector.plant_id)
             OR (scope.scope_type='SECTOR' AND scope.sector_id=sector.id)
             OR (scope.scope_type='LINE' AND scope.line_id=line.id)
             OR (scope.scope_type='ASSET' AND scope.asset_id=asset.id)))
       ORDER BY (shortage.status='OPEN') DESC,shortage.created_at DESC LIMIT CASE WHEN $3::uuid IS NULL THEN 100 ELSE 1 END`,[tenantId,userId,shortageId ?? null]);
    return result.rows;
  }

  async findPartShortage(client: PoolClient, tenantId: string, workOrderId: string, shortageId: string, lock = false): Promise<OperationsRow | null> {
    const result = await client.query<OperationsRow>(
      `SELECT * FROM maintenance.work_order_part_shortages
       WHERE tenant_id=$1 AND work_order_id=$2 AND id=$3 ${lock ? 'FOR UPDATE' : ''}`,
      [tenantId,workOrderId,shortageId],
    );
    return result.rows[0] ?? null;
  }

  async transitionPartShortage(client: PoolClient, tenantId: string, shortageId: string, userId: string, status: 'RESOLVED'|'CANCELLED', note: string): Promise<void> {
    const result = await client.query(
      `UPDATE maintenance.work_order_part_shortages
       SET status=$4,resolution_note=$5,resolved_by=$3,resolved_at=clock_timestamp(),updated_at=clock_timestamp()
       WHERE tenant_id=$1 AND id=$2 AND status='OPEN'`,
      [tenantId,shortageId,userId,status,note],
    );
    if (result.rowCount !== 1) throw new Error('A pendência deixou de estar aberta durante a atualização.');
  }

  async countOpenBlockingPartShortages(client: PoolClient, tenantId: string, executionId: string): Promise<number> {
    const result = await client.query<{ total: number }>(
      `SELECT count(*)::integer AS total FROM maintenance.work_order_part_shortages
       WHERE tenant_id=$1 AND execution_id=$2 AND status='OPEN' AND blocking`, [tenantId,executionId],
    );
    return result.rows[0]?.total ?? 0;
  }

  async openGlobalPauseReason(client: PoolClient, tenantId: string, executionId: string): Promise<string | null> {
    const result = await client.query<{ reason_code: string }>(
      `SELECT reason_code FROM maintenance.execution_global_pause_periods
       WHERE tenant_id=$1 AND execution_id=$2 AND ended_at IS NULL ORDER BY started_at DESC LIMIT 1`,
      [tenantId,executionId],
    );
    return result.rows[0]?.reason_code ?? null;
  }

  async insertShortageEvidence(client: PoolClient, tenantId: string, execution: OperationsRow, userId: string, input: EvidenceInput): Promise<string> {
    const result = await client.query<{ id: string }>(
      `INSERT INTO maintenance.evidence
       (tenant_id,execution_id,work_order_action_id,execution_checklist_item_id,asset_id,component_id,evidence_type,storage_object_id,observation,user_id,captured_at)
       VALUES ($1,$2,$3,NULL,$4,$5,'PHOTO',$6,$7,$8,COALESCE($9,clock_timestamp())) RETURNING id`,
      [tenantId,execution.id,execution.work_order_action_id,execution.asset_id,execution.component_id,
        input.storageObjectId,input.observation,userId,input.capturedAt],
    );
    return required(result.rows, 'A foto da pendência não foi vinculada.').id;
  }

  async notifyPlantPcmOfShortage(client: PoolClient, tenantId: string, shortage: OperationsRow, execution: OperationsRow): Promise<void> {
    const result = await client.query<{ id: string }>(
      `INSERT INTO workflow.notifications
       (tenant_id,notification_type,title,message,entity_type,entity_id,priority,action_route,action_payload,audience,deduplication_key)
       SELECT $1,'PART_SHORTAGE_REPORTED','Falta de peça · '||work_order.operational_code,
         'Peça pendente na OS '||work_order.operational_code||': '||$4,
         'WORK_ORDER_PART_SHORTAGE',$2::uuid,'HIGH','/pcm?partShortageId='||$3::text,
         jsonb_build_object('entityType','WORK_ORDER_PART_SHORTAGE','entityId',$3::text),
         jsonb_build_object('roleCode','PCM','plantId',sector.plant_id::text),'part-shortage:'||$3::text
       FROM maintenance.work_orders work_order
       JOIN cmms.assets asset ON asset.tenant_id=work_order.tenant_id AND asset.id=work_order.asset_id
       JOIN cmms.lines line ON line.tenant_id=asset.tenant_id AND line.id=asset.line_id
       JOIN cmms.sectors sector ON sector.tenant_id=line.tenant_id AND sector.id=line.sector_id
       WHERE work_order.tenant_id=$1 AND work_order.id=$5
       ON CONFLICT (tenant_id,deduplication_key)
         WHERE deduplication_key IS NOT NULL AND status='ACTIVE' DO NOTHING RETURNING id`,
      [tenantId,shortage.id,shortage.id,shortage.description,execution.work_order_id],
    );
    const notificationId = result.rows[0]?.id;
    if (!notificationId) return;
    await client.query(
      `INSERT INTO workflow.notification_recipients
       (tenant_id,notification_id,user_id,delivery_status,delivered_at,last_notified_at,delivery_attempts)
       SELECT DISTINCT $1::uuid,$2::uuid,account.id,'DELIVERED',clock_timestamp(),clock_timestamp(),1
       FROM iam.users account
       JOIN iam.user_roles user_role ON user_role.tenant_id=account.tenant_id AND user_role.user_id=account.id
       JOIN iam.roles role ON role.tenant_id=user_role.tenant_id AND role.id=user_role.role_id
       JOIN iam.user_scope_assignments scope ON scope.tenant_id=account.tenant_id AND scope.user_id=account.id
       JOIN cmms.assets asset ON asset.tenant_id=$1::uuid AND asset.id=$3::uuid
       JOIN cmms.lines line ON line.tenant_id=asset.tenant_id AND line.id=asset.line_id
       JOIN cmms.sectors sector ON sector.tenant_id=line.tenant_id AND sector.id=line.sector_id
       WHERE account.tenant_id=$1::uuid AND account.status='ACTIVE' AND account.deleted_at IS NULL
         AND role.code='PCM' AND role.status='ACTIVE' AND role.deleted_at IS NULL
         AND user_role.valid_from<=clock_timestamp() AND (user_role.valid_until IS NULL OR user_role.valid_until>clock_timestamp())
         AND scope.status='ACTIVE'
         AND ((scope.scope_type='TENANT' AND scope.plant_id IS NULL)
           OR (scope.scope_type='PLANT' AND scope.plant_id=sector.plant_id)
           OR (scope.scope_type='SECTOR' AND scope.sector_id=sector.id)
           OR (scope.scope_type='LINE' AND scope.line_id=line.id)
           OR (scope.scope_type='ASSET' AND scope.asset_id=asset.id))
       ON CONFLICT (tenant_id,notification_id,user_id) DO NOTHING`,
      [tenantId,notificationId,execution.asset_id],
    );
  }

  async insertShiftHandoff(client: PoolClient, tenantId: string, execution: OperationsRow, userId: string, input: ShiftHandoffInput): Promise<string> {
    const result = await client.query<{ id: string }>(
      `INSERT INTO maintenance.execution_shift_handoffs
       (tenant_id,work_order_id,action_id,execution_id,participant_id,user_id,equipment_condition,pending_work,recommended_next_step)
       SELECT $1,$2,$3,$4,participant.id,$5,$6,$7,$8
       FROM maintenance.work_order_action_participants participant
       WHERE participant.tenant_id=$1 AND participant.action_id=$3 AND participant.user_id=$5
         AND participant.invitation_status IN ('PRIMARY','ACCEPTED') RETURNING id`,
      [tenantId,execution.work_order_id,execution.work_order_action_id,execution.id,userId,
        input.equipmentCondition,input.pendingWork,input.recommendedNextStep],
    );
    return required(result.rows, 'A passagem de turno não foi registrada.').id;
  }

  async countOtherOpenParticipantIntervals(client: PoolClient, tenantId: string, executionId: string, userId: string): Promise<number> {
    const result = await client.query<{ total: number }>(
      `SELECT count(*)::integer AS total FROM maintenance.execution_participant_work_intervals
       WHERE tenant_id=$1 AND execution_id=$2 AND user_id<>$3 AND ended_at IS NULL`,
      [tenantId,executionId,userId],
    );
    return result.rows[0]?.total ?? 0;
  }

  async closeAllParticipantWorkIntervals(client: PoolClient, tenantId: string, executionId: string, reason: 'GLOBAL_PAUSE'|'COMPLETED'): Promise<void> {
    await client.query(
      `UPDATE maintenance.execution_participant_work_intervals
       SET ended_at=clock_timestamp(),ended_reason=$3
       WHERE tenant_id=$1 AND execution_id=$2 AND ended_at IS NULL`, [tenantId, executionId, reason],
    );
  }

  async hasOpenParticipantWorkInterval(client: PoolClient, tenantId: string, executionId: string, userId: string): Promise<boolean> {
    const result = await client.query<{ exists: boolean }>(
      `SELECT EXISTS (
         SELECT 1 FROM maintenance.execution_participant_work_intervals
         WHERE tenant_id=$1 AND execution_id=$2 AND user_id=$3 AND ended_at IS NULL
       ) AS exists`, [tenantId, executionId, userId],
    );
    return result.rows[0]?.exists ?? false;
  }

  async assignAction(client: PoolClient, actionId: string, technicianId: string, supportTechnicianIds: readonly string[]): Promise<void> {
    await client.query(
      `UPDATE maintenance.work_order_actions SET responsible_id=$2,
       technical_analysis=jsonb_set(COALESCE(technical_analysis, '{}'::jsonb), '{tecnicos_apoio_ids}', $3::jsonb, true), updated_at=clock_timestamp()
       WHERE id=$1 AND status='READY'`,
      [actionId, technicianId, JSON.stringify(supportTechnicianIds)],
    );
    await client.query(
      `UPDATE maintenance.work_orders work_order SET responsible_id=$2, updated_at=clock_timestamp()
       FROM maintenance.work_order_actions action
       WHERE action.id=$1 AND work_order.id=action.work_order_id`,
      [actionId, technicianId],
    );
  }

  async createWorkOrder(
    client: PoolClient,
    tenantId: string,
    id: string,
    code: string,
    userId: string,
    input: WorkOrderInput,
    context: OperationsRow,
    contentHash: string,
  ): Promise<void> {
    await client.query(
      `
        INSERT INTO maintenance.work_orders (
          id, tenant_id, code, asset_id, component_id, maintenance_plan_version_id,
          origin_type, origin_entity_id, work_type, execution_mode, improvement_category, title, description, priority,
          requester_id, responsible_id, maintenance_stop_mode, technical_analysis,
          scheduled_for, content_hash_sha256
        ) VALUES (
          $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12,
          $13, $14, $15, $16, $17, $18::jsonb, $19, $20
        )
      `,
      [
        id,
        tenantId,
        code,
        context.asset_id,
        context.component_id,
        input.planVersionId,
        input.originType,
        input.originEntityId,
        input.workType,
        input.executionMode,
        input.improvementCategory,
        input.title,
        input.description,
        input.priority,
        userId,
        null,
        context.maintenance_stop_mode,
        JSON.stringify(input.technicalAnalysis),
        input.scheduledFor,
        contentHash,
      ],
    );
  }

  async findOccurrenceForWorkOrderConversion(
    client: PoolClient,
    occurrenceId: string,
  ): Promise<OperationsRow | null> {
    const result = await client.query<OperationsRow>(
      `SELECT id,tenant_id,asset_id,component_id,status,treatment_status,request_kind,requested_quality,requested_safety,request_returned,
              work_order_id,work_order_action_id,
              CASE WHEN request_kind IS NOT NULL THEN (
                SELECT h.payload->>'programada_para'
                FROM maintenance.history_events h
                WHERE h.tenant_id=o.tenant_id AND h.payload->>'occurrenceId'=o.id::text
                  AND h.event_type IN ('OCCURRENCE_REPORTED','SHARED_REQUEST_CORRECTED')
                ORDER BY h.occurred_at DESC,h.id DESC LIMIT 1
              ) END AS requested_scheduled_for
       FROM maintenance.operational_occurrences o
       WHERE id=$1
       FOR UPDATE`,
      [occurrenceId],
    );
    return result.rows[0] ?? null;
  }

  async findWorkOrdersByOriginEntity(
    client: PoolClient,
    originEntityId: string,
  ): Promise<readonly OperationsRow[]> {
    const result = await client.query<OperationsRow>(
      `SELECT *
       FROM maintenance.work_orders
       WHERE origin_entity_id=$1 AND status<>'CANCELLED'
       ORDER BY created_at,id
       FOR UPDATE`,
      [originEntityId],
    );
    return result.rows;
  }

  async cancelWorkOrder(client: PoolClient, workOrderId: string): Promise<void> {
    const result = await client.query<{
      tenant_id: string;
      origin_type: string;
      origin_entity_id: string | null;
    }>(
      `UPDATE maintenance.work_orders
       SET status='CANCELLED', updated_at=clock_timestamp()
       WHERE id=$1 AND status='DRAFT'
         AND technical_demand_id IS NULL
         AND NOT EXISTS (SELECT 1 FROM maintenance.work_order_actions action WHERE action.work_order_id=$1)
         AND NOT EXISTS (SELECT 1 FROM maintenance.executions execution WHERE execution.work_order_id=$1)
       RETURNING tenant_id,origin_type,origin_entity_id`,
      [workOrderId],
    );
    const cancelled = result.rows[0];
    if (result.rowCount !== 1 || !cancelled) return;
    await client.query(
      `UPDATE maintenance.operational_occurrences
       SET work_order_id=NULL, work_order_action_id=NULL, status='OPEN',
           treatment_status='UNDER_ANALYSIS', updated_at=clock_timestamp()
       WHERE tenant_id=$1 AND id=$2 AND work_order_id=$3`,
      [cancelled.tenant_id, cancelled.origin_entity_id, workOrderId],
    );
    await client.query(
      `UPDATE workflow.notifications notification
       SET status='ACTIVE'
       WHERE notification.notification_type='OCCURRENCE_REPORTED'
         AND notification.entity_type='OPERATIONAL_OCCURRENCE'
         AND notification.status='RETRACTED'
         AND notification.tenant_id=$1 AND notification.entity_id=$2
         AND (notification.deduplication_key IS NULL OR NOT EXISTS (
           SELECT 1 FROM workflow.notifications active
           WHERE active.tenant_id=notification.tenant_id
             AND active.deduplication_key=notification.deduplication_key
             AND active.status='ACTIVE'
         ))`,
      [cancelled.tenant_id, cancelled.origin_entity_id],
    );
  }

  async hasAnyWorkOrderExecution(client: PoolClient, workOrderId: string): Promise<boolean> {
    const result = await client.query(
      'SELECT 1 FROM maintenance.executions WHERE work_order_id=$1 LIMIT 1',
      [workOrderId],
    );
    return result.rows.length > 0;
  }

  async linkOccurrenceToWorkOrder(
    client: PoolClient,
    occurrenceId: string,
    workOrderId: string,
  ): Promise<void> {
    const result = await client.query(
      `UPDATE maintenance.operational_occurrences
       SET work_order_id=$2,
           status=CASE WHEN status IN ('CLOSED','RESOLVED') THEN status ELSE 'IN_TREATMENT' END,
           treatment_status=CASE WHEN status IN ('CLOSED','RESOLVED') THEN treatment_status ELSE 'WORK_ORDER_CREATED' END,
           updated_at=clock_timestamp()
       WHERE id=$1 AND (work_order_id IS NULL OR work_order_id=$2)`,
      [occurrenceId, workOrderId],
    );
    if ((result.rowCount ?? 0) !== 1) {
      throw new Error('A ocorrência já está vinculada a outra ordem de serviço.');
    }
  }

  async retractOccurrenceNotification(
    client: PoolClient,
    occurrenceId: string,
  ): Promise<void> {
    await client.query(
      `UPDATE workflow.notifications
       SET status='RETRACTED'
       WHERE (entity_type='OPERATIONAL_OCCURRENCE' OR notification_type='PCM_OCCURRENCE_TREATMENT_DUE') AND entity_id=$1 AND status='ACTIVE'`,
      [occurrenceId],
    );
  }

  private async linkOccurrenceReleaseAction(
    client: PoolClient,
    workOrderId: string,
    actionId: string,
  ): Promise<void> {
    const linked = await client.query<OperationsRow>(
      `UPDATE maintenance.operational_occurrences
       SET work_order_action_id=$2,updated_at=clock_timestamp()
       WHERE work_order_id=$1 AND (work_order_action_id IS NULL OR work_order_action_id=$2)
       RETURNING id, request_kind`,
      [workOrderId, actionId],
    );
    for (const occurrence of linked.rows) {
      if (occurrence.request_kind) await this.retractOccurrenceNotification(client, occurrence.id);
    }
  }

  async correctWorkOrder(
    client: PoolClient,
    workOrderId: string,
    input: WorkOrderCorrectionInput,
    contentHash: string,
  ): Promise<void> {
    await client.query(
      `UPDATE maintenance.work_orders
       SET title = $2, description = $3, priority = $4, responsible_id = NULL,
           scheduled_for = $5, technical_analysis = $6::jsonb,
           execution_mode = $7, improvement_category = $8,
           content_hash_sha256 = $9, technical_demand_id = NULL,
           status = 'DRAFT', submitted_at = NULL, updated_at = clock_timestamp()
       WHERE id = $1`,
      [
        workOrderId,
        input.title,
        input.description,
        input.priority,
        input.scheduledFor,
        JSON.stringify(input.technicalAnalysis),
        input.executionMode,
        input.improvementCategory,
        contentHash,
      ],
    );
  }

  async listWorkOrders(
    client: PoolClient,
    query: WorkOrderListQuery,
  ): Promise<readonly OperationsRow[]> {
    const result = await client.query<OperationsRow>(
      `
        SELECT work_order.id, work_order.operational_code AS codigo,
               work_order.code AS codigo_legado, work_order.operational_number AS numero_operacional,
               work_order.title AS titulo,
               work_order.description AS descricao,
               work_order.priority AS prioridade, work_order.status,
               work_order.origin_type AS origem,
               work_order.origin_entity_id AS entidade_origem_id,
               work_order.work_type AS tipo,
               work_order.execution_mode AS modo_execucao,
               work_order.improvement_category AS categoria_melhoria,
               work_order.asset_id AS ativo_id, asset.tag AS ativo_tag, asset.name AS ativo_nome,
               line.id AS linha_id, line.tag AS linha_tag, line.name AS linha_nome,
               sector.id AS setor_id, sector.tag AS setor_tag, sector.name AS setor_nome,
               work_order.responsible_id AS responsavel_id,
               responsible.name AS responsavel_nome,
               work_order.component_id AS componente_id,
               component.tag AS componente_tag, component.name AS componente_nome,
               work_order.maintenance_plan_version_id AS plano_versao_id,
               plan.id AS plano_id, plan.code AS plano_codigo, plan.name AS plano_nome,
               plan_version.revision AS plano_revisao,
               plan_version.maintenance_stop_mode AS modo_parada_manutencao,
               plan_version.technical_analysis AS plano_analise_tecnica,
               work_order.technical_analysis AS analise_tecnica,
               checklist_items.total_itens AS plano_itens_count,
               work_order.scheduled_for AS programada_para,
               work_order.created_at AS criada_em, work_order.updated_at AS atualizado_em,
               work_order.released_at AS liberada_em,
               demand.id AS demanda_id,
               demand.status AS validacao_status,
               demand.signature_policy AS politica_assinatura,
               demand.completed_signature_count AS assinaturas_realizadas,
               demand.required_signature_count AS assinaturas_exigidas,
               demand.current_area_id AS area_atual_id,
               area.name AS area_atual_nome,
               demand.current_technical_role_id AS cargo_atual_id,
               technical_role.name AS cargo_atual_nome,
               action.id AS acao_id,
               action.status AS acao_status,
               execution.status AS execucao_status, operator.name AS executor_nome,
               execution.started_at AS execucao_iniciada_em,
               pause.reason_code AS motivo_pausa, pause.reason_detail AS detalhe_pausa
        FROM maintenance.work_orders work_order
        JOIN cmms.assets asset ON asset.id = work_order.asset_id
        JOIN cmms.lines line ON line.id = asset.line_id
        JOIN cmms.sectors sector ON sector.id = line.sector_id
        LEFT JOIN iam.users responsible ON responsible.id = work_order.responsible_id
        LEFT JOIN cmms.components component ON component.id = work_order.component_id
        JOIN maintenance.maintenance_plan_versions plan_version
          ON plan_version.id = work_order.maintenance_plan_version_id
        JOIN maintenance.maintenance_plans plan
          ON plan.id = plan_version.maintenance_plan_id
        JOIN LATERAL (
          SELECT count(*) FILTER (WHERE item.status = 'ACTIVE')::integer AS total_itens
          FROM maintenance.checklist_items item
          WHERE item.checklist_template_version_id = plan_version.checklist_template_version_id
        ) checklist_items ON true
        LEFT JOIN workflow.technical_demands demand ON demand.id = work_order.technical_demand_id
        LEFT JOIN iam.technical_areas area ON area.id = demand.current_area_id
        LEFT JOIN iam.technical_roles technical_role ON technical_role.id = demand.current_technical_role_id
        LEFT JOIN LATERAL (
          SELECT latest_action.id, latest_action.status
          FROM maintenance.work_order_actions latest_action
          WHERE latest_action.work_order_id = work_order.id
          ORDER BY latest_action.generated_at DESC, latest_action.id DESC
          LIMIT 1
        ) action ON true
        LEFT JOIN LATERAL (
          SELECT current_execution.* FROM maintenance.executions current_execution
          WHERE current_execution.work_order_action_id = action.id
          ORDER BY current_execution.created_at DESC, current_execution.id DESC LIMIT 1
        ) execution ON true
        LEFT JOIN iam.users operator ON operator.id = execution.operator_id
        LEFT JOIN LATERAL (
          SELECT period.reason_code, period.reason_detail
          FROM maintenance.execution_global_pause_periods period
          WHERE period.execution_id = execution.id AND period.ended_at IS NULL
          ORDER BY period.created_at DESC, period.id DESC LIMIT 1
        ) pause ON true
        WHERE ($1 = '' OR work_order.operational_code ILIKE '%' || $1 || '%' OR work_order.code ILIKE '%' || $1 || '%' OR work_order.title ILIKE '%' || $1 || '%' OR asset.tag ILIKE '%' || $1 || '%' OR asset.name ILIKE '%' || $1 || '%' OR responsible.name ILIKE '%' || $1 || '%')
          AND ($2::text IS NULL OR work_order.status = $2)
          AND ($3::uuid IS NULL OR work_order.asset_id = $3)
          AND ($5::uuid IS NULL OR sector.id=$5)
          AND ($6='all'
            OR ($6='running' AND work_order.status='IN_PROGRESS')
            OR ($6='blocked' AND work_order.status='BLOCKED')
            OR ($6='completed' AND work_order.status='COMPLETED')
            OR ($6='queued' AND work_order.status IN ('DRAFT','IN_TECHNICAL_REVIEW','CHANGES_REQUESTED','APPROVED','RELEASED','QUARANTINED'))
            OR ($6='late' AND work_order.scheduled_for < clock_timestamp() AND work_order.status NOT IN ('DRAFT','COMPLETED','CANCELLED')))
        ORDER BY CASE work_order.priority WHEN 'CRITICAL' THEN 1 WHEN 'HIGH' THEN 2 WHEN 'MEDIUM' THEN 3 ELSE 4 END,
                 work_order.created_at DESC, work_order.id DESC
        LIMIT $4 OFFSET $7
      `,
      [query.search, query.status, query.assetId, query.limit, query.sectorId ?? null, query.trackingFilter ?? 'all', query.offset ?? 0],
    );
    return result.rows;
  }

  async trackingSummary(client: PoolClient, search: string, sectorId: string | null) {
    const result = await client.query(`SELECT count(*)::integer AS all,
      count(*) FILTER (WHERE work_order.status='IN_PROGRESS')::integer AS running,
      count(*) FILTER (WHERE work_order.status='BLOCKED')::integer AS blocked,
      count(*) FILTER (WHERE work_order.status='COMPLETED')::integer AS completed,
      count(*) FILTER (WHERE work_order.status IN ('DRAFT','IN_TECHNICAL_REVIEW','CHANGES_REQUESTED','APPROVED','RELEASED','QUARANTINED'))::integer AS queued,
      count(*) FILTER (WHERE work_order.scheduled_for < clock_timestamp() AND work_order.status NOT IN ('DRAFT','COMPLETED','CANCELLED'))::integer AS late
      FROM maintenance.work_orders work_order JOIN cmms.assets asset ON asset.id=work_order.asset_id
      JOIN cmms.lines line ON line.id=asset.line_id JOIN cmms.sectors sector ON sector.id=line.sector_id
      LEFT JOIN iam.users responsible ON responsible.id=work_order.responsible_id
      WHERE ($1='' OR work_order.operational_code ILIKE '%'||$1||'%' OR work_order.code ILIKE '%'||$1||'%' OR work_order.title ILIKE '%'||$1||'%' OR asset.tag ILIKE '%'||$1||'%' OR asset.name ILIKE '%'||$1||'%' OR responsible.name ILIKE '%'||$1||'%')
      AND ($2::uuid IS NULL OR sector.id=$2)`,[search,sectorId]);
    const sectors = await client.query(`SELECT DISTINCT sector.id,sector.name AS nome FROM maintenance.work_orders work_order
      JOIN cmms.assets asset ON asset.id=work_order.asset_id JOIN cmms.lines line ON line.id=asset.line_id JOIN cmms.sectors sector ON sector.id=line.sector_id ORDER BY sector.name,sector.id`);
    return { contadores:result.rows[0],setores:sectors.rows };
  }

  async findWorkOrder(client: PoolClient, id: string, lock = false): Promise<OperationsRow | null> {
    const result = await client.query<OperationsRow>(
      `SELECT * FROM maintenance.work_orders WHERE id = $1 ${lock ? 'FOR UPDATE' : ''}`,
      [id],
    );
    return result.rows[0] ?? null;
  }

  async getWorkOrderDetail(client: PoolClient, id: string): Promise<OperationsRow | null> {
    const result = await client.query<OperationsRow>(
      `
        SELECT work_order.id, work_order.operational_code AS codigo,
               work_order.code AS codigo_legado, work_order.operational_number AS numero_operacional,
               work_order.title AS titulo,
               work_order.description AS descricao, work_order.priority AS prioridade,
               work_order.status, work_order.origin_type AS tipo_origem,
               work_order.origin_entity_id AS entidade_origem_id,
               work_order.work_type AS tipo_trabalho, work_order.asset_id AS ativo_id,
               work_order.execution_mode AS modo_execucao,
               work_order.improvement_category AS categoria_melhoria,
               asset.tag AS ativo_tag, asset.name AS ativo_nome,
        line.id AS linha_id, line.tag AS linha_tag, line.name AS linha_nome,
        sector.id AS setor_id, sector.tag AS setor_tag, sector.name AS setor_nome,
        work_order.responsible_id AS responsavel_id, responsible.name AS responsavel_nome,
               work_order.component_id AS componente_id, component.tag AS componente_tag,
               component.name AS componente_nome,
               work_order.maintenance_plan_version_id AS plano_versao_id,
               plan.id AS plano_id, plan.code AS plano_codigo, plan.name AS plano_nome,
               plan_version.revision AS plano_revisao,
               plan_version.checklist_template_version_id AS checklist_versao_id,
               checklist_template.name AS checklist_nome,
               COALESCE((SELECT jsonb_agg(jsonb_build_object(
                 'id', item.id, 'sequencia', item.sequence, 'titulo', item.title,
                 'instrucao', item.instruction, 'tipo_resposta', item.response_type_code,
                 'categoria', item.category, 'obrigatorio', item.required,
                 'evidencia_obrigatoria', item.evidence_required,
                 'minimo_evidencias', item.minimum_evidence_photos,
                 'bloqueia_conclusao', item.blocks_completion,
                 'parametro_id', item.parameter_definition_id,
                 'valor_esperado', item.expected_value, 'minimo', item.minimum_value,
                 'maximo', item.maximum_value, 'unidade', item.unit,
                 'opcoes', item.options
               ) ORDER BY item.sequence)
               FROM maintenance.checklist_items item
               WHERE item.checklist_template_version_id = plan_version.checklist_template_version_id
                 AND item.status = 'ACTIVE'), '[]'::jsonb) AS checklist_itens,
               work_order.maintenance_stop_mode AS modo_parada,
               work_order.technical_analysis AS analise_tecnica,
               work_order.scheduled_for AS programada_para,
               work_order.submitted_at AS enviada_validacao_em,
               work_order.released_at AS liberada_em,
               work_order.created_at AS criada_em, work_order.updated_at AS atualizada_em,
               jsonb_build_object(
                 'materiais', cost.material_cost, 'mao_obra_interna',cost.internal_labor_cost,
                 'servicos_externos', cost.external_service_cost,
                 'total_realizado', cost.realized_total,
                 'materiais_sem_preco', cost.materials_pending_price,
                 'servicos_sem_preco', cost.external_services_pending_price,
                 'dados_financeiros_pendentes', cost.financial_data_pending
               ) AS custos,
               COALESCE((SELECT jsonb_agg(jsonb_build_object(
                 'id', service.id, 'prestador', service.provider_name,
                 'descricao', service.description, 'valor', service.amount, 'categoria_custo',service.cost_category,
                 'data_servico', service.service_date, 'observacao', service.notes,
                 'registrado_em', service.created_at
               ) ORDER BY service.created_at, service.id)
               FROM maintenance.external_services service
               WHERE service.work_order_id=work_order.id), '[]'::jsonb) AS servicos_externos,
               CASE WHEN demand.id IS NULL THEN NULL ELSE jsonb_build_object(
                 'id', demand.id, 'status', demand.status,
                 'politica_assinatura', demand.signature_policy,
                 'assinaturas_exigidas', demand.required_signature_count,
                 'assinaturas_realizadas', demand.completed_signature_count,
                 'requisitos', COALESCE((SELECT jsonb_agg(jsonb_build_object(
                   'id', requirement.id, 'codigo', requirement.requirement_code,
                   'status', requirement.status, 'quantidade_exigida', requirement.required_count,
                   'quantidade_realizada', requirement.fulfilled_count,
                   'area_id', requirement.technical_area_id
                 ) ORDER BY requirement.requirement_code)
                 FROM workflow.demand_validator_requirements requirement
                 WHERE requirement.technical_demand_id = demand.id), '[]'::jsonb),
                 'assinaturas', COALESCE((SELECT jsonb_agg(jsonb_build_object(
                   'id', signature.id, 'usuario_id', signature.user_id,
                   'usuario', signer.name, 'area_id', signature.technical_area_id,
                   'significado', signature.meaning, 'assinada_em', signature.signed_at,
                   'hash', signature.signature_hash_sha256
                 ) ORDER BY signature.signed_at)
                 FROM workflow.technical_signatures signature
                 JOIN iam.users signer ON signer.id = signature.user_id
                 WHERE signature.technical_demand_id = demand.id
                   AND NOT EXISTS (SELECT 1 FROM workflow.technical_signature_revocations revocation
                                   WHERE revocation.technical_signature_id = signature.id)), '[]'::jsonb)
               ) END AS validacao,
               COALESCE((SELECT jsonb_agg(jsonb_build_object(
                 'acao', audit_event.action,
                 'entidade', audit_event.entity_type,
                 'entidade_id', audit_event.entity_id,
                 'usuario', audit_user.name,
                 'perfil', audit_event.role_snapshot,
                 'ocorreu_em', audit_event.occurred_at
               ) ORDER BY audit_event.occurred_at)
               FROM audit.events audit_event
               LEFT JOIN iam.users audit_user ON audit_user.id = audit_event.user_id
               WHERE audit_event.tenant_id = work_order.tenant_id
                 AND (
                   audit_event.entity_id = work_order.id::text
                   OR audit_event.entity_id = demand.id::text
                   OR EXISTS (
                     SELECT 1
                     FROM maintenance.work_order_actions audit_action
                     LEFT JOIN maintenance.executions audit_execution
                       ON audit_execution.work_order_action_id = audit_action.id
                     WHERE audit_action.work_order_id = work_order.id
                       AND audit_event.entity_id IN (audit_action.id::text, audit_execution.id::text)
                   )
                 )), '[]'::jsonb) AS auditoria,
               COALESCE((SELECT jsonb_agg(jsonb_build_object(
                 'id', action.id, 'status', action.status, 'responsavel_id', action.responsible_id,
                 'gerada_em', action.generated_at, 'iniciada_em', action.started_at,
                 'concluida_em', action.completed_at
               ) ORDER BY action.generated_at) FROM maintenance.work_order_actions action
               WHERE action.work_order_id = work_order.id), '[]'::jsonb) AS acoes
        FROM maintenance.work_orders work_order
        JOIN cmms.assets asset ON asset.id = work_order.asset_id
        JOIN cmms.lines line ON line.id = asset.line_id
        JOIN cmms.sectors sector ON sector.id = line.sector_id
        LEFT JOIN iam.users responsible ON responsible.id = work_order.responsible_id
        LEFT JOIN cmms.components component ON component.id = work_order.component_id
        JOIN maintenance.maintenance_plan_versions plan_version ON plan_version.id = work_order.maintenance_plan_version_id
        JOIN maintenance.maintenance_plans plan ON plan.id = plan_version.maintenance_plan_id
        JOIN maintenance.checklist_template_versions checklist_version ON checklist_version.id = plan_version.checklist_template_version_id
        JOIN maintenance.checklist_templates checklist_template ON checklist_template.id = checklist_version.checklist_template_id
        LEFT JOIN workflow.technical_demands demand ON demand.id = work_order.technical_demand_id
        JOIN maintenance.work_order_realized_costs cost ON cost.work_order_id=work_order.id
        WHERE work_order.id = $1
      `,
      [id],
    );
    return result.rows[0] ?? null;
  }

  async findTechnicalAreas(client: PoolClient): Promise<readonly OperationsRow[]> {
    const result = await client.query<OperationsRow>(
      `SELECT id, code FROM iam.technical_areas WHERE code IN ('QUALITY', 'SAFETY') AND status = 'ACTIVE'`,
    );
    return result.rows;
  }

  async createDemand(
    client: PoolClient,
    tenantId: string,
    demandId: string,
    workOrder: OperationsRow,
    userId: string,
    roleSnapshot: string,
    input: ReviewSubmissionInput,
  ): Promise<void> {
    await client.query(
      `
        INSERT INTO workflow.technical_demands (
          id, tenant_id, demand_type, entity_type, entity_id, origin_type, origin_id,
          title, description, priority, status, created_by, creator_role_snapshot,
          signature_required, required_signature_count, segregation_required,
          signature_policy, first_response_due_at, resolution_due_at, payload_hash_sha256
        ) VALUES (
          $1, $2, 'WORK_ORDER_VALIDATION', 'WORK_ORDER', $3, $4, $5,
          $6, $7, $8, 'AWAITING_SIGNATURE', $9, $10,
          true, $11, true, $12, $13, $14, $15
        )
      `,
      [
        demandId,
        tenantId,
        workOrder.id,
        workOrder.origin_type,
        workOrder.origin_entity_id,
        workOrder.title,
        workOrder.description,
        workOrder.priority,
        userId,
        roleSnapshot,
        input.requiredSignatures,
        input.signaturePolicy,
        input.firstResponseDueAt,
        input.resolutionDueAt,
        workOrder.content_hash_sha256,
      ],
    );
  }

  async createPostInterventionNotification(
    client: PoolClient,
    tenantId: string,
    demandId: string,
    workOrder: OperationsRow,
    roleCodes: readonly string[],
  ): Promise<void> {
    const code = nonEmptyText(workOrder.operational_code) ?? nonEmptyText(workOrder.code);
    if (!code) throw new Error('A OS não possui código para contextualizar a validação.');
    const result = await client.query<{ id: string }>(
      `INSERT INTO workflow.notifications
       (tenant_id,notification_type,title,message,entity_type,entity_id,priority,
        action_route,action_payload,audience,deduplication_key)
       VALUES ($1,'POST_INTERVENTION_VALIDATION_REQUESTED',$2,$3,'DEMANDAS_TECNICAS',$4,
        'HIGH',$5,$6::jsonb,$7::jsonb,$8)
       ON CONFLICT (tenant_id,deduplication_key)
       WHERE deduplication_key IS NOT NULL AND status='ACTIVE'
       DO UPDATE SET title=EXCLUDED.title,message=EXCLUDED.message,
         action_route=EXCLUDED.action_route,action_payload=EXCLUDED.action_payload
       RETURNING id`,
      [
        tenantId,
        `Validação pós-intervenção · ${code}`,
        `A OS ${code} aguarda validação conforme a política de assinatura definida.`,
        demandId,
        `/validations?validationDemand=${demandId}`,
        JSON.stringify({ entityType: 'DEMANDAS_TECNICAS', entityId: demandId }),
        JSON.stringify({ roleCodes }),
        `post-intervention-validation:${demandId}`,
      ],
    );
    const notificationId = result.rows[0]?.id;
    if (!notificationId) throw new Error('A notificação de validação não foi persistida.');

    await client.query(
      `INSERT INTO workflow.notification_recipients
       (tenant_id,notification_id,user_id,delivery_status,delivered_at,last_notified_at,delivery_attempts)
       SELECT DISTINCT $1::uuid,$2::uuid,user_account.id,'DELIVERED',clock_timestamp(),clock_timestamp(),1
       FROM iam.users user_account
       JOIN iam.user_roles user_role
         ON user_role.tenant_id=user_account.tenant_id AND user_role.user_id=user_account.id
       JOIN iam.roles profile_role
         ON profile_role.tenant_id=user_role.tenant_id AND profile_role.id=user_role.role_id
       JOIN iam.user_technical_assignments assignment
         ON assignment.tenant_id=user_account.tenant_id AND assignment.user_id=user_account.id
       JOIN iam.technical_areas area
         ON area.tenant_id=assignment.tenant_id AND area.id=assignment.technical_area_id
       LEFT JOIN iam.technical_roles technical_role
         ON technical_role.tenant_id=assignment.tenant_id AND technical_role.id=assignment.technical_role_id
       WHERE user_account.tenant_id=$1::uuid AND user_account.status='ACTIVE' AND user_account.deleted_at IS NULL
         AND profile_role.status='ACTIVE' AND profile_role.deleted_at IS NULL
         AND profile_role.code=ANY($3::text[])
         AND area.status='ACTIVE'
         AND assignment.status='ACTIVE' AND assignment.valid_from<=clock_timestamp()
         AND (assignment.valid_until IS NULL OR assignment.valid_until>clock_timestamp())
         AND COALESCE(assignment.can_sign_override,technical_role.can_sign,area.default_signature_required,false)
         AND ((profile_role.code='QUALIDADE' AND area.code='QUALITY')
           OR (profile_role.code='SEGURANCA' AND area.code='SAFETY'))
       ON CONFLICT (tenant_id,notification_id,user_id) DO NOTHING`,
      [tenantId, notificationId, roleCodes],
    );
  }

  async dismissPostInterventionNotifications(
    client: PoolClient,
    tenantId: string,
    demandId: string,
    userId?: string,
  ): Promise<void> {
    await client.query(
      `UPDATE workflow.notification_recipients recipient
       SET read_at=COALESCE(recipient.read_at,clock_timestamp()),
           dismissed_at=COALESCE(recipient.dismissed_at,clock_timestamp())
       FROM workflow.notifications notification
       WHERE notification.tenant_id=recipient.tenant_id
         AND notification.id=recipient.notification_id
         AND notification.tenant_id=$1
         AND notification.notification_type='POST_INTERVENTION_VALIDATION_REQUESTED'
         AND notification.entity_type='DEMANDAS_TECNICAS'
         AND notification.entity_id=$2
         AND ($3::uuid IS NULL OR recipient.user_id=$3)`,
      [tenantId, demandId, userId ?? null],
    );
  }

  async retractPostInterventionNotification(
    client: PoolClient,
    tenantId: string,
    demandId: string,
  ): Promise<void> {
    await this.dismissPostInterventionNotifications(client, tenantId, demandId);
    await client.query(
      `UPDATE workflow.notifications
       SET status='RETRACTED'
       WHERE tenant_id=$1 AND notification_type='POST_INTERVENTION_VALIDATION_REQUESTED'
         AND entity_type='DEMANDAS_TECNICAS' AND entity_id=$2 AND status='ACTIVE'`,
      [tenantId, demandId],
    );
  }

  async createRequirement(
    client: PoolClient,
    tenantId: string,
    demandId: string,
    code: string,
    areaId: string | null,
  ): Promise<void> {
    await client.query(
      `INSERT INTO workflow.demand_validator_requirements
       (tenant_id, technical_demand_id, requirement_code, technical_area_id)
       VALUES ($1, $2, $3, $4)`,
      [tenantId, demandId, code, areaId],
    );
  }

  async attachDemand(client: PoolClient, workOrderId: string, demandId: string): Promise<void> {
    await client.query(
      `UPDATE maintenance.work_orders
       SET technical_demand_id = $2, status = 'IN_TECHNICAL_REVIEW', submitted_at = clock_timestamp()
       WHERE id = $1`,
      [workOrderId, demandId],
    );
  }

  async preparePostInterventionValidation(
    client: PoolClient,
    order: OperationsRow,
    demandId: string,
  ): Promise<void> {
    await client.query(
      `UPDATE workflow.technical_demands SET demand_type='POST_INTERVENTION_RELEASE', status='OPEN' WHERE id=$1`,
      [demandId],
    );
    await client.query(
      `UPDATE maintenance.work_orders
       SET technical_demand_id=$2, status='APPROVED'
       WHERE id=$1 AND status IN ('DRAFT','CHANGES_REQUESTED')`,
      [order.id, demandId],
    );
  }

  async approveWorkOrderWithoutPostIntervention(client: PoolClient, workOrderId: string): Promise<void> {
    await client.query(
      `UPDATE maintenance.work_orders
       SET status='APPROVED', submitted_at=COALESCE(submitted_at, clock_timestamp())
       WHERE id=$1 AND status IN ('DRAFT','CHANGES_REQUESTED')`,
      [workOrderId],
    );
  }

  async hasActiveWorkOrderExecution(client: PoolClient, orderId: string): Promise<boolean> {
    const result = await client.query(
      `SELECT 1 FROM maintenance.executions WHERE work_order_id=$1
      AND status IN ('OPEN','IN_PROGRESS','PAUSED','BLOCKED') LIMIT 1`,
      [orderId],
    );
    return result.rows.length > 0;
  }

  async canSignPostIntervention(client: PoolClient, orderId: string): Promise<boolean> {
    const result = await client.query(
      `SELECT 1 FROM maintenance.work_order_actions action
      JOIN maintenance.executions execution ON execution.work_order_action_id=action.id AND execution.tenant_id=action.tenant_id
      WHERE action.work_order_id=$1 AND action.status='PENDING' AND execution.status='COMPLETED'
      AND NOT EXISTS (SELECT 1 FROM maintenance.executions active WHERE active.work_order_id=$1
        AND active.status IN ('OPEN','IN_PROGRESS','PAUSED','BLOCKED')) LIMIT 1`,
      [orderId],
    );
    return result.rows.length > 0;
  }

  async hasPendingPostIntervention(client: PoolClient, orderId: string): Promise<boolean> {
    const result = await client.query(
      `SELECT 1 FROM workflow.technical_demands demand
      JOIN maintenance.work_orders work_order ON work_order.technical_demand_id=demand.id AND work_order.tenant_id=demand.tenant_id
      WHERE work_order.id=$1 AND demand.demand_type='POST_INTERVENTION_RELEASE'
        AND demand.status NOT IN ('COMPLETED','CANCELLED')`,
      [orderId],
    );
    return result.rows.length > 0;
  }

  async completePostIntervention(
    client: PoolClient,
    demandId: string,
    orderId: string,
  ): Promise<void> {
    await client.query(
      `UPDATE workflow.technical_demands SET status='COMPLETED',completed_at=clock_timestamp() WHERE id=$1`,
      [demandId],
    );
    await client.query(
      `UPDATE maintenance.work_order_actions SET status='COMPLETED',updated_at=clock_timestamp()
      WHERE work_order_id=$1 AND status='PENDING'`,
      [orderId],
    );
    await client.query(
      `UPDATE maintenance.work_orders SET status='COMPLETED',completed_at=clock_timestamp() WHERE id=$1`,
      [orderId],
    );
    await this.resolveOccurrenceForCompletedWorkOrder(client, orderId);
    await client.query(
      `UPDATE workflow.notification_recipients recipient
       SET dismissed_at=COALESCE(recipient.dismissed_at,clock_timestamp()),
           read_at=COALESCE(recipient.read_at,clock_timestamp())
       FROM workflow.notifications notification
       WHERE notification.id=recipient.notification_id
         AND notification.entity_id=$1
         AND notification.entity_type IN ('WORK_ORDER','ORDEM_SERVICO','MAINTENANCE_WORK_ORDER')
         AND recipient.dismissed_at IS NULL`,
      [orderId],
    );
  }

  async resolveOccurrenceForCompletedWorkOrder(client: PoolClient, workOrderId: unknown): Promise<void> {
    await client.query(
      `UPDATE maintenance.operational_occurrences occurrence
       SET status='RESOLVED',treatment_status='RESOLVED',
           closed_at=COALESCE(occurrence.closed_at,clock_timestamp()),updated_at=clock_timestamp()
       FROM maintenance.work_orders work_order
       WHERE work_order.id=$1 AND work_order.status='COMPLETED'
         AND work_order.tenant_id=occurrence.tenant_id
         AND work_order.origin_type='OCCURRENCE' AND work_order.origin_entity_id=occurrence.id
         AND occurrence.work_order_id=work_order.id
         AND occurrence.status NOT IN ('RESOLVED','CLOSED','CANCELLED')
         AND (occurrence.equipment_stop_id IS NULL OR EXISTS (
           SELECT 1 FROM maintenance.equipment_stops stop
           WHERE stop.id=occurrence.equipment_stop_id AND stop.tenant_id=occurrence.tenant_id
             AND stop.status='COMPLETED'
         ))`,
      [workOrderId],
    );
  }

  async findDemand(client: PoolClient, id: string, lock = false): Promise<OperationsRow | null> {
    const result = await client.query<OperationsRow>(
      `SELECT * FROM workflow.technical_demands WHERE id = $1 ${lock ? 'FOR UPDATE' : ''}`,
      [id],
    );
    return result.rows[0] ?? null;
  }

  async validatorContext(client: PoolClient, userId: string): Promise<OperationsRow | null> {
    const result = await client.query<OperationsRow>(
      `
        SELECT assignment.id, assignment.technical_area_id, assignment.technical_role_id,
               area.code AS area_code, role.code AS role_code,
               COALESCE(assignment.can_sign_override, role.can_sign, area.default_signature_required, false) AS can_sign
        FROM iam.user_technical_assignments assignment
        JOIN iam.technical_areas area ON area.id = assignment.technical_area_id
        LEFT JOIN iam.technical_roles role ON role.id = assignment.technical_role_id
        WHERE assignment.user_id = $1 AND assignment.status = 'ACTIVE'
          AND assignment.valid_from <= clock_timestamp()
          AND (assignment.valid_until IS NULL OR assignment.valid_until > clock_timestamp())
        ORDER BY assignment.is_primary DESC LIMIT 1
      `,
      [userId],
    );
    return result.rows[0] ?? null;
  }

  async listTechnicalAssignments(
    client: PoolClient,
    userId: string,
  ): Promise<readonly OperationsRow[]> {
    const result = await client.query<OperationsRow>(
      `
        SELECT assignment.id, assignment.technical_area_id AS area_id,
               area.code AS area_codigo, area.name AS area_nome,
               area.validation_area AS area_validacao,
               assignment.technical_role_id AS cargo_id,
               role.code AS cargo_codigo, role.name AS cargo_nome,
               COALESCE(assignment.can_sign_override, role.can_sign,
                        area.default_signature_required, false) AS pode_assinar,
               assignment.is_primary AS principal
        FROM iam.user_technical_assignments assignment
        JOIN iam.technical_areas area ON area.id = assignment.technical_area_id
        LEFT JOIN iam.technical_roles role ON role.id = assignment.technical_role_id
        WHERE assignment.user_id = $1
          AND assignment.status = 'ACTIVE'
          AND assignment.valid_from <= clock_timestamp()
          AND (assignment.valid_until IS NULL OR assignment.valid_until > clock_timestamp())
          AND area.status = 'ACTIVE'
          AND (role.id IS NULL OR role.status = 'ACTIVE')
        ORDER BY assignment.is_primary DESC, area.name, role.name
      `,
      [userId],
    );
    return result.rows;
  }

  async listTechnicalAreasAndRoles(client: PoolClient): Promise<{
    readonly areas: readonly OperationsRow[];
    readonly roles: readonly OperationsRow[];
  }> {
    const areas = await client.query<OperationsRow>(
      `SELECT id, code AS codigo, name AS nome, status, validation_area AS area_validacao
       FROM iam.technical_areas WHERE status = 'ACTIVE' ORDER BY name`,
    );
    const roles = await client.query<OperationsRow>(
      `SELECT id, technical_area_id AS area_id, code AS codigo, name AS nome,
              status, can_sign AS pode_assinar
       FROM iam.technical_roles WHERE status = 'ACTIVE' ORDER BY name`,
    );
    return { areas: areas.rows, roles: roles.rows };
  }

  async listTechnicalDemands(
    client: PoolClient,
    userId: string,
    isAdmin: boolean,
    query: TechnicalDemandListQuery,
  ): Promise<readonly OperationsRow[]> {
    const result = await client.query<OperationsRow>(
      `
        SELECT demand.id, demand.demand_type AS tipo, demand.entity_type AS entidade_tipo,
               demand.entity_id AS entidade_id, demand.title AS titulo,
               demand.description AS descricao, demand.priority AS prioridade,
               demand.status, demand.current_area_id AS area_atual_id,
               current_area.name AS area_atual_nome,
               demand.current_technical_role_id AS cargo_atual_id,
               technical_role.name AS cargo_atual_nome,
               demand.current_responsible_id AS responsavel_atual_id,
               responsible.name AS responsavel_atual_nome,
               demand.signature_required AS exige_assinatura,
               demand.signature_policy AS politica_assinatura,
               demand.required_signature_count AS assinaturas_necessarias,
               demand.completed_signature_count AS assinaturas_realizadas,
               demand.completed_signature_count >= demand.required_signature_count
                 AS assinatura_concluida,
               demand.first_response_due_at AS prazo_primeira_resposta_em,
               demand.resolution_due_at AS prazo_resolucao_em,
               demand.first_response_due_at IS NOT NULL
                 AND demand.first_attended_at IS NULL
                 AND demand.first_response_due_at < clock_timestamp() AS sla_resposta_atrasado,
               demand.resolution_due_at IS NOT NULL
                 AND demand.completed_at IS NULL
                 AND demand.resolution_due_at < clock_timestamp() AS sla_resolucao_atrasado,
               demand.created_at AS criado_em, demand.updated_at AS atualizado_em,
               work_order.operational_code AS ordem_codigo,
               asset.tag AS ativo_tag, asset.name AS ativo_nome,
               demand_history.items AS historico,
               COALESCE((SELECT jsonb_agg(jsonb_build_object(
                 'id', area.id, 'codigo', area.code, 'nome', area.name,
                 'assinada', requirement.status IN ('FULFILLED','WAIVED'),
                 'necessaria', requirement.status <> 'CANCELLED'
               ) ORDER BY requirement.created_at)
               FROM workflow.demand_validator_requirements requirement
               JOIN iam.technical_areas area ON area.id = requirement.technical_area_id
               WHERE requirement.technical_demand_id = demand.id), '[]'::jsonb)
               AS areas_validadoras
        FROM workflow.technical_demands demand
        LEFT JOIN iam.technical_areas current_area ON current_area.id = demand.current_area_id
        LEFT JOIN iam.technical_roles technical_role
          ON technical_role.id = demand.current_technical_role_id
        LEFT JOIN maintenance.work_orders work_order
          ON work_order.tenant_id = demand.tenant_id
         AND demand.entity_type = 'WORK_ORDER'
         AND work_order.id = demand.entity_id
        LEFT JOIN cmms.assets asset
          ON asset.tenant_id = work_order.tenant_id AND asset.id = work_order.asset_id
        LEFT JOIN LATERAL (
          SELECT COALESCE(jsonb_agg(jsonb_build_object(
            'acao', event.action,
            'decisao', event.decision,
            'motivo', event.reason,
            'usuario', event_user.name,
            'ocorrido_em', event.created_at
          ) ORDER BY event.sequence), '[]'::jsonb) AS items
          FROM workflow.demand_events event
          LEFT JOIN iam.users event_user
            ON event_user.tenant_id = event.tenant_id
           AND event_user.id = event.from_user_id
          WHERE event.tenant_id = demand.tenant_id
            AND event.technical_demand_id = demand.id
        ) demand_history ON true
        LEFT JOIN iam.users responsible ON responsible.id = demand.current_responsible_id
        WHERE ($1 = '' OR demand.title ILIKE '%' || $1 || '%'
                         OR demand.description ILIKE '%' || $1 || '%')
          AND (cardinality($2::text[]) = 0 OR demand.status::text = ANY($2::text[]))
          AND (
            $3::boolean
            OR demand.current_responsible_id = $4
            OR EXISTS (
              SELECT 1
              FROM workflow.demand_validator_requirements requirement
              JOIN iam.user_technical_assignments assignment
                ON (assignment.technical_area_id = requirement.technical_area_id OR requirement.technical_area_id IS NULL)
               AND assignment.user_id = $4
               AND assignment.status = 'ACTIVE'
               AND assignment.valid_from <= clock_timestamp()
               AND (assignment.valid_until IS NULL OR assignment.valid_until > clock_timestamp())
              WHERE requirement.technical_demand_id = demand.id
                AND requirement.status IN ('PENDING','PARTIALLY_FULFILLED')
            )
          )
        ORDER BY CASE demand.priority
                   WHEN 'CRITICAL' THEN 1 WHEN 'HIGH' THEN 2
                   WHEN 'MEDIUM' THEN 3 ELSE 4 END,
                 demand.created_at, demand.id
        LIMIT $5
      `,
      [query.search, query.statuses, isAdmin, userId, query.limit],
    );
    return result.rows;
  }

  async assumeTechnicalDemand(
    client: PoolClient,
    demandId: string,
    userId: string,
  ): Promise<boolean> {
    const result = await client.query(
      `UPDATE workflow.technical_demands demand
       SET current_responsible_id = $2,
           first_attended_at = COALESCE(first_attended_at, clock_timestamp())
       WHERE demand.id = $1
         AND demand.status IN ('OPEN','TRIAGE','IN_TECHNICAL_REVIEW','AWAITING_SIGNATURE','FORWARDED')
         AND (demand.current_responsible_id IS NULL OR demand.current_responsible_id = $2)
         AND EXISTS (
           SELECT 1
           FROM workflow.demand_validator_requirements requirement
           JOIN iam.user_technical_assignments assignment
             ON (assignment.technical_area_id = requirement.technical_area_id OR requirement.technical_area_id IS NULL)
            AND assignment.user_id = $2
            AND assignment.status = 'ACTIVE'
            AND assignment.valid_from <= clock_timestamp()
            AND (assignment.valid_until IS NULL OR assignment.valid_until > clock_timestamp())
           WHERE requirement.technical_demand_id = demand.id
             AND requirement.status IN ('PENDING','PARTIALLY_FULFILLED')
         )`,
      [demandId, userId],
    );
    return (result.rowCount ?? 0) === 1;
  }

  async matchingRequirement(
    client: PoolClient,
    demandId: string,
    areaId: string,
  ): Promise<OperationsRow | null> {
    const result = await client.query<OperationsRow>(
      `SELECT * FROM workflow.demand_validator_requirements
       WHERE technical_demand_id = $1 AND (technical_area_id = $2 OR technical_area_id IS NULL)
         AND status IN ('PENDING', 'PARTIALLY_FULFILLED')
       ORDER BY created_at LIMIT 1 FOR UPDATE`,
      [demandId, areaId],
    );
    return result.rows[0] ?? null;
  }

  async insertSignature(
    client: PoolClient,
    tenantId: string,
    demand: OperationsRow,
    requirementId: string | null,
    userId: string,
    roleSnapshot: string,
    areaId: string,
    technicalRoleId: string | null,
    meaning: string,
    declaration: string,
    signatureHash: string,
  ): Promise<string> {
    const result = await client.query<OperationsRow>(
      `
        INSERT INTO workflow.technical_signatures (
          tenant_id, technical_demand_id, validator_requirement_id, entity_type,
          entity_id, entity_version, user_id, role_snapshot, technical_area_id,
          technical_role_id, meaning, declaration, payload_hash_sha256, signature_hash_sha256
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)
        RETURNING id
      `,
      [
        tenantId,
        demand.id,
        requirementId,
        demand.entity_type,
        demand.entity_id,
        demand.entity_version,
        userId,
        roleSnapshot,
        areaId,
        technicalRoleId,
        meaning,
        declaration,
        demand.payload_hash_sha256,
        signatureHash,
      ],
    );
    return required(result.rows, 'A assinatura técnica não foi persistida.').id;
  }

  async createTechnicalValidationReport(
    client: PoolClient,
    input: {
      tenantId: string;
      signatureId: string;
      workOrderId: string;
      reportType: 'QUALITY' | 'SAFETY';
      technicalOpinion: string;
      attestationText: string;
      contentHash: string;
    },
  ): Promise<void> {
    await client.query(
      `INSERT INTO workflow.technical_validation_reports (
        tenant_id,technical_signature_id,work_order_id,report_type,report_code,
        technical_opinion,attestation_text,content_hash_sha256
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
      [
        input.tenantId,
        input.signatureId,
        input.workOrderId,
        input.reportType,
        `RPT-${input.reportType}-${input.contentHash.slice(0, 12).toUpperCase()}`,
        input.technicalOpinion,
        input.attestationText,
        input.contentHash,
      ],
    );
  }

  async listTechnicalValidationReports(
    client: PoolClient,
    technicalAreaCode: string,
  ): Promise<readonly OperationsRow[]> {
    const reportType = technicalAreaCode === 'QUALITY' ? 'QUALITY' : 'SAFETY';
    const result = await client.query<OperationsRow>(
      `SELECT report.id,report.report_code AS codigo,report.report_type AS tipo,
              report.technical_opinion AS parecer,report.attestation_text AS declaracao,
              report.digital_signature_storage_key AS assinatura_digital,
              report.approved_at AS aprovada_em,report.content_hash_sha256 AS hash,
              signature.id AS assinatura_referencia,signature.signed_at AS assinado_em,
              work_order.operational_code AS os_codigo,work_order.code AS os_codigo_legado,work_order.title AS os_titulo,
              signer.name AS assinante,'ASSINADO'::text AS status
       FROM workflow.technical_validation_reports report
       JOIN maintenance.work_orders work_order
         ON work_order.tenant_id=report.tenant_id AND work_order.id=report.work_order_id
       JOIN workflow.technical_signatures signature
         ON signature.tenant_id=report.tenant_id AND signature.id=report.technical_signature_id
       JOIN iam.users signer ON signer.tenant_id=signature.tenant_id AND signer.id=signature.user_id
       WHERE report.report_type=$1 ORDER BY report.approved_at DESC`,
      [reportType],
    );
    return result.rows;
  }

  async demandApprovalState(client: PoolClient, demandId: string): Promise<OperationsRow> {
    const result = await client.query<OperationsRow>(
      `
        SELECT demand.id, demand.required_signature_count, demand.completed_signature_count,
               count(requirement.id) FILTER (WHERE requirement.status NOT IN ('FULFILLED','WAIVED'))::integer AS pending_requirements
        FROM workflow.technical_demands demand
        LEFT JOIN workflow.demand_validator_requirements requirement
          ON requirement.technical_demand_id = demand.id
        WHERE demand.id = $1 GROUP BY demand.id
      `,
      [demandId],
    );
    return required(result.rows, 'A demanda desapareceu durante a validação.');
  }

  async approveDemand(client: PoolClient, demandId: string, workOrderId: string): Promise<void> {
    await client.query(
      `UPDATE workflow.technical_demands SET status = 'TECHNICALLY_APPROVED', completed_at = clock_timestamp() WHERE id = $1`,
      [demandId],
    );
    await client.query(`UPDATE maintenance.work_orders SET status = 'APPROVED' WHERE id = $1`, [
      workOrderId,
    ]);
  }

  async requestChanges(client: PoolClient, demandId: string, workOrderId: string): Promise<void> {
    await client.query(
      `UPDATE maintenance.work_order_actions SET status='CANCELLED',updated_at=clock_timestamp()
      WHERE work_order_id=$2 AND status IN ('READY','PENDING') AND EXISTS
      (SELECT 1 FROM workflow.technical_demands WHERE id=$1 AND demand_type='POST_INTERVENTION_RELEASE')`,
      [demandId, workOrderId],
    );
    await client.query(
      `UPDATE workflow.technical_demands SET status = 'CHANGES_REQUESTED' WHERE id = $1`,
      [demandId],
    );
    await client.query(
      `UPDATE maintenance.work_orders SET status = 'CHANGES_REQUESTED' WHERE id = $1`,
      [workOrderId],
    );
  }

  async appendDemandEvent(
    client: PoolClient,
    tenantId: string,
    demandId: string,
    action: string,
    userId: string,
    decision: string | null,
    reason: string | null,
    payloadHash: string,
  ): Promise<void> {
    await client.query(
      `INSERT INTO workflow.demand_events
       (tenant_id, technical_demand_id, sequence, action, from_user_id, decision, reason, payload_hash_sha256)
       SELECT $1, $2, COALESCE(max(sequence),0)+1, $3, $4, $5, $6, $7
       FROM workflow.demand_events WHERE technical_demand_id = $2`,
      [tenantId, demandId, action, userId, decision, reason, payloadHash],
    );
  }

  async releaseWorkOrder(client: PoolClient, workOrder: OperationsRow): Promise<string> {
    await client.query(
      `UPDATE maintenance.work_orders
       SET status='RELEASED',opened_at=COALESCE(opened_at,clock_timestamp()),
           released_at=COALESCE(released_at,clock_timestamp())
       WHERE id=$1`,
      [workOrder.id],
    );
    if (workOrder.technical_demand_id) {
      await client.query(
        `UPDATE workflow.technical_demands
         SET status = 'RELEASED_TO_OPERATION', completed_at = COALESCE(completed_at, clock_timestamp())
         WHERE id = $1 AND demand_type <> 'POST_INTERVENTION_RELEASE'`,
        [workOrder.technical_demand_id],
      );
    }
    const result = await client.query<OperationsRow>(
      `
        INSERT INTO maintenance.work_order_actions (
          tenant_id, work_order_id, asset_id, component_id, maintenance_plan_version_id,
          origin, action_type, title, description, priority, status, responsible_id,
          maintenance_stop_mode, technical_analysis
        ) VALUES ($1,$2,$3,$4,$5,'WORK_ORDER_RELEASE',$6,$7,$8,$9,'READY',NULL,$10,$11::jsonb)
        ON CONFLICT (tenant_id, work_order_id, origin) WHERE origin = 'WORK_ORDER_RELEASE'
        DO NOTHING
        RETURNING id
      `,
      [
        workOrder.tenant_id,
        workOrder.id,
        workOrder.asset_id,
        workOrder.component_id,
        workOrder.maintenance_plan_version_id,
        workOrder.work_type,
        workOrder.title,
        workOrder.description,
        workOrder.priority,
        workOrder.maintenance_stop_mode,
        JSON.stringify(workOrder.technical_analysis),
      ],
    );
    const action = result.rows[0];
    if (!action) {
      throw new AppError({
        code: 'WORK_ORDER_RELEASE_ACTION_EXISTS',
        message: 'A OS já possui uma ação de liberação. A atribuição e a execução existentes foram preservadas.',
        statusCode: 409,
      });
    }
    await this.linkOccurrenceReleaseAction(client, workOrder.id, action.id);
    return action.id;
  }

  async notifyTechniciansOfReleasedAction(client: PoolClient, tenantId: string, actionId: string): Promise<number> {
    const result = await client.query<{ recipients: number }>(
      `WITH action_context AS (
         SELECT action.id, action.title, action.priority, work_order.operational_code,
                action.generated_at, work_order.id AS work_order_id
         FROM maintenance.work_order_actions action
         JOIN maintenance.work_orders work_order
           ON work_order.tenant_id=action.tenant_id AND work_order.id=action.work_order_id
         WHERE action.tenant_id=$1 AND action.id=$2 AND action.status='READY'
           AND action.responsible_id IS NULL
       ), notification AS (
         INSERT INTO workflow.notifications
           (tenant_id,notification_type,title,message,entity_type,entity_id,priority,
            action_route,action_payload,audience,deduplication_key)
         SELECT $1,'WORK_ORDER_AVAILABLE','Nova ordem disponível na fila',
                'A OS ' || COALESCE(context.operational_code, context.id::text) ||
                ' está liberada para ser assumida pela equipe técnica.',
                'WORK_ORDER_ACTION',context.id,context.priority,'/technician',
                jsonb_build_object('entityType','WORK_ORDER_ACTION','entityId',context.id::text,
                                   'workOrderId',context.work_order_id::text),
                jsonb_build_object('roleCodes',jsonb_build_array('TECNICO')),
                'work-order-available:' || context.id::text || ':' ||
                  to_char(context.generated_at AT TIME ZONE 'UTC','YYYYMMDDHH24MISSMS')
         FROM action_context context
         ON CONFLICT (tenant_id,deduplication_key)
           WHERE deduplication_key IS NOT NULL AND status='ACTIVE'
         DO UPDATE SET title=EXCLUDED.title,message=EXCLUDED.message,priority=EXCLUDED.priority,
                       action_route=EXCLUDED.action_route,action_payload=EXCLUDED.action_payload,
                       audience=EXCLUDED.audience
         RETURNING id
       ), recipients AS (
         INSERT INTO workflow.notification_recipients
           (tenant_id,notification_id,user_id,delivery_status,delivered_at,last_notified_at,delivery_attempts)
         SELECT DISTINCT $1,notification.id,user_account.id,'DELIVERED',clock_timestamp(),clock_timestamp(),1
         FROM notification
         JOIN iam.users user_account ON user_account.tenant_id=$1
           AND user_account.status='ACTIVE' AND user_account.deleted_at IS NULL
         JOIN iam.user_roles user_role ON user_role.tenant_id=user_account.tenant_id
           AND user_role.user_id=user_account.id
           AND user_role.valid_from<=clock_timestamp()
           AND (user_role.valid_until IS NULL OR user_role.valid_until>clock_timestamp())
         JOIN iam.roles role ON role.tenant_id=user_role.tenant_id AND role.id=user_role.role_id
           AND role.code='TECNICO' AND role.status='ACTIVE' AND role.deleted_at IS NULL
         JOIN iam.user_technical_assignments assignment
           ON assignment.tenant_id=user_account.tenant_id AND assignment.user_id=user_account.id
           AND assignment.status='ACTIVE' AND assignment.valid_from<=clock_timestamp()
           AND (assignment.valid_until IS NULL OR assignment.valid_until>clock_timestamp())
         JOIN iam.technical_areas area ON area.tenant_id=assignment.tenant_id
           AND area.id=assignment.technical_area_id AND area.status='ACTIVE' AND area.deleted_at IS NULL
         ON CONFLICT (tenant_id,notification_id,user_id) DO UPDATE
           SET delivery_status='DELIVERED',
               delivered_at=COALESCE(workflow.notification_recipients.delivered_at,clock_timestamp()),
               last_notified_at=clock_timestamp(),
               delivery_attempts=workflow.notification_recipients.delivery_attempts+1,
               read_at=NULL,dismissed_at=NULL
         RETURNING user_id
       )
       SELECT count(*)::integer AS recipients FROM recipients`,
      [tenantId, actionId],
    );
    return result.rows[0]?.recipients ?? 0;
  }

  async transferPausedAction(
    client: PoolClient,
    tenantId: string,
    actionId: string,
    executionId: string,
    currentTechnicianId: string,
    nextTechnicianId: string,
    reason: string,
  ): Promise<void> {
    await client.query(
      `UPDATE maintenance.work_order_action_participants
       SET invitation_status='REMOVED',left_at=clock_timestamp(),updated_at=clock_timestamp()
       WHERE tenant_id=$1 AND action_id=$2 AND user_id=$3
         AND participant_role='PRIMARY' AND invitation_status='PRIMARY'`,
      [tenantId, actionId, currentTechnicianId],
    );
    await client.query(
      `UPDATE maintenance.work_order_action_participants
       SET invitation_status='REMOVED',left_at=clock_timestamp(),updated_at=clock_timestamp()
       WHERE tenant_id=$1 AND action_id=$2 AND user_id=$3
         AND invitation_status IN ('INVITED','ACCEPTED')`,
      [tenantId, actionId, nextTechnicianId],
    );
    await client.query(
      `UPDATE maintenance.executions
       SET operator_id=$3,observation=concat_ws(E'\\n',observation,'Transferida para outro técnico: ' || $4),
           updated_at=clock_timestamp()
       WHERE tenant_id=$1 AND id=$2 AND status='PAUSED' AND work_order_action_id=$5`,
      [tenantId, executionId, nextTechnicianId, reason, actionId],
    );
    await client.query(
      `UPDATE maintenance.work_order_actions
       SET responsible_id=$3,updated_at=clock_timestamp()
       WHERE tenant_id=$1 AND id=$2 AND status='BLOCKED'`,
      [tenantId, actionId, nextTechnicianId],
    );
    await client.query(
      `UPDATE maintenance.work_orders work_order SET responsible_id=$3,updated_at=clock_timestamp()
       FROM maintenance.work_order_actions action
       WHERE action.tenant_id=$1 AND action.id=$2 AND work_order.tenant_id=action.tenant_id
         AND work_order.id=action.work_order_id`,
      [tenantId, actionId, nextTechnicianId],
    );
    await client.query(
      `INSERT INTO maintenance.work_order_action_participants
       (tenant_id,action_id,execution_id,user_id,participant_role,invitation_status,joined_at)
       VALUES ($1,$2,$3,$4,'PRIMARY','PRIMARY',clock_timestamp())`,
      [tenantId, actionId, executionId, nextTechnicianId],
    );
    const notification = await client.query<{ id: string }>(
      `INSERT INTO workflow.notifications
       (tenant_id,notification_type,title,message,entity_type,entity_id,priority,
        action_route,action_payload,audience,deduplication_key)
       SELECT $1,'WORK_ORDER_TRANSFERRED','Ordem de serviço transferida',
              'Uma OS pausada foi transferida para você. Revise o histórico antes de retomar.',
              'WORK_ORDER_ACTION',$2,action.priority,'/technician',
              jsonb_build_object('entityType','WORK_ORDER_ACTION','entityId',action.id::text),
              jsonb_build_object('userIds',jsonb_build_array($3::text)),
              'work-order-transfer:' || action.id::text || ':' || $4::text
       FROM maintenance.work_order_actions action
       WHERE action.tenant_id=$1::uuid AND action.id=$2::uuid
       RETURNING id`,
      [tenantId, actionId, nextTechnicianId, randomUUID()],
    );
    const notificationId = notification.rows[0]?.id;
    if (!notificationId) throw new Error('A notificação de transferência não foi persistida.');
    await client.query(
      `INSERT INTO workflow.notification_recipients
       (tenant_id,notification_id,user_id,delivery_status,delivered_at,last_notified_at,delivery_attempts)
       VALUES ($1,$2,$3,'DELIVERED',clock_timestamp(),clock_timestamp(),1)
       ON CONFLICT (tenant_id,notification_id,user_id) DO UPDATE
         SET delivery_status='DELIVERED',delivered_at=clock_timestamp(),last_notified_at=clock_timestamp(),
             delivery_attempts=workflow.notification_recipients.delivery_attempts+1,
             read_at=NULL,dismissed_at=NULL`,
      [tenantId, notificationId, nextTechnicianId],
    );
  }

  async listOperatorActions(
    client: PoolClient,
    userId: string,
    limit: number,
    history = false,
    allowTenantTechnicianQueue = false,
  ): Promise<readonly OperationsRow[]> {
    const result = await client.query<OperationsRow>(
      `
        SELECT action.id, action.title AS titulo, action.description AS descricao,
               action.priority AS prioridade, action.status, action.asset_id AS ativo_id,
               asset.tag AS ativo_tag, asset.name AS ativo_nome,
               line.id AS linha_id, line.tag AS linha_tag, line.name AS linha_nome,
               sector.id AS setor_id, sector.tag AS setor_tag, sector.name AS setor_nome,
               action.component_id AS componente_id, component.tag AS componente_tag,
               component.name AS componente_nome, action.action_type AS tipo,
               action.origin AS origem, action.maintenance_stop_mode AS modo_parada,
               action.generated_at AS liberada_em, work_order.scheduled_for AS programada_para,
               work_order.id AS ordem_id, work_order.operational_code AS ordem_codigo,
               work_order.code AS ordem_codigo_legado, work_order.execution_mode AS modo_execucao,
               plan_version.estimated_duration_minutes AS duracao_estimada_minutos,
               checklist_template.name AS checklist_nome,
               execution.id AS execucao_id, execution.status AS execucao_status,
               execution.operator_id AS operador_id, execution.completed_at AS concluida_em,
               participant.invitation_status AS participacao_status,
               CASE WHEN participant.participant_role='PRIMARY' THEN 'PRINCIPAL'
                    WHEN participant.participant_role='COLLABORATOR' THEN 'COLABORADOR' ELSE NULL END AS papel_na_equipe,
               (SELECT count(*)::integer FROM maintenance.checklist_items item
                WHERE item.checklist_template_version_id = plan_version.checklist_template_version_id
                  AND item.status = 'ACTIVE') AS total_itens
        FROM maintenance.work_order_actions action
        JOIN maintenance.work_orders work_order ON work_order.id = action.work_order_id
         JOIN cmms.assets asset ON asset.id = action.asset_id
         JOIN cmms.lines line ON line.id = asset.line_id
         JOIN cmms.sectors sector ON sector.id = line.sector_id
        LEFT JOIN cmms.components component ON component.id = action.component_id
        JOIN maintenance.maintenance_plan_versions plan_version ON plan_version.id = action.maintenance_plan_version_id
        JOIN maintenance.checklist_template_versions checklist_version ON checklist_version.id = plan_version.checklist_template_version_id
        JOIN maintenance.checklist_templates checklist_template ON checklist_template.id = checklist_version.checklist_template_id
        LEFT JOIN LATERAL (
          SELECT current_execution.id, current_execution.status, current_execution.operator_id,
                 current_execution.completed_at
          FROM maintenance.executions current_execution
          WHERE current_execution.work_order_action_id = action.id
          ORDER BY current_execution.created_at DESC, current_execution.id DESC
          LIMIT 1
        ) execution ON true
        LEFT JOIN LATERAL (
          SELECT member.participant_role, member.invitation_status
          FROM maintenance.work_order_action_participants member
          WHERE member.tenant_id=action.tenant_id AND member.action_id=action.id
            AND member.user_id=$1 AND member.invitation_status IN ('PRIMARY','INVITED','ACCEPTED')
          ORDER BY CASE member.invitation_status WHEN 'PRIMARY' THEN 1 WHEN 'ACCEPTED' THEN 2 ELSE 3 END
          LIMIT 1
        ) participant ON true
        JOIN cmms.plants plant ON plant.tenant_id=sector.tenant_id AND plant.id=sector.plant_id
        WHERE (
          ($3::boolean AND action.status='COMPLETED' AND (execution.operator_id=$1 OR participant.participant_role IS NOT NULL))
          OR (
            NOT $3::boolean AND (
              (action.status='READY' AND action.responsible_id IS NULL AND participant.participant_role IS NULL)
              OR (action.status IN ('READY','IN_PROGRESS','BLOCKED') AND participant.participant_role IS NOT NULL)
            )
          )
        )
          AND ($4::boolean OR EXISTS (
            SELECT 1 FROM iam.user_scope_assignments scope
            WHERE scope.tenant_id=action.tenant_id AND scope.user_id=$1 AND scope.status='ACTIVE'
              AND ((scope.scope_type='TENANT' AND scope.plant_id IS NULL)
                OR (scope.scope_type='PLANT' AND scope.plant_id=plant.id)
                OR (scope.scope_type='SECTOR' AND scope.sector_id=sector.id)
                OR (scope.scope_type='LINE' AND scope.line_id=line.id)
                OR (scope.scope_type='ASSET' AND scope.asset_id=asset.id))
          ))
        ORDER BY CASE action.priority WHEN 'CRITICAL' THEN 1 WHEN 'HIGH' THEN 2 WHEN 'MEDIUM' THEN 3 ELSE 4 END,
                 CASE WHEN $3::boolean THEN execution.completed_at END DESC NULLS LAST,
                 action.generated_at, action.id LIMIT $2
      `,
      [userId, limit, history, allowTenantTechnicianQueue],
    );
    return result.rows;
  }

  async listMaintenanceActions(
    client: PoolClient,
    query: MaintenanceActionListQuery,
    scopeUserId: string,
    enforcePlantScope: boolean,
  ): Promise<readonly OperationsRow[]> {
    const result = await client.query<OperationsRow>(
      `
        SELECT action.id, action.status, action.title AS titulo,
               action.description AS descricao, action.priority AS prioridade,
               action.asset_id AS ativo_id, asset.tag AS ativo_tag,
               asset.name AS ativo_nome, action.component_id AS componente_id,
               component.tag AS componente_tag, component.name AS componente_nome,
               action.action_type AS tipo, action.origin AS origem,
               action.maintenance_stop_mode AS modo_parada,
               action.generated_at AS gerado_em, action.started_at AS iniciado_em,
               action.completed_at AS finalizado_em, action.updated_at AS atualizado_em,
               action.responsible_id AS responsavel_id, responsible.name AS responsavel_nome,
               work_order.id AS ordem_id, work_order.operational_code AS ordem_codigo,
               work_order.code AS ordem_codigo_legado, work_order.execution_mode AS modo_execucao,
               work_order.scheduled_for AS programada_para,
               plan.id AS plano_id, plan.code AS plano_codigo, plan.name AS plano_nome,
               execution.id AS execucao_id, execution.status AS execucao_status,
               execution.operator_id AS operador_id, operator.name AS operador_nome,
               execution.opened_at AS assumida_em, execution.started_at AS execucao_iniciada_em,
               execution.completed_at AS execucao_concluida_em,
               execution.duration_seconds AS duracao_segundos
        FROM maintenance.work_order_actions action
        JOIN maintenance.work_orders work_order ON work_order.id = action.work_order_id
        JOIN maintenance.maintenance_plan_versions plan_version
          ON plan_version.id = action.maintenance_plan_version_id
        JOIN maintenance.maintenance_plans plan ON plan.id = plan_version.maintenance_plan_id
        JOIN cmms.assets asset ON asset.id = action.asset_id
        LEFT JOIN cmms.components component ON component.id = action.component_id
        LEFT JOIN iam.users responsible ON responsible.id = action.responsible_id
        LEFT JOIN LATERAL (
          SELECT current_execution.*
          FROM maintenance.executions current_execution
          WHERE current_execution.work_order_action_id = action.id
          ORDER BY current_execution.created_at DESC, current_execution.id DESC
          LIMIT 1
        ) execution ON true
        LEFT JOIN iam.users operator ON operator.id = execution.operator_id
        WHERE ($1 = '' OR action.title ILIKE '%' || $1 || '%'
                         OR action.description ILIKE '%' || $1 || '%'
                         OR asset.tag ILIKE '%' || $1 || '%'
                         OR work_order.operational_code ILIKE '%' || $1 || '%'
                         OR work_order.code ILIKE '%' || $1 || '%')
          AND (cardinality($2::text[]) = 0 OR action.status = ANY($2::text[]))
          AND ($3::uuid IS NULL OR action.asset_id = $3)
          AND (NOT $6::boolean OR EXISTS (
            SELECT 1 FROM cmms.lines scoped_line
            JOIN cmms.sectors scoped_sector ON scoped_sector.tenant_id=scoped_line.tenant_id AND scoped_sector.id=scoped_line.sector_id
            WHERE scoped_line.tenant_id=asset.tenant_id AND scoped_line.id=asset.line_id
              AND EXISTS (
                SELECT 1 FROM iam.user_scope_assignments scope
                WHERE scope.tenant_id=action.tenant_id AND scope.user_id=$5 AND scope.status='ACTIVE'
                  AND ((scope.scope_type='TENANT') OR (scope.scope_type='PLANT' AND scope.plant_id=scoped_sector.plant_id)
                    OR (scope.scope_type='SECTOR' AND scope.sector_id=scoped_sector.id)
                    OR (scope.scope_type='LINE' AND scope.line_id=scoped_line.id)
                    OR (scope.scope_type='ASSET' AND scope.asset_id=asset.id))
              )
          ))
        ORDER BY CASE action.priority
                   WHEN 'CRITICAL' THEN 1 WHEN 'HIGH' THEN 2
                   WHEN 'MEDIUM' THEN 3 ELSE 4 END,
                 action.generated_at DESC, action.id DESC
        LIMIT $4
      `,
      [query.search, query.statuses, query.assetId, query.limit, scopeUserId, enforcePlantScope],
    );
    return result.rows;
  }

  async getOperatorActionDetail(
    client: PoolClient,
    actionId: string,
  ): Promise<OperationsRow | null> {
    const result = await client.query<OperationsRow>(
      `
        SELECT action.id, action.status, action.origin AS origem,
               action.action_type AS tipo, action.title AS titulo,
               action.description AS descricao, action.priority AS prioridade,
               action.responsible_id AS responsavel_id,
               action.maintenance_stop_mode AS modo_parada,
               action.technical_analysis AS analise_tecnica,
               action.generated_at AS gerada_em, action.started_at AS iniciada_em,
               action.completed_at AS finalizada_em,
               work_order.id AS ordem_id, work_order.operational_code AS ordem_codigo,
               work_order.code AS ordem_codigo_legado, work_order.execution_mode AS modo_execucao,
               work_order.status AS ordem_status, work_order.scheduled_for AS programada_para,
               work_order.created_at AS ordem_criada_em,
                asset.id AS ativo_id, asset.tag AS ativo_tag, asset.name AS ativo_nome,
                line.id AS linha_id, line.tag AS linha_tag, line.name AS linha_nome,
                sector.id AS setor_id, sector.tag AS setor_tag, sector.name AS setor_nome,
               asset.asset_type AS ativo_tipo, asset.criticality AS ativo_criticidade,
               asset.lifecycle_status AS ativo_status, asset.manufacturer AS ativo_fabricante,
               asset.model AS ativo_modelo, asset.serial_number AS ativo_numero_serie,
               asset.technical_location AS ativo_localizacao,
               component.id AS componente_id, component.tag AS componente_tag,
               component.name AS componente_nome, component.component_type AS componente_tipo,
               component.criticality AS componente_criticidade,
               component.lifecycle_status AS componente_status,
               component.manufacturer AS componente_fabricante,
               component.model AS componente_modelo,
               component.serial_number AS componente_numero_serie,
               component.technical_location AS componente_localizacao,
               plan.id AS plano_id, plan.code AS plano_codigo, plan.name AS plano_nome,
               plan.plan_type AS plano_tipo, plan_version.id AS plano_versao_id,
               plan_version.revision AS plano_revisao,
               plan_version.estimated_duration_minutes AS duracao_estimada_minutos,
               plan_version.lockout_required AS bloqueio_obrigatorio,
               plan_version.evidence_required AS evidencia_obrigatoria,
               checklist_template.name AS checklist_nome,
               checklist_version.revision AS checklist_revisao,
               execution.id AS execucao_id, execution.status AS execucao_status,
               execution.operator_id AS operador_id,
               operator.name AS operador_nome,
               COALESCE((SELECT jsonb_agg(jsonb_build_object(
                 'id', item.id, 'sequencia', item.sequence, 'titulo', item.title,
                 'instrucao', item.instruction, 'tipo_resposta', item.response_type_code,
                 'categoria', item.category, 'obrigatorio', item.required,
                 'evidencia_obrigatoria', item.evidence_required,
                 'minimo_evidencias', item.minimum_evidence_photos,
                 'bloqueia_conclusao', item.blocks_completion,
                 'parametro_id', item.parameter_definition_id,
                 'valor_esperado', item.expected_value, 'minimo', item.minimum_value,
                 'maximo', item.maximum_value, 'unidade', item.unit, 'opcoes', item.options
               ) ORDER BY item.sequence)
               FROM maintenance.checklist_items item
               WHERE item.checklist_template_version_id = plan_version.checklist_template_version_id
                 AND item.status = 'ACTIVE'), '[]'::jsonb) AS checklist_itens
        FROM maintenance.work_order_actions action
        JOIN maintenance.work_orders work_order ON work_order.id = action.work_order_id
         JOIN cmms.assets asset ON asset.id = action.asset_id
         JOIN cmms.lines line ON line.id = asset.line_id
         JOIN cmms.sectors sector ON sector.id = line.sector_id
        LEFT JOIN cmms.components component ON component.id = action.component_id
        JOIN maintenance.maintenance_plan_versions plan_version
          ON plan_version.id = action.maintenance_plan_version_id
        JOIN maintenance.maintenance_plans plan ON plan.id = plan_version.maintenance_plan_id
        JOIN maintenance.checklist_template_versions checklist_version
          ON checklist_version.id = plan_version.checklist_template_version_id
        JOIN maintenance.checklist_templates checklist_template
          ON checklist_template.id = checklist_version.checklist_template_id
        LEFT JOIN LATERAL (
          SELECT current_execution.id, current_execution.status, current_execution.operator_id
          FROM maintenance.executions current_execution
          WHERE current_execution.work_order_action_id = action.id
          ORDER BY current_execution.created_at DESC, current_execution.id DESC
          LIMIT 1
        ) execution ON true
        LEFT JOIN iam.users operator ON operator.id = execution.operator_id
        WHERE action.id = $1
      `,
      [actionId],
    );
    return result.rows[0] ?? null;
  }

  async findAction(client: PoolClient, id: string, lock = false): Promise<OperationsRow | null> {
    const result = await client.query<OperationsRow>(
      `SELECT * FROM maintenance.work_order_actions WHERE id = $1 ${lock ? 'FOR UPDATE' : ''}`,
      [id],
    );
    return result.rows[0] ?? null;
  }

  async findActionByWorkOrder(client: PoolClient, workOrderId: string): Promise<OperationsRow | null> {
    const result = await client.query<OperationsRow>(
      `SELECT * FROM maintenance.work_order_actions WHERE work_order_id=$1
       ORDER BY generated_at DESC,id DESC LIMIT 1`, [workOrderId],
    );
    return result.rows[0] ?? null;
  }

  async createExecution(
    client: PoolClient,
    tenantId: string,
    executionId: string,
    action: OperationsRow,
    operatorId: string,
  ): Promise<void> {
    await client.query(
      `INSERT INTO maintenance.executions
       (id, tenant_id, work_order_action_id, work_order_id, asset_id, component_id, operator_id)
       VALUES ($1,$2,$3,$4,$5,$6,$7)`,
      [
        executionId,
        tenantId,
        action.id,
        action.work_order_id,
        action.asset_id,
        action.component_id,
        operatorId,
      ],
    );
    await client.query(
      `
        INSERT INTO maintenance.execution_checklist_items (
          tenant_id, execution_id, work_order_action_id, checklist_item_id, sequence,
          title_snapshot, instruction_snapshot, response_type_code, category_snapshot,
          required, evidence_required, minimum_evidence_photos, blocks_completion,
          parameter_definition_id, parameter_policy_id, expected_value_snapshot,
          minimum_value_snapshot, maximum_value_snapshot, unit_snapshot, options_snapshot,
          validation_rule_snapshot
        )
        SELECT item.tenant_id, $1, $2, item.id, item.sequence, item.title, item.instruction,
               item.response_type_code, item.category, item.required, item.evidence_required,
               item.minimum_evidence_photos, item.blocks_completion, item.parameter_definition_id,
               policy.id, item.expected_value, COALESCE(item.minimum_value, policy.warning_min),
               COALESCE(item.maximum_value, policy.warning_max), item.unit, item.options,
               COALESCE(rule.rule, '{}'::jsonb)
        FROM maintenance.work_order_actions action
        JOIN maintenance.maintenance_plan_versions plan_version ON plan_version.id = action.maintenance_plan_version_id
        JOIN maintenance.checklist_items item ON item.checklist_template_version_id = plan_version.checklist_template_version_id
        LEFT JOIN LATERAL (
          SELECT parameter_policy.* FROM cmms.parameter_policies parameter_policy
          WHERE parameter_policy.parameter_definition_id = item.parameter_definition_id
            AND parameter_policy.status = 'ACTIVE' ORDER BY parameter_policy.version DESC LIMIT 1
        ) policy ON true
        LEFT JOIN maintenance.checklist_validation_rules rule
          ON rule.item_type_code = item.response_type_code AND rule.code = item.validation_rule_code
        WHERE action.id = $2 AND item.status = 'ACTIVE'
        ORDER BY item.sequence
      `,
      [executionId, action.id],
    );
    await client.query(
      `UPDATE maintenance.work_order_actions SET status = 'IN_PROGRESS', responsible_id = $2 WHERE id = $1`,
      [action.id, operatorId],
    );
    await client.query(
      `UPDATE maintenance.work_orders SET status = 'IN_PROGRESS', responsible_id = $2 WHERE id = $1`,
      [action.work_order_id, operatorId],
    );
  }

  async findExecution(client: PoolClient, id: string, lock = false): Promise<OperationsRow | null> {
    const result = await client.query<OperationsRow>(
      `SELECT * FROM maintenance.executions WHERE id = $1 ${lock ? 'FOR UPDATE' : ''}`,
      [id],
    );
    return result.rows[0] ?? null;
  }

  async findExecutionByAction(
    client: PoolClient,
    actionId: string,
    lock = false,
  ): Promise<OperationsRow | null> {
    const result = await client.query<OperationsRow>(
      `SELECT * FROM maintenance.executions
       WHERE work_order_action_id = $1
       ORDER BY created_at DESC, id DESC LIMIT 1 ${lock ? 'FOR UPDATE' : ''}`,
      [actionId],
    );
    return result.rows[0] ?? null;
  }

  async getExecutionDetail(client: PoolClient, id: string): Promise<OperationsRow | null> {
    const result = await client.query<OperationsRow>(
      `
        SELECT execution.id, execution.work_order_action_id, execution.status, execution.operator_id AS operador_id,
               operator.name AS operador_nome, execution.opened_at AS assumida_em,
               execution.started_at AS iniciada_em, execution.completed_at AS concluida_em,
               execution.duration_seconds AS duracao_segundos, execution.paused_at AS pausada_em,
               execution.paused_seconds AS segundos_pausados, execution.result AS resultado,
               GREATEST(0,EXTRACT(EPOCH FROM (COALESCE(execution.completed_at,clock_timestamp())-COALESCE(execution.started_at,execution.opened_at)))::bigint) AS calendar_duration_seconds,
               COALESCE((SELECT SUM(EXTRACT(EPOCH FROM (COALESCE(interval.ended_at,clock_timestamp())-interval.started_at)))::bigint
                 FROM maintenance.execution_participant_work_intervals interval
                 WHERE interval.tenant_id=execution.tenant_id AND interval.execution_id=execution.id),0) AS effective_work_seconds,
               COALESCE(execution.paused_seconds,0) +
               COALESCE((SELECT SUM(EXTRACT(EPOCH FROM (clock_timestamp()-pause.started_at)))::bigint
                 FROM maintenance.execution_global_pause_periods pause
                 WHERE pause.tenant_id=execution.tenant_id AND pause.execution_id=execution.id AND pause.ended_at IS NULL),0) +
               CASE WHEN execution.paused_at IS NOT NULL AND NOT EXISTS (
                 SELECT 1 FROM maintenance.execution_global_pause_periods pause
                 WHERE pause.tenant_id=execution.tenant_id AND pause.execution_id=execution.id AND pause.ended_at IS NULL
               ) THEN GREATEST(0,EXTRACT(EPOCH FROM (clock_timestamp()-execution.paused_at))::bigint) ELSE 0 END
               AS global_paused_seconds,
               execution.observation AS observacao,
               (SELECT history.payload FROM maintenance.history_events history
                WHERE history.tenant_id=execution.tenant_id AND history.execution_id=execution.id
                  AND history.event_type='EXECUTION_TECHNICAL_REPORT'
                ORDER BY history.occurred_at DESC LIMIT 1) AS relatorio_tecnico,
               execution.execution_stop_mode AS modo_parada,
               ${executionAuxiliariesSql('execution')} AS tecnicos_auxiliares,
               COALESCE((SELECT jsonb_agg(jsonb_build_object(
                 'id', participant.id, 'user_id', participant.user_id,
                 'nome', participant_user.name, 'matricula', participant_user.employee_number,
                 'papel', participant.participant_role, 'status', participant.invitation_status,
                 'worked_seconds', COALESCE((SELECT SUM(EXTRACT(EPOCH FROM
                   (COALESCE(interval.ended_at,clock_timestamp())-interval.started_at)))::bigint
                   FROM maintenance.execution_participant_work_intervals interval
                   WHERE interval.tenant_id=participant.tenant_id AND interval.participant_id=participant.id),0),
                 'session_status', CASE WHEN EXISTS (
                   SELECT 1 FROM maintenance.execution_participant_work_intervals interval
                   WHERE interval.tenant_id=participant.tenant_id AND interval.participant_id=participant.id AND interval.ended_at IS NULL
                 ) THEN 'WORKING' WHEN participant.invitation_status='INVITED' THEN 'INVITED' ELSE 'STOPPED' END
               ) ORDER BY CASE participant.participant_role WHEN 'PRIMARY' THEN 0 ELSE 1 END,participant.created_at,participant.id)
               FROM maintenance.work_order_action_participants participant
               JOIN iam.users participant_user ON participant_user.tenant_id=participant.tenant_id AND participant_user.id=participant.user_id
               WHERE participant.tenant_id=execution.tenant_id AND participant.execution_id=execution.id
                 AND participant.invitation_status<>'REMOVED'), '[]'::jsonb) AS participants,
               work_order.operational_code AS ordem_codigo,
               work_order.code AS ordem_codigo_legado,
               work_order.execution_mode AS modo_execucao,
               work_order.title AS titulo, asset.tag AS ativo_tag, asset.name AS ativo_nome,
               COALESCE((SELECT jsonb_agg(jsonb_build_object(
                 'id', usage.id, 'material_id', usage.material_id, 'sku', usage.sku_snapshot,
                 'nome', usage.material_name_snapshot, 'nome_facil', usage.friendly_name_snapshot,
                 'quantidade', usage.quantity, 'unidade', usage.unit,
                 'valor_unitario', usage.unit_cost, 'custo_total', usage.total_cost,
                 'observacao', usage.observation, 'registrado_em', usage.created_at
               ) ORDER BY usage.created_at DESC)
               FROM maintenance.material_usage usage
               WHERE usage.execution_id = execution.id), '[]'::jsonb) AS materiais,
               COALESCE((SELECT SUM(usage.total_cost) FROM maintenance.material_usage usage
                 WHERE usage.execution_id = execution.id), 0) AS custo_materiais_total,
               COALESCE((SELECT jsonb_agg(jsonb_build_object(
                 'id', shortage.id, 'codigo_peca', shortage.part_code, 'descricao', shortage.description,
                 'quantidade', shortage.quantity, 'unidade', shortage.unit, 'observacao', shortage.observation,
                 'impeditiva', shortage.blocking, 'status', shortage.status, 'evidence_id', shortage.evidence_id,
                 'evidence_name', storage_object.original_name,
                 'evidence_url', CASE WHEN storage_object.provider='LOCAL_PRIVATE'
                   THEN '/v1/maintenance/evidence-files/'||storage_object.id::text ELSE NULL END,
                 'registrado_por', reporter.name, 'registrado_em', shortage.created_at,
                 'resolvido_por', resolver.name, 'resolvido_em', shortage.resolved_at,
                 'justificativa', shortage.resolution_note
               ) ORDER BY shortage.created_at DESC)
               FROM maintenance.work_order_part_shortages shortage
               JOIN iam.users reporter ON reporter.tenant_id=shortage.tenant_id AND reporter.id=shortage.reported_by
               LEFT JOIN iam.users resolver ON resolver.tenant_id=shortage.tenant_id AND resolver.id=shortage.resolved_by
               LEFT JOIN maintenance.evidence evidence ON evidence.tenant_id=shortage.tenant_id AND evidence.id=shortage.evidence_id
               LEFT JOIN platform.storage_objects storage_object ON storage_object.tenant_id=evidence.tenant_id AND storage_object.id=evidence.storage_object_id
               WHERE shortage.tenant_id=execution.tenant_id AND shortage.execution_id=execution.id), '[]'::jsonb) AS part_shortages,
               COALESCE((SELECT jsonb_agg(jsonb_build_object(
                 'id', handoff.id, 'participante_id', handoff.participant_id, 'user_id', handoff.user_id,
                 'tecnico', handoff_user.name, 'condicao_equipamento', handoff.equipment_condition,
                 'trabalho_pendente', handoff.pending_work, 'proximo_passo', handoff.recommended_next_step,
                 'registrado_em', handoff.created_at
               ) ORDER BY handoff.created_at DESC)
               FROM maintenance.execution_shift_handoffs handoff
               JOIN iam.users handoff_user ON handoff_user.tenant_id=handoff.tenant_id AND handoff_user.id=handoff.user_id
               WHERE handoff.tenant_id=execution.tenant_id AND handoff.execution_id=execution.id), '[]'::jsonb) AS shift_handoffs,
               COALESCE((SELECT jsonb_agg(jsonb_build_object(
                 'id', item.id, 'sequencia', item.sequence, 'titulo', item.title_snapshot,
                 'instrucao', item.instruction_snapshot, 'tipo_resposta', item.response_type_code,
                 'categoria', item.category_snapshot, 'obrigatorio', item.required,
                 'evidencia_obrigatoria', item.evidence_required,
                 'minimo_evidencias', item.minimum_evidence_photos,
                 'bloqueia_conclusao', item.blocks_completion, 'status', item.status,
                 'resposta_texto', item.response_text, 'resposta_numero', item.response_number,
                 'resposta_booleano', item.response_boolean, 'resposta_opcao', item.response_option,
                 'observacao', item.observation, 'conforme', item.compliant,
                 'mensagem_validacao', item.validation_message,
                 'quantidade_evidencias', item.evidence_count,
                 'evidencias', COALESCE((SELECT jsonb_agg(jsonb_build_object(
                   'id', evidence.id, 'tipo', evidence.evidence_type,
                   'objeto_armazenamento_id', evidence.storage_object_id,
                   'nome_arquivo', storage_object.original_name,
                   'url', CASE
                     WHEN storage_object.provider = 'LOCAL_PRIVATE'
                       THEN '/v1/maintenance/evidence-files/' || evidence.storage_object_id
                     WHEN storage_object.provider = 'LEGACY_GOOGLE'
                       AND storage_object.object_key ~ '^https://(drive\\.google\\.com|docs\\.google\\.com|script\\.googleusercontent\\.com|lh[0-9]*\\.googleusercontent\\.com)/'
                       THEN storage_object.object_key
                     ELSE NULL
                   END,
                   'tipo_midia', storage_object.media_type,
                   'tamanho_bytes', storage_object.byte_size,
                   'observacao', evidence.observation,
                   'capturada_em', evidence.captured_at,
                   'registrada_em', evidence.created_at
                 ) ORDER BY evidence.created_at)
                 FROM maintenance.evidence evidence
                 JOIN platform.storage_objects storage_object
                   ON storage_object.id = evidence.storage_object_id
                 WHERE evidence.execution_checklist_item_id = item.id), '[]'::jsonb),
                 'minimo', item.minimum_value_snapshot, 'maximo', item.maximum_value_snapshot,
                 'unidade', item.unit_snapshot, 'opcoes', item.options_snapshot
               ) ORDER BY item.sequence) FROM maintenance.execution_checklist_items item
               WHERE item.execution_id = execution.id), '[]'::jsonb) AS itens
        FROM maintenance.executions execution
        JOIN iam.users operator ON operator.id = execution.operator_id
        JOIN maintenance.work_orders work_order ON work_order.id = execution.work_order_id
        JOIN cmms.assets asset ON asset.id = execution.asset_id
        WHERE execution.id = $1
      `,
      [id],
    );
    return result.rows[0] ?? null;
  }

  async replaceExecutionSupportTechnicians(
    client: PoolClient,
    tenantId: string,
    executionId: string,
    technicianIds: readonly string[],
  ): Promise<void> {
    await client.query(
      `DELETE FROM maintenance.execution_support_technicians
       WHERE tenant_id=$1 AND execution_id=$2`,
      [tenantId, executionId],
    );
    for (const [index, technicianId] of technicianIds.entries()) {
      await client.query(
        `INSERT INTO maintenance.execution_support_technicians
           (tenant_id, execution_id, user_id, support_slot)
         VALUES ($1,$2,$3,$4)`,
        [tenantId, executionId, technicianId, index + 1],
      );
    }
  }

  async findExecutionItem(
    client: PoolClient,
    executionId: string,
    itemId: string,
    lock = false,
  ): Promise<OperationsRow | null> {
    const result = await client.query<OperationsRow>(
      `SELECT * FROM maintenance.execution_checklist_items
       WHERE id = $1 AND execution_id = $2 ${lock ? 'FOR UPDATE' : ''}`,
      [itemId, executionId],
    );
    return result.rows[0] ?? null;
  }

  async answerExecutionItem(
    client: PoolClient,
    itemId: string,
    userId: string,
    response: ExecutionResponseInput,
    status: string,
    compliant: boolean | null,
    validationMessage: string | null,
  ): Promise<void> {
    await client.query(
      `UPDATE maintenance.execution_checklist_items SET
         response_text=$2, response_number=$3, response_boolean=$4, response_option=$5,
         observation=$6, status=$7, compliant=$8, validation_message=$9,
         answered_by=$10, answered_at=clock_timestamp()
       WHERE id=$1`,
      [
        itemId,
        response.textValue,
        response.numberValue,
        response.booleanValue,
        response.optionValue,
        response.observation,
        status,
        compliant,
        validationMessage,
        userId,
      ],
    );
  }

  async storageObjectAvailable(client: PoolClient, id: string): Promise<boolean> {
    const result = await client.query<{ exists: boolean }>(
      `SELECT EXISTS (SELECT 1 FROM platform.storage_objects WHERE id=$1 AND status='AVAILABLE' AND deleted_at IS NULL) AS exists`,
      [id],
    );
    return result.rows[0]?.exists ?? false;
  }

  async insertStorageObject(
    client: PoolClient,
    tenantId: string,
    userId: string,
    object: StoredObject,
  ): Promise<void> {
    await client.query(
      `INSERT INTO platform.storage_objects
       (id, tenant_id, provider, bucket, object_key, original_name, media_type,
        byte_size, checksum_sha256, status, metadata, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,'AVAILABLE',$10::jsonb,$11)`,
      [
        object.id,
        tenantId,
        object.provider,
        object.bucket,
        object.objectKey,
        object.originalName,
        object.mediaType,
        object.byteSize,
        object.checksumSha256,
        JSON.stringify({ visibility: 'PRIVATE', purpose: 'MAINTENANCE_EVIDENCE' }),
        userId,
      ],
    );
  }

  async findEvidenceStorageObject(
    client: PoolClient,
    objectId: string,
  ): Promise<OperationsRow | null> {
    const result = await client.query<OperationsRow>(
      `SELECT storage_object.id, storage_object.provider, storage_object.bucket,
              storage_object.object_key, storage_object.original_name,
              storage_object.media_type, storage_object.byte_size,
              storage_object.checksum_sha256,evidence.work_order_action_id AS action_id
       FROM platform.storage_objects storage_object
       JOIN maintenance.evidence evidence ON evidence.tenant_id=storage_object.tenant_id
         AND evidence.storage_object_id=storage_object.id
       WHERE storage_object.id=$1
         AND storage_object.status='AVAILABLE'
         AND storage_object.deleted_at IS NULL
         `,
      [objectId],
    );
    return result.rows[0] ?? null;
  }

  async insertEvidence(
    client: PoolClient,
    tenantId: string,
    execution: OperationsRow,
    itemId: string,
    userId: string,
    input: EvidenceInput,
  ): Promise<void> {
    await client.query(
      `INSERT INTO maintenance.evidence
       (tenant_id, execution_id, work_order_action_id, execution_checklist_item_id,
        asset_id, component_id, evidence_type, storage_object_id, observation, user_id, captured_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,COALESCE($11,clock_timestamp()))`,
      [
        tenantId,
        execution.id,
        execution.work_order_action_id,
        itemId,
        execution.asset_id,
        execution.component_id,
        input.evidenceType,
        input.storageObjectId,
        input.observation,
        userId,
        input.capturedAt,
      ],
    );
  }

  async markEvidenceItemAnswered(
    client: PoolClient,
    itemId: string,
    userId: string,
  ): Promise<void> {
    await client.query(
      `UPDATE maintenance.execution_checklist_items
       SET status='ANSWERED', compliant=true, validation_message=NULL,
           answered_by=$2, answered_at=clock_timestamp()
       WHERE id=$1 AND response_type_code='EVIDENCIA'
         AND evidence_count >= GREATEST(minimum_evidence_photos,1)`,
      [itemId, userId],
    );
  }

  async insertParameterReading(
    client: PoolClient,
    tenantId: string,
    executionId: string,
    item: OperationsRow,
    userId: string,
    value: number,
    classification: string,
  ): Promise<void> {
    await client.query(
      `INSERT INTO cmms.parameter_readings
       (tenant_id,parameter_definition_id,parameter_policy_id,numeric_value,unit,
        classification,source,source_entity_type,source_entity_id,recorded_by,recorded_at,raw_value)
       VALUES ($1,$2,$3,$4,$5,$6,'CHECKLIST','EXECUTION',$7,$8,clock_timestamp(),$9)`,
      [
        tenantId,
        item.parameter_definition_id,
        item.parameter_policy_id,
        value,
        item.unit_snapshot,
        classification,
        executionId,
        userId,
        value.toString(),
      ],
    );
  }

  async startExecution(client: PoolClient, executionId: string, stopMode: string): Promise<void> {
    await client.query(
      `UPDATE maintenance.executions SET status='IN_PROGRESS', started_at=COALESCE(started_at,clock_timestamp()), execution_stop_mode=$2 WHERE id=$1`,
      [executionId, stopMode],
    );
    await client.query(
      `UPDATE maintenance.work_order_actions action
       SET status='IN_PROGRESS',started_at=COALESCE(action.started_at,clock_timestamp()), updated_at=clock_timestamp()
       FROM maintenance.executions execution
       WHERE execution.id=$1 AND action.id=execution.work_order_action_id`,
      [executionId],
    );
    await client.query(`UPDATE maintenance.work_orders work_order SET status='IN_PROGRESS',updated_at=clock_timestamp() FROM maintenance.executions execution WHERE execution.id=$1 AND work_order.id=execution.work_order_id`, [executionId]);
  }

  async openEquipmentStopForExecution(
    client: PoolClient,
    tenantId: string,
    userId: string,
    executionId: string,
  ): Promise<void> {
    const stopId = randomUUID();
    const linkedStop = await client.query<OperationsRow>(
      `UPDATE maintenance.equipment_stops stop
          SET work_order_id=action.work_order_id,
              work_order_action_id=action.id,
              execution_id=execution.id,
              status=CASE WHEN stop.status IN ('OPEN', 'WAITING_MAINTENANCE')
                THEN 'IN_MAINTENANCE' ELSE stop.status END
         FROM maintenance.executions execution
         JOIN maintenance.work_order_actions action ON action.id=execution.work_order_action_id
        WHERE execution.id=$1
          AND stop.asset_id=action.asset_id
          AND stop.status NOT IN ('COMPLETED', 'CANCELLED')
        RETURNING stop.id`,
      [executionId],
    );
    if (linkedStop.rows.length > 0) return;

    await client.query(
      `INSERT INTO maintenance.equipment_stops (
         id, tenant_id, asset_id, component_id, work_order_id, work_order_action_id,
         execution_id, origin, stop_type, started_at, started_by, reason
       )
       SELECT $1, $2, action.asset_id, action.component_id, action.work_order_id, action.id,
              execution.id, 'WORK_ORDER_EXECUTION', 'UNPLANNED',
              COALESCE(execution.started_at, clock_timestamp()), $3,
              'Parada registrada pelo técnico durante a execução da OS.'
       FROM maintenance.executions execution
       JOIN maintenance.work_order_actions action ON action.id=execution.work_order_action_id
       WHERE execution.id=$4
      `,
      [stopId, tenantId, userId, executionId],
    );
    await client.query(
      `UPDATE maintenance.equipment_stops
          SET status='IN_MAINTENANCE'
        WHERE execution_id=$1 AND status='OPEN'`,
      [executionId],
    );
  }

  async completeEquipmentStopForExecution(
    client: PoolClient,
    executionId: string,
    userId: string,
  ): Promise<void> {
    await client.query(
      `UPDATE maintenance.equipment_stops
          SET status='WAITING_OPERATIONAL_RETURN'
        WHERE execution_id=$1 AND status='IN_MAINTENANCE'`,
      [executionId],
    );
    await client.query(
      `UPDATE maintenance.equipment_stops
          SET status='COMPLETED', completed_by=$2
        WHERE execution_id=$1 AND status='WAITING_OPERATIONAL_RETURN'`,
      [executionId, userId],
    );
  }

  async listConsumableMaterials(client: PoolClient): Promise<readonly OperationsRow[]> {
    const result = await client.query<OperationsRow>(`
      SELECT id, sku, name AS nome, friendly_name AS nome_facil, unit AS unidade,
             unit_cost AS valor_unitario, current_stock AS estoque_atual,
             minimum_stock AS estoque_minimo,
             CASE WHEN current_stock <= minimum_stock THEN 'LOW' ELSE 'AVAILABLE' END AS situacao_estoque
      FROM cmms.materials
      WHERE deleted_at IS NULL AND status = 'ACTIVE' AND current_stock > 0
      ORDER BY COALESCE(friendly_name, name), sku
      LIMIT 200
    `);
    return result.rows;
  }

  async findConsumableMaterial(
    client: PoolClient,
    materialId: string,
    lock = false,
  ): Promise<OperationsRow | null> {
    const result = await client.query<OperationsRow>(`
      SELECT id, sku, name AS nome, friendly_name AS nome_facil, unit AS unidade,
             unit_cost AS valor_unitario, current_stock AS estoque_atual,
             minimum_stock AS estoque_minimo, status
      FROM cmms.materials
      WHERE id = $1 AND deleted_at IS NULL AND status = 'ACTIVE'
      ${lock ? 'FOR UPDATE' : ''}
    `, [materialId]);
    return result.rows[0] ?? null;
  }

  async findPublishedAdHocPlanContext(
    client: PoolClient,
    assetId: string,
    workType: 'CORRECTIVE' | 'IMPROVEMENT',
    verification = false,
  ): Promise<OperationsRow | null> {
    const result = await client.query<OperationsRow>(
      `
        SELECT version.id, version.status, version.maintenance_stop_mode,
               version.technical_analysis, version.checklist_template_version_id,
               version.estimated_duration_minutes, plan.asset_id, plan.component_id,
               plan.plan_type, plan.lifecycle_status, asset.lifecycle_status AS asset_status,
               checklist.status AS checklist_status,
               (SELECT count(*)::integer FROM maintenance.checklist_items item
                WHERE item.checklist_template_version_id = checklist.id AND item.status = 'ACTIVE') AS total_items
        FROM maintenance.maintenance_plan_versions version
        JOIN maintenance.maintenance_plans plan ON plan.id = version.maintenance_plan_id
        JOIN cmms.assets asset ON asset.id = plan.asset_id
        JOIN maintenance.checklist_template_versions checklist
          ON checklist.id = version.checklist_template_version_id
        WHERE plan.asset_id=$1
          AND plan.plan_type=$2
          AND (COALESCE(version.technical_analysis->>'purpose','') = 'REQUEST_VERIFICATION') = $3
          AND version.status='PUBLISHED'
          AND plan.lifecycle_status='ACTIVE'
          AND asset.lifecycle_status='ACTIVE'
          AND checklist.status='PUBLISHED'
          AND plan.deleted_at IS NULL
        ORDER BY version.published_at DESC NULLS LAST, version.created_at DESC
        LIMIT 1
      `,
      [assetId, workType, verification],
    );
    return result.rows[0] ?? null;
  }

  async findActiveAssetIdByTag(client: PoolClient, assetTag: string): Promise<string | null> {
    const result = await client.query<OperationsRow>(
      `SELECT id
         FROM cmms.assets
        WHERE upper(tag) = upper($1)
          AND deleted_at IS NULL
          AND lifecycle_status = 'ACTIVE'
        ORDER BY created_at
        LIMIT 1`,
      [assetTag],
    );
    return result.rows[0]?.id ?? null;
  }

  async findActiveAssetIdById(client: PoolClient, assetId: string): Promise<string | null> {
    const result = await client.query<{ id: string }>(
      `SELECT id FROM cmms.assets
       WHERE id=$1 AND deleted_at IS NULL AND lifecycle_status='ACTIVE'`,
      [assetId],
    );
    return result.rows[0]?.id ?? null;
  }

  async findImprovementRequest(
    client: PoolClient,
    requestId: string,
    lock = false,
  ): Promise<OperationsRow | null> {
    const result = await client.query<OperationsRow>(
      `SELECT * FROM maintenance.improvement_requests WHERE id=$1 ${lock ? 'FOR UPDATE' : ''}`,
      [requestId],
    );
    return result.rows[0] ?? null;
  }

  async listImprovementRequests(client: PoolClient): Promise<readonly OperationsRow[]> {
    const result = await client.query<OperationsRow>(`
      SELECT request.id,request.category AS categoria,request.suggestion AS sugestao,
             request.reason AS motivo,request.status,request.created_at AS criada_em,
             request.requested_by AS solicitante_id,person.name AS solicitante_nome,
             person.employee_number AS solicitante_matricula,
             asset.id AS ativo_id,asset.tag AS ativo_tag,asset.name AS ativo_nome,
             request.converted_work_order_id AS ordem_id,
             work_order.operational_code AS ordem_codigo
      FROM maintenance.improvement_requests request
      JOIN iam.users person ON person.id=request.requested_by
      JOIN cmms.assets asset ON asset.id=request.asset_id
      LEFT JOIN maintenance.work_orders work_order ON work_order.id=request.converted_work_order_id
      ORDER BY CASE request.status WHEN 'OPEN' THEN 1 WHEN 'CONVERTED' THEN 2 ELSE 3 END,
               request.created_at DESC,request.id DESC
    `);
    return result.rows;
  }

  async createImprovementRequest(
    client: PoolClient,
    tenantId: string,
    userId: string,
    input: ImprovementRequestInput,
  ): Promise<OperationsRow> {
    const result = await client.query<OperationsRow>(`
      INSERT INTO maintenance.improvement_requests (
        tenant_id,asset_id,category,suggestion,reason,evidence_storage_object_id,requested_by
      ) VALUES ($1,$2,$3,$4,$5,$6,$7)
      RETURNING id,asset_id,category,suggestion,reason,status,evidence_storage_object_id,created_at
    `, [tenantId,input.assetId,input.category,input.suggestion,input.reason,input.evidenceStorageObjectId,userId]);
    return required(result.rows, 'A solicitação de melhoria não foi registrada.');
  }

  async markImprovementRequestConverted(
    client: PoolClient,
    requestId: string,
    workOrderId: string,
  ): Promise<void> {
    const result = await client.query(
      `UPDATE maintenance.improvement_requests
       SET status='CONVERTED',converted_work_order_id=$2,updated_at=clock_timestamp()
       WHERE id=$1 AND status='OPEN' AND converted_work_order_id IS NULL`,
      [requestId,workOrderId],
    );
    if ((result.rowCount ?? 0) !== 1) throw new Error('A solicitação de melhoria não pôde ser convertida.');
  }

  async listExternalServices(client: PoolClient, workOrderId: string): Promise<readonly OperationsRow[]> {
    const result = await client.query<OperationsRow>(`
      SELECT service.id,service.provider_name AS prestador,service.description AS descricao,
             service.amount AS valor,service.service_date AS data_servico,
             service.cost_category AS categoria_custo,service.notes AS observacao,service.recorded_by AS registrado_por,
             person.name AS registrado_por_nome,service.created_at AS registrado_em
      FROM maintenance.external_services service
      JOIN iam.users person ON person.id=service.recorded_by
      WHERE service.work_order_id=$1
      ORDER BY service.created_at,service.id
    `,[workOrderId]);
    return result.rows;
  }

  async createExternalService(
    client: PoolClient,
    tenantId: string,
    workOrderId: string,
    userId: string,
    input: ExternalServiceInput,
  ): Promise<OperationsRow> {
    const result = await client.query<OperationsRow>(`
      INSERT INTO maintenance.external_services (
        tenant_id,work_order_id,provider_name,description,amount,service_date,notes,recorded_by,cost_category
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
      RETURNING id,provider_name AS prestador,description AS descricao,amount AS valor,
                service_date AS data_servico,notes AS observacao,created_at AS registrado_em
    `,[tenantId,workOrderId,input.providerName,input.description,input.amount,input.serviceDate,input.notes,userId,input.costCategory ?? "UNCLASSIFIED"]);
    return required(result.rows,'O serviço externo não foi registrado.');
  }

  async workOrderCosts(client: PoolClient, workOrderId: string): Promise<OperationsRow> {
    const result = await client.query<OperationsRow>(`
      SELECT work_order_id AS id,material_cost AS materiais,
             internal_labor_cost AS mao_obra_interna,external_service_cost AS servicos_externos,realized_total AS total_realizado,
             materials_pending_price AS materiais_sem_preco,
             external_services_pending_price AS servicos_sem_preco,
             financial_data_pending AS dados_financeiros_pendentes
      FROM maintenance.work_order_realized_costs WHERE work_order_id=$1
    `,[workOrderId]);
    return required(result.rows,'Os custos da OS não foram encontrados.');
  }

  async updateMaterialCost(
    client: PoolClient,
    materialUsageId: string,
    input: MaterialCostInput,
  ): Promise<OperationsRow | null> {
    const result = await client.query<OperationsRow>(`
      UPDATE maintenance.material_usage
      SET unit_cost=$2,total_cost=round(quantity*$2,4)
      WHERE id=$1
      RETURNING id,work_order_action_id,quantity,unit_cost,total_cost
    `,[materialUsageId,input.unitCost]);
    return result.rows[0] ?? null;
  }

  async ensurePublishedAdHocPlanContext(
    client: PoolClient,
    tenantId: string,
    assetId: string,
    userId: string,
    workType: 'CORRECTIVE' | 'IMPROVEMENT',
    verification = false,
  ): Promise<{ readonly context: OperationsRow; readonly created: boolean }> {
    const existing = await this.findPublishedAdHocPlanContext(client, assetId, workType, verification);
    if (existing) return { context: existing, created: false };

    const asset = await client.query<OperationsRow>(
      `SELECT id, tag, name, criticality, lifecycle_status
       FROM cmms.assets WHERE id=$1 AND deleted_at IS NULL FOR UPDATE`,
      [assetId],
    );
    const row = required(asset.rows, 'Ativo não encontrado para a OS sob demanda.');
    if (row.lifecycle_status !== 'ACTIVE') {
      throw new Error('O ativo não está disponível para uma OS sob demanda.');
    }
    const concurrent = await this.findPublishedAdHocPlanContext(client, assetId, workType, verification);
    if (concurrent) return { context: concurrent, created: false };

    const checklistId = randomUUID();
    const checklistVersionId = randomUUID();
    const planId = randomUUID();
    const planVersionId = randomUUID();
    const suffix = randomUUID().slice(0, 8).toUpperCase();
    const assetTag = (nonEmptyText(row.tag) ?? assetId.slice(0, 8)).toUpperCase();
    const assetName = nonEmptyText(row.name) ?? assetTag;
    const kindCode = verification ? 'VER' : workType === 'IMPROVEMENT' ? 'IMP' : 'COR';
    const kindLabel = verification ? 'verificação' : workType === 'IMPROVEMENT' ? 'melhoria' : 'corretivo';
    const purpose = verification ? 'REQUEST_VERIFICATION' : workType === 'IMPROVEMENT' ? 'IMPROVEMENT_REQUEST' : 'CORRECTIVE_OCCURRENCE';
    const hash = createHash('sha256')
      .update(`auto-${workType.toLowerCase()}:${tenantId}:${assetId}:${planVersionId}`, 'utf8')
      .digest('hex');

    await client.query(
      `INSERT INTO maintenance.checklist_templates (
         id,tenant_id,code,name,asset_id,checklist_type,criticality,lifecycle_status,created_by
       ) VALUES ($1,$2,$3,$4,$5,$6,'MEDIUM','ACTIVE',$7)`,
       [checklistId, tenantId, `CHK-${kindCode}-${assetTag}-${suffix}`, `Checklist de ${kindLabel} · ${assetName}`, assetId, workType, userId],
    );
    await client.query(
      `INSERT INTO maintenance.checklist_template_versions (
         id,tenant_id,checklist_template_id,revision,status,signature_policy,required_signatures,
         segregation_required,manager_guidance,safety_requirements,content_hash_sha256,created_by,published_at
       ) VALUES ($1,$2,$3,1,'DRAFT','QUALIDADE_OU_SEGURANCA',1,false,$4,'[]'::jsonb,$5,$6,NULL)`,
      [
        checklistVersionId,
        tenantId,
        checklistId,
        `Modelo automático de ${kindLabel} criado pelo PCM para registrar a intervenção.`,
        hash,
        userId,
      ],
    );
    await client.query(
      `INSERT INTO maintenance.checklist_items (
         id,tenant_id,checklist_template_version_id,sequence,title,instruction,response_type_code,
         category,required,evidence_required,blocks_completion,status
       ) VALUES ($1,$2,$3,1,$4,$5,'CONFIRMACAO','OPERACIONAL',true,false,true,'ACTIVE')`,
      [
        randomUUID(),
        tenantId,
        checklistVersionId,
        verification ? 'Verificar a condição relatada' : `Executar e registrar a ${kindLabel}`,
        verification
          ? 'Confira a ocorrência no equipamento, registre se a condição foi confirmada e anote as evidências e o encaminhamento recomendado ao PCM.'
          : 'Registre a intervenção executada, os materiais utilizados e a condição final do equipamento.',
      ],
    );
    await client.query(
      `UPDATE maintenance.checklist_template_versions
       SET status='APPROVED', submitted_at=clock_timestamp()
       WHERE id=$1`,
      [checklistVersionId],
    );
    await client.query(
      `UPDATE maintenance.checklist_template_versions
       SET status='PUBLISHED', published_at=clock_timestamp()
       WHERE id=$1`,
      [checklistVersionId],
    );
    await client.query(
      `INSERT INTO maintenance.maintenance_plans (
         id,tenant_id,code,name,asset_id,plan_type,lifecycle_status,created_by
       ) VALUES ($1,$2,$3,$4,$5,$6,'ACTIVE',$7)`,
      [planId, tenantId, `PLN-${kindCode}-${assetTag}-${suffix}`, `${verification ? 'Verificação' : workType === 'IMPROVEMENT' ? 'Melhoria' : 'Corretiva'} sob demanda · ${assetName}`, assetId, workType, userId],
    );
    await client.query(
      `INSERT INTO maintenance.maintenance_plan_versions (
         id,tenant_id,maintenance_plan_id,checklist_template_version_id,revision,status,criticality,
         trigger_type,estimated_duration_minutes,lockout_required,evidence_required,maximum_sessions,
         maintenance_stop_mode,technical_analysis,content_hash_sha256,created_by,published_at
       ) VALUES ($1,$2,$3,$4,1,'DRAFT',$5,'OCCURRENCE',60,false,false,1,
                 'EXECUTOR_DECISION',$6::jsonb,$7,$8,NULL)`,
      [
        planVersionId,
        tenantId,
        planId,
        checklistVersionId,
        row.criticality ?? 'MEDIUM',
        JSON.stringify({ auto_generated: true, purpose }),
        hash,
        userId,
      ],
    );
    await client.query(
      `UPDATE maintenance.maintenance_plan_versions
       SET status='APPROVED', submitted_at=clock_timestamp()
       WHERE id=$1`,
      [planVersionId],
    );
    await client.query(
      `UPDATE maintenance.maintenance_plan_versions
       SET status='PUBLISHED', published_at=clock_timestamp()
       WHERE id=$1`,
      [planVersionId],
    );
    const context = await this.findPublishedPlanContext(client, planVersionId);
    if (!context) throw new Error('O plano automático não ficou disponível para execução.');
    return { context, created: true };
  }

  async consumeMaterial(
    client: PoolClient,
    tenantId: string,
    execution: OperationsRow,
    material: OperationsRow,
    userId: string,
    input: import('./operations.types.js').MaterialConsumptionInput,
  ): Promise<OperationsRow> {
    const unitCost = material.valor_unitario === null || material.valor_unitario === undefined
      ? null
      : Number(material.valor_unitario);
    const totalCost = unitCost === null ? null : Number((unitCost * input.quantity).toFixed(4));
    await client.query(
      `UPDATE cmms.materials SET current_stock = current_stock - $2 WHERE id = $1`,
      [material.id, input.quantity],
    );
    const result = await client.query<OperationsRow>(`
      INSERT INTO maintenance.material_usage (
        tenant_id, execution_id, work_order_action_id, material_id, quantity, unit,
        observation, user_id, sku_snapshot, material_name_snapshot,
        friendly_name_snapshot, unit_cost, total_cost
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
      RETURNING id, material_id, quantity, unit, observation, sku_snapshot,
        material_name_snapshot, friendly_name_snapshot, unit_cost, total_cost, created_at
    `, [
      tenantId, execution.id, execution.work_order_action_id, material.id, input.quantity,
      material.unidade, input.observation, userId, material.sku, material.nome,
      material.nome_facil, unitCost, totalCost,
    ]);
    const usage = result.rows[0];
    if (!usage) throw new Error('O consumo de material não foi registrado.');
    return usage;
  }

  async pauseExecution(client: PoolClient, tenantId: string, executionId: string, userId: string, reasonCode: string, reasonDetail: string | null): Promise<void> {
    await client.query(
      `UPDATE maintenance.executions SET status='PAUSED', observation=concat_ws(E'\n', observation, 'Pausa: ' || $2 || COALESCE(' · '||$3,'')) WHERE tenant_id=$1 AND id=$4`,
      [tenantId, reasonCode, reasonDetail, executionId],
    );
    await client.query(
      `INSERT INTO maintenance.execution_global_pause_periods
       (tenant_id,execution_id,paused_by,reason_code,reason_detail)
       VALUES ($1,$2,$3,$4,$5)`, [tenantId, executionId, userId, reasonCode, reasonDetail],
    );
    await client.query(
      `UPDATE maintenance.work_order_actions action SET status='BLOCKED',updated_at=clock_timestamp()
       FROM maintenance.executions execution WHERE execution.tenant_id=$1 AND execution.id=$2
         AND action.tenant_id=execution.tenant_id AND action.id=execution.work_order_action_id`, [tenantId, executionId],
    );
    await client.query(
      `UPDATE maintenance.work_orders work_order SET status='BLOCKED',updated_at=clock_timestamp()
       FROM maintenance.executions execution WHERE execution.tenant_id=$1 AND execution.id=$2
         AND work_order.tenant_id=execution.tenant_id AND work_order.id=execution.work_order_id`, [tenantId, executionId],
    );
    await this.closeAllParticipantWorkIntervals(client, tenantId, executionId, 'GLOBAL_PAUSE');
  }

  async resumeExecution(client: PoolClient, tenantId: string, executionId: string, userId: string): Promise<void> {
    await client.query(`UPDATE maintenance.executions SET status='IN_PROGRESS' WHERE tenant_id=$1 AND id=$2`, [tenantId, executionId]);
    await client.query(
      `UPDATE maintenance.execution_global_pause_periods SET ended_at=clock_timestamp(),resumed_by=$3
       WHERE tenant_id=$1 AND execution_id=$2 AND ended_at IS NULL`, [tenantId, executionId, userId],
    );
    await client.query(
      `UPDATE maintenance.work_order_actions action SET status='IN_PROGRESS',updated_at=clock_timestamp()
       FROM maintenance.executions execution WHERE execution.tenant_id=$1 AND execution.id=$2
         AND action.tenant_id=execution.tenant_id AND action.id=execution.work_order_action_id`, [tenantId, executionId],
    );
    await client.query(
      `UPDATE maintenance.work_orders work_order SET status='IN_PROGRESS',updated_at=clock_timestamp()
       FROM maintenance.executions execution WHERE execution.tenant_id=$1 AND execution.id=$2
         AND work_order.tenant_id=execution.tenant_id AND work_order.id=execution.work_order_id`, [tenantId, executionId],
    );
  }

  async blockingExecutionItems(client: PoolClient, executionId: string): Promise<OperationsRow> {
    const result = await client.query<OperationsRow>(
      `SELECT $1::uuid AS id,
              count(*) FILTER (WHERE required AND status NOT IN ('ANSWERED','NOT_APPLICABLE'))::integer AS pendentes,
              count(*) FILTER (WHERE evidence_required AND evidence_count < GREATEST(minimum_evidence_photos,1))::integer AS evidencias_pendentes,
              count(*) FILTER (WHERE blocks_completion AND status='NONCOMPLIANT')::integer AS nao_conformes_bloqueantes,
              (SELECT count(*)::integer FROM maintenance.work_order_part_shortages shortage
               WHERE shortage.tenant_id=(SELECT tenant_id FROM maintenance.executions WHERE id=$1)
                 AND shortage.execution_id=$1 AND shortage.status='OPEN' AND shortage.blocking) AS part_shortages_bloqueantes,
              COALESCE((
                SELECT jsonb_agg(
                  jsonb_build_object(
                    'item_id', item.id,
                    'titulo', item.title_snapshot,
                    'sequencia', item.sequence,
                    'tipo', pending.tipo,
                    'mensagem', pending.mensagem
                  )
                  ORDER BY item.sequence, pending.ordem
                )
                FROM maintenance.execution_checklist_items item
                CROSS JOIN LATERAL (
                  SELECT
                    CASE WHEN item.response_type_code = 'PARAMETRO'
                      THEN 'MEDICAO_OBRIGATORIA'
                      ELSE 'RESPOSTA_OBRIGATORIA'
                    END AS tipo,
                    CASE WHEN item.response_type_code = 'PARAMETRO'
                      THEN 'Medição obrigatória não informada.'
                      ELSE 'Resposta obrigatória não preenchida.'
                    END AS mensagem,
                    1 AS ordem
                  WHERE item.required AND item.status NOT IN ('ANSWERED','NOT_APPLICABLE')

                  UNION ALL

                  SELECT
                    'EVIDENCIA_OBRIGATORIA',
                    'Evidência obrigatória não anexada.',
                    2
                  WHERE item.evidence_required
                    AND item.evidence_count < GREATEST(item.minimum_evidence_photos, 1)

                  UNION ALL

                  SELECT
                    'ITEM_NAO_CONFORME_BLOQUEANTE',
                    'Item não conforme bloqueia a conclusão.',
                    3
                  WHERE item.blocks_completion AND item.status = 'NONCOMPLIANT'
                ) pending
                WHERE item.execution_id = $1
              ), '[]'::jsonb) || COALESCE((
                SELECT jsonb_agg(jsonb_build_object(
                  'tipo','PENDENCIA_PECA_IMPEDITIVA','shortage_id',shortage.id,
                  'mensagem','Pendência impeditiva de peça: '||shortage.description
                ) ORDER BY shortage.created_at)
                FROM maintenance.work_order_part_shortages shortage
                WHERE shortage.tenant_id=(SELECT tenant_id FROM maintenance.executions WHERE id=$1)
                  AND shortage.execution_id=$1 AND shortage.status='OPEN' AND shortage.blocking
              ),'[]'::jsonb) AS pendencias
       FROM maintenance.execution_checklist_items WHERE execution_id=$1`,
      [executionId],
    );
    return required(result.rows, 'Não foi possível validar os itens da execução.');
  }

  async completeExecution(
    client: PoolClient,
    execution: OperationsRow,
    input: CompletionInput,
  ): Promise<void> {
    if (input.technicalReport) {
      await client.query(
        `INSERT INTO maintenance.history_events
         (tenant_id,asset_id,component_id,work_order_id,work_order_action_id,execution_id,
          event_type,description,user_id,payload)
         SELECT tenant_id,asset_id,component_id,work_order_id,work_order_action_id,id,
                'EXECUTION_TECHNICAL_REPORT','Relatório técnico de execução',operator_id,$2::jsonb
         FROM maintenance.executions WHERE id=$1`,
        [execution.id, JSON.stringify(input.technicalReport)],
      );
    }
    await client.query(
      `UPDATE maintenance.executions SET status='COMPLETED', result=$2, observation=$3,
       execution_stop_mode=$4, completed_at=clock_timestamp() WHERE id=$1`,
      [execution.id, input.result, input.observation, input.stopMode],
    );
    await client.query(
      `UPDATE workflow.technical_demands demand SET status='AWAITING_SIGNATURE',payload_hash_sha256=$2
      FROM maintenance.work_orders work_order WHERE work_order.id=$1 AND demand.id=work_order.technical_demand_id
      AND demand.tenant_id=work_order.tenant_id AND demand.demand_type='POST_INTERVENTION_RELEASE' AND demand.status='OPEN'`,
      [
        execution.work_order_id,
        createHash('sha256')
          .update(JSON.stringify(await this.getExecutionDetail(client, execution.id)))
          .digest('hex'),
      ],
    );
    await client.query(
      `UPDATE maintenance.work_order_actions action
       SET status = CASE WHEN EXISTS (
             SELECT 1
             FROM maintenance.work_orders work_order
             JOIN workflow.technical_demands demand
               ON demand.tenant_id=work_order.tenant_id AND demand.id=work_order.technical_demand_id
             WHERE work_order.id=action.work_order_id
               AND work_order.technical_analysis->'exige_liberacao_pos_intervencao' = 'true'::jsonb
               AND demand.demand_type='POST_INTERVENTION_RELEASE'
               AND demand.status<>'COMPLETED'
           ) THEN 'PENDING' ELSE 'COMPLETED' END,
           completed_at=clock_timestamp(), updated_at=clock_timestamp()
       WHERE action.id=$1`,
      [execution.work_order_action_id],
    );
    await client.query(
      `UPDATE maintenance.work_orders work_order
       SET status = CASE WHEN EXISTS (
             SELECT 1
             FROM workflow.technical_demands demand
             WHERE demand.tenant_id=work_order.tenant_id
               AND demand.id=work_order.technical_demand_id
               AND work_order.technical_analysis->'exige_liberacao_pos_intervencao' = 'true'::jsonb
               AND demand.demand_type='POST_INTERVENTION_RELEASE'
               AND demand.status<>'COMPLETED'
           ) THEN 'IN_TECHNICAL_REVIEW' ELSE 'COMPLETED' END,
           completed_at = CASE WHEN EXISTS (
             SELECT 1
             FROM workflow.technical_demands demand
             WHERE demand.tenant_id=work_order.tenant_id
               AND demand.id=work_order.technical_demand_id
               AND work_order.technical_analysis->'exige_liberacao_pos_intervencao' = 'true'::jsonb
               AND demand.demand_type='POST_INTERVENTION_RELEASE'
               AND demand.status<>'COMPLETED'
           ) THEN completed_at ELSE COALESCE(completed_at, clock_timestamp()) END,
           updated_at=clock_timestamp()
       WHERE work_order.id=$1 AND work_order.status='IN_PROGRESS'`,
      [execution.work_order_id],
    );
    await this.resolveOccurrenceForCompletedWorkOrder(client, execution.work_order_id);
  }

  async reviewCompletedAction(
    client: PoolClient,
    action: OperationsRow,
    execution: OperationsRow,
    decision: 'APPROVE' | 'REJECT',
  ): Promise<void> {
    if (decision === 'APPROVE') {
      await client.query(
        `UPDATE maintenance.work_order_actions
         SET status='COMPLETED', completed_at=COALESCE(completed_at,clock_timestamp()),
             updated_at=clock_timestamp()
         WHERE id=$1`,
        [action.id],
      );
      await client.query(
        `UPDATE maintenance.work_orders
         SET status='COMPLETED', completed_at=clock_timestamp(), updated_at=clock_timestamp()
         WHERE id=$1`,
        [action.work_order_id],
      );
      await this.resolveOccurrenceForCompletedWorkOrder(client, action.work_order_id);
      return;
    }
    await client.query(
      `UPDATE maintenance.work_order_actions
       SET status='READY', responsible_id=NULL, started_at=NULL, completed_at=NULL,
           updated_at=clock_timestamp()
       WHERE id=$1`,
      [action.id],
    );
    await client.query(
      `UPDATE maintenance.work_orders
       SET status='RELEASED', responsible_id=NULL, completed_at=NULL, updated_at=clock_timestamp()
       WHERE id=$1`,
      [action.work_order_id],
    );
    await client.query(
      `UPDATE maintenance.executions
       SET observation=concat_ws(E'\n\n',NULLIF(observation,''),$2), updated_at=clock_timestamp()
       WHERE id=$1`,
      [
        execution.id,
        'Execucao devolvida pelo filtro tecnico; um novo ciclo operacional foi liberado.',
      ],
    );
  }

  async writeHistory(
    client: PoolClient,
    tenantId: string,
    action: OperationsRow,
    executionId: string,
    userId: string,
    roleSnapshot: string,
    eventType: string,
    description: string,
    payload: Readonly<Record<string, unknown>>,
  ): Promise<void> {
    await client.query(
      `INSERT INTO maintenance.history_events
       (tenant_id,asset_id,component_id,work_order_id,work_order_action_id,execution_id,
        event_type,description,user_id,role_snapshot,payload)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::jsonb)`,
      [
        tenantId,
        action.asset_id,
        action.component_id,
        action.work_order_id,
        action.id,
        executionId,
        eventType,
        description,
        userId,
        roleSnapshot,
        JSON.stringify(payload),
      ],
    );
  }

  async writeAudit(
    client: PoolClient,
    tenantId: string,
    userId: string,
    metadata: RequestAuditMetadata,
    action: string,
    entityType: string,
    entityId: string,
    afterData: Readonly<Record<string, unknown>>,
  ): Promise<void> {
    await client.query(
      `INSERT INTO audit.events
       (tenant_id,user_id,role_snapshot,action,entity_type,entity_id,after_data,
        redacted_fields,trace_id,source,user_agent,ip_address)
       VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,ARRAY[]::text[],$8,'APPLICATION',$9,$10)`,
      [
        tenantId,
        userId,
        metadata.roleSnapshot,
        action,
        entityType,
        entityId,
        JSON.stringify(afterData),
        metadata.traceId,
        metadata.userAgent,
        metadata.ipAddress,
      ],
    );
  }
}
