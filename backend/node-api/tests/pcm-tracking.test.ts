import assert from 'node:assert/strict';
import test from 'node:test';
import { Pool } from 'pg';
import { OperationsRepository } from '../src/modules/operations/operations.repository.js';
import { OperationsService } from '../src/modules/operations/operations.service.js';
import type { Database } from '../src/infrastructure/database/database.js';
import type { ObjectStorage } from '../src/infrastructure/storage/object-storage.js';
import type { AuthenticatedUser } from '../src/modules/auth/auth.types.js';
import { randomUUID } from 'node:crypto';
import { MonitoringService } from '../src/modules/monitoring/monitoring.service.js';
import { MonitoringRepository } from '../src/modules/monitoring/monitoring.repository.js';
import { archiveSignedRecords, csvCell } from '../src/modules/governance/signed-record-archive.js';

test('CSV de registros assinados escapa fórmula e serializa objetos sem coerção implícita', () => {
  assert.equal(csvCell('=1+1'), `"'=1+1"`);
  assert.equal(csvCell({ origem: 'registro' }), `"{""origem"":""registro""}"`);
  assert.equal(csvCell(null), '""');
});

test(
  'fila de acompanhamento consulta executor e pausa no banco real sem alterar dados',
  { skip: !process.env.PCM_IMPORT_TEST_URL },
  async () => {
    const pool = new Pool({ connectionString: process.env.PCM_IMPORT_TEST_URL });
    const client = await pool.connect();
    try {
      await client.query('BEGIN READ ONLY');
      const identity = await client.query(
        'SELECT u.id,u.tenant_id FROM iam.users u JOIN platform.tenants t ON t.id=u.tenant_id WHERE t.slug=$1 AND u.deleted_at IS NULL LIMIT 1',
        [process.env.PCM_IMPORT_TEST_TENANT_SLUG ?? 'manteiga-serra-dourada-demo'],
      );
      assert.ok(identity.rows[0]);
      await client.query('SET LOCAL ROLE fab_control_api_local');
      await client.query(
        "SELECT set_config('app.tenant_id',$1,true),set_config('app.user_id',$2,true)",
        [identity.rows[0].tenant_id, identity.rows[0].id],
      );
      const rows = await new OperationsRepository().listWorkOrders(client, {
        search: '',
        status: null,
        assetId: null,
        limit: 500,
      });
      assert.ok(Array.isArray(rows));
      for (const row of rows) {
        assert.ok('executor_nome' in row);
        assert.ok('motivo_pausa' in row);
      }
      const summary = await new OperationsRepository().trackingSummary(client, '', null);
      assert.ok(summary.contadores.all >= rows.length);
      assert.ok(Array.isArray(summary.setores));
    } finally {
      await client.query('ROLLBACK');
      client.release();
      await pool.end();
    }
  },
);

test(
  'decisão da ocorrência informa produção e lembrete de tratamento é idempotente',
  { skip: !process.env.PCM_IMPORT_TEST_URL },
  async () => {
    const pool = new Pool({ connectionString: process.env.PCM_IMPORT_TEST_URL });
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const identity = await client.query(
        'SELECT u.id,u.tenant_id FROM iam.users u JOIN platform.tenants t ON t.id=u.tenant_id WHERE t.slug=$1 AND u.deleted_at IS NULL LIMIT 1',
        [process.env.PCM_IMPORT_TEST_TENANT_SLUG ?? 'manteiga-serra-dourada-demo'],
      );
      const account = identity.rows[0];
      assert.ok(account);
      const fixture = await client.query(
        `INSERT INTO maintenance.operational_occurrences (tenant_id,asset_id,occurrence_type,title,description,reported_by,reporter_role_snapshot)
      SELECT $1,id,'FAILURE','Teste de decisão PCM','Ocorrência temporária revertida',$2,'PRODUCAO' FROM cmms.assets WHERE tenant_id=$1 LIMIT 1 RETURNING id`,
        [account.tenant_id, account.id],
      );
      const occurrenceId = fixture.rows[0].id;
      await client.query('SET LOCAL ROLE fab_control_api_local');
      await client.query(
        "SELECT set_config('app.tenant_id',$1,true),set_config('app.user_id',$2,true)",
        [account.tenant_id, account.id],
      );
      const db = {
        withTransaction: async (_context: unknown, run: (connection: typeof client) => unknown) =>
          run(client),
      } as Database;
      const service = new MonitoringService(db);
      const actor = { id: account.id, tenantId: account.tenant_id } as AuthenticatedUser;
      const audit = {
        traceId: randomUUID(),
        userAgent: null,
        ipAddress: '127.0.0.1',
        roleSnapshot: 'PCM',
      };
      await service.decideOccurrence(
        actor,
        occurrenceId,
        {
          decisao: 'AGENDAR',
          observacao: 'Tratamento programado para o próximo turno.',
          agendada_para: new Date(Date.now() + 86400000).toISOString(),
        },
        audit,
      );
      const scheduled = await client.query(
        'SELECT treatment_scheduled_for,status FROM maintenance.operational_occurrences WHERE id=$1',
        [occurrenceId],
      );
      assert.ok(scheduled.rows[0].treatment_scheduled_for);
      assert.equal(scheduled.rows[0].status, 'IN_TREATMENT');
      await client.query(
        "UPDATE maintenance.operational_occurrences SET treatment_scheduled_for=clock_timestamp()-interval '1 minute' WHERE id=$1",
        [occurrenceId],
      );
      const repo = new MonitoringRepository();
      await repo.notifyDueOccurrenceTreatments(client, account.tenant_id, account.id);
      await repo.notifyDueOccurrenceTreatments(client, account.tenant_id, account.id);
      const reminders = await client.query(
        "SELECT count(*) FROM workflow.notifications WHERE entity_id=$1 AND notification_type='PCM_OCCURRENCE_TREATMENT_DUE'",
        [occurrenceId],
      );
      assert.equal(Number(reminders.rows[0].count), 1);
      await service.decideOccurrence(
        actor,
        occurrenceId,
        {
          decisao: 'RECUSAR',
          observacao: 'Registro duplicado, atendimento permanece na ocorrência original.',
        },
        audit,
      );
      const closed = await client.query(
        'SELECT status,treatment_scheduled_for FROM maintenance.operational_occurrences WHERE id=$1',
        [occurrenceId],
      );
      assert.equal(closed.rows[0].status, 'CANCELLED');
      assert.equal(closed.rows[0].treatment_scheduled_for, null);
    } finally {
      await client.query('ROLLBACK');
      client.release();
      await pool.end();
    }
  },
);

test(
  'solicitação PCM persiste notificação e auditoria na mesma transação',
  { skip: !process.env.PCM_IMPORT_TEST_URL },
  async () => {
    const pool = new Pool({ connectionString: process.env.PCM_IMPORT_TEST_URL });
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const tenantSlug = process.env.PCM_IMPORT_TEST_TENANT_SLUG ?? 'manteiga-serra-dourada-demo';
      const identity = await client.query(
        `SELECT DISTINCT u.id,u.tenant_id FROM iam.users u
         JOIN platform.tenants t ON t.id=u.tenant_id
         JOIN iam.user_roles user_role ON user_role.tenant_id=u.tenant_id AND user_role.user_id=u.id
         JOIN iam.roles role ON role.tenant_id=user_role.tenant_id AND role.id=user_role.role_id
         JOIN iam.user_scope_assignments scope ON scope.tenant_id=u.tenant_id
           AND scope.user_id=u.id AND scope.status='ACTIVE'
         WHERE t.slug=$1 AND role.code='PCM' AND u.status='ACTIVE'
           AND u.deleted_at IS NULL LIMIT 1`,
        [tenantSlug],
      );
      const account = identity.rows[0];
      assert.ok(account);
      const work = await client.query(
        `INSERT INTO maintenance.work_orders
      (tenant_id,code,asset_id,maintenance_plan_version_id,origin_type,origin,work_type,title,description,scheduled_for,requester_id,responsible_id,content_hash_sha256)
      SELECT $1,$2,plan.asset_id,version.id,'PCM','PROGRAMACAO','PREVENTIVE','Teste de acompanhamento','Registro temporário revertido ao final do teste',clock_timestamp()+interval '1 day',$3,$3,repeat('a',64)
      FROM maintenance.maintenance_plans plan JOIN maintenance.maintenance_plan_versions version ON version.maintenance_plan_id=plan.id
      WHERE plan.tenant_id=$1 LIMIT 1 RETURNING id`,
        [account.tenant_id, `TEST-${randomUUID()}`, account.id],
      );
      assert.ok(
        work.rows[0],
        'É necessário um plano cadastrado na homologação para este contrato.',
      );
      const workId = work.rows[0].id;
      await client.query('UPDATE maintenance.work_orders SET responsible_id=$1 WHERE id=$2', [
        account.id,
        workId,
      ]);
      await client.query('SET LOCAL ROLE fab_control_api_local');
      await client.query(
        "SELECT set_config('app.tenant_id',$1,true),set_config('app.user_id',$2,true)",
        [account.tenant_id, account.id],
      );
      const db = {
        withTransaction: async (_context: unknown, run: (connection: typeof client) => unknown) =>
          run(client),
      } as Database;
      const service = new OperationsService(db, {} as ObjectStorage);
      const result = await service.requestWorkOrderUpdate(
        { id: account.id, tenantId: account.tenant_id } as AuthenticatedUser,
        workId,
        'Informe a justificativa do atraso e a previsão de retomada.',
        { traceId: randomUUID(), userAgent: null, ipAddress: '127.0.0.1', roleSnapshot: 'PCM' },
      );
      assert.equal(result.sent, true);
      assert.ok(result.recipients >= 1);
      const notice = await client.query(
        "SELECT n.id FROM workflow.notifications n JOIN workflow.notification_recipients r ON r.notification_id=n.id WHERE n.entity_id=$1 AND n.notification_type='PCM_WORK_ORDER_FOLLOWUP' AND r.user_id=$2",
        [workId, account.id],
      );
      assert.ok(notice.rows.length > 0);
    } finally {
      await client.query('ROLLBACK');
      client.release();
      await pool.end();
    }
  },
);

test(
  'OS corretiva pode ser criada sem plano ou checklist e checklist não fabrica plano legado',
  { skip: !process.env.PCM_IMPORT_TEST_URL },
  async () => {
    const pool = new Pool({ connectionString: process.env.PCM_IMPORT_TEST_URL });
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const tenantSlug = process.env.PCM_IMPORT_TEST_TENANT_SLUG ?? 'manteiga-serra-dourada-demo';
      const identity = await client.query(
        'SELECT u.id,u.tenant_id FROM iam.users u JOIN platform.tenants t ON t.id=u.tenant_id WHERE t.slug=$1 AND u.deleted_at IS NULL LIMIT 1',
        [tenantSlug],
      );
      const account = identity.rows[0];
      assert.ok(account);
      const template = await client.query(
        `INSERT INTO maintenance.checklist_templates (tenant_id,code,name,asset_id,checklist_type,criticality,lifecycle_status,created_by)
      SELECT $1,$2,'Checklist temporário de integração',id,'INSPECTION','MEDIUM','ACTIVE',$3 FROM cmms.assets WHERE tenant_id=$1 AND lifecycle_status='ACTIVE' LIMIT 1 RETURNING id,asset_id`,
        [account.tenant_id, `TEST-${randomUUID()}`, account.id],
      );
      const version = await client.query(
        `INSERT INTO maintenance.checklist_template_versions (tenant_id,checklist_template_id,revision,status,signature_policy,required_signatures,segregation_required,manager_guidance,safety_requirements,content_hash_sha256,created_by,execution_defaults)
      VALUES ($1,$2,1,'DRAFT','QUALIDADE_OU_SEGURANCA',1,false,'Teste','[]',repeat('b',64),$3,'{"modo_parada":"MANDATORY_STOP","requer_bloqueio":true,"tempo_estimado_min":75}') RETURNING id`,
        [account.tenant_id, template.rows[0].id, account.id],
      );
      const versionId = version.rows[0].id;
      await client.query(
        `INSERT INTO maintenance.checklist_items (tenant_id,checklist_template_version_id,sequence,title,response_type_code,category,required,evidence_required,blocks_completion,status)
      VALUES ($1,$2,1,'Verificar condição','CONFIRMACAO','OPERACIONAL',true,false,true,'ACTIVE')`,
        [account.tenant_id, versionId],
      );
      await client.query(
        "UPDATE maintenance.checklist_template_versions SET status='APPROVED',submitted_at=clock_timestamp() WHERE id=$1",
        [versionId],
      );
      await client.query(
        "UPDATE maintenance.checklist_template_versions SET status='PUBLISHED',published_at=clock_timestamp() WHERE id=$1",
        [versionId],
      );
      await client.query(
        "UPDATE iam.user_scope_assignments SET status='INACTIVE' WHERE tenant_id=$1 AND user_id=$2 AND status='ACTIVE'",
        [account.tenant_id, account.id],
      );
      await client.query(
        `INSERT INTO iam.user_scope_assignments (tenant_id,user_id,scope_type,assigned_by)
         VALUES ($1,$2,'TENANT',$2)`,
        [account.tenant_id, account.id],
      );
      await client.query('SET LOCAL ROLE fab_control_api_local');
      await client.query(
        "SELECT set_config('app.tenant_id',$1,true),set_config('app.user_id',$2,true)",
        [account.tenant_id, account.id],
      );
      const repo = new OperationsRepository();
      await assert.rejects(
        () => repo.ensurePlanFromChecklist(client, account.tenant_id, account.id, versionId),
        (cause: unknown) => cause instanceof Error && 'code' in cause && cause.code === 'LEGACY_CHECKLIST_PLAN_DISABLED',
      );
      const db = {
        withTransaction: async (_context: unknown, run: (connection: typeof client) => unknown) =>
          run(client),
      } as Database;
      const service = new OperationsService(db, {} as ObjectStorage);
      const actor = {
        id: account.id,
        tenantId: account.tenant_id,
        roles: ['PCM'],
        capabilities: ['maintenance.work-orders.manage', 'maintenance.work-orders.release'],
      } as unknown as AuthenticatedUser;
      const audit = {
        traceId: randomUUID(),
        userAgent: null,
        ipAddress: '127.0.0.1',
        roleSnapshot: 'PCM',
      };
      const secondAsset = await client.query(
        `SELECT id FROM cmms.assets WHERE tenant_id=$1 AND id<>$2
         AND lifecycle_status='ACTIVE' AND deleted_at IS NULL ORDER BY id LIMIT 1`,
        [account.tenant_id, template.rows[0].asset_id],
      );
      assert.ok(secondAsset.rows[0], 'O fixture precisa ter um segundo ativo para testar escopo.');
      const outOfScopeOrder = await service.createWorkOrder(
        actor,
        {
          checklistVersionId: null,
          planVersionId: null,
          assetId: secondAsset.rows[0].id,
          assetTag: null,
          originType: 'PCM',
          originEntityId: null,
          workType: 'CORRECTIVE',
          executionMode: 'INTERNAL',
          improvementCategory: null,
          title: 'OS fora do escopo de teste',
          description: 'Registro temporário para validar o limite de leitura.',
          priority: 'LOW',
          responsibleId: null,
          scheduledFor: null,
          technicalAnalysis: { exige_liberacao_pos_intervencao: false },
        },
        audit,
      );
      const outOfScopeOrderId = outOfScopeOrder.id;
      const outOfScopeCode = await client.query(
        'SELECT code FROM maintenance.work_orders WHERE id=$1',
        [outOfScopeOrderId],
      );
      await client.query('RESET ROLE');
      await client.query(
        "UPDATE iam.user_scope_assignments SET status='INACTIVE' WHERE tenant_id=$1 AND user_id=$2 AND status='ACTIVE'",
        [account.tenant_id, account.id],
      );
      await client.query(
        `INSERT INTO iam.user_scope_assignments (tenant_id,user_id,asset_id,scope_type,assigned_by)
         VALUES ($1,$2,$3,'ASSET',$2)`,
        [account.tenant_id, account.id, template.rows[0].asset_id],
      );
      await client.query('SET LOCAL ROLE fab_control_api_local');
      await client.query(
        "SELECT set_config('app.tenant_id',$1,true),set_config('app.user_id',$2,true)",
        [account.tenant_id, account.id],
      );
      const created = await service.createWorkOrder(
        actor,
        {
          checklistVersionId: null,
          planVersionId: null,
          assetId: template.rows[0].asset_id,
          assetTag: null,
          originType: 'PCM',
          originEntityId: null,
          workType: 'CORRECTIVE',
          executionMode: 'INTERNAL',
          improvementCategory: null,
          title: 'Inspeção de integração',
          description: 'Executar o checklist publicado sem revisão adicional.',
          priority: 'MEDIUM',
          responsibleId: null,
          scheduledFor: null,
          technicalAnalysis: { exige_liberacao_pos_intervencao: false },
        },
        audit,
      );
      const orderId = created.id;
      assert.equal(created.plano_versao_id, null);
      const frozen = await client.query(
        'SELECT checklist_snapshot FROM maintenance.work_orders WHERE id=$1',
        [orderId],
      );
      assert.deepEqual(frozen.rows[0].checklist_snapshot, []);
      const approved = await service.submitForReview(
        actor,
        orderId,
        {
          signaturePolicy: 'QUALIDADE_OU_SEGURANCA',
          requiredSignatures: 1,
          firstResponseDueAt: null,
          resolutionDueAt: null,
        },
        audit,
      );
      assert.equal(approved.status, 'APPROVED');
      const released = await service.releaseWorkOrder(actor, orderId, audit);
      assert.equal(released.status, 'RELEASED');
      const noChecklistSnapshot = await client.query(
        'SELECT checklist_snapshot FROM maintenance.work_orders WHERE id=$1',
        [orderId],
      );
      assert.deepEqual(noChecklistSnapshot.rows[0].checklist_snapshot, []);

      const checklistOrder = await service.createWorkOrder(
        actor,
        {
          checklistVersionId: versionId,
          planVersionId: null,
          assetId: template.rows[0].asset_id,
          assetTag: null,
          originType: 'PCM',
          originEntityId: null,
          workType: 'CORRECTIVE',
          executionMode: 'INTERNAL',
          improvementCategory: null,
          title: 'OS com roteiro congelado',
          description: 'Validar a cópia do roteiro na liberação da OS.',
          priority: 'MEDIUM',
          responsibleId: null,
          scheduledFor: null,
          technicalAnalysis: { exige_liberacao_pos_intervencao: false },
        },
        audit,
      );
      const checklistOrderId = checklistOrder.id;
      assert.equal(checklistOrder.plano_versao_id, null);
      const beforeRelease = await client.query(
        'SELECT checklist_snapshot FROM maintenance.work_orders WHERE id=$1',
        [checklistOrderId],
      );
      assert.deepEqual(beforeRelease.rows[0].checklist_snapshot, []);
      await service.submitForReview(
        actor,
        checklistOrderId,
        {
          signaturePolicy: 'QUALIDADE_OU_SEGURANCA',
          requiredSignatures: 1,
          firstResponseDueAt: null,
          resolutionDueAt: null,
        },
        audit,
      );
      await service.releaseWorkOrder(actor, checklistOrderId, audit);
      const releasedSnapshot = await client.query(
        'SELECT checklist_snapshot FROM maintenance.work_orders WHERE id=$1',
        [checklistOrderId],
      );
      const frozenSnapshot = releasedSnapshot.rows[0].checklist_snapshot;
      assert.equal(frozenSnapshot.length, 1);
      assert.equal(frozenSnapshot[0].titulo, 'Verificar condição');

      const nextVersion = await client.query(
        `INSERT INTO maintenance.checklist_template_versions
          (tenant_id,checklist_template_id,revision,status,signature_policy,required_signatures,segregation_required,
           manager_guidance,safety_requirements,content_hash_sha256,created_by,execution_defaults)
         VALUES ($1,$2,2,'DRAFT','QUALIDADE_OU_SEGURANCA',1,false,'Revisão nova','[]',repeat('e',64),$3,
           '{"modo_parada":"MANDATORY_STOP","requer_bloqueio":true,"tempo_estimado_min":75}') RETURNING id`,
        [account.tenant_id, template.rows[0].id, account.id],
      );
      await client.query(
        `INSERT INTO maintenance.checklist_items
          (tenant_id,checklist_template_version_id,sequence,title,response_type_code,category,required,evidence_required,blocks_completion,status)
         VALUES ($1,$2,1,'Nova etapa','CONFIRMACAO','OPERACIONAL',true,false,true,'ACTIVE')`,
        [account.tenant_id, nextVersion.rows[0].id],
      );
      await client.query(
        "UPDATE maintenance.checklist_template_versions SET status='APPROVED',submitted_at=clock_timestamp() WHERE id=$1",
        [nextVersion.rows[0].id],
      );
      await client.query(
        "UPDATE maintenance.checklist_template_versions SET status='SUPERSEDED' WHERE id=$1",
        [versionId],
      );
      await client.query(
        "UPDATE maintenance.checklist_template_versions SET status='PUBLISHED',published_at=clock_timestamp() WHERE id=$1",
        [nextVersion.rows[0].id],
      );
      const afterRevision = await client.query(
        'SELECT checklist_snapshot FROM maintenance.work_orders WHERE id=$1',
        [checklistOrderId],
      );
      assert.deepEqual(afterRevision.rows[0].checklist_snapshot, frozenSnapshot);
      const visibleOrders = await repo.listWorkOrders(client, {
        search: '',
        status: null,
        assetId: null,
        limit: 500,
      });
      assert.equal(visibleOrders.some((workOrder) => workOrder.id === outOfScopeOrderId), false);
      assert.equal(await repo.findWorkOrder(client, outOfScopeOrderId), null);
      assert.equal(await repo.getWorkOrderDetail(client, outOfScopeOrderId), null);
      const hiddenSummary = await repo.trackingSummary(client, outOfScopeCode.rows[0].code, null);
      assert.equal(hiddenSummary.contadores.all, 0);

      await client.query(
        `INSERT INTO maintenance.checklist_model_reviews (tenant_id,checklist_template_version_id,decision,justification,reviewer_id,reviewer_role_snapshot,payload_hash_sha256)
      VALUES ($1,$2,'APPROVED','Parecer autenticado de teste',$3,'Qualidade',repeat('c',64))`,
        [account.tenant_id, versionId, account.id],
      );
      let archivedFiles = 0;
      const storage = {
        storeDocument: async (input: {
          stream: AsyncIterable<Buffer>;
          originalName: string;
          mediaType: string;
        }) => {
          let content = '';
          for await (const chunk of input.stream) content += chunk.toString();
          assert.ok(content.includes('Identificador do registro'));
          archivedFiles++;
          return {
            id: randomUUID(),
            provider: 'LOCAL_PRIVATE',
            bucket: 'governed-documents',
            objectKey: `${account.tenant_id}/${randomUUID()}.csv`,
            originalName: input.originalName,
            mediaType: input.mediaType,
            byteSize: Buffer.byteLength(content),
            checksumSha256: 'd'.repeat(64),
          };
        },
        remove: async () => undefined,
      } as unknown as ObjectStorage;
      await archiveSignedRecords(db, storage, actor, audit);
      const firstArchiveCount = archivedFiles;
      await archiveSignedRecords(db, storage, actor, audit);
      assert.ok(firstArchiveCount >= 1);
      assert.equal(archivedFiles, firstArchiveCount);
    } finally {
      await client.query('ROLLBACK');
      client.release();
      await pool.end();
    }
  },
);
