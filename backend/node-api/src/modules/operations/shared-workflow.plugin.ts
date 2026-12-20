import fastifyPlugin from 'fastify-plugin';
import type { FastifyRequest } from 'fastify';
import { executionAuxiliariesSql } from './execution-auxiliaries.sql.js';
import { Type } from '@fastify/type-provider-typebox';
import { AppError } from '../../core/errors/app-error.js';
import { MonitoringService } from '../monitoring/monitoring.service.js';
import { MonitoringRepository } from '../monitoring/monitoring.repository.js';
import { assertSharedAsset, observerArea } from './shared-workflow.js';
import { OperationsRepository } from './operations.repository.js';
import { CatalogRepository } from '../catalog/catalog.repository.js';
import { createOccurrenceBodySchema } from '../monitoring/monitoring.schemas.js';
import type { OccurrenceAssessment } from '../monitoring/occurrence-assessment.js';
import { suggestOccurrencePriority } from '../monitoring/occurrence-assessment.js';
import type { QueryResultRow } from 'pg';

const uuid = Type.String({ format: 'uuid' });
interface ListQuery {
  busca?: string;
  pagina?: number;
  ativo_id?: string;
  situacao?: string;
  validacao_pendente?: 'QUALITY' | 'SAFETY';
}
interface SharedAssetRow extends QueryResultRow {
  [column: string]: unknown;
  id: string;
  tag: string;
  nome: string;
  setor_id: string;
  setor: string;
  linha_id: string;
  linha: string;
  planta_id: string;
  planta: string;
}
interface SharedRequestListRow extends QueryResultRow {
  [column: string]: unknown;
  total: number;
}
interface SharedRequestRecord extends QueryResultRow {
  [column: string]: unknown;
  id: string;
  asset_id: string;
  title: string;
  description: string;
  request_kind: string;
  request_returned: boolean;
  work_order_id: string | null;
  severity: string;
}
interface SharedRequestDetailRow extends QueryResultRow {
  [column: string]: unknown;
  id: string;
}
interface SharedOrderListRow extends QueryResultRow {
  [column: string]: unknown;
  total: number;
  total_concluidas: number;
  total_assinaturas_pendentes: number;
  acompanhamentos: unknown;
}
interface SharedOrderAssetRow extends QueryResultRow {
  [column: string]: unknown;
  asset_id: string;
}
interface SharedOrderValidationRow extends QueryResultRow {
  [column: string]: unknown;
  exigida: boolean;
  requisitos_definidos: boolean;
}
interface SharedOccurrenceSourceRow extends QueryResultRow {
  [column: string]: unknown;
  titulo: string;
  descricao: string;
  data: Date;
  responsavel: string;
}
interface SharedReportRow extends QueryResultRow {
  [column: string]: unknown;
  payload: unknown;
}
interface SharedOrderLockRow extends QueryResultRow {
  [column: string]: unknown;
  asset_id: string;
  status: string;
  released_at: Date | null;
}
interface SharedObservationRow extends QueryResultRow {
  [column: string]: unknown;
  id: string;
  created_at: Date;
}
const listSchema = Type.Object(
  {
    busca: Type.Optional(Type.String({ maxLength: 160 })),
    pagina: Type.Optional(Type.Integer({ minimum: 1, maximum: 100000 })),
    ativo_id: Type.Optional(uuid),
    situacao: Type.Optional(
      Type.Union([Type.Literal('ALL'), Type.Literal('OPEN'), Type.Literal('CLOSED')]),
    ),
  },
  { additionalProperties: false },
);
const requestListSchema = Type.Object(
  {
    ...listSchema.properties,
    validacao_pendente: Type.Optional(Type.Union([Type.Literal('QUALITY'), Type.Literal('SAFETY')])),
  },
  { additionalProperties: false },
);
const orderListSchema = Type.Object(
  {
    ...listSchema.properties,
    situacao: Type.Optional(
      Type.Union([
        Type.Literal('ALL'),
        Type.Literal('OPEN'),
        Type.Literal('CLOSED'),
        Type.Literal('COMPLETED'),
        Type.Literal('SIGNATURES'),
      ]),
    ),
  },
  { additionalProperties: false },
);
const requestSchema = Type.Object(
  {
    ativo_id: uuid,
    titulo: Type.String({ minLength: 3, maxLength: 240 }),
    descricao: Type.String({ minLength: 10, maxLength: 8000 }),
    tipo: Type.Union(
      ['CORRECTIVE', 'PREVENTIVE', 'LUBRICATION', 'INSPECTION', 'IMPROVEMENT'].map((value) =>
        Type.Literal(value),
      ),
    ),
    qualidade: Type.Boolean(),
    seguranca: Type.Boolean(),
    chave_envio: uuid,
    triagem: createOccurrenceBodySchema.properties.triagem,
    foto: createOccurrenceBodySchema.properties.foto,
  },
  { additionalProperties: false },
);
const preOrderValidationSchema = Type.Object(
  {
    decisao: Type.Union([Type.Literal('APPROVE'), Type.Literal('REJECT')]),
    observacao: Type.String({ minLength: 3, maxLength: 4000 }),
  },
  { additionalProperties: false },
);
interface RequestBody {
  ativo_id: string;
  titulo: string;
  descricao: string;
  tipo: string;
  qualidade: boolean;
  seguranca: boolean;
  chave_envio: string;
  triagem?: OccurrenceAssessment;
  foto?: string;
}
const missing = () =>
  new AppError({
    code: 'NOT_FOUND',
    message: 'Registro não encontrado na sua unidade.',
    statusCode: 404,
  });

function sharedRequestVisibilitySql(occurrenceAlias: 'o', assetAlias: 'a', userParameter: '$1' | '$2') {
  return `(
    (${occurrenceAlias}.reported_by=${userParameter}
      AND maintenance.shared_asset_visible(${assetAlias}.id,${userParameter}))
    OR EXISTS (
      SELECT 1 FROM iam.user_roles user_role
      JOIN iam.roles role ON role.tenant_id=user_role.tenant_id AND role.id=user_role.role_id
      WHERE user_role.tenant_id=${occurrenceAlias}.tenant_id AND user_role.user_id=${userParameter}
        AND role.status='ACTIVE' AND role.deleted_at IS NULL
        AND user_role.valid_from<=clock_timestamp()
        AND (user_role.valid_until IS NULL OR user_role.valid_until>clock_timestamp())
        AND (role.code='PCM'
          OR (role.code='QUALIDADE' AND ${occurrenceAlias}.requested_quality)
          OR (role.code='SEGURANCA' AND ${occurrenceAlias}.requested_safety))
    )
  )`;
}

function authenticatedUser(request: FastifyRequest) {
  if (request.auth) return request.auth.user;
  throw new AppError({
    code: 'AUTH_CONTEXT_MISSING',
    message: 'A identidade da sessão não está disponível.',
    statusCode: 401,
  });
}

export const sharedWorkflowPlugin = fastifyPlugin(
  (app) => {
    const monitoring = new MonitoringService(app.database),
      repository = new OperationsRepository();
    const envelope = (data: unknown) => ({ ok: true, data });
    app.get<{ Querystring: { pagina?: number } }>(
      '/v1/shared/assets',
      {
        schema: {
          querystring: Type.Object(
            { pagina: Type.Optional(Type.Integer({ minimum: 1, maximum: 100000 })) },
            { additionalProperties: false },
          ),
        },
        preHandler: (r) => app.authorize(r, 'maintenance.shared.request'),
      },
      async (request) => {
        const user = authenticatedUser(request);
        return envelope(
          await app.database.withTransaction(
            { tenantId: user.tenantId, userId: user.id, readOnly: true },
            async (client) => {
              const items = await client.query<SharedAssetRow>(
                `SELECT a.id,a.tag,a.name AS nome,s.id AS setor_id,s.name AS setor,l.id AS linha_id,l.name AS linha,p.id AS planta_id,p.name AS planta FROM cmms.assets a
        JOIN cmms.lines l ON l.id=a.line_id AND l.tenant_id=a.tenant_id JOIN cmms.sectors s ON s.id=l.sector_id AND s.tenant_id=l.tenant_id
        JOIN cmms.plants p ON p.id=s.plant_id AND p.tenant_id=s.tenant_id
        WHERE a.deleted_at IS NULL AND a.lifecycle_status='ACTIVE' AND maintenance.shared_asset_visible(a.id,$1) ORDER BY a.tag,a.id LIMIT 1001 OFFSET $2`,
                [user.id, ((request.query.pagina ?? 1) - 1) * 1000],
              );
              return {
                itens: items.rows.slice(0, 1000),
                proxima_pagina: items.rows.length > 1000 ? (request.query.pagina ?? 1) + 1 : null,
              };
            },
          ),
        );
      },
    );
    app.get<{ Querystring: { codigo: string } }>(
      '/v1/shared/resolve-code',
      {
        schema: {
          querystring: Type.Object(
            { codigo: Type.String({ minLength: 1, maxLength: 500 }) },
            { additionalProperties: false },
          ),
        },
        preHandler: (r) => app.authorize(r, 'maintenance.shared.request'),
      },
      async (request) => {
        const user = authenticatedUser(request);
        return envelope(
          await app.database.withTransaction(
            { tenantId: user.tenantId, userId: user.id, readOnly: true },
            async (client) => {
              const resolved = await new CatalogRepository().resolveCode(
                client,
                request.query.codigo.trim(),
              );
              if (!resolved) throw missing();
              await assertSharedAsset(client, resolved.ativo_id, user.id);
              return {
                ativo_id: resolved.ativo_id,
                componente_id: resolved.componente_id,
                nome: resolved.nome,
              };
            },
          ),
        );
      },
    );
    app.post<{ Body: RequestBody }>(
      '/v1/shared/requests',
      {
        schema: { body: requestSchema },
        preHandler: (r) => app.authorize(r, 'maintenance.shared.request'),
      },
      async (request) => {
        const user = authenticatedUser(request),
          b = request.body;
        return envelope(
          await monitoring.createOccurrence(
            user,
            {
              assetId: b.ativo_id,
              componentId: null,
              occurrenceType: 'SOLICITACAO_OS',
              title: b.titulo,
              description: b.descricao,
              severity: 'LOW',
              equipmentStopped: false,
              stopType: null,
              stopReason: null,
              occurredAt: null,
              ...(b.triagem ? { assessment: b.triagem } : {}),
              ...(b.foto ? { photo: b.foto } : {}),
              sharedRequest: {
                kind: b.tipo,
                quality: b.qualidade,
                safety: b.seguranca,
                submissionKey: b.chave_envio,
              },
            },
            {
              traceId: request.id,
              userAgent: request.headers['user-agent'] ?? null,
              ipAddress: request.ip,
              roleSnapshot: user.roleCodes.join(','),
            },
          ),
        );
      },
    );
    app.get<{ Querystring: ListQuery }>(
      '/v1/shared/requests',
      {
        schema: {
          querystring: requestListSchema,
        },
        preHandler: (r) => app.authorize(r, 'maintenance.shared.read'),
      },
      async (request) => {
        const user = authenticatedUser(request);
        return envelope(
          await app.database.withTransaction(
            { tenantId: user.tenantId, userId: user.id, readOnly: true },
            async (client) => {
              const rows = await client.query<SharedRequestListRow>(
                `SELECT o.id,o.reported_by=$1::uuid AS minha,o.asset_id AS ativo_id,o.title AS titulo,o.description AS descricao,o.request_kind AS tipo,
        o.requested_quality AS qualidade,o.requested_safety AS seguranca,o.request_returned AS devolvida,
        o.severity AS prioridade,o.request_revision,
        COALESCE((SELECT jsonb_agg(jsonb_build_object('area',validation.area,'decisao',validation.decision,
          'usuario_id',validation.user_id,'nome',validator.name,'observacao',validation.note,'decidida_em',validation.decided_at)
          ORDER BY validation.area)
          FROM maintenance.shared_request_validations validation
          JOIN iam.users validator ON validator.id=validation.user_id AND validator.tenant_id=validation.tenant_id
          WHERE validation.tenant_id=o.tenant_id AND validation.occurrence_id=o.id
            AND validation.request_revision=o.request_revision),'[]'::jsonb) AS validacoes_pre_os,
        CASE WHEN o.request_kind IS NOT NULL AND o.status='OPEN' AND o.work_order_id IS NULL AND NOT o.request_returned
          THEN 'AGUARDANDO_PCM' ELSE o.status END AS status,
        o.treatment_decision_note AS parecer,o.treatment_scheduled_for AS agendada_para,o.created_at AS criada_em,
        o.work_order_id AS os_id,w.operational_code AS os_codigo,w.status AS os_status,
        a.tag AS ativo_tag,a.name AS ativo_nome,u.name AS solicitante,p.name AS pcm,
        count(*) OVER()::integer AS total,
        count(*) FILTER (WHERE o.requested_quality AND o.reported_by<>$1::uuid AND o.work_order_id IS NULL AND NOT o.request_returned
          AND o.status='OPEN' AND NOT EXISTS (
            SELECT 1 FROM maintenance.shared_request_validations validation
            WHERE validation.tenant_id=o.tenant_id AND validation.occurrence_id=o.id
              AND validation.request_revision=o.request_revision AND validation.area='QUALITY'
          )) OVER()::integer AS total_validacoes_qualidade_pendentes,
        count(*) FILTER (WHERE o.requested_safety AND o.reported_by<>$1::uuid AND o.work_order_id IS NULL AND NOT o.request_returned
          AND o.status='OPEN' AND NOT EXISTS (
            SELECT 1 FROM maintenance.shared_request_validations validation
            WHERE validation.tenant_id=o.tenant_id AND validation.occurrence_id=o.id
              AND validation.request_revision=o.request_revision AND validation.area='SAFETY'
          )) OVER()::integer AS total_validacoes_seguranca_pendentes,
        count(*) FILTER (WHERE upper(o.severity) IN ('HIGH','ALTA','CRITICAL','CRITICA','CRÍTICA')
          AND o.status NOT IN ('CLOSED','RESOLVED','CANCELLED')
          AND coalesce(w.status NOT IN ('COMPLETED','CANCELLED'),true)) OVER()::integer AS total_prioridade_alta
        FROM maintenance.operational_occurrences o JOIN cmms.assets a ON a.id=o.asset_id AND a.tenant_id=o.tenant_id
        JOIN iam.users u ON u.id=o.reported_by AND u.tenant_id=o.tenant_id
        LEFT JOIN iam.users p ON p.id=o.treatment_decided_by AND p.tenant_id=o.tenant_id
        LEFT JOIN maintenance.work_orders w ON w.id=o.work_order_id AND w.tenant_id=o.tenant_id
        WHERE o.request_kind IS NOT NULL AND ${sharedRequestVisibilitySql('o', 'a', '$1')}
        AND (
          o.reported_by=$1
          OR EXISTS (
            SELECT 1 FROM iam.user_roles ur JOIN iam.roles r
              ON r.tenant_id=ur.tenant_id AND r.id=ur.role_id
            WHERE ur.tenant_id=o.tenant_id AND ur.user_id=$1 AND r.code='PCM'
              AND r.status='ACTIVE' AND r.deleted_at IS NULL
              AND ur.valid_from<=clock_timestamp()
              AND (ur.valid_until IS NULL OR ur.valid_until>clock_timestamp())
          )
          OR (o.requested_quality AND EXISTS (
            SELECT 1 FROM iam.user_roles ur JOIN iam.roles r
              ON r.tenant_id=ur.tenant_id AND r.id=ur.role_id
            WHERE ur.tenant_id=o.tenant_id AND ur.user_id=$1 AND r.code='QUALIDADE'
              AND r.status='ACTIVE' AND r.deleted_at IS NULL
              AND ur.valid_from<=clock_timestamp()
              AND (ur.valid_until IS NULL OR ur.valid_until>clock_timestamp())
          ))
          OR (o.requested_safety AND EXISTS (
            SELECT 1 FROM iam.user_roles ur JOIN iam.roles r
              ON r.tenant_id=ur.tenant_id AND r.id=ur.role_id
            WHERE ur.tenant_id=o.tenant_id AND ur.user_id=$1 AND r.code='SEGURANCA'
              AND r.status='ACTIVE' AND r.deleted_at IS NULL
              AND ur.valid_from<=clock_timestamp()
              AND (ur.valid_until IS NULL OR ur.valid_until>clock_timestamp())
          ))
        )
        AND ($2='' OR o.title ILIKE '%'||$2||'%' OR a.tag ILIKE '%'||$2||'%')
        AND ($4::uuid IS NULL OR o.asset_id=$4) AND ($5='ALL' OR ($5='CLOSED')=(o.status IN ('CLOSED','RESOLVED','CANCELLED') OR coalesce(w.status IN ('COMPLETED','CANCELLED'),false)))
        AND ($6::text IS NULL OR (
          $6='QUALITY' AND o.requested_quality AND o.reported_by<>$1::uuid
          AND o.work_order_id IS NULL AND NOT o.request_returned
          AND o.status='OPEN'
          AND NOT EXISTS (SELECT 1 FROM maintenance.shared_request_validations validation
            WHERE validation.tenant_id=o.tenant_id AND validation.occurrence_id=o.id
              AND validation.request_revision=o.request_revision AND validation.area='QUALITY')
          OR $6='SAFETY' AND o.requested_safety AND o.reported_by<>$1::uuid
          AND o.work_order_id IS NULL AND NOT o.request_returned
          AND o.status='OPEN'
          AND NOT EXISTS (SELECT 1 FROM maintenance.shared_request_validations validation
            WHERE validation.tenant_id=o.tenant_id AND validation.occurrence_id=o.id
              AND validation.request_revision=o.request_revision AND validation.area='SAFETY')
        ))
        ORDER BY o.created_at DESC,o.id DESC LIMIT 30 OFFSET $3`,
                [
                  user.id,
                  request.query.busca ?? '',
                  ((request.query.pagina ?? 1) - 1) * 30,
                  request.query.ativo_id ?? null,
                  request.query.situacao ?? 'ALL',
                  request.query.validacao_pendente ?? null,
                ],
              );
              return {
                itens: rows.rows,
                total: rows.rows[0]?.total ?? 0,
                total_prioridade_alta: rows.rows[0]?.total_prioridade_alta ?? 0,
                total_validacoes_qualidade_pendentes: rows.rows[0]?.total_validacoes_qualidade_pendentes ?? 0,
                total_validacoes_seguranca_pendentes: rows.rows[0]?.total_validacoes_seguranca_pendentes ?? 0,
              };
            },
          ),
        );
      },
    );
    app.get<{ Params: { id: string } }>(
      '/v1/shared/requests/:id',
      {
        schema: { params: Type.Object({ id: uuid }) },
        preHandler: (r) => app.authorize(r, 'maintenance.shared.read'),
      },
      async (request) => {
        const user = authenticatedUser(request);
        return envelope(
          await app.database.withTransaction(
            { tenantId: user.tenantId, userId: user.id, readOnly: true },
            async (client) => {
              const result = await client.query<SharedRequestDetailRow>(
                `SELECT o.id,o.reported_by=$2::uuid AS minha,o.asset_id AS ativo_id,o.title AS titulo,o.description AS descricao,o.request_kind AS tipo,
        o.requested_quality AS qualidade,o.requested_safety AS seguranca,o.request_returned AS devolvida,o.status,o.severity AS prioridade,
        o.treatment_decision_note AS parecer,o.created_at AS criada_em,o.request_revision,
        a.tag AS ativo_tag,a.name AS ativo_nome,
        u.name AS solicitante,p.name AS pcm,s.name AS setor,l.name AS linha,plant.name AS planta,w.operational_code AS os_codigo,w.status AS os_status,
        COALESCE((SELECT jsonb_agg(jsonb_build_object('area',validation.area,'decisao',validation.decision,
          'usuario_id',validation.user_id,'nome',validator.name,'observacao',validation.note,'decidida_em',validation.decided_at)
          ORDER BY validation.area)
          FROM maintenance.shared_request_validations validation
          JOIN iam.users validator ON validator.id=validation.user_id AND validator.tenant_id=validation.tenant_id
          WHERE validation.tenant_id=o.tenant_id AND validation.occurrence_id=o.id
            AND validation.request_revision=o.request_revision),'[]'::jsonb) AS validacoes_pre_os,
        (SELECT h.payload FROM maintenance.history_events h WHERE h.payload->>'occurrenceId'=o.id::text AND h.event_type IN ('OCCURRENCE_REPORTED','SHARED_REQUEST_CORRECTED') ORDER BY h.occurred_at DESC,h.id DESC LIMIT 1) AS relato
        FROM maintenance.operational_occurrences o JOIN cmms.assets a ON a.id=o.asset_id AND a.tenant_id=o.tenant_id
        JOIN cmms.lines l ON l.id=a.line_id AND l.tenant_id=a.tenant_id JOIN cmms.sectors s ON s.id=l.sector_id AND s.tenant_id=l.tenant_id JOIN cmms.plants plant ON plant.id=s.plant_id AND plant.tenant_id=s.tenant_id
        JOIN iam.users u ON u.id=o.reported_by AND u.tenant_id=o.tenant_id LEFT JOIN iam.users p ON p.id=o.treatment_decided_by AND p.tenant_id=o.tenant_id LEFT JOIN maintenance.work_orders w ON w.id=o.work_order_id AND w.tenant_id=o.tenant_id
        WHERE o.id=$1 AND o.request_kind IS NOT NULL AND ${sharedRequestVisibilitySql('o', 'a', '$2')}
        AND (
          o.reported_by=$2
          OR EXISTS (
            SELECT 1 FROM iam.user_roles ur JOIN iam.roles r
              ON r.tenant_id=ur.tenant_id AND r.id=ur.role_id
            WHERE ur.tenant_id=o.tenant_id AND ur.user_id=$2 AND r.code='PCM'
              AND r.status='ACTIVE' AND r.deleted_at IS NULL
              AND ur.valid_from<=clock_timestamp()
              AND (ur.valid_until IS NULL OR ur.valid_until>clock_timestamp())
          )
          OR (o.requested_quality AND EXISTS (
            SELECT 1 FROM iam.user_roles ur JOIN iam.roles r
              ON r.tenant_id=ur.tenant_id AND r.id=ur.role_id
            WHERE ur.tenant_id=o.tenant_id AND ur.user_id=$2 AND r.code='QUALIDADE'
              AND r.status='ACTIVE' AND r.deleted_at IS NULL
              AND ur.valid_from<=clock_timestamp()
              AND (ur.valid_until IS NULL OR ur.valid_until>clock_timestamp())
          ))
          OR (o.requested_safety AND EXISTS (
            SELECT 1 FROM iam.user_roles ur JOIN iam.roles r
              ON r.tenant_id=ur.tenant_id AND r.id=ur.role_id
            WHERE ur.tenant_id=o.tenant_id AND ur.user_id=$2 AND r.code='SEGURANCA'
              AND r.status='ACTIVE' AND r.deleted_at IS NULL
              AND ur.valid_from<=clock_timestamp()
              AND (ur.valid_until IS NULL OR ur.valid_until>clock_timestamp())
          ))
        )`,
                [request.params.id, user.id],
              );
              if (!result.rows[0]) throw missing();
              return result.rows[0];
            },
          ),
        );
      },
    );
    app.post<{ Params: { id: string }; Body: { decisao: 'APPROVE' | 'REJECT'; observacao: string } }>(
      '/v1/shared/requests/:id/validation',
      {
        schema: { params: Type.Object({ id: uuid }), body: preOrderValidationSchema },
        preHandler: async (request) => {
          await app.authorize(request, 'maintenance.shared.read');
          const user = authenticatedUser(request);
          if (!user.roleCodes.some((code) => code === 'QUALIDADE' || code === 'SEGURANCA'))
            throw new AppError({ code: 'PRE_OS_VALIDATOR_ROLE_REQUIRED', message: 'Somente Qualidade ou Segurança podem validar esta solicitação.', statusCode: 403 });
        },
      },
      async (request) => {
        const user = authenticatedUser(request);
        const area = user.roleCodes.includes('QUALIDADE') ? 'QUALITY' : 'SAFETY';
        const requestedFlag = area === 'QUALITY' ? 'requested_quality' : 'requested_safety';
        const { decisao, observacao } = request.body;
        return envelope(await app.database.withTransaction(
          { tenantId: user.tenantId, userId: user.id },
          async (client) => {
            const current = await client.query<SharedRequestRecord & {
              reported_by: string;
              status: string;
              request_revision: number;
              requested_quality: boolean;
              requested_safety: boolean;
            }>(
              `SELECT id,tenant_id,asset_id,title,description,request_kind,request_returned,work_order_id,severity,
                reported_by,status,request_revision,requested_quality,requested_safety
               FROM maintenance.operational_occurrences
               WHERE tenant_id=$1 AND id=$2 AND request_kind IS NOT NULL
               FOR UPDATE`,
              [user.tenantId, request.params.id],
            );
            const occurrence = current.rows[0];
            if (!occurrence) throw missing();
            if (occurrence.reported_by === user.id)
              throw new AppError({ code: 'REQUESTER_CANNOT_VALIDATE', message: 'Quem abriu a solicitação não pode validar a própria ocorrência.', statusCode: 403 });
            if (!occurrence[requestedFlag])
              throw new AppError({ code: 'VALIDATION_AREA_NOT_REQUESTED', message: `A validação de ${area === 'QUALITY' ? 'Qualidade' : 'Segurança'} não foi solicitada nesta ocorrência.`, statusCode: 409 });
            if (occurrence.work_order_id || occurrence.request_returned || ['CANCELLED','CLOSED','RESOLVED'].includes(occurrence.status))
              throw new AppError({ code: 'REQUEST_PRE_OS_VALIDATION_CLOSED', message: 'A ocorrência não aceita validação pré-OS neste estado.', statusCode: 409 });
            const role = await client.query(
              `SELECT 1 FROM iam.user_roles ur JOIN iam.roles r
                 ON r.tenant_id=ur.tenant_id AND r.id=ur.role_id
               WHERE ur.tenant_id=$1 AND ur.user_id=$2 AND r.code=$3 AND r.status='ACTIVE' AND r.deleted_at IS NULL
                 AND ur.valid_from<=clock_timestamp() AND (ur.valid_until IS NULL OR ur.valid_until>clock_timestamp())
               LIMIT 1`,
              [user.tenantId, user.id, area === 'QUALITY' ? 'QUALIDADE' : 'SEGURANCA'],
            );
            if (!role.rowCount)
              throw new AppError({ code: 'VALIDATOR_ROLE_REQUIRED', message: `É necessário um perfil ativo de ${area === 'QUALITY' ? 'Qualidade' : 'Segurança'} para registrar esta validação.`, statusCode: 403 });
            const decision = decisao === 'APPROVE' ? 'APPROVED' : 'REJECTED';
            const inserted = await client.query<{ id: string; decided_at: Date }>(
              `INSERT INTO maintenance.shared_request_validations
                (tenant_id,occurrence_id,request_revision,area,decision,user_id,note)
               VALUES ($1,$2,$3,$4,$5,$6,$7)
               ON CONFLICT (tenant_id,occurrence_id,request_revision,area) DO NOTHING
               RETURNING id,decided_at`,
              [user.tenantId, occurrence.id, occurrence.request_revision, area, decision, user.id, observacao.trim()],
            );
            if (!inserted.rows[0]) {
              const existing = await client.query<{ decision: string; user_id: string; decided_at: Date }>(
                `SELECT decision,user_id,decided_at FROM maintenance.shared_request_validations
                 WHERE tenant_id=$1 AND occurrence_id=$2 AND request_revision=$3 AND area=$4`,
                [user.tenantId, occurrence.id, occurrence.request_revision, area],
              );
              const prior = existing.rows[0];
              if (prior?.decision !== decision || prior.user_id !== user.id)
                throw new AppError({ code: 'PRE_OS_VALIDATION_ALREADY_RECORDED', message: 'Esta área já registrou sua decisão para a revisão atual da solicitação.', statusCode: 409 });
              return { occurrence_id: occurrence.id, area, decisao: prior.decision, decidida_em: prior.decided_at, repetida: true };
            }
            const decidedAt = inserted.rows[0].decided_at;
            const auditMetadata = { traceId: request.id, userAgent: null, ipAddress: request.ip, roleSnapshot: user.roleCodes.join(',') };
            const repository = new MonitoringRepository();
            await repository.writeAudit(client, user.tenantId, user.id, auditMetadata,
              `SHARED_REQUEST_${decision}`, 'OPERATIONAL_OCCURRENCE', occurrence.id,
              { area, decision, requestRevision: occurrence.request_revision, decidedAt: decidedAt.toISOString(), note: observacao.trim() });
            await repository.writeHistory(client, user.tenantId, occurrence.asset_id, null, user.id,
              user.roleCodes.join(','), `SHARED_REQUEST_${decision}`,
              `${area === 'QUALITY' ? 'Qualidade' : 'Segurança'} ${decision === 'APPROVED' ? 'validou' : 'recusou'} a solicitação antes da OS.`,
              { occurrenceId: occurrence.id, area, decision, requestRevision: occurrence.request_revision, decidedAt: decidedAt.toISOString(), note: observacao.trim() });
            const notificationId = await repository.createNotification(client, user.tenantId, {
              type: 'OCCURRENCE_REPORTED',
              title: occurrence.title,
              message: `${area === 'QUALITY' ? 'Qualidade' : 'Segurança'} ${decision === 'APPROVED' ? 'validou' : 'recusou'} a solicitação.`,
              entityType: 'OPERATIONAL_OCCURRENCE',
              entityId: occurrence.id,
              priority: occurrence.severity,
              actionRoute: `/maintenance/occurrences/${occurrence.id}`,
              actionPayload: { entityId: occurrence.id },
              audience: { roleCodes: ['PCM'] },
              deduplicationKey: `request:${occurrence.id}:pre-os:${occurrence.request_revision}:${area}`,
            });
            await repository.attachNotificationToRoleTypes(
              client, user.tenantId, notificationId, [], user.id, ['PCM'], occurrence.asset_id,
            );
            if (decision === 'REJECTED') {
              await client.query(
                `UPDATE maintenance.operational_occurrences SET request_returned=true,status='CHANGES_REQUESTED',updated_at=clock_timestamp()
                 WHERE tenant_id=$1 AND id=$2`, [user.tenantId, occurrence.id]);
            }
            return { occurrence_id: occurrence.id, area, decisao: decision, decidida_em: decidedAt, repetida: false };
          },
        ));
      },
    );
    app.put<{ Params: { id: string }; Body: RequestBody }>(
      '/v1/shared/requests/:id',
      {
        schema: { params: Type.Object({ id: uuid }), body: requestSchema },
        preHandler: (r) => app.authorize(r, 'maintenance.shared.request'),
      },
      async (request) => {
        const user = authenticatedUser(request),
          b = request.body;
        return envelope(
          await app.database.withTransaction(
            { tenantId: user.tenantId, userId: user.id },
            async (client) => {
              const current = await client.query<SharedRequestRecord>(
                `SELECT * FROM maintenance.operational_occurrences WHERE id=$1 AND reported_by=$2
        AND request_kind IS NOT NULL FOR UPDATE`,
                [request.params.id, user.id],
              );
              const row = current.rows[0];
              if (!row) throw missing();
              await assertSharedAsset(client, row.asset_id, user.id);
              await assertSharedAsset(client, b.ativo_id, user.id);
              if (b.foto) {
                const image = Buffer.from(b.foto.split(',')[1] ?? '', 'base64');
                if (
                  image.length > 315000 ||
                  image[0] !== 255 ||
                  image[1] !== 216 ||
                  image[2] !== 255
                )
                  throw new AppError({
                    code: 'INVALID_PHOTO',
                    message: 'Foto JPEG inválida ou muito grande.',
                    statusCode: 422,
                  });
              }
              if (!row.request_returned || row.work_order_id)
                throw new AppError({
                  code: 'REQUEST_NOT_RETURNED',
                  message: 'Somente um pedido devolvido pelo PCM pode ser corrigido.',
                  statusCode: 409,
                });
              await new MonitoringRepository().writeAudit(
                client,
                user.tenantId,
                user.id,
                {
                  traceId: request.id,
                  userAgent: null,
                  ipAddress: request.ip,
                  roleSnapshot: user.roleCodes.join(','),
                },
                'SHARED_REQUEST_CORRECTED',
                'OPERATIONAL_OCCURRENCE',
                row.id,
                {
                  before: {
                    title: row.title,
                    description: row.description,
                    kind: row.request_kind,
                  },
                  after: b,
                },
              );
              await client.query(
                `UPDATE maintenance.operational_occurrences SET asset_id=$2,title=$3,description=$4,request_kind=$5,
        requested_quality=$6,requested_safety=$7,request_returned=false,request_revision=request_revision+1,
        status='OPEN',severity=$8,updated_at=clock_timestamp() WHERE id=$1`,
                [
                  row.id,
                  b.ativo_id,
                  b.titulo,
                  b.descricao,
                  b.tipo,
                  b.qualidade,
                  b.seguranca,
                  b.triagem ? suggestOccurrencePriority(b.triagem) : row.severity,
                ],
              );
              await new MonitoringRepository().writeHistory(
                client,
                user.tenantId,
                b.ativo_id,
                null,
                user.id,
                user.roleCodes.join(','),
                'SHARED_REQUEST_CORRECTED',
                'Solicitação corrigida pelo solicitante.',
                { occurrenceId: row.id, triagem: b.triagem ?? null, foto: b.foto ?? null },
              );
              const notifications = new MonitoringRepository();
              const notificationId = await notifications.createNotification(client, user.tenantId, {
                type: 'OCCURRENCE_REPORTED',
                title: b.titulo,
                message: 'Solicitação corrigida e reenviada para análise do PCM.',
                entityType: 'OPERATIONAL_OCCURRENCE',
                entityId: row.id,
                priority: 'LOW',
                actionRoute: `/maintenance/occurrences/${row.id}`,
                actionPayload: { entityId: row.id },
                audience: { roleCodes: ['PCM'] },
                deduplicationKey: `request:${row.id}:corrected:${b.chave_envio}`,
              });
              await notifications.attachNotificationToRoleTypes(
                client,
                user.tenantId,
                notificationId,
                [],
                user.id,
                ['PCM'],
                b.ativo_id,
              );
              return { id: row.id };
            },
          ),
        );
      },
    );
    app.get<{ Querystring: ListQuery }>(
      '/v1/shared/orders',
      {
        schema: {
          querystring: orderListSchema,
        },
        preHandler: (r) => app.authorize(r, 'maintenance.shared.read'),
      },
      async (request) => {
        const user = authenticatedUser(request);
        return envelope(
          await app.database.withTransaction(
            { tenantId: user.tenantId, userId: user.id, readOnly: true },
            async (client) => {
              const rows = await client.query<SharedOrderListRow>(
        `SELECT w.id,w.operational_code AS codigo,w.title AS titulo,w.status,w.priority AS prioridade,
        w.scheduled_for AS programada_para,w.created_at AS criada_em,w.released_at AS liberada_em,w.completed_at AS encerrada_em,w.work_type AS tipo_trabalho,a.tag AS ativo_tag,a.name AS ativo_nome,s.name AS setor,l.name AS linha,plant.name AS planta,
        requester.name AS solicitante,pcm.name AS pcm,responsible.name AS responsavel,executor.name AS executor,
        demand.id AS demanda_tecnica_id,demand.status AS validacao_status,
        (final_signer.pending IS TRUE) AS assinatura_final_pendente,
        x.status AS execucao_status,x.started_at AS iniciada_em,x.completed_at AS conclusao_tecnica_em,
        (SELECT jsonb_agg(jsonb_build_object('area',ob.area,'nome',u.name,'observacao',ob.note,'data',ob.created_at) ORDER BY ob.created_at)
          FROM maintenance.work_order_observations ob JOIN iam.users u ON u.id=ob.user_id AND u.tenant_id=ob.tenant_id WHERE ob.work_order_id=w.id) AS acompanhamentos,
        count(*) OVER()::integer AS total,
        count(*) FILTER (WHERE w.status='COMPLETED') OVER()::integer AS total_concluidas,
        count(*) FILTER (WHERE final_signer.pending IS TRUE) OVER()::integer AS total_assinaturas_pendentes,
        count(*) FILTER (WHERE upper(w.priority) IN ('HIGH','ALTA','CRITICAL','CRITICA','CRÍTICA')
          AND w.status NOT IN ('COMPLETED','CANCELLED')) OVER()::integer AS total_prioridade_alta
        FROM maintenance.work_orders w JOIN cmms.assets a ON a.id=w.asset_id AND a.tenant_id=w.tenant_id
        JOIN cmms.lines l ON l.id=a.line_id AND l.tenant_id=a.tenant_id JOIN cmms.sectors s ON s.id=l.sector_id AND s.tenant_id=l.tenant_id
        JOIN cmms.plants plant ON plant.id=s.plant_id AND plant.tenant_id=s.tenant_id
        LEFT JOIN LATERAL (
          SELECT occurrence.reported_by FROM maintenance.operational_occurrences occurrence
          WHERE occurrence.work_order_id=w.id AND occurrence.tenant_id=w.tenant_id
          ORDER BY occurrence.created_at,occurrence.id LIMIT 1
        ) o ON true
        LEFT JOIN iam.users requester ON requester.id=coalesce(o.reported_by,w.requester_id) AND requester.tenant_id=w.tenant_id
        LEFT JOIN iam.users responsible ON responsible.id=w.responsible_id AND responsible.tenant_id=w.tenant_id
        LEFT JOIN iam.users pcm ON pcm.id=w.requester_id AND pcm.tenant_id=w.tenant_id
        LEFT JOIN LATERAL(SELECT * FROM maintenance.executions e WHERE e.work_order_id=w.id ORDER BY e.created_at DESC LIMIT 1) x ON true
        LEFT JOIN iam.users executor ON executor.id=x.operator_id AND executor.tenant_id=w.tenant_id
        LEFT JOIN workflow.technical_demands demand ON demand.tenant_id=w.tenant_id
          AND demand.id=COALESCE(w.technical_demand_id,(
            SELECT linked.id FROM workflow.technical_demands linked
            WHERE linked.tenant_id=w.tenant_id AND linked.entity_type='WORK_ORDER'
              AND linked.entity_id=w.id AND linked.demand_type='POST_INTERVENTION_RELEASE'
            ORDER BY linked.created_at DESC,linked.id DESC LIMIT 1
          ))
        LEFT JOIN LATERAL (
          SELECT true AS pending
          FROM iam.user_technical_assignments assignment
          LEFT JOIN iam.technical_roles assigned_role ON assigned_role.tenant_id=assignment.tenant_id
            AND assigned_role.id=assignment.technical_role_id AND assigned_role.status='ACTIVE'
            AND assigned_role.deleted_at IS NULL
            AND (assignment.technical_area_id IS NULL OR assigned_role.technical_area_id=assignment.technical_area_id)
          JOIN iam.technical_areas assigned_area ON assigned_area.tenant_id=assignment.tenant_id
            AND assigned_area.id=COALESCE(assignment.technical_area_id,assigned_role.technical_area_id)
            AND assigned_area.status='ACTIVE' AND assigned_area.deleted_at IS NULL
          WHERE demand.status='AWAITING_SIGNATURE' AND assignment.tenant_id=w.tenant_id
            AND assignment.user_id=$1 AND assignment.status='ACTIVE'
            AND (assignment.technical_role_id IS NULL OR assigned_role.id IS NOT NULL)
            AND assignment.valid_from<=clock_timestamp()
            AND (assignment.valid_until IS NULL OR assignment.valid_until>clock_timestamp())
            AND COALESCE(assignment.can_sign_override,assigned_role.can_sign,assigned_area.default_signature_required,false)
            AND EXISTS (
              SELECT 1 FROM workflow.demand_validator_requirements requirement
              WHERE requirement.tenant_id=demand.tenant_id AND requirement.technical_demand_id=demand.id
                AND requirement.status IN ('PENDING','PARTIALLY_FULFILLED')
                AND (requirement.user_id IS NULL OR requirement.user_id=$1)
                AND (requirement.technical_role_id IS NULL OR requirement.technical_role_id=assignment.technical_role_id)
                AND (
                  requirement.user_id=$1
                  OR
                  requirement.technical_area_id=COALESCE(assignment.technical_area_id,assigned_role.technical_area_id)
                  OR (requirement.technical_area_id IS NULL AND requirement.requirement_code='QUALITY_OR_SAFETY'
                    AND (upper(assigned_area.code) IN ('QUALITY','QUALIDADE','SAFETY','SEGURANCA')
                      OR lower(assigned_area.name) LIKE '%qualidade%'
                      OR translate(lower(assigned_area.name),'çã','ca') LIKE '%seguranca%'))
                )
            )
          LIMIT 1
        ) final_signer ON true
        WHERE (maintenance.shared_asset_visible(a.id,$1) OR final_signer.pending IS TRUE OR EXISTS (
          SELECT 1 FROM workflow.technical_signatures signed
          WHERE signed.tenant_id=w.tenant_id AND signed.technical_demand_id=demand.id AND signed.user_id=$1
            AND NOT EXISTS (SELECT 1 FROM workflow.technical_signature_revocations revoked
                            WHERE revoked.technical_signature_id=signed.id)
        ))
        AND ($2='' OR w.title ILIKE '%'||$2||'%' OR a.tag ILIKE '%'||$2||'%' OR w.operational_code ILIKE '%'||$2||'%')
        AND ($4::uuid IS NULL OR w.asset_id=$4)
        AND CASE $5 WHEN 'COMPLETED' THEN w.status='COMPLETED'
                   WHEN 'CLOSED' THEN w.status IN ('COMPLETED','CANCELLED')
                   WHEN 'OPEN' THEN w.status NOT IN ('COMPLETED','CANCELLED')
                   WHEN 'SIGNATURES' THEN final_signer.pending IS TRUE
                   ELSE true END
        ORDER BY final_signer.pending DESC,w.created_at DESC,w.id DESC LIMIT 30 OFFSET $3`,
                [
                  user.id,
                  request.query.busca ?? '',
                  ((request.query.pagina ?? 1) - 1) * 30,
                  request.query.ativo_id ?? null,
                  request.query.situacao ?? 'ALL',
                ],
              );
              return {
                itens: rows.rows,
                total: rows.rows[0]?.total ?? 0,
                total_concluidas: rows.rows[0]?.total_concluidas ?? 0,
                total_assinaturas_pendentes: rows.rows[0]?.total_assinaturas_pendentes ?? 0,
                total_prioridade_alta: rows.rows[0]?.total_prioridade_alta ?? 0,
              };
            },
          ),
        );
      },
    );
    app.get<{ Params: { id: string } }>(
      '/v1/shared/orders/:id',
      {
        schema: { params: Type.Object({ id: uuid }) },
        preHandler: (r) => app.authorize(r, 'maintenance.shared.read'),
      },
      async (request) => {
        const user = authenticatedUser(request);
        return envelope(
          await app.database.withTransaction(
            { tenantId: user.tenantId, userId: user.id, readOnly: true },
            async (client) => {
              const row = await client.query<SharedOrderAssetRow & { in_scope: boolean; pending_signature: boolean; signed_signature: boolean }>(
                `SELECT work_order.asset_id,
                   COALESCE(work_order.technical_demand_id,(
                     SELECT linked.id FROM workflow.technical_demands linked
                     WHERE linked.tenant_id=work_order.tenant_id AND linked.entity_type='WORK_ORDER'
                       AND linked.entity_id=work_order.id AND linked.demand_type='POST_INTERVENTION_RELEASE'
                     ORDER BY linked.created_at DESC,linked.id DESC LIMIT 1
                   )) AS demanda_tecnica_id,
                   demand.status AS validacao_status,
                   demand.signature_policy AS politica_assinatura,
                   demand.required_signature_count AS assinaturas_exigidas,
                   demand.completed_signature_count AS assinaturas_realizadas,
                   maintenance.shared_asset_visible(work_order.asset_id,$2) AS in_scope,
                   EXISTS (
                     SELECT 1 FROM workflow.technical_signatures signed
                     WHERE signed.tenant_id=work_order.tenant_id AND signed.technical_demand_id=demand.id AND signed.user_id=$2
                       AND NOT EXISTS (SELECT 1 FROM workflow.technical_signature_revocations revoked
                                       WHERE revoked.technical_signature_id=signed.id)
                   ) AS signed_signature,
                   (demand.status='AWAITING_SIGNATURE' AND EXISTS (
                     SELECT 1 FROM iam.user_technical_assignments assignment
                     LEFT JOIN iam.technical_roles assigned_role ON assigned_role.tenant_id=assignment.tenant_id
                       AND assigned_role.id=assignment.technical_role_id AND assigned_role.status='ACTIVE'
                       AND assigned_role.deleted_at IS NULL
                       AND (assignment.technical_area_id IS NULL OR assigned_role.technical_area_id=assignment.technical_area_id)
                     JOIN iam.technical_areas assigned_area ON assigned_area.tenant_id=assignment.tenant_id
                       AND assigned_area.id=COALESCE(assignment.technical_area_id,assigned_role.technical_area_id)
                       AND assigned_area.status='ACTIVE' AND assigned_area.deleted_at IS NULL
                     WHERE assignment.tenant_id=work_order.tenant_id AND assignment.user_id=$2
                       AND assignment.status='ACTIVE' AND assignment.valid_from<=clock_timestamp()
                       AND (assignment.technical_role_id IS NULL OR assigned_role.id IS NOT NULL)
                       AND (assignment.valid_until IS NULL OR assignment.valid_until>clock_timestamp())
                       AND COALESCE(assignment.can_sign_override,assigned_role.can_sign,assigned_area.default_signature_required,false)
                       AND EXISTS (
                         SELECT 1 FROM workflow.demand_validator_requirements requirement
                         WHERE requirement.tenant_id=demand.tenant_id AND requirement.technical_demand_id=demand.id
                           AND requirement.status IN ('PENDING','PARTIALLY_FULFILLED')
                           AND (requirement.user_id IS NULL OR requirement.user_id=$2)
                           AND (requirement.technical_role_id IS NULL OR requirement.technical_role_id=assignment.technical_role_id)
                           AND (requirement.user_id=$2
                             OR requirement.technical_area_id=COALESCE(assignment.technical_area_id,assigned_role.technical_area_id)
                             OR (requirement.technical_area_id IS NULL AND requirement.requirement_code='QUALITY_OR_SAFETY'
                               AND (upper(assigned_area.code) IN ('QUALITY','QUALIDADE','SAFETY','SEGURANCA')
                                 OR lower(assigned_area.name) LIKE '%qualidade%'
                                 OR translate(lower(assigned_area.name),'çã','ca') LIKE '%seguranca%')))
                       )
                   )) AS pending_signature
                 FROM maintenance.work_orders work_order
                 LEFT JOIN workflow.technical_demands demand ON demand.tenant_id=work_order.tenant_id
                   AND demand.id=COALESCE(work_order.technical_demand_id,(
                     SELECT linked.id FROM workflow.technical_demands linked
                     WHERE linked.tenant_id=work_order.tenant_id AND linked.entity_type='WORK_ORDER'
                       AND linked.entity_id=work_order.id AND linked.demand_type='POST_INTERVENTION_RELEASE'
                     ORDER BY linked.created_at DESC,linked.id DESC LIMIT 1
                   ))
                 WHERE work_order.id=$1`,
                [request.params.id,user.id],
              );
              if (!row.rows[0] || (!row.rows[0].in_scope && !row.rows[0].pending_signature && !row.rows[0].signed_signature)) throw missing();
              const isQuality = user.roleCodes.includes('QUALIDADE');
              const detail = row.rows[0].in_scope
                ? await repository.getWorkOrderDetail(client, request.params.id)
                : row.rows[0].demanda_tecnica_id
                  ? await repository.getWorkOrderDetailForDemand(
                      client,
                      user.tenantId,
                      String(row.rows[0].demanda_tecnica_id),
                    )
                  : null;
              const signatures = await client.query<QueryResultRow>(
                `SELECT u.name AS nome,s.role_snapshot AS perfil,s.meaning AS significado,s.signed_at AS data,area.code AS area
        FROM workflow.technical_signatures s JOIN iam.users u ON u.id=s.user_id AND u.tenant_id=s.tenant_id
        LEFT JOIN iam.technical_areas area ON area.id=s.technical_area_id AND area.tenant_id=s.tenant_id
                WHERE s.technical_demand_id=$1
        AND NOT EXISTS(SELECT 1 FROM workflow.technical_signature_revocations r WHERE r.technical_signature_id=s.id) ORDER BY s.signed_at`,
                [row.rows[0].demanda_tecnica_id],
              );
              const history = await client.query<QueryResultRow>(
                `SELECT e.started_at AS inicio,e.completed_at AS conclusao,e.status,e.result AS resultado,u.name AS executor,
                CASE WHEN $2 THEN e.observation END AS observacao,
                ${executionAuxiliariesSql('e')} AS tecnicos_auxiliares
        FROM maintenance.executions e JOIN iam.users u ON u.id=e.operator_id AND u.tenant_id=e.tenant_id
        WHERE e.work_order_id=$1 ORDER BY e.created_at`,
                [request.params.id, isQuality],
              );
              const validation = detail?.validacao as Record<string, unknown> | null;
              const quality = isQuality
                ? await client.query<SharedOrderValidationRow>(
                    `SELECT (w.technical_analysis->'validacao_qualidade' = 'true'::jsonb) OR EXISTS (
                     SELECT 1 FROM workflow.demand_validator_requirements req
                     JOIN iam.technical_areas area ON area.id=req.technical_area_id AND area.tenant_id=req.tenant_id
                     WHERE req.technical_demand_id=$1
                       AND (upper(area.code) IN ('QUALITY','QUALIDADE') OR lower(area.name) LIKE '%qualidade%')
                       AND req.required_count>0
                   ) AS exigida,
                   EXISTS (
                     SELECT 1 FROM workflow.demand_validator_requirements req
                     WHERE req.technical_demand_id=$1
                   ) AS requisitos_definidos
                 FROM maintenance.work_orders w WHERE w.id=$2`,
                    [row.rows[0].demanda_tecnica_id,request.params.id],
                  )
                : null;
              const source = isQuality
                ? await client.query<SharedOccurrenceSourceRow>(
                    `SELECT COALESCE(original.after_data->>'titulo',o.title) AS titulo,
                        COALESCE(original.after_data->>'descricao',o.description) AS descricao,
                        o.created_at AS data,u.name AS responsavel
                 FROM maintenance.operational_occurrences o
                 JOIN iam.users u ON u.id=o.reported_by AND u.tenant_id=o.tenant_id
                 LEFT JOIN LATERAL (
                   SELECT event.after_data FROM audit.events event
                   WHERE event.tenant_id=o.tenant_id AND event.entity_id=o.id::text
                     AND event.entity_type='OPERATIONAL_OCCURRENCE' AND event.action='OPERATIONAL_OCCURRENCE_CREATED'
                   ORDER BY event.occurred_at,event.id LIMIT 1
                 ) original ON true
                 WHERE o.work_order_id=$1 AND maintenance.shared_asset_visible(o.asset_id,$2)
                 ORDER BY o.created_at,o.id LIMIT 1`,
                    [request.params.id, user.id],
                  )
                : null;
              const report = await client.query<SharedReportRow>(
                `SELECT h.payload FROM maintenance.operational_occurrences o JOIN maintenance.history_events h
              ON h.tenant_id=o.tenant_id AND h.payload->>'occurrenceId'=o.id::text
              WHERE o.work_order_id=$1 AND h.event_type IN ('OCCURRENCE_REPORTED','SHARED_REQUEST_CORRECTED') ORDER BY h.occurred_at DESC,h.id DESC LIMIT 1`,
                [request.params.id],
              );
              return {
                id: request.params.id,
                demanda_tecnica_id:
                  validation?.id ?? row.rows[0].demanda_tecnica_id ?? null,
                validacao: validation ?? (row.rows[0].demanda_tecnica_id ? {
                  id: row.rows[0].demanda_tecnica_id,
                  status: row.rows[0].validacao_status,
                  politica_assinatura: row.rows[0].politica_assinatura,
                  assinaturas_exigidas: row.rows[0].assinaturas_exigidas,
                  assinaturas_realizadas: row.rows[0].assinaturas_realizadas,
                  requisitos: [],
                  assinaturas: signatures.rows,
                } : null),
                assinatura_final_pendente: row.rows[0].pending_signature,
                titulo: detail?.titulo,
                descricao: detail?.descricao,
                status: detail?.status,
                tipo_trabalho: detail?.tipo_trabalho,
                tipo_origem: detail?.tipo_origem,
                ativo_id: detail?.ativo_id,
                ativo_tag: detail?.ativo_tag,
                ativo_nome: detail?.ativo_nome,
                planta_nome: detail?.planta_nome,
                setor_nome: detail?.setor_nome,
                linha_nome: detail?.linha_nome,
                plano_id: detail?.plano_id,
                plano_nome: detail?.plano_nome,
                plano_codigo: detail?.plano_codigo,
                checklist_versao_id: detail?.checklist_versao_id,
                checklist_nome: detail?.checklist_nome,
                checklist_revisao: detail?.checklist_revisao,
                checklist_itens: detail?.checklist_itens ?? [],
                politica_assinatura:
                  validation?.politica_assinatura ?? row.rows[0].politica_assinatura,
                assinaturas_exigidas:
                  validation?.assinaturas_exigidas ?? row.rows[0].assinaturas_exigidas,
                assinaturas_realizadas:
                  validation?.assinaturas_realizadas ?? row.rows[0].assinaturas_realizadas,
                assinaturas: signatures.rows,
                auditoria: detail?.auditoria ?? [],
                execucoes: history.rows,
                relato: report.rows[0]?.payload ?? null,
                ...(isQuality
                  ? {
                      ocorrencia_original: source?.rows[0] ?? null,
                      validacao_qualidade_exigida:
                        quality?.rows[0]?.exigida === true ||
                        (quality?.rows[0]?.requisitos_definidos === false &&
                          validation?.politica_assinatura !== 'SEGURANCA' &&
                          Number(validation?.assinaturas_exigidas ?? 0) > 0),
                    }
                  : {}),
              };
            },
          ),
        );
      },
    );
    app.post<{ Params: { id: string }; Body: { area: string; observacao: string } }>(
      '/v1/shared/orders/:id/observations',
      {
        schema: {
          params: Type.Object({ id: uuid }),
          body: Type.Object(
            {
              area: Type.Union([Type.Literal('QUALITY'), Type.Literal('SAFETY')]),
              observacao: Type.String({ minLength: 3, maxLength: 4000 }),
            },
            { additionalProperties: false },
          ),
        },
        preHandler: (r) => app.authorize(r, 'maintenance.shared.read'),
      },
      async (request) => {
        const user = authenticatedUser(request);
        observerArea(user, request.body.area);
        if (request.body.observacao.trim().length < 3)
          throw new AppError({
            code: 'OBSERVATION_REQUIRED',
            message: 'Descreva o acompanhamento com pelo menos três caracteres.',
            statusCode: 422,
          });
        return envelope(
          await app.database.withTransaction(
            { tenantId: user.tenantId, userId: user.id },
            async (client) => {
              const row = await client.query<SharedOrderLockRow>(
                'SELECT asset_id,status,released_at FROM maintenance.work_orders WHERE id=$1 FOR UPDATE',
                [request.params.id],
              );
              if (!row.rows[0]) throw missing();
              await assertSharedAsset(client, row.rows[0].asset_id, user.id);
              if (!row.rows[0].released_at || row.rows[0].status === 'CANCELLED')
                throw new AppError({
                  code: 'ORDER_NOT_RELEASED',
                  message: 'O acompanhamento só pode ser registrado após liberação.',
                  statusCode: 409,
                });
              const observation = await client.query<SharedObservationRow>(
                `INSERT INTO maintenance.work_order_observations(tenant_id,work_order_id,user_id,area,note)
        VALUES($1,$2,$3,$4,$5) RETURNING id,created_at`,
                [
                  user.tenantId,
                  request.params.id,
                  user.id,
                  request.body.area,
                  request.body.observacao.trim(),
                ],
              );
              await new MonitoringRepository().writeAudit(
                client,
                user.tenantId,
                user.id,
                {
                  traceId: request.id,
                  userAgent: null,
                  ipAddress: request.ip,
                  roleSnapshot: user.roleCodes.join(','),
                },
                'WORK_ORDER_OBSERVATION_RECORDED',
                'WORK_ORDER',
                request.params.id,
                {
                  area: request.body.area,
                  observationId: observation.rows[0]?.id,
                  note: request.body.observacao.trim(),
                },
              );
              return observation.rows[0];
            },
          ),
        );
      },
    );
  },
  { name: 'vorqix-shared-workflow', dependencies: ['fab-control-authentication'] },
);
