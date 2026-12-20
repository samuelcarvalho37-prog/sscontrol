import { listHourlyRates, recordHourlyRate, type HourlyRateInput } from './labor-costs.js';
import { assertSharedAsset, missingCurrentRequestValidations, notifySharedObservers } from './shared-workflow.js';
import { createHash, randomUUID } from 'node:crypto';
import { requiresPostInterventionRelease } from './post-intervention-policy.js';

import type { PoolClient, QueryResultRow } from 'pg';

import { AppError } from '../../core/errors/app-error.js';
import type { Database } from '../../infrastructure/database/database.js';
import {
  ObjectStorageError,
  type ObjectStorage,
  type StoredObject,
  type StoredObjectReference,
} from '../../infrastructure/storage/object-storage.js';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { OperationsRepository, type OperationsRow } from './operations.repository.js';
import type {
  ActionReviewInput,
  CompletionInput,
  EvidenceInput,
  EvidenceUploadInput,
  ExternalServiceInput,
  ExecutionBatchItemInput,
  ExecutionStopMode,
  ExecutionResponseInput,
  MaintenanceActionListQuery,
  ImprovementRequestInput,
  MaterialCostInput,
  MaterialConsumptionInput,
  RequestAuditMetadata,
  ReviewSubmissionInput,
  SignatureInput,
  SignaturePolicy,
  TechnicalDemandListQuery,
  WorkOrderCorrectionInput,
  WorkOrderInput,
  WorkOrderListQuery,
  PartShortageInput,
  ShiftHandoffInput,
} from './operations.types.js';

function error(code: string, message: string, statusCode: number, details?: unknown): AppError {
  return new AppError({ code, message, statusCode, ...(details === undefined ? {} : { details }) });
}

function text(row: OperationsRow, key: string): string {
  const value = row[key];
  if (typeof value !== 'string' || value.length === 0) throw new Error(`Campo ${key} ausente.`);
  return value;
}

function nullableText(value: string | null): string | null {
  if (value === null) return null;
  const normalized = value.trim();
  return normalized.length > 0 ? normalized : null;
}

function nullableRowText(row: OperationsRow, key: string): string | null {
  const value = row[key];
  return typeof value === 'string' && value.length > 0 ? value : null;
}

function stable(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stable).join(',')}]`;
  if (value !== null && typeof value === 'object') {
    return `{${Object.entries(value)
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([key, child]) => `${JSON.stringify(key)}:${stable(child)}`)
      .join(',')}}`;
  }
  return JSON.stringify(value);
}

function hash(value: unknown): string {
  return createHash('sha256').update(stable(value), 'utf8').digest('hex');
}

function integer(row: OperationsRow, key: string): number {
  const value = row[key];
  if (typeof value === 'number') return value;
  if (typeof value === 'string') return Number.parseInt(value, 10);
  return 0;
}

function numberOrNull(value: unknown): number | null {
  if (typeof value === 'number') return value;
  if (typeof value === 'string' && value.trim() !== '') return Number(value);
  return null;
}

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export interface ExternalBudgetRow extends QueryResultRow {
  readonly valor: number | string;
  readonly mes: Date | string;
}

interface ExistingExternalBudgetRow extends QueryResultRow {
  readonly amount: number | string;
}

function codeForWorkOrder(): string {
  const now = new Date();
  const timestamp = now
    .toISOString()
    .replaceAll(/[-:TZ.]/g, '')
    .slice(0, 14);
  return `OS-${timestamp}-${randomUUID().slice(0, 8).toUpperCase()}`;
}

function eligibleArea(policy: SignaturePolicy, areaCode: string): boolean {
  if (policy === 'QUALIDADE') return areaCode === 'QUALITY';
  if (policy === 'SEGURANCA') return areaCode === 'SAFETY';
  return areaCode === 'QUALITY' || areaCode === 'SAFETY';
}

function occurrencePriority(value: unknown): WorkOrderInput['priority'] {
  if (typeof value !== 'string' || !value.trim()) {
    throw error('OCCURRENCE_PRIORITY_MISSING', 'A ocorrência não possui prioridade definida para conversão em OS.', 409);
  }
  const normalized = value.trim().normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase();
  if (['CRITICAL', 'CRITICA', 'CRITICO'].includes(normalized)) return 'CRITICAL';
  if (['HIGH', 'ALTA', 'ALTO'].includes(normalized)) return 'HIGH';
  if (['MEDIUM', 'MEDIA', 'MEDIO', 'NORMAL'].includes(normalized)) return 'MEDIUM';
  if (['LOW', 'BAIXA', 'BAIXO'].includes(normalized)) return 'LOW';
  throw error(
    'OCCURRENCE_PRIORITY_INVALID',
    'A prioridade da ocorrência não pode ser convertida em OS. Revise a triagem antes de continuar.',
    409,
    { prioridade: value },
  );
}

function signaturePolicy(row: OperationsRow, key: string): SignaturePolicy {
  const value = text(row, key);
  if (
    value === 'QUALIDADE_OU_SEGURANCA' ||
    value === 'QUALIDADE' ||
    value === 'SEGURANCA' ||
    value === 'QUALIDADE_E_SEGURANCA'
  ) {
    return value;
  }
  throw new Error(`Política de assinatura inválida no campo ${key}.`);
}

function normalizedWorkOrder(input: WorkOrderInput): WorkOrderInput {
  const assetTag = input.assetTag?.trim().toUpperCase();
  return {
    ...input,
    originType: input.originType.trim().toUpperCase(),
    workType: input.workType.trim().toUpperCase() as WorkOrderInput['workType'],
    title: input.title.trim(),
    description: input.description.trim(),
    assetTag: assetTag === undefined || assetTag === '' ? null : assetTag,
    scheduledFor: input.scheduledFor,
  };
}

function normalizedCorrection(input: WorkOrderCorrectionInput): WorkOrderCorrectionInput {
  return {
    ...input,
    title: input.title.trim(),
    description: input.description.trim(),
  };
}

function workOrderHash(
  id: string,
  code: string,
  input: WorkOrderInput,
  context: Readonly<Record<string, unknown>>,
): string {
  return hash({
    id,
    code,
    input,
    context: {
      assetId: context.asset_id,
      componentId: context.component_id,
      planVersionId: context.id,
      checklistVersionId: context.checklist_template_version_id,
    },
  });
}

export class OperationsService {
  private readonly repository = new OperationsRepository();

  constructor(
    private readonly database: Database,
    private readonly objectStorage: ObjectStorage,
  ) {}

  async saveExternalBudget(
    user: AuthenticatedUser,
    month: string,
    amount: number,
    audit: RequestAuditMetadata,
  ) {
    return this.database.withTransaction(
      { tenantId: user.tenantId, userId: user.id },
      async (client) => {
        await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))', [
          user.tenantId + ':external-budget:' + month,
        ]);
        const existing = await client.query<ExistingExternalBudgetRow>(
          'SELECT amount FROM maintenance.external_labor_budgets WHERE tenant_id=$1 AND month_start=$2::date FOR UPDATE',
          [user.tenantId, month + '-01'],
        );
        const result = await client.query<ExternalBudgetRow>(
          'INSERT INTO maintenance.external_labor_budgets(tenant_id,month_start,amount,recorded_by) VALUES($1,$2::date,$3,$4) ON CONFLICT(tenant_id,month_start) DO UPDATE SET amount=EXCLUDED.amount,recorded_by=EXCLUDED.recorded_by,updated_at=clock_timestamp() RETURNING amount valor,month_start mes',
          [user.tenantId, month + '-01', amount, user.id],
        );
        await this.repository.writeAudit(
          client,
          user.tenantId,
          user.id,
          audit,
          'EXTERNAL_LABOR_BUDGET_UPDATED',
          'TENANT',
          user.tenantId,
          { month, previous_amount: existing.rows[0]?.amount ?? null, amount },
        );
        const saved = result.rows[0];
        if (!saved) throw new Error('O orçamento salvo não retornou seu registro.');
        return saved;
      },
    );
  }
  async enableExternalWork(
    user: AuthenticatedUser,
    workOrderId: string,
    note: string,
    audit: RequestAuditMetadata,
  ) {
    return this.database.withTransaction(
      { tenantId: user.tenantId, userId: user.id },
      async (client) => {
        const order = await this.repository.findWorkOrder(client, workOrderId, true);
        if (!order) throw error('WORK_ORDER_NOT_FOUND', 'Ordem de serviço não encontrada.', 404);
        if (text(order, 'status') === 'CANCELLED')
          throw error(
            'WORK_ORDER_CANCELLED',
            'Uma OS cancelada não recebe serviços externos.',
            409,
          );
        await client.query(
          "UPDATE maintenance.work_orders SET execution_mode='MIXED',updated_at=clock_timestamp() WHERE id=$1 AND execution_mode='INTERNAL'",
          [workOrderId],
        );
        await this.repository.writeAudit(
          client,
          user.tenantId,
          user.id,
          audit,
          'WORK_ORDER_EXTERNAL_WORK_ENABLED',
          'WORK_ORDER',
          workOrderId,
          { previous_mode: order.execution_mode, justification: note },
        );
        return this.requiredWorkOrderDetail(client, workOrderId, user);
      },
    );
  }
  async listHourlyRates(user: AuthenticatedUser) {
    return this.database.withTransaction(
      { tenantId: user.tenantId, userId: user.id, readOnly: true },
      async (client) => ({
        taxas: await listHourlyRates(client),
        pessoas: await this.repository.listActiveTechnicians(client),
      }),
    );
  }
  async recordHourlyRate(
    user: AuthenticatedUser,
    input: HourlyRateInput,
    audit: RequestAuditMetadata,
  ) {
    return this.database.withTransaction(
      { tenantId: user.tenantId, userId: user.id },
      async (client) => {
        const people = await this.repository.listActiveTechnicians(client);
        if (!people.some((person) => person.id === input.userId))
          throw error('HOURLY_RATE_USER_INVALID', 'Selecione um técnico ativo da equipe.', 422);
        const rate = await recordHourlyRate(client, user.tenantId, user.id, input);
        await this.repository.writeAudit(
          client,
          user.tenantId,
          user.id,
          audit,
          'TECHNICIAN_HOURLY_RATE_RECORDED',
          'USER',
          input.userId,
          { rate_id: rate.id, hourly_cost: input.hourlyCost },
        );
        return rate;
      },
    );
  }

  async tracking(
    user: AuthenticatedUser,
    search: string,
    sectorId: string | null,
    filter: string,
    page: number,
  ) {
    return this.database.withTransaction(
      { tenantId: user.tenantId, userId: user.id, readOnly: true },
      async (client) => {
        const summary = await this.repository.trackingSummary(client, search, sectorId);
        return {
          ...summary,
          itens: await this.repository.listWorkOrders(client, {
            search,
            status: null,
            assetId: null,
            limit: 50,
            offset: page * 50,
            sectorId,
            trackingFilter: filter,
          }),
          pagina: page,
          limite: 50,
        };
      },
    );
  }

  async listWorkOrders(user: AuthenticatedUser, query: WorkOrderListQuery) {
    return this.database.withTransaction(
      { tenantId: user.tenantId, userId: user.id, readOnly: true },
      async (client) => ({
        itens: await this.repository.listWorkOrders(client, query),
        limite: query.limit,
      }),
    );
  }

  async getTechnicalContext(user: AuthenticatedUser) {
    return this.database.withTransaction(
      { tenantId: user.tenantId, userId: user.id, readOnly: true },
      async (client) => {
        const assignments = await this.repository.listTechnicalAssignments(client, user.id);
        const catalog = await this.repository.listTechnicalAreasAndRoles(client);
        const primary = assignments[0];
        const canSign = assignments.some((assignment) => assignment.pode_assinar === true);
        const validationMode = assignments.some((assignment) => assignment.area_validacao === true);
        return {
          identidade: {
            usuario_id: user.id,
            nome: user.name,
            perfil: user.profile,
            area_id: typeof primary?.area_id === 'string' ? primary.area_id : '',
            area_nome: typeof primary?.area_nome === 'string' ? primary.area_nome : '',
            cargo_id: typeof primary?.cargo_id === 'string' ? primary.cargo_id : '',
            cargo_nome: typeof primary?.cargo_nome === 'string' ? primary.cargo_nome : '',
            pode_assinar: canSign,
            area_codigo: typeof primary?.area_codigo === 'string' ? primary.area_codigo : '',
            validador_padrao: validationMode,
            especialidades: assignments
              .map((assignment) => assignment.cargo_nome)
              .filter((value): value is string => typeof value === 'string'),
            escopo_ids: assignments
              .map((assignment) => assignment.area_id)
              .filter((value): value is string => typeof value === 'string'),
          },
          areas: catalog.areas,
          cargos: catalog.roles,
          pode_encaminhar: user.capabilities.includes('maintenance.work-orders.review'),
          pode_assinar: canSign,
          pode_validar:
            user.capabilities.includes('maintenance.work-orders.review') &&
            validationMode &&
            canSign,
          modo_trabalho: validationMode ? 'VALIDACAO' : 'ACOMPANHAMENTO',
          politicas_assinatura: [
            { codigo: 'QUALIDADE', nome: 'Qualidade', assinaturas: 1 },
            { codigo: 'SEGURANCA', nome: 'Segurança', assinaturas: 1 },
            {
              codigo: 'QUALIDADE_OU_SEGURANCA',
              nome: 'Qualidade ou Segurança',
              assinaturas: 1,
            },
            {
              codigo: 'QUALIDADE_E_SEGURANCA',
              nome: 'Qualidade e Segurança',
              assinaturas: 2,
            },
          ],
        };
      },
    );
  }

  async listTechnicalDemands(user: AuthenticatedUser, query: TechnicalDemandListQuery) {
    return this.database.withTransaction(
      { tenantId: user.tenantId, userId: user.id, readOnly: true },
      async (client) => {
        const demands = await this.repository.listTechnicalDemands(
          client,
          user.id,
          user.capabilities.includes('maintenance.work-orders.manage'),
          query,
        );
        return { total: demands.length, demandas: demands, limite: query.limit };
      },
    );
  }

  async listTechnicalValidationReports(user: AuthenticatedUser) {
    return this.database.withTransaction(
      { tenantId: user.tenantId, userId: user.id, readOnly: true },
      async (client) => {
        const context = await this.repository.validatorContext(client, user.id);
        const areaCode = context ? text(context, 'area_code') : '';
        if (!['QUALITY', 'SAFETY'].includes(areaCode)) {
          throw error(
            'TECHNICAL_REPORTS_NOT_ALLOWED',
            'Seu perfil não possui relatórios técnicos.',
            403,
          );
        }
        const reports = await this.repository.listTechnicalValidationReports(client, areaCode);
        return { total: reports.length, relatorios: reports };
      },
    );
  }

  async assumeTechnicalDemand(
    user: AuthenticatedUser,
    demandId: string,
    audit: RequestAuditMetadata,
  ) {
    return this.database.withTransaction(
      { tenantId: user.tenantId, userId: user.id },
      async (client) => {
        const assumed = await this.repository.assumeTechnicalDemand(client, demandId, user.id);
        if (!assumed) {
          const demand = await this.repository.findDemand(client, demandId);
          if (!demand) throw error('TECHNICAL_DEMAND_NOT_FOUND', 'Demanda não encontrada.', 404);
          if (demand.current_responsible_id === user.id) {
            const visible = await this.repository.listTechnicalDemands(
              client,
              user.id,
              user.capabilities.includes('maintenance.work-orders.manage'),
              { search: '', statuses: [], limit: 300 },
            );
            return {
              assumed: true,
              already_assumed: true,
              demanda: visible.find((row) => row.id === demandId),
            };
          }
          throw error(
            'TECHNICAL_DEMAND_NOT_ELIGIBLE',
            'A demanda não está disponível para o seu escopo técnico.',
            409,
          );
        }
        await this.repository.appendDemandEvent(
          client,
          user.tenantId,
          demandId,
          'ASSUMED',
          user.id,
          null,
          null,
          hash({ demandId, userId: user.id, action: 'ASSUMED' }),
        );
        const visible = await this.repository.listTechnicalDemands(
          client,
          user.id,
          user.capabilities.includes('maintenance.work-orders.manage'),
          { search: '', statuses: [], limit: 300 },
        );
        const demand = visible.find((row) => row.id === demandId);
        if (!demand) throw error('TECHNICAL_DEMAND_NOT_FOUND', 'Demanda não encontrada.', 404);
        await this.repository.writeAudit(
          client,
          user.tenantId,
          user.id,
          audit,
          'TECHNICAL_DEMAND_ASSUMED',
          'TECHNICAL_DEMAND',
          demandId,
          demand,
        );
        return { assumed: true, demanda: demand };
      },
    );
  }

  async getWorkOrder(user: AuthenticatedUser, workOrderId: string) {
    return this.database.withTransaction(
      { tenantId: user.tenantId, userId: user.id, readOnly: true },
      async (client) => {
        return this.requiredWorkOrderDetail(client, workOrderId, user);
      },
    );
  }

  async listExternalServices(user: AuthenticatedUser, workOrderId: string) {
    return this.database.withTransaction(
      { tenantId: user.tenantId, userId: user.id, readOnly: true },
      async (client) => {
        if (!(await this.repository.findWorkOrder(client, workOrderId))) {
          throw error('WORK_ORDER_NOT_FOUND', 'Ordem de serviço não encontrada.', 404);
        }
        return {
          servicos: await this.repository.listExternalServices(client, workOrderId),
          custos: await this.repository.workOrderCosts(client, workOrderId),
        };
      },
    );
  }

  async createExternalService(
    user: AuthenticatedUser,
    workOrderId: string,
    rawInput: ExternalServiceInput,
    audit: RequestAuditMetadata,
  ) {
    const input: ExternalServiceInput = {
      costCategory: rawInput.costCategory ?? 'UNCLASSIFIED',
      providerName: rawInput.providerName.trim(),
      description: rawInput.description.trim(),
      amount: rawInput.amount,
      serviceDate: rawInput.serviceDate,
      notes: nullableText(rawInput.notes),
    };
    return this.database.withTransaction(
      { tenantId: user.tenantId, userId: user.id },
      async (client) => {
        const workOrder = await this.repository.findWorkOrder(client, workOrderId, true);
        if (!workOrder)
          throw error('WORK_ORDER_NOT_FOUND', 'Ordem de serviço não encontrada.', 404);
        if (text(workOrder, 'execution_mode') === 'INTERNAL') {
          throw error(
            'EXTERNAL_SERVICE_MODE_INVALID',
            'Altere o modo da OS para externa ou mista antes de registrar serviço externo.',
            409,
          );
        }
        const service = await this.repository.createExternalService(
          client,
          user.tenantId,
          workOrderId,
          user.id,
          input,
        );
        await this.repository.writeAudit(
          client,
          user.tenantId,
          user.id,
          audit,
          'WORK_ORDER_EXTERNAL_SERVICE_RECORDED',
          'WORK_ORDER',
          workOrderId,
          { service_id: service.id, provider: input.providerName, amount: input.amount },
        );
        return {
          servico: service,
          custos: await this.repository.workOrderCosts(client, workOrderId),
        };
      },
    );
  }

  async updateMaterialCost(
    user: AuthenticatedUser,
    materialUsageId: string,
    input: MaterialCostInput,
    audit: RequestAuditMetadata,
  ) {
    return this.database.withTransaction(
      { tenantId: user.tenantId, userId: user.id },
      async (client) => {
        const usage = await this.repository.updateMaterialCost(client, materialUsageId, input);
        if (!usage)
          throw error('MATERIAL_USAGE_NOT_FOUND', 'Consumo de material não encontrado.', 404);
        await this.repository.writeAudit(
          client,
          user.tenantId,
          user.id,
          audit,
          'MATERIAL_USAGE_COST_COMPLETED',
          'MATERIAL_USAGE',
          materialUsageId,
          { unit_cost: input.unitCost, total_cost: usage.total_cost },
        );
        return { consumo: usage };
      },
    );
  }

  async listImprovementRequests(user: AuthenticatedUser) {
    return this.database.withTransaction(
      { tenantId: user.tenantId, userId: user.id, readOnly: true },
      async (client) => ({ solicitacoes: await this.repository.listImprovementRequests(
        client,
        user.id,
        user.capabilities.includes('maintenance.work-orders.manage') ? null : user.id,
      ) }),
    );
  }

  async openImprovementEvidence(user: AuthenticatedUser, requestId: string) {
    const object = await this.database.withTransaction(
      { tenantId: user.tenantId, userId: user.id, readOnly: true },
      async (client) => {
        const found = await this.repository.findImprovementEvidence(
          client, requestId, user.id, user.capabilities.includes('maintenance.work-orders.manage'),
        );
        if (!found) throw error('IMPROVEMENT_EVIDENCE_NOT_FOUND', 'Foto da melhoria não encontrada no escopo autorizado.', 404);
        return found;
      },
    );
    try {
      return {
        stream: this.objectStorage.open({ provider: text(object, 'provider'), bucket: text(object, 'bucket'), objectKey: text(object, 'object_key') }),
        originalName: text(object, 'original_name'), mediaType: text(object, 'media_type'),
        byteSize: integer(object, 'byte_size'), checksumSha256: text(object, 'checksum_sha256'),
      };
    } catch (cause) {
      throw error('IMPROVEMENT_EVIDENCE_UNAVAILABLE', 'A foto não está disponível no armazenamento privado.', 503,
        cause instanceof Error ? { reason: cause.message } : undefined);
    }
  }

  async createImprovementRequest(
    user: AuthenticatedUser,
    rawInput: ImprovementRequestInput,
    audit: RequestAuditMetadata,
    upload: EvidenceUploadInput | null = null,
  ) {
    if (!/^[0-9a-f]{8}-[0-9a-f-]{27,}$/iu.test(rawInput.assetId)
      || rawInput.suggestion.trim().length < 3 || rawInput.suggestion.length > 4_000
      || rawInput.reason.trim().length < 3 || rawInput.reason.length > 4_000
      || (rawInput.gainSummary !== null && rawInput.gainSummary.length > 2_000)) {
      throw error('IMPROVEMENT_INPUT_INVALID', 'Informe equipamento, melhoria, resultado e ganho em formatos válidos.', 422);
    }
    if (upload && !upload.mediaType.toLowerCase().startsWith('image/')) {
      throw error('IMPROVEMENT_PHOTO_INVALID', 'A evidência da melhoria deve ser uma imagem.', 422);
    }
    let stored: StoredObject | null = null;
    if (upload) {
      try {
        stored = await this.objectStorage.storeEvidence({
          tenantId: user.tenantId, originalName: upload.originalName, mediaType: upload.mediaType, stream: upload.stream,
        });
      } catch (cause) {
        if (cause instanceof ObjectStorageError) throw error(cause.code, cause.message, cause.code === 'FILE_TOO_LARGE' ? 413 : 422);
        throw cause;
      }
    }
    const input: ImprovementRequestInput = {
      ...rawInput,
      suggestion: rawInput.suggestion.trim(),
      reason: rawInput.reason.trim(),
      gainSummary: rawInput.gainSummary?.trim() || null,
      evidenceStorageObjectId: stored?.id ?? rawInput.evidenceStorageObjectId,
    };
    try {
      return await this.database.withTransaction(
      { tenantId: user.tenantId, userId: user.id },
      async (client) => {
        if (!(await this.repository.findActiveAssetIdById(client, input.assetId))) {
          throw error(
            'IMPROVEMENT_ASSET_INVALID',
            'O ativo informado não está disponível neste tenant.',
            422,
          );
        }
        if (stored) await this.repository.insertStorageObject(client, user.tenantId, user.id, stored);
        if (input.evidenceStorageObjectId && !(await this.repository.storageObjectAvailable(client, input.evidenceStorageObjectId))) {
          throw error('IMPROVEMENT_PHOTO_NOT_FOUND', 'A foto selecionada não está disponível neste tenant.', 422);
        }
        const request = await this.repository.createImprovementRequest(
          client,
          user.tenantId,
          user.id,
          input,
        );
        await this.repository.writeAudit(
          client,
          user.tenantId,
          user.id,
          audit,
          'IMPROVEMENT_REQUEST_CREATED',
          'IMPROVEMENT_REQUEST',
          text(request, 'id'),
          request,
        );
        return { solicitacao: { ...request, evidencia_url: input.evidenceStorageObjectId ? `/v1/maintenance/improvement-requests/${text(request, 'id')}/evidence` : null } };
      },
      );
    } catch (cause) {
      if (stored) await this.objectStorage.remove(stored).catch(() => undefined);
      throw cause;
    }
  }

  async createWorkOrder(
    user: AuthenticatedUser,
    rawInput: WorkOrderInput,
    audit: RequestAuditMetadata,
    decision?: 'RELEASE' | 'VERIFY',
  ) {
    let input = normalizedWorkOrder(rawInput);
    return this.database.withTransaction(
      { tenantId: user.tenantId, userId: user.id },
      async (client) => {
        const specialtyName = typeof input.technicalAnalysis.especialidade === 'string'
          ? input.technicalAnalysis.especialidade.trim()
          : '';
        if (input.executionMode === 'INTERNAL' || input.executionMode === 'MIXED') {
          if (!specialtyName) {
            throw error(
              'WORK_ORDER_SPECIALTY_REQUIRED',
              'Selecione a especialidade técnica exigida para esta ordem de serviço.',
              422,
              { campo: 'analise_tecnica.especialidade', faltante: ['especialidade_tecnica'] },
            );
          }
          if (!(await this.repository.findWorkOrderSpecialty(client, specialtyName))) {
            throw error(
              'WORK_ORDER_SPECIALTY_NOT_FOUND',
              `A especialidade técnica “${specialtyName}” não está ativa no catálogo da empresa. Atualize o cargo técnico no TI e tente novamente.`,
              422,
              { campo: 'analise_tecnica.especialidade', especialidade: specialtyName },
            );
          }
        }
        const programmingOrigin = ['PROGRAMACAO', 'PROGRAMMING', 'PLAN', 'PLANO', 'PROGRAMMED', 'PCM_PREVENTIVE_SCHEDULE'].includes(
          input.originType,
        );
        if (programmingOrigin && !input.planVersionId) {
          throw error(
            'PROGRAMMING_PLAN_REQUIRED',
            'Uma OS programada precisa ser gerada a partir de um plano de manutenção.',
            422,
          );
        }
        if (programmingOrigin && !input.scheduledFor) {
          throw error(
            'PROGRAMMING_DUE_DATE_REQUIRED',
            'Informe o vencimento da OS programada.',
            422,
          );
        }
        if (!programmingOrigin && input.planVersionId) {
          throw error(
            'PLAN_ONLY_ALLOWED_FOR_PROGRAMMING',
            'Vincule planos somente a OS com origem de programação.',
            422,
          );
        }
        let occurrence: OperationsRow | null = null;
        let improvementRequest: OperationsRow | null = null;
        if (
          decision &&
          (!input.originEntityId ||
            input.originType !== 'OCCURRENCE' ||
            input.executionMode !== 'INTERNAL')
        ) {
          throw error(
            'PCM_REQUEST_DECISION_INVALID',
            'A decisão exige uma solicitação e execução interna.',
            422,
          );
        }
        if (input.originEntityId && input.originType === 'OCCURRENCE') {
          occurrence = await this.repository.findOccurrenceForWorkOrderConversion(
            client,
            input.originEntityId,
          );
          if (!occurrence) {
            throw error(
              'OCCURRENCE_NOT_FOUND',
              'A ocorrência operacional informada não foi encontrada neste tenant.',
              404,
            );
          }
          if (decision && !occurrence.request_kind) {
            throw error(
              'PCM_REQUEST_DECISION_INVALID',
              'O registro de origem não é uma solicitação ao PCM.',
              422,
            );
          }
          if (occurrence.request_kind) {
            await assertSharedAsset(client, text(occurrence, 'asset_id'), user.id);
            if (occurrence.request_returned || text(occurrence, 'status') === 'CANCELLED')
              throw error(
                'REQUEST_NOT_APPROVABLE',
                'O pedido foi devolvido ou rejeitado. Aguarde a correção.',
                409,
              );
            const validationGate = await missingCurrentRequestValidations(client, user.tenantId, text(occurrence, 'id'));
            const previousQuality = occurrence.requested_quality === true,
              previousSafety = occurrence.requested_safety === true;
            if (validationGate.areas.length) {
              const labels = validationGate.areas.map((requiredArea) => requiredArea === 'QUALITY' ? 'Qualidade' : 'Segurança');
              throw error(
                'PRE_OS_VALIDATIONS_REQUIRED',
                `A OS não pode ser liberada antes da validação de ${labels.join(' e ')} para a revisão atual da solicitação.`,
                409,
                { areas: validationGate.areas, occurrenceId: occurrence.id, revision: validationGate.revision },
              );
            }
            const analysis = input.technicalAnalysis;
            input = {
              ...input,
              priority: occurrencePriority(occurrence.severity),
              technicalAnalysis: {
                ...analysis,
                shared_request: true,
                validacao_qualidade: previousQuality,
                validacao_seguranca: previousSafety,
                exige_liberacao_pos_intervencao: previousQuality || previousSafety,
              },
            };
          }
          const reverseLinked = await this.repository.findWorkOrdersByOriginEntity(
            client,
            text(occurrence, 'id'),
          );
          const linkedIds = new Set(reverseLinked.map((workOrder) => text(workOrder, 'id')));
          const directWorkOrderId = nullableRowText(occurrence, 'work_order_id');
          if (directWorkOrderId) linkedIds.add(directWorkOrderId);
          if (linkedIds.size > 1) {
            throw error(
              'OCCURRENCE_MULTIPLE_WORK_ORDERS',
              'A ocorrência possui mais de uma ordem de serviço histórica e exige reconciliação administrativa.',
              409,
            );
          }
          const existingWorkOrderId = [...linkedIds][0];
          if (existingWorkOrderId) {
            const existing = await this.repository.findWorkOrder(client, existingWorkOrderId, true);
            if (!existing) {
              throw error(
                'OCCURRENCE_WORK_ORDER_INCONSISTENT',
                'O vínculo da ocorrência referencia uma ordem de serviço indisponível.',
                409,
              );
            }
            if (
              occurrence.request_kind &&
              text(occurrence, 'status') === 'CLOSED' &&
              !existing.released_at
            ) {
              throw error('REQUEST_NOT_APPROVABLE', 'O pedido foi encerrado.', 409);
            }
            if (!directWorkOrderId) {
              await this.repository.linkOccurrenceToWorkOrder(
                client,
                text(occurrence, 'id'),
                existingWorkOrderId,
              );
            }
            if (!occurrence.request_kind) {
              await this.repository.retractOccurrenceNotification(client, text(occurrence, 'id'));
            }
            if (decision)
              return this.releaseDecidedRequest(client, user, existing, decision, audit);
            return this.requiredWorkOrderDetail(client, existingWorkOrderId, user);
          }
          if (
            occurrence.request_kind &&
            ['CLOSED', 'RESOLVED'].includes(text(occurrence, 'status'))
          ) {
            throw error('REQUEST_NOT_APPROVABLE', 'O pedido foi encerrado.', 409);
          }
          input = {
            ...input,
            originType: 'OCCURRENCE',
            assetId: text(occurrence, 'asset_id'),
          };
        }
        if (decision === 'VERIFY') {
          input = {
            ...input,
            workType: 'CORRECTIVE',
            improvementCategory: null,
            title: `Verificação · ${input.title}`.slice(0, 240),
            planVersionId: null,
            checklistVersionId: null,
            technicalAnalysis: { ...input.technicalAnalysis, pcm_decision: 'VERIFY' },
          };
        }
        if (input.originEntityId && input.originType === 'IMPROVEMENT_REQUEST') {
          improvementRequest = await this.repository.findImprovementRequest(
            client,
            input.originEntityId,
            true,
          );
          if (!improvementRequest) {
            throw error(
              'IMPROVEMENT_REQUEST_NOT_FOUND',
              'A solicitação de melhoria não foi encontrada neste tenant.',
              404,
            );
          }
          const convertedWorkOrderId = nullableRowText(
            improvementRequest,
            'converted_work_order_id',
          );
          if (convertedWorkOrderId)
            return this.requiredWorkOrderDetail(client, convertedWorkOrderId, user);
          if (text(improvementRequest, 'status') !== 'OPEN') {
            throw error(
              'IMPROVEMENT_REQUEST_NOT_OPEN',
              'Somente uma solicitação aberta pode ser convertida em OS.',
              409,
            );
          }
          input = {
            ...input,
            assetId: text(improvementRequest, 'asset_id'),
            workType: 'IMPROVEMENT',
            improvementCategory: text(
              improvementRequest,
              'category',
            ) as WorkOrderInput['improvementCategory'],
          };
        }
        if (input.workType === 'IMPROVEMENT' && input.improvementCategory === null) {
          throw error('IMPROVEMENT_CATEGORY_REQUIRED', 'Informe a categoria da melhoria.', 422);
        }
        if (input.workType !== 'IMPROVEMENT' && input.improvementCategory !== null) {
          throw error(
            'IMPROVEMENT_CATEGORY_NOT_ALLOWED',
            'Categoria de melhoria só é válida para OS de melhoria.',
            422,
          );
        }
        const resolvedAssetId =
          input.assetId ??
          (input.assetTag
            ? await this.repository.findActiveAssetIdByTag(client, input.assetTag)
            : null);
        if (resolvedAssetId && resolvedAssetId !== input.assetId) {
          input = { ...input, assetId: resolvedAssetId };
        }
        let context = input.planVersionId
          ? await this.repository.findPublishedPlanContext(client, input.planVersionId)
          : null;
        if (context && input.assetId && input.assetId !== context.asset_id) {
          throw error(
            'WORK_ORDER_ASSET_MISMATCH',
            'O plano ou checklist não pertence ao ativo selecionado.',
            422,
          );
        }
        if (input.planVersionId && !context) {
          throw error(
            'WORK_ORDER_PLAN_NOT_EXECUTABLE',
            'O plano informado não está publicado e ativo.',
            422,
          );
        }
        let checklistContext: OperationsRow | null = input.checklistVersionId
          ? await this.repository.findChecklistVersionContext(client, input.checklistVersionId)
          : null;
        const resolvedWorkOrderAssetId =
          input.assetId ??
          (context ? nullableRowText(context, 'asset_id') : null) ??
          (checklistContext ? nullableRowText(checklistContext, 'asset_id') : null);
        if (!resolvedWorkOrderAssetId)
          throw error('WORK_ORDER_ASSET_INVALID', 'Selecione um ativo ativo para a OS.', 422);
        if (!input.assetId) input = { ...input, assetId: resolvedWorkOrderAssetId };
        const assetContext = input.assetId
          ? await this.repository.findActiveAssetContext(client, input.assetId)
          : null;
        if (!assetContext || assetContext.asset_status !== 'ACTIVE')
          throw error('WORK_ORDER_ASSET_INVALID', 'Selecione um ativo ativo para a OS.', 422);
        if (input.checklistVersionId) {
          if (
            !checklistContext ||
            !['PUBLISHED', 'SUPERSEDED'].includes(text(checklistContext, 'status')) ||
            !checklistContext.published_at ||
            text(checklistContext, 'asset_id') !== text(assetContext, 'asset_id') ||
            (context && nullableRowText(checklistContext, 'component_id') !== nullableRowText(context, 'component_id'))
          )
            throw error(
              'WORK_ORDER_CHECKLIST_INVALID',
              'O roteiro escolhido precisa ter uma versão publicada para o mesmo ativo e componente.',
              422,
            );
        }
        const workContext: OperationsRow = context ?? {
          ...assetContext,
          component_id: checklistContext?.component_id ?? null,
        };
        if (
          input.responsibleId &&
          !(await this.repository.activeUserExists(client, input.responsibleId))
        ) {
          throw error(
            'WORK_ORDER_RESPONSIBLE_INVALID',
            'O responsável informado não está ativo.',
            422,
          );
        }
        const id = randomUUID();
        const code = codeForWorkOrder();
        const contentHash = workOrderHash(id, code, input, workContext);
        await this.repository.createWorkOrder(
          client,
          user.tenantId,
          id,
          code,
          user.id,
          input,
          workContext,
          contentHash,
        );
        if (occurrence) {
          await this.repository.linkOccurrenceToWorkOrder(client, text(occurrence, 'id'), id);
          if (!occurrence.request_kind) {
            await this.repository.retractOccurrenceNotification(client, text(occurrence, 'id'));
          }
        }
        if (improvementRequest) {
          await this.repository.markImprovementRequestConverted(
            client,
            text(improvementRequest, 'id'),
            id,
          );
        }
        const detail = await this.requiredWorkOrderDetail(client, id, user);
        await this.repository.writeAudit(
          client,
          user.tenantId,
          user.id,
          audit,
          'WORK_ORDER_CREATED',
          'WORK_ORDER',
          id,
          detail,
        );
        if (decision) {
          const order = await this.repository.findWorkOrder(client, id, true);
          if (!order) throw error('WORK_ORDER_NOT_FOUND', 'Ordem de serviço não encontrada.', 404);
          return this.releaseDecidedRequest(client, user, order, decision, audit);
        }
        return detail;
      },
    );
  }

  async correctWorkOrder(
    user: AuthenticatedUser,
    workOrderId: string,
    rawInput: WorkOrderCorrectionInput,
    audit: RequestAuditMetadata,
  ) {
    const input = normalizedCorrection(rawInput);
    return this.database.withTransaction(
      { tenantId: user.tenantId, userId: user.id },
      async (client) => {
        const workOrder = await this.repository.findWorkOrder(client, workOrderId, true);
        if (!workOrder)
          throw error('WORK_ORDER_NOT_FOUND', 'Ordem de serviço não encontrada.', 404);
        if (text(workOrder, 'status') !== 'CHANGES_REQUESTED') {
          throw error(
            'WORK_ORDER_CORRECTION_NOT_ALLOWED',
            'Somente uma OS devolvida pode ser corrigida por esta operação.',
            409,
          );
        }
        const specialtyName = typeof input.technicalAnalysis.especialidade === 'string'
          ? input.technicalAnalysis.especialidade.trim()
          : '';
        if (input.executionMode === 'INTERNAL' || input.executionMode === 'MIXED') {
          if (!specialtyName || !(await this.repository.findWorkOrderSpecialty(client, specialtyName))) {
            throw error(
              specialtyName ? 'WORK_ORDER_SPECIALTY_NOT_FOUND' : 'WORK_ORDER_SPECIALTY_REQUIRED',
              specialtyName
                ? `A especialidade técnica “${specialtyName}” não está ativa no catálogo da empresa.`
                : 'Selecione a especialidade técnica exigida para esta ordem de serviço.',
              422,
              { campo: 'analise_tecnica.especialidade', especialidade: specialtyName || null },
            );
          }
        }
        if (
          input.responsibleId &&
          !(await this.repository.activeUserExists(client, input.responsibleId))
        ) {
          throw error(
            'WORK_ORDER_RESPONSIBLE_INVALID',
            'O responsável informado não está ativo.',
            422,
          );
        }
        const context = await this.repository.findPublishedPlanContext(
          client,
          text(workOrder, 'maintenance_plan_version_id'),
        );
        if (!context) {
          throw error(
            'WORK_ORDER_PLAN_NOT_EXECUTABLE',
            'O plano vinculado à OS não está mais disponível.',
            409,
          );
        }
        const correctedWorkOrder: WorkOrderInput = {
          planVersionId: text(workOrder, 'maintenance_plan_version_id'),
          assetId: text(workOrder, 'asset_id'),
          assetTag: null,
          originType: text(workOrder, 'origin_type'),
          originEntityId: nullableRowText(workOrder, 'origin_entity_id'),
          workType: text(workOrder, 'work_type') as WorkOrderInput['workType'],
          title: input.title,
          description: input.description,
          priority: input.priority,
          responsibleId: input.responsibleId,
          scheduledFor: input.scheduledFor,
          technicalAnalysis: input.technicalAnalysis,
          executionMode: input.executionMode,
          improvementCategory: input.improvementCategory,
        };
        const contentHash = workOrderHash(
          workOrderId,
          text(workOrder, 'code'),
          correctedWorkOrder,
          context,
        );
        if (contentHash === workOrder.content_hash_sha256) {
          throw error(
            'WORK_ORDER_CORRECTION_REQUIRED',
            'A correção deve alterar o conteúdo técnico antes do reenvio.',
            422,
          );
        }
        const previousDemandId = text(workOrder, 'technical_demand_id');
        await this.repository.correctWorkOrder(client, workOrderId, input, contentHash);
        const detail = await this.requiredWorkOrderDetail(client, workOrderId, user);
        await this.repository.writeAudit(
          client,
          user.tenantId,
          user.id,
          audit,
          'WORK_ORDER_CORRECTED',
          'WORK_ORDER',
          workOrderId,
          { demanda_anterior_id: previousDemandId, ordem: detail },
        );
        return detail;
      },
    );
  }

  async cancelWorkOrder(
    user: AuthenticatedUser,
    workOrderId: string,
    justification: string,
    audit: RequestAuditMetadata,
  ) {
    const note = justification.trim();
    if (note.length < 10) {
      throw error(
        'WORK_ORDER_CANCELLATION_JUSTIFICATION_REQUIRED',
        'Informe uma justificativa com pelo menos 10 caracteres.',
        422,
      );
    }
    return this.database.withTransaction(
      { tenantId: user.tenantId, userId: user.id },
      async (client) => {
        const workOrder = await this.repository.findWorkOrder(client, workOrderId, true);
        if (!workOrder)
          throw error('WORK_ORDER_NOT_FOUND', 'Ordem de serviço não encontrada.', 404);
        if (text(workOrder, 'status') !== 'DRAFT' || workOrder.technical_demand_id !== null) {
          throw error(
            'WORK_ORDER_CANCELLATION_NOT_ALLOWED',
            'Somente uma OS em rascunho, ainda não enviada para validação ou execução, pode ser cancelada por esta opção.',
            409,
          );
        }
        if (await this.repository.hasAnyWorkOrderExecution(client, workOrderId)) {
          throw error(
            'WORK_ORDER_CANCELLATION_HAS_EXECUTION',
            'Esta OS possui apontamento de execução e não pode ser cancelada aqui; preserve o histórico e solicite correção administrativa.',
            409,
          );
        }
        const linkedActions = await client.query(
          'SELECT 1 FROM maintenance.work_order_actions WHERE work_order_id=$1 LIMIT 1',
          [workOrderId],
        );
        if (linkedActions.rows.length > 0) {
          throw error(
            'WORK_ORDER_CANCELLATION_HAS_ACTION',
            'Esta OS já possui uma ação operacional e não pode ser cancelada por esta opção.',
            409,
          );
        }
        await this.repository.cancelWorkOrder(client, workOrderId);
        await this.repository.writeAudit(
          client,
          user.tenantId,
          user.id,
          audit,
          'WORK_ORDER_CANCELLED',
          'WORK_ORDER',
          workOrderId,
          { justificativa: note, status: 'CANCELLED', historico_preservado: true },
        );
        return this.requiredWorkOrderDetail(client, workOrderId, user);
      },
    );
  }

  async submitForReview(
    user: AuthenticatedUser,
    workOrderId: string,
    input: ReviewSubmissionInput,
    audit: RequestAuditMetadata,
  ) {
    return this.database.withTransaction(
      { tenantId: user.tenantId, userId: user.id },
      async (client) => {
        const workOrder = await this.repository.findWorkOrder(client, workOrderId, true);
        if (!workOrder)
          throw error('WORK_ORDER_NOT_FOUND', 'Ordem de serviço não encontrada.', 404);
        return this.prepareWorkOrderReview(client, user, workOrder, input, audit);
      },
    );
  }

  private async prepareWorkOrderReview(
    client: PoolClient,
    user: AuthenticatedUser,
    workOrder: OperationsRow,
    input: ReviewSubmissionInput,
    audit: RequestAuditMetadata,
  ) {
    const workOrderId = text(workOrder, 'id');
    if (!['DRAFT', 'CHANGES_REQUESTED'].includes(text(workOrder, 'status'))) {
      throw error(
        'WORK_ORDER_NOT_EDITABLE',
        'A OS não está disponível para envio à validação.',
        409,
      );
    }
    if (workOrder.technical_demand_id !== null) {
      throw error(
        'WORK_ORDER_REVIEW_ALREADY_CREATED',
        'A OS já possui uma demanda técnica vinculada.',
        409,
      );
    }
    if (!requiresPostInterventionRelease(workOrder)) {
      await this.repository.approveWorkOrderWithoutPostIntervention(client, workOrderId);
      const detail = await this.requiredWorkOrderDetail(client, workOrderId, user);
      await this.repository.writeAudit(
        client,
        user.tenantId,
        user.id,
        audit,
        'WORK_ORDER_APPROVED_WITHOUT_EXCEPTION',
        'WORK_ORDER',
        workOrderId,
        detail,
      );
      return detail;
    }
    const sharedAnalysis = isRecord(workOrder.technical_analysis)
      ? workOrder.technical_analysis
      : {};
    if (sharedAnalysis.shared_request === true) {
      const quality = sharedAnalysis.validacao_qualidade === true,
        safety = sharedAnalysis.validacao_seguranca === true;
      input = {
        ...input,
        signaturePolicy:
          quality && safety ? 'QUALIDADE_E_SEGURANCA' : quality ? 'QUALIDADE' : 'SEGURANCA',
        requiredSignatures: quality && safety ? 2 : 1,
      };
    }
    this.validateSignaturePolicy(input);
    const areas = await this.repository.findTechnicalAreas(client);
    const activeSigningArea = (code: 'QUALITY' | 'SAFETY') =>
      areas.find((area) => area.code === code && area.status === 'ACTIVE' && area.has_signer === true) ??
      areas.find((area) => area.code === code && area.status === 'ACTIVE');
    const qualityArea = activeSigningArea('QUALITY');
    const safetyArea = activeSigningArea('SAFETY');
    const requiredAreaCodes: readonly string[] =
      input.signaturePolicy === 'QUALIDADE'
        ? ['QUALITY']
        : input.signaturePolicy === 'SEGURANCA'
          ? ['SAFETY']
          : input.signaturePolicy === 'QUALIDADE_E_SEGURANCA'
            ? ['QUALITY', 'SAFETY']
            : [];
    const areaLabel = (code: string) => (code === 'QUALITY' ? 'Qualidade' : 'Segurança');
    const assertAreaReady = (code: string, area: OperationsRow | undefined) => {
      if (!area || area.has_signer !== true) {
        const missing = !area ? ['active_area', 'signing_user'] : ['signing_user'];
        const areaName = area ? text(area, 'name') : areaLabel(code);
        const missingLabel = missing.includes('active_area')
          ? 'cadastre e ative a área'
          : 'atribua ao menos um usuário ativo em cargo assinante';
        throw error(
          'AREA_NOT_ACTIVE',
          `A área ${areaName} precisa de configuração: ${missingLabel}.`,
          409,
          { area: { code, name: areaName, id: area ? text(area, 'id') : null }, missing },
        );
      }
    };
    for (const code of requiredAreaCodes)
      assertAreaReady(code, code === 'QUALITY' ? qualityArea : safetyArea);
    const noAlternativeArea =
      input.signaturePolicy === 'QUALIDADE_OU_SEGURANCA' &&
      qualityArea?.has_signer !== true &&
      safetyArea?.has_signer !== true;
    if (noAlternativeArea) {
      throw error(
        'AREA_NOT_ACTIVE',
        'Qualidade e Segurança precisam estar ativas e ter ao menos um usuário ativo em cargo assinante.',
        409,
        {
          areas: [
            { area: 'QUALITY', missing: !qualityArea ? ['active_area', 'signing_user'] : ['signing_user'] },
            { area: 'SAFETY', missing: !safetyArea ? ['active_area', 'signing_user'] : ['signing_user'] },
          ],
        },
      );
    }
    const configuredAreaId = (area: OperationsRow | undefined): string => {
      if (!area) {
        throw error(
          'VALIDATION_AREAS_NOT_CONFIGURED',
          'A área exigida pela política de validação deve estar ativa.',
          409,
        );
      }
      return text(area, 'id');
    };
    const demandId = randomUUID();
    await this.repository.createDemand(
      client,
      user.tenantId,
      demandId,
      workOrder,
      user.id,
      audit.roleSnapshot,
      input,
    );
    if (input.signaturePolicy === 'QUALIDADE') {
      await this.repository.createRequirement(
        client,
        user.tenantId,
        demandId,
        'QUALITY',
        configuredAreaId(qualityArea),
      );
    } else if (input.signaturePolicy === 'SEGURANCA') {
      await this.repository.createRequirement(
        client,
        user.tenantId,
        demandId,
        'SAFETY',
        configuredAreaId(safetyArea),
      );
    } else if (input.signaturePolicy === 'QUALIDADE_OU_SEGURANCA') {
      await this.repository.createRequirement(
        client,
        user.tenantId,
        demandId,
        'QUALITY_OR_SAFETY',
        null,
      );
    } else {
      await this.repository.createRequirement(
        client,
        user.tenantId,
        demandId,
        'QUALITY',
        configuredAreaId(qualityArea),
      );
      await this.repository.createRequirement(
        client,
        user.tenantId,
        demandId,
        'SAFETY',
        configuredAreaId(safetyArea),
      );
    }
    const initialValidationArea = requiredAreaCodes.length
      ? requiredAreaCodes[0] === 'QUALITY' ? qualityArea : safetyArea
      : qualityArea?.has_signer === true ? qualityArea : safetyArea;
    if (initialValidationArea?.has_signer === true) {
      await this.repository.setDemandCurrentArea(
        client,
        demandId,
        text(initialValidationArea, 'id'),
      );
    }
    await this.repository.preparePostInterventionValidation(client, workOrder, demandId);
    const validationRoleCodes = requiredAreaCodes.length
      ? requiredAreaCodes.map((code) => (code === 'QUALITY' ? 'QUALIDADE' : 'SEGURANCA'))
      : ['QUALIDADE', 'SEGURANCA'];
    await this.repository.createPostInterventionNotification(
      client,
      user.tenantId,
      demandId,
      workOrder,
      validationRoleCodes,
    );
    await this.repository.appendDemandEvent(
      client,
      user.tenantId,
      demandId,
      'SUBMITTED',
      user.id,
      null,
      null,
      text(workOrder, 'content_hash_sha256'),
    );
    const detail = await this.requiredWorkOrderDetail(client, workOrderId, user);
    await this.repository.writeAudit(
      client,
      user.tenantId,
      user.id,
      audit,
      'WORK_ORDER_SUBMITTED',
      'WORK_ORDER',
      workOrderId,
      detail,
    );
    return detail;
  }

  async signDemand(
    user: AuthenticatedUser,
    demandId: string,
    input: SignatureInput,
    audit: RequestAuditMetadata,
  ) {
    return this.database.withTransaction(
      { tenantId: user.tenantId, userId: user.id },
      async (client) => {
        const demand = await this.repository.findDemand(client, demandId, true);
        if (!demand)
          throw error('TECHNICAL_DEMAND_NOT_FOUND', 'Demanda técnica não encontrada.', 404);
        if (text(demand, 'status') !== 'AWAITING_SIGNATURE') {
          throw error(
            'TECHNICAL_DEMAND_NOT_SIGNABLE',
            'A demanda não aceita novas assinaturas.',
            409,
          );
        }
        if (demand.demand_type === 'POST_INTERVENTION_RELEASE') {
          const linked = await this.repository.ensureWorkOrderDemandLink(
            client,
            user.tenantId,
            text(demand, 'entity_id'),
            demandId,
          );
          if (!linked) {
            throw error(
              'WORK_ORDER_VALIDATION_DEMAND_CONFLICT',
              'A demanda de validação não corresponde à OS ou a OS está vinculada a outra demanda.',
              409,
              { workOrderId: text(demand, 'entity_id'), demandId },
            );
          }
        }
        if (
          demand.demand_type === 'POST_INTERVENTION_RELEASE' &&
          !(await this.repository.canSignPostIntervention(client, text(demand, 'entity_id')))
        ) {
          throw error(
            'POST_INTERVENTION_EXECUTION_REQUIRED',
            'A liberação exige execução concluída e aguardando validação.',
            409,
          );
        }
        const context = await this.repository.validatorContext(client, user.id, demandId);
        const areaCode = context ? text(context, 'area_code') : '';
        const policy = signaturePolicy(demand, 'signature_policy');
        if (
          context?.can_sign !== true ||
          !eligibleArea(policy, areaCode)
        ) {
          const areaName = context ? text(context, 'name') : policy === 'QUALIDADE'
            ? 'Qualidade' : policy === 'SEGURANCA' ? 'Segurança' : 'Qualidade ou Segurança';
          throw error(
            'TECHNICAL_SIGNATURE_NOT_ALLOWED',
            context
              ? `A área ${areaName} não corresponde à política de assinatura desta demanda.`
              : `Não há vínculo técnico ativo com cargo assinante na área ${areaName}. Peça ao TI para atribuir a área e o cargo validador.`,
            403,
            { area: { code: areaCode || null, name: areaName }, missing: context ? ['compatible_area_policy'] : ['active_technical_assignment', 'signing_role'], policy },
          );
        }
        const requirement = await this.repository.matchingRequirement(
          client,
          demandId,
          text(context, 'technical_area_id'),
        );
        if (text(demand, 'signature_policy') !== 'QUALIDADE_OU_SEGURANCA' && !requirement) {
          throw error(
            'VALIDATOR_REQUIREMENT_NOT_FOUND',
            'Não existe requisito pendente para sua área técnica.',
            409,
          );
        }
        const declaration = input.declaration.trim();
        const meaning = input.meaning.trim();
        const signatureHash = hash({
          demandId,
          payload: demand.payload_hash_sha256,
          userId: user.id,
          areaId: context.technical_area_id,
          declaration,
          meaning,
          nonce: randomUUID(),
        });
        const signatureId = await this.repository.insertSignature(
          client,
          user.tenantId,
          demand,
          requirement?.id ?? null,
          user.id,
          audit.roleSnapshot,
          text(context, 'technical_area_id'),
          nullableRowText(context, 'technical_role_id'),
          meaning,
          declaration,
          signatureHash,
        );
        if (demand.demand_type === 'POST_INTERVENTION_RELEASE' && areaCode) {
          await this.repository.createTechnicalValidationReport(client, {
            tenantId: user.tenantId,
            signatureId,
            workOrderId: text(demand, 'entity_id'),
            reportType: areaCode === 'QUALITY' ? 'QUALITY' : 'SAFETY',
            technicalOpinion: declaration,
            attestationText: meaning,
            contentHash: signatureHash,
          });
        }
        const state = await this.repository.demandApprovalState(client, demandId);
        const approved =
          integer(state, 'completed_signature_count') >=
            integer(state, 'required_signature_count') &&
          integer(state, 'pending_requirements') === 0;
        if (demand.demand_type === 'POST_INTERVENTION_RELEASE') {
          if (approved) {
            await this.repository.retractPostInterventionNotification(
              client,
              user.tenantId,
              demandId,
            );
          } else {
            await this.repository.dismissPostInterventionNotifications(
              client,
              user.tenantId,
              demandId,
              user.id,
            );
          }
        }
        let releasedActionId: string | null = null;
        if (approved && demand.demand_type === 'POST_INTERVENTION_RELEASE') {
          await this.repository.completePostIntervention(
            client,
            demandId,
            text(demand, 'entity_id'),
          );
        } else if (approved) {
          await this.repository.approveDemand(client, demandId, text(demand, 'entity_id'));
          const approvedWorkOrder = await this.repository.findWorkOrder(
            client,
            text(demand, 'entity_id'),
            true,
          );
          if (!approvedWorkOrder) {
            throw error('WORK_ORDER_NOT_FOUND', 'Ordem de serviço não encontrada.', 404);
          }
          releasedActionId = await this.repository.releaseWorkOrder(client, approvedWorkOrder);
        }
        await this.repository.appendDemandEvent(
          client,
          user.tenantId,
          demandId,
          'SIGNED',
          user.id,
          'APPROVED',
          null,
          signatureHash,
        );
        const detail = demand.demand_type === 'POST_INTERVENTION_RELEASE'
          ? await this.requiredWorkOrderDetailForDemand(client, user, demandId)
          : await this.requiredWorkOrderDetail(client, text(demand, 'entity_id'), user);
        await this.repository.writeAudit(
          client,
          user.tenantId,
          user.id,
          audit,
          'TECHNICAL_SIGNATURE_RECORDED',
          'TECHNICAL_DEMAND',
          demandId,
          {
            signature_hash: signatureHash,
            aprovada: approved,
            liberada_automaticamente: approved,
            acao_id: releasedActionId,
          },
        );
        return detail;
      },
    );
  }

  async requestChanges(
    user: AuthenticatedUser,
    demandId: string,
    reason: string,
    audit: RequestAuditMetadata,
  ) {
    return this.database.withTransaction(
      { tenantId: user.tenantId, userId: user.id },
      async (client) => {
        const demand = await this.repository.findDemand(client, demandId, true);
        if (!demand)
          throw error('TECHNICAL_DEMAND_NOT_FOUND', 'Demanda técnica não encontrada.', 404);
        if (
          ![
            'AWAITING_SIGNATURE',
            'IN_TECHNICAL_REVIEW',
            ...(demand.demand_type === 'POST_INTERVENTION_RELEASE' ? ['OPEN'] : []),
          ].includes(text(demand, 'status'))
        ) {
          throw error(
            'TECHNICAL_DEMAND_NOT_REVIEWABLE',
            'A demanda não aceita solicitação de ajustes.',
            409,
          );
        }
        const context = await this.repository.validatorContext(client, user.id, demandId);
        const policy = signaturePolicy(demand, 'signature_policy');
        if (
          !context ||
          context.can_sign !== true ||
          !eligibleArea(policy, text(context, 'area_code'))
        ) {
          const areaName = context ? text(context, 'name') : policy === 'QUALIDADE'
            ? 'Qualidade' : policy === 'SEGURANCA' ? 'Segurança' : 'Qualidade ou Segurança';
          throw error(
            'TECHNICAL_REVIEW_NOT_ALLOWED',
            context
              ? `A área ${areaName} não está autorizada a revisar esta demanda.`
              : `Não há vínculo técnico assinante ativo para revisar como ${areaName}. Peça ao TI para atribuir a área e o cargo assinante.`,
            403,
            { area: { code: context ? text(context, 'area_code') : null, name: areaName }, missing: context ? (context.can_sign === true ? ['compatible_area_policy'] : ['signing_role']) : ['active_technical_assignment'], policy },
          );
        }
        if (
          demand.demand_type === 'POST_INTERVENTION_RELEASE' &&
          (await this.repository.hasActiveWorkOrderExecution(client, text(demand, 'entity_id')))
        ) {
          throw error(
            'WORK_ORDER_EXECUTION_ACTIVE',
            'A execução em andamento deve ser encerrada antes de corrigir a ordem.',
            409,
          );
        }
        const normalizedReason = reason.trim();
        await this.repository.requestChanges(client, demandId, text(demand, 'entity_id'));
        if (demand.demand_type === 'POST_INTERVENTION_RELEASE') {
          await this.repository.retractPostInterventionNotification(
            client,
            user.tenantId,
            demandId,
          );
        }
        await this.repository.appendDemandEvent(
          client,
          user.tenantId,
          demandId,
          'CHANGES_REQUESTED',
          user.id,
          'CHANGES_REQUESTED',
          normalizedReason,
          hash({ demandId, normalizedReason }),
        );
        await this.repository.notifyPcmOfWorkOrderChangesRequested(
          client,
          user.tenantId,
          demandId,
          text(demand, 'entity_id'),
          normalizedReason,
        );
        const detail = demand.demand_type === 'POST_INTERVENTION_RELEASE'
          ? await this.requiredWorkOrderDetailForDemand(client, user, demandId)
          : await this.requiredWorkOrderDetail(client, text(demand, 'entity_id'), user);
        await this.repository.writeAudit(
          client,
          user.tenantId,
          user.id,
          audit,
          'WORK_ORDER_CHANGES_REQUESTED',
          'TECHNICAL_DEMAND',
          demandId,
          { motivo: normalizedReason },
        );
        return detail;
      },
    );
  }

  async requestWorkOrderUpdate(
    user: AuthenticatedUser,
    workOrderId: string,
    message: string,
    audit: RequestAuditMetadata,
  ) {
    const normalized = message.trim();
    if (normalized.length < 10)
      throw error(
        'FOLLOWUP_MESSAGE_REQUIRED',
        'Descreva a solicitação com pelo menos 10 caracteres.',
        400,
      );
    return this.database.withTransaction(
      { tenantId: user.tenantId, userId: user.id },
      async (client) => {
        const order = await this.repository.findWorkOrder(client, workOrderId, true);
        if (!order) throw error('WORK_ORDER_NOT_FOUND', 'Ordem de serviço não encontrada.', 404);
        if (['COMPLETED', 'CANCELLED'].includes(text(order, 'status')))
          throw error('WORK_ORDER_CLOSED', 'A ordem já foi encerrada.', 409);
        const recipients = await client.query<{ user_id: string }>(
          `SELECT DISTINCT candidate.user_id FROM (
          SELECT execution.operator_id AS user_id FROM maintenance.executions execution
          WHERE execution.work_order_id=$1 AND execution.status IN ('OPEN','IN_PROGRESS','PAUSED','BLOCKED')
          UNION SELECT responsible_id FROM maintenance.work_orders WHERE id=$1
          UNION SELECT responsible_id FROM maintenance.work_order_actions WHERE work_order_id=$1
        ) candidate JOIN iam.users account ON account.id=candidate.user_id
        WHERE account.deleted_at IS NULL AND account.tenant_id=$2`,
          [workOrderId, user.tenantId],
        );
        if (!recipients.rows.length)
          throw error(
            'FOLLOWUP_NO_RECIPIENT',
            'Atribua um responsável ou aguarde um técnico assumir a ordem antes de solicitar uma atualização.',
            409,
          );
        const action = await client.query<{ id: string }>(
          'SELECT id FROM maintenance.work_order_actions WHERE work_order_id=$1 ORDER BY updated_at DESC,id DESC LIMIT 1',
          [workOrderId],
        );
        const actionId = action.rows[0]?.id;
        const code = nullableRowText(order, 'operational_code') ?? text(order, 'code');
        const notification = await client.query<{ id: string }>(
          `INSERT INTO workflow.notifications (tenant_id,notification_type,title,message,entity_type,entity_id,priority,action_route,action_payload,audience)
        VALUES ($1,'PCM_WORK_ORDER_FOLLOWUP',$2,$3,$8,$4,'HIGH',$5,$6::jsonb,$7::jsonb) RETURNING id`,
          [
            user.tenantId,
            `Atualização solicitada · ${code}`,
            normalized,
            actionId ?? workOrderId,
            '/home',
            JSON.stringify({ workOrderId, actionId }),
            JSON.stringify({ userIds: recipients.rows.map((row) => row.user_id) }),
            actionId ? 'WORK_ORDER_ACTION' : 'WORK_ORDER',
          ],
        );
        const notificationId = notification.rows[0]?.id;
        if (!notificationId)
          throw new Error('A solicitação de atualização não gerou uma notificação.');
        for (const recipient of recipients.rows)
          await client.query(
            `INSERT INTO workflow.notification_recipients (tenant_id,notification_id,user_id,delivery_status,delivered_at,last_notified_at,delivery_attempts)
         VALUES ($1,$2,$3,'DELIVERED',clock_timestamp(),clock_timestamp(),1)`,
            [user.tenantId, notificationId, recipient.user_id],
          );
        await this.repository.writeAudit(
          client,
          user.tenantId,
          user.id,
          audit,
          'WORK_ORDER_UPDATE_REQUESTED',
          'WORK_ORDER',
          workOrderId,
          { message: normalized, recipients: recipients.rows.map((row) => row.user_id) },
        );
        return { sent: true, recipients: recipients.rows.length };
      },
    );
  }

  async releaseWorkOrder(
    user: AuthenticatedUser,
    workOrderId: string,
    audit: RequestAuditMetadata,
  ) {
    return this.database.withTransaction(
      { tenantId: user.tenantId, userId: user.id },
      async (client) => {
        const workOrder = await this.repository.findWorkOrder(client, workOrderId, true);
        if (!workOrder)
          throw error('WORK_ORDER_NOT_FOUND', 'Ordem de serviço não encontrada.', 404);
        return this.releaseApprovedWorkOrder(client, user, workOrder, audit);
      },
    );
  }

  private async releaseDecidedRequest(
    client: PoolClient,
    user: AuthenticatedUser,
    order: OperationsRow,
    decision: 'RELEASE' | 'VERIFY',
    audit: RequestAuditMetadata,
  ) {
    const workOrderId = text(order, 'id');
    const analysis = order.technical_analysis as Record<string, unknown> | null;
    if (decision === 'VERIFY' && analysis?.pcm_decision !== 'VERIFY') {
      throw error(
        'PCM_REQUEST_ALREADY_CONVERTED',
        'A solicitação já possui uma OS. Use a decisão de liberação para manter o vínculo existente.',
        409,
      );
    }
    if (
      order.released_at &&
      ['RELEASED', 'IN_PROGRESS', 'COMPLETED', 'IN_TECHNICAL_REVIEW'].includes(
        text(order, 'status'),
      )
    ) {
      return this.requiredWorkOrderDetail(client, workOrderId, user);
    }
    if (text(order, 'status') === 'DRAFT') {
      await this.prepareWorkOrderReview(
        client,
        user,
        order,
        {
          signaturePolicy: 'QUALIDADE_OU_SEGURANCA',
          requiredSignatures: 1,
          firstResponseDueAt: null,
          resolutionDueAt: null,
        },
        audit,
      );
      const approvedOrder = await this.repository.findWorkOrder(client, workOrderId, true);
      if (!approvedOrder)
        throw error('WORK_ORDER_NOT_FOUND', 'Ordem de serviço não encontrada.', 404);
      order = approvedOrder;
    }
    return this.releaseApprovedWorkOrder(client, user, order, audit, true);
  }

  private async releaseApprovedWorkOrder(
    client: PoolClient,
    user: AuthenticatedUser,
    workOrder: OperationsRow,
    audit: RequestAuditMetadata,
    requireEligibleTechnician = false,
  ) {
    const workOrderId = text(workOrder, 'id');
    if (['RELEASED', 'IN_PROGRESS', 'COMPLETED', 'IN_TECHNICAL_REVIEW'].includes(text(workOrder, 'status'))) {
      const existingAction = await this.repository.findActionByWorkOrder(client, workOrderId);
      if (!existingAction) {
        throw error(
          'WORK_ORDER_RELEASE_CONTRACT_BROKEN',
          'A OS consta liberada, mas não existe a ação de execução vinculada. Verifique o contrato de liberação.',
          409,
          { field: 'maintenance.work_order_actions.origin', work_order_id: workOrderId },
        );
      }
      return this.requiredWorkOrderDetail(client, workOrderId, user);
    }
    if (text(workOrder, 'status') !== 'APPROVED') {
      throw error(
        'WORK_ORDER_NOT_APPROVED',
        'Somente uma OS tecnicamente aprovada pode ser liberada.',
        409,
      );
    }
    let actionId: string;
    try {
      actionId = await this.repository.releaseWorkOrder(client, workOrder);
    } catch (cause) {
      const databaseError = isRecord(cause) ? cause : {};
      const pgCode = typeof databaseError.code === 'string' ? databaseError.code : '';
      if (['23502', '23503', '23505', '23514', '42703', '42P01'].includes(pgCode)) {
        const field = typeof databaseError.column === 'string'
          ? databaseError.column
          : typeof databaseError.constraint === 'string'
            ? databaseError.constraint
            : typeof databaseError.table === 'string'
              ? databaseError.table
              : 'maintenance.work_orders';
        throw error(
          'WORK_ORDER_RELEASE_CONTRACT_VIOLATION',
          `A liberação da OS violou o contrato do banco no campo ${field}. Nenhuma alteração foi confirmada.`,
          409,
          {
            field,
            contract: 'work_order_release',
            sqlstate: pgCode,
            schema: databaseError.schema ?? null,
            table: databaseError.table ?? null,
            constraint: databaseError.constraint ?? null,
          },
        );
      }
      throw cause;
    }
    const notifiedTechnicians = await this.repository.notifyTechniciansOfReleasedAction(
      client,
      user.tenantId,
      actionId,
    );
    if (requireEligibleTechnician && notifiedTechnicians === 0) {
      const analysis = isRecord(workOrder.technical_analysis) ? workOrder.technical_analysis : {};
      const specialty = typeof analysis.especialidade === 'string' && analysis.especialidade.trim()
        ? analysis.especialidade.trim()
        : 'especialidade técnica não definida';
      const sector = typeof workOrder.setor_nome === 'string' && workOrder.setor_nome.trim()
        ? workOrder.setor_nome.trim()
        : 'setor não informado';
      throw error(
        'WORK_ORDER_NO_ELIGIBLE_TECHNICIAN',
        `A OS não foi liberada: nenhum técnico ativo tem a especialidade “${specialty}” e escopo no setor “${sector}”. Ajuste cargos, especialidades e escopo no TI.`,
        409,
        { especialidade: specialty, setor: sector, faltante: ['tecnico_especialista_com_escopo'] },
      );
    }
    await notifySharedObservers(client, user.tenantId, workOrderId, 'RELEASED');
    const detail = await this.requiredWorkOrderDetail(client, workOrderId, user);
    await this.repository.writeAudit(
      client,
      user.tenantId,
      user.id,
      audit,
      'WORK_ORDER_RELEASED',
      'WORK_ORDER',
      workOrderId,
      { acao_id: actionId, ordem: detail, tecnicos_notificados: notifiedTechnicians },
    );
    return detail;
  }

  async listOperatorActions(user: AuthenticatedUser, limit: number, history = false) {
    return this.database.withTransaction(
      { tenantId: user.tenantId, userId: user.id, readOnly: true },
      async (client) => {
        const technicianQueue = user.roles.includes('TECNICO');
        if (
          technicianQueue &&
          !(await this.repository.canJoinTenantTechnicianQueue(client, user.id))
        ) {
          throw error(
            'TECHNICIAN_PROFILE_NOT_CONFIGURED',
            'O perfil técnico está sem uma área técnica ativa.',
            403,
          );
        }
        return {
          itens: await this.repository.listOperatorActions(
            client,
            user.id,
            limit,
            history,
            technicianQueue && !history,
          ),
          limite: limit,
        };
      },
    );
  }

  async listMaintenanceActions(user: AuthenticatedUser, query: MaintenanceActionListQuery) {
    return this.database.withTransaction(
      { tenantId: user.tenantId, userId: user.id, readOnly: true },
      async (client) => {
        const actions = await this.repository.listMaintenanceActions(
          client,
          query,
          user.id,
          !user.capabilities.includes('maintenance.work-orders.review'),
        );
        return { total: actions.length, acoes: actions, limite: query.limit };
      },
    );
  }

  async listActiveTechnicians(user: AuthenticatedUser) {
    return this.database.withTransaction(
      { tenantId: user.tenantId, userId: user.id, readOnly: true },
      async (client) => ({ tecnicos: await this.repository.listActiveTechnicians(client) }),
    );
  }

  async listWorkOrderSpecialties(user: AuthenticatedUser) {
    return this.database.withTransaction(
      { tenantId: user.tenantId, userId: user.id, readOnly: true },
      async (client) => {
        const catalog = await this.repository.listTechnicalAreasAndRoles(client);
        const areas = new Map(catalog.areas.map((area) => [
          String(area.id),
          { name: String(area.nome ?? ''), isValidation: area.area_validacao === true },
        ]));
        const specialties = catalog.roles
          .filter((role) => {
            const area = areas.get(String(role.area_id ?? ''));
            return Boolean(area && !area.isValidation && typeof role.nome === 'string' && role.nome.trim());
          })
          .map((role) => ({
            id: String(role.id),
            nome: String(role.nome).trim(),
            area_nome: areas.get(String(role.area_id))?.name ?? '',
          }))
          .sort((left, right) => left.area_nome.localeCompare(right.area_nome, 'pt-BR') || left.nome.localeCompare(right.nome, 'pt-BR'));
        return { especialidades: specialties };
      },
    );
  }

  assignMaintenanceAction(
    user: AuthenticatedUser,
    actionId: string,
    technicianId: string,
    supportTechnicianIds: readonly string[],
    audit: RequestAuditMetadata,
  ): Promise<Record<string, unknown>> {
    void user;
    void actionId;
    void technicianId;
    void supportTechnicianIds;
    void audit;
    throw error(
      'MAINTENANCE_ACTION_ASSIGNMENT_DISABLED',
      'A atribuição manual foi substituída pelo claim do técnico elegível.',
      409,
    );
    /*
    return this.database.withTransaction(
      { tenantId: user.tenantId, userId: user.id },
      async (client) => {
        const action = await this.repository.findAction(client, actionId, true);
        if (!action) throw error('MAINTENANCE_ACTION_NOT_FOUND', 'Ação operacional não encontrada.', 404);
        if (text(action, 'status') !== 'READY') {
          throw error('MAINTENANCE_ACTION_NOT_ASSIGNABLE', 'Somente uma ação pronta pode receber técnico.', 409);
        }
        const team = [technicianId, ...supportTechnicianIds];
        if (team.length > 4 || new Set(team).size !== team.length) {
          throw error('MAINTENANCE_TEAM_INVALID', 'A equipe deve ter um líder e até três técnicos de apoio distintos.', 422);
        }
        if (!(await this.repository.activeTechnicianExists(client, technicianId))) {
          throw error('MAINTENANCE_TECHNICIAN_INVALID', 'O responsável deve ser um técnico ativo.', 422);
        }
        for (const supportId of supportTechnicianIds) {
          if (!(await this.repository.activeTechnicianExists(client, supportId))) {
            throw error('MAINTENANCE_TECHNICIAN_INVALID', 'Os técnicos de apoio devem estar ativos.', 422);
          }
        }
        await this.repository.assignAction(client, actionId, technicianId, supportTechnicianIds);
        const detail = await this.repository.getOperatorActionDetail(client, actionId);
        if (!detail) throw error('MAINTENANCE_ACTION_NOT_FOUND', 'Ação operacional não encontrada.', 404);
        await this.repository.writeAudit(
          client, user.tenantId, user.id, audit,
          'MAINTENANCE_ACTION_ASSIGNED', 'WORK_ORDER_ACTION', actionId,
          { responsavel_id: technicianId, tecnicos_apoio_ids: supportTechnicianIds, acao: detail },
        );
        return detail;
      },
    );
    */
  }

  async getMaintenanceAction(user: AuthenticatedUser, actionId: string) {
    return this.database.withTransaction(
      { tenantId: user.tenantId, userId: user.id, readOnly: true },
      async (client) => {
        const action = await this.repository.getOperatorActionDetail(client, actionId);
        if (!action) throw error('MAINTENANCE_ACTION_NOT_FOUND', 'Ação não encontrada.', 404);
        if (
          !user.capabilities.includes('maintenance.work-orders.review') &&
          !(await this.canAccessOperationalAction(client, actionId, user))
        ) {
          throw error('MAINTENANCE_ACTION_NOT_FOUND', 'Ação não encontrada.', 404);
        }
        const executionId = typeof action.execucao_id === 'string' ? action.execucao_id : null;
        const execution = executionId
          ? await this.repository.getExecutionDetail(client, executionId)
          : null;
        return {
          acao: {
            ...action,
            papel_na_equipe: action.responsavel_id === user.id ? 'LIDER' : 'APOIO',
          },
          execucao: execution,
        };
      },
    );
  }

  async getOperatorAction(user: AuthenticatedUser, actionId: string) {
    return this.database.withTransaction(
      { tenantId: user.tenantId, userId: user.id, readOnly: true },
      async (client) => {
        const action = await this.repository.getOperatorActionDetail(client, actionId);
        if (!action || !(await this.operatorCanSeeAction(client, action, user))) {
          throw error('OPERATOR_ACTION_NOT_FOUND', 'Ação operacional não encontrada.', 404);
        }
        const executionId = typeof action.execucao_id === 'string' ? action.execucao_id : null;
        const execution = executionId
          ? await this.requiredExecutionDetail(client, executionId)
          : null;
        const participation = await this.repository.findActionParticipant(
          client,
          actionId,
          user.id,
        );
        const technicians = participation
          ? await this.repository.listActiveTechnicians(
              client,
              user.roles.includes('TECNICO') ? undefined : actionId,
              user.id,
            )
          : [];
        return {
          acao: {
            ...action,
            papel_na_equipe:
              participation?.participant_role === 'PRIMARY'
                ? 'PRINCIPAL'
                : participation?.participant_role === 'COLLABORATOR'
                  ? 'COLABORADOR'
                  : null,
            participacao_status: participation?.invitation_status ?? null,
          },
          execucao: execution,
          participantes: await this.repository.listActionParticipants(client, actionId, user.id),
          tecnicos_elegiveis: technicians,
        };
      },
    );
  }

  async startOperatorAction(
    user: AuthenticatedUser,
    actionId: string,
    stopMode: ExecutionStopMode,
    audit: RequestAuditMetadata,
  ) {
    return this.database.withTransaction(
      { tenantId: user.tenantId, userId: user.id },
      async (client) => {
        const action = await this.repository.findAction(client, actionId, true);
        if (!action) {
          throw error('OPERATOR_ACTION_NOT_FOUND', 'Ação operacional não encontrada.', 404);
        }
        const actionStatus = text(action, 'status');
        if (!(await this.canAccessOperationalAction(client, actionId, user))) {
          throw error('OPERATOR_ACTION_NOT_FOUND', 'Ação operacional não encontrada.', 404);
        }
        const primary = await this.repository.findActionParticipant(client, actionId, user.id);
        if (primary?.participant_role !== 'PRIMARY' || primary.invitation_status !== 'PRIMARY') {
          throw error(
            'EXECUTION_PRIMARY_REQUIRED',
            'Somente o técnico principal pode iniciar a execução.',
            403,
          );
        }
        let execution = await this.repository.findExecutionByAction(client, actionId, true);
        if (actionStatus === 'READY') {
          if (execution && !['COMPLETED', 'CANCELLED'].includes(text(execution, 'status'))) {
            throw error(
              'OPERATOR_ACTION_EXECUTION_CONFLICT',
              'A ação possui uma execução incompatível com seu estado atual.',
              409,
            );
          }
          const actionDetail = await this.repository.getOperatorActionDetail(client, actionId);
          const checklist = Array.isArray(actionDetail?.checklist_itens)
            ? actionDetail.checklist_itens
            : [];
          if (checklist.length === 0) {
            throw error(
              'OPERATOR_ACTION_WITHOUT_CHECKLIST',
              'A ação não pode ser iniciada sem checklist publicado e com etapas ativas.',
              422,
            );
          }
          const executionId = randomUUID();
          await this.repository.createExecution(
            client,
            user.tenantId,
            executionId,
            action,
            user.id,
          );
          await this.repository.setActionParticipantsExecution(
            client,
            user.tenantId,
            actionId,
            executionId,
          );
          execution = await this.repository.findExecution(client, executionId, true);
        } else if (actionStatus !== 'IN_PROGRESS') {
          throw error(
            'OPERATOR_ACTION_NOT_EXECUTABLE',
            'A ação não está disponível para início ou retomada.',
            409,
          );
        }

        if (!execution) {
          throw error(
            'OPERATOR_ACTION_EXECUTION_MISSING',
            'A ação em andamento não possui uma execução válida.',
            409,
          );
        }
        if (execution.operator_id !== user.id) {
          throw error(
            'EXECUTION_OWNERSHIP_REQUIRED',
            'Somente o Operador responsável pode retomar esta execução.',
            403,
          );
        }

        const executionStatus = text(execution, 'status');
        const alreadyStarted = executionStatus === 'IN_PROGRESS';
        if (executionStatus === 'OPEN') {
          await this.repository.startExecution(client, execution.id, stopMode);
          await notifySharedObservers(
            client,
            user.tenantId,
            text(execution, 'work_order_id'),
            'STARTED',
          );
          await this.repository.openParticipantWorkInterval(
            client,
            user.tenantId,
            execution.id,
            user.id,
          );
          if (stopMode === 'STOPPED') {
            await this.repository.openEquipmentStopForExecution(
              client,
              user.tenantId,
              user.id,
              execution.id,
            );
          }
        } else if (!alreadyStarted) {
          throw error(
            'EXECUTION_NOT_STARTABLE',
            'A execução não está em um estado que permita início ou retomada.',
            409,
          );
        }

        const detail = await this.requiredExecutionDetail(client, execution.id);
        if (!alreadyStarted) {
          await this.repository.writeAudit(
            client,
            user.tenantId,
            user.id,
            audit,
            'OPERATOR_ACTION_STARTED',
            'EXECUTION',
            execution.id,
            detail,
          );
        }
        return { iniciada: true, ja_iniciada: alreadyStarted, execucao: detail };
      },
    );
  }

  async saveOperatorResponses(
    user: AuthenticatedUser,
    actionId: string,
    inputs: readonly ExecutionBatchItemInput[],
    audit: RequestAuditMetadata,
  ) {
    return this.database.withTransaction(
      { tenantId: user.tenantId, userId: user.id },
      async (client) => {
        const { execution } = await this.ownedActionExecution(client, actionId, user, true);
        const primary = await this.repository.findActionParticipant(client, actionId, user.id);
        if (primary?.participant_role !== 'PRIMARY')
          throw error(
            'EXECUTION_PRIMARY_REQUIRED',
            'Somente o técnico principal pode concluir a OS.',
            403,
          );
        if (text(execution, 'status') !== 'IN_PROGRESS') {
          throw error(
            'EXECUTION_NOT_IN_PROGRESS',
            'Inicie a execução antes de responder o checklist.',
            409,
          );
        }
        await this.requireOpenParticipantSession(client, user.tenantId, execution.id, user.id);
        const uniqueIds = new Set(inputs.map((item) => item.itemId));
        if (uniqueIds.size !== inputs.length) {
          throw error(
            'EXECUTION_BATCH_DUPLICATE_ITEM',
            'O mesmo item não pode aparecer duas vezes no lote.',
            422,
          );
        }

        const saved: Readonly<Record<string, unknown>>[] = [];
        for (const input of inputs) {
          const item = await this.repository.findExecutionItem(
            client,
            execution.id,
            input.itemId,
            true,
          );
          if (!item) {
            throw error(
              'EXECUTION_ITEM_NOT_FOUND',
              'Uma das etapas informadas não pertence à execução.',
              404,
              { item_id: input.itemId },
            );
          }
          const response = this.normalizeBatchResponse(item, input);
          const validation = this.validateResponse(item, response);
          await this.repository.answerExecutionItem(
            client,
            input.itemId,
            user.id,
            response,
            validation.status,
            validation.compliant,
            validation.message,
          );
          if (item.parameter_definition_id !== null && response.numberValue !== null) {
            await this.repository.insertParameterReading(
              client,
              user.tenantId,
              execution.id,
              item,
              user.id,
              response.numberValue,
              validation.classification,
            );
          }
          saved.push({
            item_id: input.itemId,
            status: validation.status,
            conforme: validation.compliant,
            mensagem_validacao: validation.message,
          });
        }

        const detail = await this.requiredExecutionDetail(client, execution.id);
        await this.repository.writeAudit(
          client,
          user.tenantId,
          user.id,
          audit,
          'EXECUTION_RESPONSES_SAVED',
          'EXECUTION',
          execution.id,
          { quantidade: saved.length, itens: saved },
        );
        return {
          acao_id: actionId,
          execucao_id: execution.id,
          salvos: saved,
          quantidade_salva: saved.length,
          execucao: detail,
        };
      },
    );
  }

  async listOperatorMaterials(user: AuthenticatedUser, actionId: string) {
    return this.database.withTransaction(
      { tenantId: user.tenantId, userId: user.id, readOnly: true },
      async (client) => {
        const action = await this.repository.getOperatorActionDetail(client, actionId);
        if (!action || !(await this.operatorCanSeeAction(client, action, user))) {
          throw error('OPERATOR_ACTION_NOT_FOUND', 'Ação operacional não encontrada.', 404);
        }
        return { materiais: await this.repository.listConsumableMaterials(client) };
      },
    );
  }

  async consumeOperatorMaterial(
    user: AuthenticatedUser,
    actionId: string,
    input: MaterialConsumptionInput,
    audit: RequestAuditMetadata,
  ) {
    return this.database.withTransaction(
      { tenantId: user.tenantId, userId: user.id },
      async (client) => {
        const { action, execution } = await this.ownedActionExecution(client, actionId, user, true);
        if (text(execution, 'status') !== 'IN_PROGRESS') {
          throw error(
            'EXECUTION_NOT_IN_PROGRESS',
            'Inicie a execução antes de registrar a saída de material.',
            409,
          );
        }
        await this.requireOpenParticipantSession(client, user.tenantId, execution.id, user.id);
        const material = await this.repository.findConsumableMaterial(
          client,
          input.materialId,
          true,
        );
        if (!material)
          throw error('MATERIAL_NOT_FOUND', 'Material não encontrado ou inativo.', 404);
        const stock = Number(material.estoque_atual);
        if (!Number.isFinite(stock) || stock < input.quantity) {
          throw error(
            'MATERIAL_INSUFFICIENT_STOCK',
            'Estoque insuficiente para registrar esta saída.',
            409,
            {
              disponivel: Number.isFinite(stock) ? stock : 0,
              solicitado: input.quantity,
            },
          );
        }
        const consumed = await this.repository.consumeMaterial(
          client,
          user.tenantId,
          execution,
          material,
          user.id,
          input,
        );
        const detail = await this.requiredExecutionDetail(client, execution.id);
        await this.repository.writeHistory(
          client,
          user.tenantId,
          action,
          execution.id,
          user.id,
          audit.roleSnapshot,
          'MATERIAL_CONSUMED',
          `Saída de material ${text(consumed, 'sku_snapshot')} registrada na execução.`,
          {
            material_usage_id: consumed.id,
            material_id: consumed.material_id,
            sku: consumed.sku_snapshot,
            material: consumed.friendly_name_snapshot ?? consumed.material_name_snapshot,
            quantidade: consumed.quantity,
            unidade: consumed.unit,
            valor_unitario: consumed.unit_cost,
            valor_total: consumed.total_cost,
            observacao: consumed.observation,
          },
        );
        await this.repository.writeAudit(
          client,
          user.tenantId,
          user.id,
          audit,
          'MAINTENANCE_MATERIAL_CONSUMED',
          'MATERIAL_USAGE',
          consumed.id,
          consumed,
        );
        return { consumo: consumed, execucao: detail };
      },
    );
  }

  async validateOperatorActionCompletion(user: AuthenticatedUser, actionId: string) {
    return this.database.withTransaction(
      { tenantId: user.tenantId, userId: user.id, readOnly: true },
      async (client) => {
        const { execution } = await this.ownedActionExecution(client, actionId, user, false);
        const blockers = await this.repository.blockingExecutionItems(client, execution.id);
        const detail = await this.requiredExecutionDetail(client, execution.id);
        return this.completionState(execution, blockers, detail);
      },
    );
  }

  async completeOperatorAction(
    user: AuthenticatedUser,
    actionId: string,
    input: CompletionInput,
    audit: RequestAuditMetadata,
  ) {
    return this.database.withTransaction(
      { tenantId: user.tenantId, userId: user.id },
      async (client) => {
        const { action, execution } = await this.ownedActionExecution(client, actionId, user, true);
        const primary = await this.repository.findActionParticipant(client, actionId, user.id);
        if (primary?.participant_role !== 'PRIMARY')
          throw error(
            'EXECUTION_PRIMARY_REQUIRED',
            'Somente o técnico principal pode concluir a OS.',
            403,
          );
        if (text(execution, 'status') !== 'IN_PROGRESS') {
          throw error(
            'EXECUTION_NOT_IN_PROGRESS',
            'Somente uma execução em andamento pode ser concluída.',
            409,
          );
        }
        await this.requireOpenParticipantSession(client, user.tenantId, execution.id, user.id);
        const blockers = await this.repository.blockingExecutionItems(client, execution.id);
        const state = this.completionState(
          execution,
          blockers,
          await this.requiredExecutionDetail(client, execution.id),
        );
        if (!state.pode_concluir) {
          throw error(
            'EXECUTION_HAS_BLOCKERS',
            'Respostas, evidências ou não conformidades ainda bloqueiam a conclusão.',
            409,
            state,
          );
        }
        await this.saveExecutionSupportTechnicians(
          client,
          user,
          execution,
          input.supportTechnicianIds ?? [],
        );
        await this.recordExecutionSupportTechnicians(
          client,
          user,
          execution,
          input.supportTechnicianIds ?? [],
          audit.roleSnapshot,
        );
        await this.repository.completeExecution(
          client,
          execution,
          this.normalizeCompletion(input, action),
        );
        await this.repository.closeAllParticipantWorkIntervals(
          client,
          user.tenantId,
          execution.id,
          'COMPLETED',
        );
        if (text(execution, 'execution_stop_mode') === 'STOPPED') {
          await this.repository.completeEquipmentStopForExecution(client, execution.id, user.id);
        }
        const detail = await this.requiredExecutionDetail(client, execution.id);
        await this.repository.writeAudit(
          client,
          user.tenantId,
          user.id,
          audit,
          'OPERATOR_ACTION_COMPLETED',
          'EXECUTION',
          execution.id,
          detail,
        );
        return { finalizada: true, acao_id: actionId, execucao: detail };
      },
    );
  }

  async reviewMaintenanceAction(
    user: AuthenticatedUser,
    actionId: string,
    input: ActionReviewInput,
    audit: RequestAuditMetadata,
  ) {
    const comment = input.comment.trim();
    return this.database.withTransaction(
      { tenantId: user.tenantId, userId: user.id },
      async (client) => {
        const action = await this.repository.findAction(client, actionId, true);
        if (!action) {
          throw error('MAINTENANCE_ACTION_NOT_FOUND', 'Acao operacional nao encontrada.', 404);
        }
        const status = text(action, 'status');
        const terminalStatus = input.decision === 'APPROVE' ? 'COMPLETED' : 'READY';
        if (status === terminalStatus) {
          return {
            validated: true,
            already_validated: true,
            acao_id: actionId,
            decisao: input.decision === 'APPROVE' ? 'APROVAR' : 'REPROVAR',
            status: terminalStatus,
          };
        }
        if (status !== 'PENDING') {
          throw error(
            'MAINTENANCE_ACTION_NOT_AWAITING_REVIEW',
            `A acao nao esta aguardando validacao. Status atual: ${status}.`,
            409,
          );
        }
        const execution = await this.repository.findExecutionByAction(client, actionId, true);
        if (!execution || text(execution, 'status') !== 'COMPLETED') {
          throw error(
            'MAINTENANCE_ACTION_EXECUTION_INCOMPLETE',
            'A validacao exige uma execucao concluida e rastreavel.',
            409,
          );
        }
        const blockers = await this.repository.blockingExecutionItems(client, execution.id);
        const detail = await this.requiredExecutionDetail(client, execution.id);
        const completion = this.completionState(execution, blockers, detail);
        if (
          completion.respostas_pendentes > 0 ||
          completion.evidencias_pendentes > 0 ||
          completion.nao_conformes_bloqueantes > 0 ||
          completion.pendencias_peca_impeditivas > 0
        ) {
          throw error(
            'MAINTENANCE_ACTION_REVIEW_BLOCKED',
            'A execucao possui respostas ou evidencias obrigatorias pendentes.',
            409,
            completion,
          );
        }

        if (
          await this.repository.hasPendingPostIntervention(client, text(action, 'work_order_id'))
        ) {
          throw error(
            'POST_INTERVENTION_SIGNATURES_REQUIRED',
            'Esta preventiva exige as assinaturas de liberação pós-intervenção.',
            409,
          );
        }
        await this.repository.reviewCompletedAction(client, action, execution, input.decision);
        const result = {
          validated: true,
          already_validated: false,
          acao_id: actionId,
          execucao_id: execution.id,
          decisao: input.decision === 'APPROVE' ? 'APROVAR' : 'REPROVAR',
          status: terminalStatus,
          comentario: comment,
        };
        await this.repository.writeHistory(
          client,
          user.tenantId,
          action,
          execution.id,
          user.id,
          audit.roleSnapshot,
          input.decision === 'APPROVE' ? 'ACTION_REVIEW_APPROVED' : 'ACTION_REVIEW_REJECTED',
          input.decision === 'APPROVE'
            ? 'Execucao aprovada pelo filtro tecnico.'
            : 'Execucao devolvida para nova realizacao pelo Operador.',
          { comentario: comment, decisao: input.decision },
        );
        await this.repository.writeAudit(
          client,
          user.tenantId,
          user.id,
          audit,
          input.decision === 'APPROVE'
            ? 'MAINTENANCE_ACTION_REVIEW_APPROVED'
            : 'MAINTENANCE_ACTION_REVIEW_REJECTED',
          'WORK_ORDER_ACTION',
          actionId,
          result,
        );
        return result;
      },
    );
  }

  async assumeAction(user: AuthenticatedUser, actionId: string, audit: RequestAuditMetadata) {
    return this.database.withTransaction(
      { tenantId: user.tenantId, userId: user.id },
      async (client) => {
        const action = await this.repository.findAction(client, actionId, true);
        if (!action)
          throw error('OPERATOR_ACTION_NOT_FOUND', 'Ação operacional não encontrada.', 404);
        if (text(action, 'status') !== 'READY')
          throw error('OPERATOR_ACTION_NOT_READY', 'A ação não está disponível para assumir.', 409);
        if (
          !(await this.canAccessOperationalAction(client, actionId, user)) ||
          !(await this.repository.canJoinTenantTechnicianQueue(client, user.id))
        ) {
          throw error('OPERATOR_ACTION_NOT_FOUND', 'Ação operacional não encontrada.', 404);
        }
        const existing = await this.repository.findPrimaryParticipant(client, actionId);
        if (existing) {
          if (existing.user_id !== user.id)
            throw error('OPERATOR_ACTION_CLAIMED', 'A OS já foi assumida por outro técnico.', 409);
          return { action_id: actionId, responsavel_id: user.id, ja_assumida: true };
        }
        try {
          await this.repository.claimAction(client, user.tenantId, actionId, user.id);
        } catch (cause) {
          if (cause instanceof Error && cause.message === 'ACTION_CLAIM_CONFLICT') {
            throw error('OPERATOR_ACTION_CLAIMED', 'A OS já foi assumida por outro técnico.', 409);
          }
          throw cause;
        }
        const detail = await this.repository.getOperatorActionDetail(client, actionId);
        if (!detail) throw error('OPERATOR_ACTION_NOT_FOUND', 'Ação não encontrada.', 404);
        await this.repository.writeAudit(
          client,
          user.tenantId,
          user.id,
          audit,
          'OPERATOR_ACTION_CLAIMED',
          'WORK_ORDER_ACTION',
          actionId,
          detail,
        );
        return { ...detail, action_id: actionId, responsavel_id: user.id, ja_assumida: false };
      },
    );
  }

  async transferPausedAction(
    user: AuthenticatedUser,
    actionId: string,
    nextTechnicianId: string,
    reason: string,
    audit: RequestAuditMetadata,
  ) {
    return this.database.withTransaction(
      { tenantId: user.tenantId, userId: user.id },
      async (client) => {
        if (
          !user.roles.includes('TECNICO') ||
          !(await this.repository.canJoinTenantTechnicianQueue(client, user.id))
        ) {
          throw error(
            'TECHNICIAN_TRANSFER_FORBIDDEN',
            'Somente o técnico responsável pode transferir a OS.',
            403,
          );
        }
        const action = await this.repository.findAction(client, actionId, true);
        const execution = await this.repository.findExecutionByAction(client, actionId, true);
        const primary = await this.repository.findPrimaryParticipant(client, actionId);
        if (
          !action ||
          text(action, 'status') !== 'BLOCKED' ||
          !execution ||
          text(execution, 'status') !== 'PAUSED' ||
          execution.operator_id !== user.id ||
          primary?.user_id !== user.id
        ) {
          throw error(
            'EXECUTION_TRANSFER_NOT_AVAILABLE',
            'Pause a execução e confirme que você é o responsável antes de transferir.',
            409,
          );
        }
        if (
          nextTechnicianId === user.id ||
          !(await this.repository.canJoinTenantTechnicianQueue(client, nextTechnicianId))
        ) {
          throw error(
            'COLLABORATOR_NOT_ELIGIBLE',
            'Selecione outro técnico ativo da mesma empresa.',
            422,
          );
        }
        const normalizedReason = reason.trim();
        if (normalizedReason.length < 3) {
          throw error(
            'EXECUTION_TRANSFER_REASON_REQUIRED',
            'Informe o motivo da transferência.',
            422,
          );
        }
        await this.repository.transferPausedAction(
          client,
          user.tenantId,
          actionId,
          execution.id,
          user.id,
          nextTechnicianId,
          normalizedReason,
        );
        const detail = await this.repository.getOperatorActionDetail(client, actionId);
        if (!detail)
          throw error('OPERATOR_ACTION_NOT_FOUND', 'A OS transferida não foi encontrada.', 404);
        await this.repository.writeAudit(
          client,
          user.tenantId,
          user.id,
          audit,
          'EXECUTION_TRANSFERRED_TO_TECHNICIAN',
          'WORK_ORDER_ACTION',
          actionId,
          {
            execution_id: execution.id,
            tecnico_anterior_id: user.id,
            novo_tecnico_id: nextTechnicianId,
            justificativa: normalizedReason,
          },
        );
        return detail;
      },
    );
  }

  async getExecution(user: AuthenticatedUser, executionId: string) {
    return this.database.withTransaction(
      { tenantId: user.tenantId, userId: user.id, readOnly: true },
      async (client) => {
        const detail = await this.requiredExecutionDetail(client, executionId);
        const participant = await this.repository.findActionParticipant(
          client,
          text(detail, 'work_order_action_id'),
          user.id,
        );
        if (
          !user.capabilities.includes('maintenance.work-orders.review') &&
          detail.operador_id !== user.id &&
          (!participant ||
            !['PRIMARY', 'ACCEPTED'].includes(text(participant, 'invitation_status')))
        ) {
          throw error('EXECUTION_NOT_FOUND', 'Execução não encontrada.', 404);
        }
        if (
          !user.capabilities.includes('maintenance.work-orders.review') &&
          !(await this.repository.userCanAccessActionOrTechnicianQueue(
            client,
            text(detail, 'work_order_action_id'),
            user.id,
          ))
        ) {
          throw error('EXECUTION_NOT_FOUND', 'Execução não encontrada.', 404);
        }
        return detail;
      },
    );
  }

  async validateExecutionCompletion(user: AuthenticatedUser, executionId: string) {
    return this.database.withTransaction(
      { tenantId: user.tenantId, userId: user.id, readOnly: true },
      async (client) => {
        const execution = await this.repository.findExecution(client, executionId);
        const participant = execution
          ? await this.repository.findActionParticipant(
              client,
              text(execution, 'work_order_action_id'),
              user.id,
            )
          : null;
        if (
          !execution ||
          (!user.capabilities.includes('maintenance.work-orders.review') &&
            execution.operator_id !== user.id &&
            (!participant ||
              !['PRIMARY', 'ACCEPTED'].includes(text(participant, 'invitation_status'))))
        ) {
          throw error('EXECUTION_NOT_FOUND', 'Execução não encontrada.', 404);
        }
        if (
          !user.capabilities.includes('maintenance.work-orders.review') &&
          !(await this.repository.userCanAccessActionOrTechnicianQueue(
            client,
            text(execution, 'work_order_action_id'),
            user.id,
          ))
        ) {
          throw error('EXECUTION_NOT_FOUND', 'Execução não encontrada.', 404);
        }
        const blockers = await this.repository.blockingExecutionItems(client, executionId);
        const detail = await this.requiredExecutionDetail(client, executionId);
        return this.completionState(execution, blockers, detail);
      },
    );
  }

  async startExecution(
    user: AuthenticatedUser,
    executionId: string,
    stopMode: string,
    audit: RequestAuditMetadata,
  ) {
    return this.database.withTransaction(
      { tenantId: user.tenantId, userId: user.id },
      async (client) => {
        const execution = await this.ownedExecution(client, executionId, user);
        const primary = await this.repository.findActionParticipant(
          client,
          text(execution, 'work_order_action_id'),
          user.id,
        );
        if (primary?.participant_role !== 'PRIMARY')
          throw error(
            'EXECUTION_PRIMARY_REQUIRED',
            'Somente o técnico principal pode iniciar a execução.',
            403,
          );
        if (text(execution, 'status') !== 'OPEN')
          throw error('EXECUTION_NOT_OPEN', 'A execução já foi iniciada ou encerrada.', 409);
        await this.repository.startExecution(client, executionId, stopMode);
        await notifySharedObservers(
          client,
          user.tenantId,
          text(execution, 'work_order_id'),
          'STARTED',
        );
        await this.repository.openParticipantWorkInterval(
          client,
          user.tenantId,
          executionId,
          user.id,
        );
        if (stopMode === 'STOPPED') {
          await this.repository.openEquipmentStopForExecution(
            client,
            user.tenantId,
            user.id,
            executionId,
          );
        }
        const detail = await this.requiredExecutionDetail(client, executionId);
        await this.repository.writeAudit(
          client,
          user.tenantId,
          user.id,
          audit,
          'EXECUTION_STARTED',
          'EXECUTION',
          executionId,
          detail,
        );
        return detail;
      },
    );
  }

  async pauseExecution(
    user: AuthenticatedUser,
    executionId: string,
    reasonCode: string,
    reasonDetail: string | null,
    audit: RequestAuditMetadata,
  ) {
    return this.database.withTransaction(
      { tenantId: user.tenantId, userId: user.id },
      async (client) => {
        const execution = await this.ownedExecution(client, executionId, user);
        const primary = await this.repository.findActionParticipant(
          client,
          text(execution, 'work_order_action_id'),
          user.id,
        );
        if (primary?.participant_role !== 'PRIMARY')
          throw error(
            'EXECUTION_PRIMARY_REQUIRED',
            'Somente o técnico principal pode pausar a OS globalmente.',
            403,
          );
        if (text(execution, 'status') !== 'IN_PROGRESS')
          throw error(
            'EXECUTION_NOT_IN_PROGRESS',
            'Somente uma execução em andamento pode ser pausada.',
            409,
          );
        if (reasonCode === 'OUTRO' && !reasonDetail?.trim())
          throw error('EXECUTION_PAUSE_DETAIL_REQUIRED', 'Informe o motivo da pausa.', 422);
        await this.repository.pauseExecution(
          client,
          user.tenantId,
          executionId,
          user.id,
          reasonCode,
          nullableText(reasonDetail),
        );
        const detail = await this.requiredExecutionDetail(client, executionId);
        await this.repository.writeAudit(
          client,
          user.tenantId,
          user.id,
          audit,
          'EXECUTION_PAUSED',
          'EXECUTION',
          executionId,
          { ...detail, motivo_codigo: reasonCode, motivo_detalhe: reasonDetail },
        );
        return detail;
      },
    );
  }

  async resumeExecution(user: AuthenticatedUser, executionId: string, audit: RequestAuditMetadata) {
    return this.database.withTransaction(
      { tenantId: user.tenantId, userId: user.id },
      async (client) => {
        const execution = await this.ownedExecution(client, executionId, user);
        if (text(execution, 'status') !== 'PAUSED')
          throw error('EXECUTION_NOT_PAUSED', 'A execução não está pausada.', 409);
        const primary = await this.repository.findActionParticipant(
          client,
          text(execution, 'work_order_action_id'),
          user.id,
        );
        if (primary?.participant_role !== 'PRIMARY')
          throw error(
            'EXECUTION_PRIMARY_REQUIRED',
            'Somente o técnico principal pode retomar a OS.',
            403,
          );
        await this.ensureShortagePauseCanResume(client, user.tenantId, executionId);
        await this.repository.resumeExecution(client, user.tenantId, executionId, user.id);
        const detail = await this.requiredExecutionDetail(client, executionId);
        await this.repository.writeAudit(
          client,
          user.tenantId,
          user.id,
          audit,
          'EXECUTION_RESUMED',
          'EXECUTION',
          executionId,
          detail,
        );
        return detail;
      },
    );
  }

  async resumeExecutionForWorkOrder(
    user: AuthenticatedUser,
    workOrderId: string,
    executionId: string,
    audit: RequestAuditMetadata,
  ) {
    return this.database.withTransaction(
      { tenantId: user.tenantId, userId: user.id },
      async (client) => {
        if (
          !user.roles.includes('PCM') ||
          !user.capabilities.includes('maintenance.work-orders.manage')
        )
          throw error('FORBIDDEN', 'Permissão insuficiente para retomar a OS.', 403);
        const execution = await this.repository.findExecution(client, executionId, true);
        if (
          execution?.work_order_id !== workOrderId ||
          !(await this.repository.userCanAccessActionPlant(
            client,
            text(execution, 'work_order_action_id'),
            user.id,
          ))
        ) {
          throw error(
            'WORK_ORDER_NOT_FOUND',
            'Ordem de serviço não encontrada no seu escopo.',
            404,
          );
        }
        if (text(execution, 'status') !== 'PAUSED')
          throw error('EXECUTION_NOT_PAUSED', 'A execução não está pausada.', 409);
        await this.ensureShortagePauseCanResume(client, user.tenantId, executionId);
        await this.repository.resumeExecution(client, user.tenantId, executionId, user.id);
        const detail = await this.requiredExecutionDetail(client, executionId);
        await this.repository.writeAudit(
          client,
          user.tenantId,
          user.id,
          audit,
          'EXECUTION_RESUMED_BY_PCM',
          'EXECUTION',
          executionId,
          detail,
        );
        return detail;
      },
    );
  }

  private async ensureShortagePauseCanResume(
    client: PoolClient,
    tenantId: string,
    executionId: string,
  ): Promise<void> {
    if (
      (await this.repository.openGlobalPauseReason(client, tenantId, executionId)) ===
        'AGUARDANDO_PECA' &&
      (await this.repository.countOpenBlockingPartShortages(client, tenantId, executionId)) > 0
    ) {
      throw error(
        'EXECUTION_HAS_OPEN_PART_SHORTAGES',
        'Resolva ou cancele as pendências impeditivas antes de retomar a execução.',
        409,
      );
    }
  }

  async listExecutionPartShortages(user: AuthenticatedUser, executionId: string) {
    return this.database.withTransaction(
      { tenantId: user.tenantId, userId: user.id, readOnly: true },
      async (client) => {
        const execution = await this.repository.findExecution(client, executionId);
        if (
          !execution ||
          !(await this.repository.userCanAccessActionOrTechnicianQueue(
            client,
            text(execution, 'work_order_action_id'),
            user.id,
          ))
        )
          throw error('EXECUTION_NOT_FOUND', 'Execução não encontrada.', 404);
        const participant = await this.repository.findActionParticipant(
          client,
          text(execution, 'work_order_action_id'),
          user.id,
        );
        if (
          !(
            user.roles.includes('PCM') && user.capabilities.includes('maintenance.work-orders.read')
          ) &&
          (!participant ||
            !['PRIMARY', 'ACCEPTED'].includes(text(participant, 'invitation_status')))
        )
          throw error('EXECUTION_NOT_FOUND', 'Execução não encontrada.', 404);
        return {
          pendencias_peca: await this.repository.listPartShortages(client, user.tenantId, {
            executionId,
          }),
        };
      },
    );
  }

  async listWorkOrderPartShortages(user: AuthenticatedUser, workOrderId: string) {
    return this.database.withTransaction(
      { tenantId: user.tenantId, userId: user.id, readOnly: true },
      async (client) => {
        if (
          !user.roles.includes('PCM') ||
          !user.capabilities.includes('maintenance.work-orders.read')
        )
          throw error('FORBIDDEN', 'Permissão insuficiente.', 403);
        const order = await this.repository.getWorkOrderDetail(client, workOrderId);
        if (!order) throw error('WORK_ORDER_NOT_FOUND', 'Ordem de serviço não encontrada.', 404);
        const action = await this.repository.findActionByWorkOrder(client, workOrderId);
        if (
          action &&
          !(await this.repository.userCanAccessActionOrTechnicianQueue(
            client,
            text(action, 'id'),
            user.id,
          ))
        )
          throw error('WORK_ORDER_NOT_FOUND', 'Ordem de serviço não encontrada.', 404);
        return {
          pendencias_peca: await this.repository.listPartShortages(client, user.tenantId, {
            workOrderId,
          }),
        };
      },
    );
  }

  async listPlantPartShortages(user: AuthenticatedUser) {
    return this.database.withTransaction(
      { tenantId: user.tenantId, userId: user.id, readOnly: true },
      async (client) => {
        if (
          !user.roles.includes('PCM') ||
          !user.capabilities.includes('maintenance.work-orders.read')
        )
          throw error('FORBIDDEN', 'Permissão insuficiente.', 403);
        return {
          pendencias_peca: await this.repository.listPlantPartShortages(
            client,
            user.tenantId,
            user.id,
          ),
        };
      },
    );
  }

  async getPlantPartShortage(user: AuthenticatedUser, shortageId: string) {
    return this.database.withTransaction(
      { tenantId: user.tenantId, userId: user.id, readOnly: true },
      async (client) => {
        if (
          !user.roles.includes('PCM') ||
          !user.capabilities.includes('maintenance.work-orders.read')
        )
          throw error('FORBIDDEN', 'Permissão insuficiente.', 403);
        const shortage = (
          await this.repository.listPlantPartShortages(client, user.tenantId, user.id, shortageId)
        )[0];
        if (!shortage)
          throw error(
            'PART_SHORTAGE_NOT_FOUND',
            'Pendência não encontrada no seu escopo de planta.',
            404,
          );
        return { pendencia_peca: shortage };
      },
    );
  }

  async createPartShortage(
    user: AuthenticatedUser,
    executionId: string,
    input: PartShortageInput,
    upload: EvidenceUploadInput | null,
    audit: RequestAuditMetadata,
  ) {
    if (
      !input.description.trim() ||
      input.description.trim().length < 3 ||
      input.description.length > 500 ||
      !Number.isFinite(input.quantity) ||
      input.quantity <= 0 ||
      input.quantity > 1_000_000 ||
      !input.unit.trim() ||
      input.unit.trim().length > 40 ||
      (input.partCode !== null && input.partCode.length > 120) ||
      (input.observation !== null && input.observation.length > 2_000)
    ) {
      throw error(
        'PART_SHORTAGE_INPUT_INVALID',
        'Informe descrição, quantidade positiva e unidade válidas.',
        422,
      );
    }
    if (upload && !upload.mediaType.toLowerCase().startsWith('image/'))
      throw error('PART_SHORTAGE_PHOTO_INVALID', 'A evidência opcional deve ser uma imagem.', 422);
    let stored: StoredObject | null = null;
    if (upload) {
      try {
        stored = await this.objectStorage.storeEvidence({
          tenantId: user.tenantId,
          originalName: upload.originalName,
          mediaType: upload.mediaType,
          stream: upload.stream,
        });
      } catch (cause) {
        if (cause instanceof ObjectStorageError)
          throw error(cause.code, cause.message, cause.code === 'FILE_TOO_LARGE' ? 413 : 422);
        throw cause;
      }
    }
    try {
      return await this.database.withTransaction(
        { tenantId: user.tenantId, userId: user.id },
        async (client) => {
          const execution = await this.repository.findExecution(client, executionId, true);
          if (!execution) throw error('EXECUTION_NOT_FOUND', 'Execução não encontrada.', 404);
          if (text(execution, 'status') !== 'IN_PROGRESS')
            throw error(
              'EXECUTION_NOT_IN_PROGRESS',
              'Registre falta de peça somente durante uma execução ativa.',
              409,
            );
          const actionId = text(execution, 'work_order_action_id');
          const participant = await this.repository.findActionParticipant(
            client,
            actionId,
            user.id,
          );
          if (
            !participant ||
            !['PRIMARY', 'ACCEPTED'].includes(text(participant, 'invitation_status'))
          )
            throw error(
              'EXECUTION_PARTICIPANT_REQUIRED',
              'Somente participante aceito pode registrar falta de peça.',
              403,
            );
          if (
            !(await this.repository.userCanAccessActionOrTechnicianQueue(client, actionId, user.id))
          )
            throw error('EXECUTION_NOT_FOUND', 'Execução fora do seu escopo de planta.', 404);
          await this.requireOpenParticipantSession(client, user.tenantId, executionId, user.id);
          let evidenceId: string | null = null;
          if (stored) {
            await this.repository.insertStorageObject(client, user.tenantId, user.id, stored);
            evidenceId = await this.repository.insertShortageEvidence(
              client,
              user.tenantId,
              execution,
              user.id,
              {
                storageObjectId: stored.id,
                evidenceType: 'PHOTO',
                observation: nullableText(upload?.observation ?? null),
                capturedAt: null,
              },
            );
          }
          const shortage = await this.repository.insertPartShortage(
            client,
            user.tenantId,
            execution,
            user.id,
            {
              ...input,
              partCode: nullableText(input.partCode),
              description: input.description.trim(),
              unit: input.unit.trim(),
              observation: nullableText(input.observation),
            },
            evidenceId,
          );
          await this.repository.notifyPlantPcmOfShortage(
            client,
            user.tenantId,
            shortage,
            execution,
          );
          const action = await this.repository.findAction(client, actionId);
          if (action?.id)
            await this.repository.writeHistory(
              client,
              user.tenantId,
              action,
              executionId,
              user.id,
              audit.roleSnapshot,
              'PART_SHORTAGE_REPORTED',
              'Falta de peça registrada',
              {
                shortage_id: shortage.id,
                codigo_peca: input.partCode,
                descricao: input.description,
                quantidade: input.quantity,
                unidade: input.unit,
                impeditiva: input.blocking,
                evidence_id: evidenceId,
              },
            );
          await this.repository.writeAudit(
            client,
            user.tenantId,
            user.id,
            audit,
            'PART_SHORTAGE_REPORTED',
            'WORK_ORDER_PART_SHORTAGE',
            shortage.id,
            shortage,
          );
          return this.requiredExecutionDetail(client, executionId);
        },
      );
    } catch (cause) {
      if (stored) await this.objectStorage.remove(stored).catch(() => undefined);
      throw cause;
    }
  }

  async transitionPartShortage(
    user: AuthenticatedUser,
    workOrderId: string,
    shortageId: string,
    status: 'RESOLVED' | 'CANCELLED',
    justification: string,
    audit: RequestAuditMetadata,
  ) {
    const note = justification.trim();
    if (note.length < 3 || note.length > 2_000)
      throw error(
        'PART_SHORTAGE_JUSTIFICATION_REQUIRED',
        'Justificativa obrigatória de 3 a 2.000 caracteres.',
        422,
      );
    return this.database.withTransaction(
      { tenantId: user.tenantId, userId: user.id },
      async (client) => {
        const shortage = await this.repository.findPartShortage(
          client,
          user.tenantId,
          workOrderId,
          shortageId,
        );
        if (!shortage) throw error('PART_SHORTAGE_NOT_FOUND', 'Pendência não encontrada.', 404);
        const execution = await this.repository.findExecution(
          client,
          text(shortage, 'execution_id'),
          true,
        );
        if (
          execution?.work_order_id !== workOrderId ||
          !(await this.repository.userCanAccessActionPlant(
            client,
            text(shortage, 'action_id'),
            user.id,
          ))
        )
          throw error('PART_SHORTAGE_NOT_FOUND', 'Pendência não encontrada.', 404);
        if (
          !user.roles.includes('PCM') ||
          !user.capabilities.includes('maintenance.work-orders.manage')
        )
          throw error('FORBIDDEN', 'Somente PCM autorizado pode tratar a pendência.', 403);
        const locked = await this.repository.findPartShortage(
          client,
          user.tenantId,
          workOrderId,
          shortageId,
          true,
        );
        if (!locked || text(locked, 'status') !== 'OPEN')
          throw error('PART_SHORTAGE_NOT_OPEN', 'A pendência já foi tratada.', 409);
        await this.repository.transitionPartShortage(
          client,
          user.tenantId,
          shortageId,
          user.id,
          status,
          note,
        );
        const action = await this.repository.findAction(client, text(shortage, 'action_id'));
        if (action?.id)
          await this.repository.writeHistory(
            client,
            user.tenantId,
            action,
            text(shortage, 'execution_id'),
            user.id,
            audit.roleSnapshot,
            status === 'RESOLVED' ? 'PART_SHORTAGE_RESOLVED' : 'PART_SHORTAGE_CANCELLED',
            status === 'RESOLVED' ? 'Pendência de peça resolvida' : 'Pendência de peça cancelada',
            { shortage_id: shortageId, justificativa: note },
          );
        await this.repository.writeAudit(
          client,
          user.tenantId,
          user.id,
          audit,
          status === 'RESOLVED' ? 'PART_SHORTAGE_RESOLVED' : 'PART_SHORTAGE_CANCELLED',
          'WORK_ORDER_PART_SHORTAGE',
          shortageId,
          { status, justificativa: note },
        );
        return {
          pendencias_peca: await this.repository.listPartShortages(client, user.tenantId, {
            workOrderId,
          }),
        };
      },
    );
  }

  async createShiftHandoff(
    user: AuthenticatedUser,
    executionId: string,
    input: ShiftHandoffInput,
    audit: RequestAuditMetadata,
  ) {
    const condition = input.equipmentCondition.trim(),
      pending = input.pendingWork.trim(),
      next = input.recommendedNextStep.trim();
    if (
      condition.length < 3 ||
      condition.length > 2_000 ||
      pending.length < 1 ||
      pending.length > 4_000 ||
      next.length < 3 ||
      next.length > 2_000
    )
      throw error(
        'SHIFT_HANDOFF_INPUT_INVALID',
        'Informe condição, trabalho pendente e próximo passo.',
        422,
      );
    return this.database.withTransaction(
      { tenantId: user.tenantId, userId: user.id },
      async (client) => {
        const execution = await this.repository.findExecution(client, executionId, true);
        if (!execution || text(execution, 'status') !== 'IN_PROGRESS')
          throw error(
            'EXECUTION_NOT_IN_PROGRESS',
            'A passagem de turno exige uma OS em andamento.',
            409,
          );
        const actionId = text(execution, 'work_order_action_id');
        const participant = await this.repository.findActionParticipant(client, actionId, user.id);
        if (
          !participant ||
          !['PRIMARY', 'ACCEPTED'].includes(text(participant, 'invitation_status'))
        )
          throw error(
            'EXECUTION_PARTICIPANT_REQUIRED',
            'Somente participante aceito pode encerrar o turno.',
            403,
          );
        if (
          !(await this.repository.userCanAccessActionOrTechnicianQueue(client, actionId, user.id))
        )
          throw error('EXECUTION_NOT_FOUND', 'Execução fora do seu escopo de planta.', 404);
        const closed = await this.repository.closeParticipantWorkInterval(
          client,
          user.tenantId,
          executionId,
          user.id,
          'SHIFT_HANDOFF',
          null,
        );
        if (!closed)
          throw error(
            'PARTICIPANT_SESSION_NOT_OPEN',
            'Inicie sua sessão antes de encerrar o turno.',
            409,
          );
        const handoffId = await this.repository.insertShiftHandoff(
          client,
          user.tenantId,
          execution,
          user.id,
          {
            ...input,
            equipmentCondition: condition,
            pendingWork: pending,
            recommendedNextStep: next,
          },
        );
        const others = await this.repository.countOtherOpenParticipantIntervals(
          client,
          user.tenantId,
          executionId,
          user.id,
        );
        let pausedForShift = false;
        if (others === 0 && input.workPending) {
          await this.repository.pauseExecution(
            client,
            user.tenantId,
            executionId,
            user.id,
            'CONTINUIDADE_PROXIMO_TURNO',
            next,
          );
          pausedForShift = true;
        }
        const action = await this.repository.findAction(client, actionId);
        if (action?.id)
          await this.repository.writeHistory(
            client,
            user.tenantId,
            action,
            executionId,
            user.id,
            audit.roleSnapshot,
            'EXECUTION_SHIFT_HANDOFF_RECORDED',
            'Passagem de turno registrada',
            {
              handoff_id: handoffId,
              condicao_equipamento: condition,
              trabalho_pendente: pending,
              proximo_passo: next,
              os_pausada: pausedForShift,
            },
          );
        await this.repository.writeAudit(
          client,
          user.tenantId,
          user.id,
          audit,
          'EXECUTION_SHIFT_HANDOFF_RECORDED',
          'EXECUTION_SHIFT_HANDOFF',
          handoffId,
          { execution_id: executionId, os_pausada: pausedForShift },
        );
        return this.requiredExecutionDetail(client, executionId);
      },
    );
  }

  async listActionParticipants(user: AuthenticatedUser, actionId: string) {
    return this.database.withTransaction(
      { tenantId: user.tenantId, userId: user.id, readOnly: true },
      async (client) => {
        const action = await this.repository.getOperatorActionDetail(client, actionId);
        if (!action || !(await this.operatorCanSeeAction(client, action, user)))
          throw error('OPERATOR_ACTION_NOT_FOUND', 'Ação não encontrada.', 404);
        return {
          participantes: await this.repository.listActionParticipants(client, actionId, user.id),
        };
      },
    );
  }

  async inviteCollaborator(
    user: AuthenticatedUser,
    actionId: string,
    invitedUserId: string,
    audit: RequestAuditMetadata,
  ) {
    return this.database.withTransaction(
      { tenantId: user.tenantId, userId: user.id },
      async (client) => {
        const action = await this.repository.findAction(client, actionId, true);
        if (
          !action ||
          !(await this.repository.userCanAccessActionOrTechnicianQueue(client, actionId, user.id))
        )
          throw error('OPERATOR_ACTION_NOT_FOUND', 'Ação não encontrada.', 404);
        if (!['READY', 'IN_PROGRESS', 'BLOCKED'].includes(text(action, 'status')))
          throw error(
            'OPERATOR_ACTION_NOT_INVITABLE',
            'Não é possível convidar participantes para uma OS encerrada.',
            409,
          );
        const primary = await this.repository.findPrimaryParticipant(client, actionId);
        if (primary?.user_id !== user.id)
          throw error(
            'EXECUTION_PRIMARY_REQUIRED',
            'Somente o técnico principal pode convidar colaboradores.',
            403,
          );
        if (!(await this.repository.canJoinTenantTechnicianQueue(client, invitedUserId)))
          throw error('COLLABORATOR_NOT_ELIGIBLE', 'Técnico não elegível para esta empresa.', 422);
        if (
          invitedUserId === user.id ||
          (await this.repository.findActionParticipant(client, actionId, invitedUserId))
        )
          throw error(
            'COLLABORATOR_ALREADY_PARTICIPATING',
            'Técnico já possui participação ativa ou convite.',
            409,
          );
        const participantId = await this.repository.createCollaboratorInvite(
          client,
          user.tenantId,
          actionId,
          invitedUserId,
          user.id,
        );
        await this.repository.writeAudit(
          client,
          user.tenantId,
          user.id,
          audit,
          'EXECUTION_COLLABORATOR_INVITED',
          'WORK_ORDER_ACTION',
          actionId,
          { participant_id: participantId, invited_user_id: invitedUserId },
        );
        return { participant_id: participantId, invitation_status: 'INVITED' };
      },
    );
  }

  async respondToCollaboratorInvite(
    user: AuthenticatedUser,
    actionId: string,
    participantId: string,
    decision: 'ACCEPT' | 'DECLINE',
    audit: RequestAuditMetadata,
  ) {
    return this.database.withTransaction(
      { tenantId: user.tenantId, userId: user.id },
      async (client) => {
        const action = await this.repository.findAction(client, actionId, true);
        const invite = await this.repository.findParticipantById(
          client,
          actionId,
          participantId,
          user.id,
        );
        if (!action || invite?.invitation_status !== 'INVITED')
          throw error('COLLABORATOR_INVITE_NOT_FOUND', 'Convite não encontrado.', 404);
        if (
          !(await this.repository.userCanAccessActionOrTechnicianQueue(client, actionId, user.id))
        )
          throw error('COLLABORATOR_NOT_ELIGIBLE', 'Convite fora do seu escopo de planta.', 403);
        await this.repository.respondToCollaboratorInvite(
          client,
          participantId,
          user.id,
          decision === 'ACCEPT',
        );
        await this.repository.writeAudit(
          client,
          user.tenantId,
          user.id,
          audit,
          decision === 'ACCEPT'
            ? 'EXECUTION_COLLABORATOR_ACCEPTED'
            : 'EXECUTION_COLLABORATOR_DECLINED',
          'WORK_ORDER_ACTION',
          actionId,
          { participant_id: participantId },
        );
        return {
          participant_id: participantId,
          invitation_status: decision === 'ACCEPT' ? 'ACCEPTED' : 'DECLINED',
        };
      },
    );
  }

  async startParticipantSession(
    user: AuthenticatedUser,
    executionId: string,
    audit: RequestAuditMetadata,
  ) {
    return this.withParticipantSession(user, executionId, async (client, execution) => {
      if (text(execution, 'status') !== 'IN_PROGRESS')
        throw error(
          'EXECUTION_NOT_IN_PROGRESS',
          'A OS precisa estar em execução para iniciar sua sessão.',
          409,
        );
      await this.repository.openParticipantWorkInterval(
        client,
        user.tenantId,
        executionId,
        user.id,
      );
      await this.repository.writeAudit(
        client,
        user.tenantId,
        user.id,
        audit,
        'EXECUTION_PARTICIPANT_SESSION_STARTED',
        'EXECUTION',
        executionId,
        { user_id: user.id },
      );
      return this.requiredExecutionDetail(client, executionId);
    });
  }

  async pauseParticipantSession(
    user: AuthenticatedUser,
    executionId: string,
    reason: string,
    audit: RequestAuditMetadata,
  ) {
    return this.withParticipantSession(user, executionId, async (client) => {
      if (reason.trim().length < 3 || reason.trim().length > 500)
        throw error(
          'PARTICIPANT_PAUSE_REASON_REQUIRED',
          'Informe um motivo de pausa com 3 a 500 caracteres.',
          422,
        );
      const closed = await this.repository.closeParticipantWorkInterval(
        client,
        user.tenantId,
        executionId,
        user.id,
        'PAUSE',
        nullableText(reason),
      );
      if (!closed)
        throw error('PARTICIPANT_SESSION_NOT_OPEN', 'Não existe sessão individual aberta.', 409);
      await this.repository.writeAudit(
        client,
        user.tenantId,
        user.id,
        audit,
        'EXECUTION_PARTICIPANT_SESSION_PAUSED',
        'EXECUTION',
        executionId,
        { user_id: user.id, motivo: reason },
      );
      return this.requiredExecutionDetail(client, executionId);
    });
  }

  async endParticipantSession(
    user: AuthenticatedUser,
    executionId: string,
    audit: RequestAuditMetadata,
  ) {
    return this.withParticipantSession(user, executionId, async (client) => {
      const closed = await this.repository.closeParticipantWorkInterval(
        client,
        user.tenantId,
        executionId,
        user.id,
        'COMPLETED',
        null,
      );
      if (!closed)
        throw error('PARTICIPANT_SESSION_NOT_OPEN', 'Não existe sessão individual aberta.', 409);
      await this.repository.writeAudit(
        client,
        user.tenantId,
        user.id,
        audit,
        'EXECUTION_PARTICIPANT_SESSION_ENDED',
        'EXECUTION',
        executionId,
        { user_id: user.id },
      );
      return this.requiredExecutionDetail(client, executionId);
    });
  }

  private async withParticipantSession<T>(
    user: AuthenticatedUser,
    executionId: string,
    action: (client: PoolClient, execution: OperationsRow) => Promise<T>,
  ): Promise<T> {
    return this.database.withTransaction(
      { tenantId: user.tenantId, userId: user.id },
      async (client) => {
        const execution = await this.repository.findExecution(client, executionId, true);
        if (!execution) throw error('EXECUTION_NOT_FOUND', 'Execução não encontrada.', 404);
        const actionId = text(execution, 'work_order_action_id');
        const participant = await this.repository.findActionParticipant(client, actionId, user.id);
        if (
          !participant ||
          !['PRIMARY', 'ACCEPTED'].includes(text(participant, 'invitation_status'))
        )
          throw error(
            'EXECUTION_PARTICIPANT_REQUIRED',
            'Somente participante aceito pode registrar tempo.',
            403,
          );
        if (
          !(await this.repository.userCanAccessActionOrTechnicianQueue(client, actionId, user.id))
        )
          throw error('EXECUTION_NOT_FOUND', 'Execução não encontrada.', 404);
        return action(client, execution);
      },
    );
  }

  private async requireOpenParticipantSession(
    client: PoolClient,
    tenantId: string,
    executionId: string,
    userId: string,
  ): Promise<void> {
    if (
      !(await this.repository.hasOpenParticipantWorkInterval(client, tenantId, executionId, userId))
    ) {
      throw error(
        'EXECUTION_PARTICIPANT_SESSION_REQUIRED',
        'Inicie sua sessão de trabalho antes de registrar atividades na execução.',
        409,
      );
    }
  }

  async answerItem(
    user: AuthenticatedUser,
    executionId: string,
    itemId: string,
    input: ExecutionResponseInput,
    audit: RequestAuditMetadata,
  ) {
    return this.database.withTransaction(
      { tenantId: user.tenantId, userId: user.id },
      async (client) => {
        const execution = await this.ownedExecution(client, executionId, user);
        if (text(execution, 'status') !== 'IN_PROGRESS')
          throw error(
            'EXECUTION_NOT_IN_PROGRESS',
            'Inicie a execução antes de responder o checklist.',
            409,
          );
        await this.requireOpenParticipantSession(client, user.tenantId, executionId, user.id);
        const item = await this.repository.findExecutionItem(client, executionId, itemId, true);
        if (!item)
          throw error('EXECUTION_ITEM_NOT_FOUND', 'Etapa da execução não encontrada.', 404);
        const validation = this.validateResponse(item, input);
        await this.repository.answerExecutionItem(
          client,
          itemId,
          user.id,
          input,
          validation.status,
          validation.compliant,
          validation.message,
        );
        if (item.parameter_definition_id !== null && input.numberValue !== null) {
          await this.repository.insertParameterReading(
            client,
            user.tenantId,
            executionId,
            item,
            user.id,
            input.numberValue,
            validation.classification,
          );
        }
        const detail = await this.requiredExecutionDetail(client, executionId);
        await this.repository.writeAudit(
          client,
          user.tenantId,
          user.id,
          audit,
          'EXECUTION_ITEM_ANSWERED',
          'EXECUTION_CHECKLIST_ITEM',
          itemId,
          { status: validation.status, conforme: validation.compliant },
        );
        return detail;
      },
    );
  }

  async addEvidence(
    user: AuthenticatedUser,
    executionId: string,
    itemId: string,
    input: EvidenceInput,
    audit: RequestAuditMetadata,
  ) {
    return this.database.withTransaction(
      { tenantId: user.tenantId, userId: user.id },
      async (client) => {
        const execution = await this.ownedExecution(client, executionId, user);
        if (text(execution, 'status') !== 'IN_PROGRESS')
          throw error(
            'EXECUTION_NOT_IN_PROGRESS',
            'A execução não aceita evidências neste estado.',
            409,
          );
        await this.requireOpenParticipantSession(client, user.tenantId, executionId, user.id);
        if (!(await this.repository.findExecutionItem(client, executionId, itemId, true))) {
          throw error('EXECUTION_ITEM_NOT_FOUND', 'Etapa da execução não encontrada.', 404);
        }
        if (!(await this.repository.storageObjectAvailable(client, input.storageObjectId))) {
          throw error(
            'EVIDENCE_OBJECT_NOT_AVAILABLE',
            'O arquivo não existe, não pertence ao tenant ou ainda não está disponível.',
            422,
          );
        }
        await this.repository.insertEvidence(
          client,
          user.tenantId,
          execution,
          itemId,
          user.id,
          input,
        );
        await this.repository.markEvidenceItemAnswered(client, itemId, user.id);
        const detail = await this.requiredExecutionDetail(client, executionId);
        await this.repository.writeAudit(
          client,
          user.tenantId,
          user.id,
          audit,
          'EXECUTION_EVIDENCE_ADDED',
          'EXECUTION_CHECKLIST_ITEM',
          itemId,
          { objeto_armazenamento_id: input.storageObjectId, tipo: input.evidenceType },
        );
        return detail;
      },
    );
  }

  async addEvidenceFile(
    user: AuthenticatedUser,
    executionId: string,
    itemId: string,
    input: EvidenceUploadInput,
    audit: RequestAuditMetadata,
  ) {
    let stored: StoredObject;
    try {
      stored = await this.objectStorage.storeEvidence({
        tenantId: user.tenantId,
        originalName: input.originalName,
        mediaType: input.mediaType,
        stream: input.stream,
      });
    } catch (cause) {
      if (cause instanceof ObjectStorageError) {
        throw error(cause.code, cause.message, cause.code === 'FILE_TOO_LARGE' ? 413 : 422);
      }
      throw cause;
    }

    try {
      const detail = await this.database.withTransaction(
        { tenantId: user.tenantId, userId: user.id },
        async (client) => {
          const execution = await this.ownedExecution(client, executionId, user);
          if (text(execution, 'status') !== 'IN_PROGRESS') {
            throw error(
              'EXECUTION_NOT_IN_PROGRESS',
              'A execução não aceita evidências neste estado.',
              409,
            );
          }
          await this.requireOpenParticipantSession(client, user.tenantId, executionId, user.id);
          if (!(await this.repository.findExecutionItem(client, executionId, itemId, true))) {
            throw error('EXECUTION_ITEM_NOT_FOUND', 'Etapa da execução não encontrada.', 404);
          }

          await this.repository.insertStorageObject(client, user.tenantId, user.id, stored);
          await this.repository.insertEvidence(client, user.tenantId, execution, itemId, user.id, {
            storageObjectId: stored.id,
            evidenceType: stored.evidenceType,
            observation: nullableText(input.observation),
            capturedAt: input.capturedAt,
          });
          await this.repository.markEvidenceItemAnswered(client, itemId, user.id);
          const updated = await this.requiredExecutionDetail(client, executionId);
          await this.repository.writeAudit(
            client,
            user.tenantId,
            user.id,
            audit,
            'EXECUTION_EVIDENCE_UPLOADED',
            'EXECUTION_CHECKLIST_ITEM',
            itemId,
            {
              objeto_armazenamento_id: stored.id,
              tipo: stored.evidenceType,
              tamanho_bytes: stored.byteSize,
              checksum_sha256: stored.checksumSha256,
            },
          );
          return updated;
        },
      );
      return detail;
    } catch (cause) {
      await this.objectStorage.remove(stored).catch(() => undefined);
      throw cause;
    }
  }

  async openEvidenceFile(user: AuthenticatedUser, objectId: string) {
    const object = await this.database.withTransaction(
      { tenantId: user.tenantId, userId: user.id, readOnly: true },
      async (client) => {
        const found = await this.repository.findEvidenceStorageObject(client, objectId);
        if (!found) throw error('EVIDENCE_FILE_NOT_FOUND', 'Evidência não encontrada.', 404);
        if (
          !(await this.repository.userCanAccessActionOrTechnicianQueue(
            client,
            text(found, 'action_id'),
            user.id,
          ))
        )
          throw error('EVIDENCE_FILE_NOT_FOUND', 'Evidência não encontrada.', 404);
        return found;
      },
    );
    const reference: StoredObjectReference = {
      provider: text(object, 'provider'),
      bucket: text(object, 'bucket'),
      objectKey: text(object, 'object_key'),
    };
    try {
      return {
        stream: this.objectStorage.open(reference),
        originalName: text(object, 'original_name'),
        mediaType: text(object, 'media_type'),
        byteSize: integer(object, 'byte_size'),
        checksumSha256: text(object, 'checksum_sha256'),
      };
    } catch (cause) {
      throw error(
        'EVIDENCE_FILE_UNAVAILABLE',
        'O conteúdo desta evidência não está disponível no armazenamento atual.',
        404,
        cause instanceof Error ? { reason: cause.message } : undefined,
      );
    }
  }

  async completeExecution(
    user: AuthenticatedUser,
    executionId: string,
    input: CompletionInput,
    audit: RequestAuditMetadata,
  ) {
    return this.database.withTransaction(
      { tenantId: user.tenantId, userId: user.id },
      async (client) => {
        const execution = await this.ownedExecution(client, executionId, user);
        const primary = await this.repository.findActionParticipant(
          client,
          text(execution, 'work_order_action_id'),
          user.id,
        );
        if (primary?.participant_role !== 'PRIMARY')
          throw error(
            'EXECUTION_PRIMARY_REQUIRED',
            'Somente o técnico principal pode concluir a OS.',
            403,
          );
        if (text(execution, 'status') !== 'IN_PROGRESS')
          throw error(
            'EXECUTION_NOT_IN_PROGRESS',
            'Somente uma execução em andamento pode ser concluída.',
            409,
          );
        await this.requireOpenParticipantSession(client, user.tenantId, executionId, user.id);
        const blockers = await this.repository.blockingExecutionItems(client, executionId);
        if (
          integer(blockers, 'pendentes') > 0 ||
          integer(blockers, 'evidencias_pendentes') > 0 ||
          integer(blockers, 'nao_conformes_bloqueantes') > 0 ||
          integer(blockers, 'part_shortages_bloqueantes') > 0
        ) {
          throw error(
            'EXECUTION_HAS_BLOCKERS',
            'Respostas, evidências ou não conformidades ainda bloqueiam a conclusão.',
            409,
            {
              respostas_pendentes: integer(blockers, 'pendentes'),
              evidencias_pendentes: integer(blockers, 'evidencias_pendentes'),
              nao_conformes_bloqueantes: integer(blockers, 'nao_conformes_bloqueantes'),
              pendencias_peca_impeditivas: integer(blockers, 'part_shortages_bloqueantes'),
            },
          );
        }
        await this.saveExecutionSupportTechnicians(
          client,
          user,
          execution,
          input.supportTechnicianIds ?? [],
        );
        await this.recordExecutionSupportTechnicians(
          client,
          user,
          execution,
          input.supportTechnicianIds ?? [],
          audit.roleSnapshot,
        );
        const action = input.technicalReport?.desfecho
          ? await this.repository.findAction(client, text(execution, 'work_order_action_id'))
          : null;
        await this.repository.completeExecution(
          client,
          execution,
          this.normalizeCompletion(input, action),
        );
        await this.repository.closeAllParticipantWorkIntervals(
          client,
          user.tenantId,
          executionId,
          'COMPLETED',
        );
        if (text(execution, 'execution_stop_mode') === 'STOPPED') {
          await this.repository.completeEquipmentStopForExecution(client, executionId, user.id);
        }
        const detail = await this.requiredExecutionDetail(client, executionId);
        await this.repository.writeAudit(
          client,
          user.tenantId,
          user.id,
          audit,
          'EXECUTION_COMPLETED',
          'EXECUTION',
          executionId,
          detail,
        );
        return detail;
      },
    );
  }

  private validateSignaturePolicy(input: ReviewSubmissionInput): void {
    const expected = input.signaturePolicy === 'QUALIDADE_E_SEGURANCA' ? 2 : 1;
    if (input.requiredSignatures !== expected) {
      throw error(
        'SIGNATURE_POLICY_COUNT_MISMATCH',
        `A política selecionada exige exatamente ${expected} assinatura(s).`,
        422,
      );
    }
    if (
      input.firstResponseDueAt &&
      input.resolutionDueAt &&
      new Date(input.resolutionDueAt) <= new Date(input.firstResponseDueAt)
    ) {
      throw error(
        'SLA_PERIOD_INVALID',
        'O prazo de resolução deve ser posterior ao prazo da primeira resposta.',
        422,
      );
    }
  }

  private async saveExecutionSupportTechnicians(
    client: import('pg').PoolClient,
    user: AuthenticatedUser,
    execution: OperationsRow,
    supportTechnicianIds: readonly string[],
  ): Promise<void> {
    if (supportTechnicianIds.length > 2) {
      throw error(
        'EXECUTION_SUPPORT_TECHNICIANS_LIMIT_EXCEEDED',
        'Informe no máximo dois técnicos auxiliares.',
        422,
      );
    }
    if (new Set(supportTechnicianIds).size !== supportTechnicianIds.length) {
      throw error(
        'EXECUTION_SUPPORT_TECHNICIANS_DUPLICATE',
        'O mesmo técnico auxiliar não pode ser informado mais de uma vez.',
        422,
      );
    }
    if (supportTechnicianIds.includes(user.id)) {
      throw error(
        'EXECUTION_SUPPORT_TECHNICIAN_IS_OPERATOR',
        'O técnico principal não pode ser informado como auxiliar.',
        422,
      );
    }
    for (const technicianId of supportTechnicianIds) {
      if (!(await this.repository.activeTechnicianExists(client, technicianId))) {
        throw error(
          'EXECUTION_SUPPORT_TECHNICIAN_INVALID',
          'Cada técnico auxiliar deve ser ativo, elegível e pertencer ao mesmo tenant.',
          422,
        );
      }
    }
    await this.repository.replaceExecutionSupportTechnicians(
      client,
      user.tenantId,
      text(execution, 'id'),
      supportTechnicianIds,
    );
  }

  private async recordExecutionSupportTechnicians(
    client: import('pg').PoolClient,
    user: AuthenticatedUser,
    execution: OperationsRow,
    supportTechnicianIds: readonly string[],
    roleSnapshot: string,
  ): Promise<void> {
    if (supportTechnicianIds.length === 0) return;
    const action = await this.repository.findAction(
      client,
      text(execution, 'work_order_action_id'),
    );
    if (!action) {
      throw error('EXECUTION_ACTION_NOT_FOUND', 'A ação da execução não foi encontrada.', 409);
    }
    await this.repository.writeHistory(
      client,
      user.tenantId,
      action,
      text(execution, 'id'),
      user.id,
      roleSnapshot,
      'EXECUTION_SUPPORT_TECHNICIANS_RECORDED',
      'Técnicos auxiliares registrados na execução.',
      { tecnico_principal_id: user.id, tecnicos_auxiliares_ids: supportTechnicianIds },
    );
  }

  private validateResponse(
    item: OperationsRow,
    input: ExecutionResponseInput,
  ): {
    readonly status: 'ANSWERED' | 'NONCOMPLIANT' | 'NOT_APPLICABLE';
    readonly compliant: boolean | null;
    readonly message: string | null;
    readonly classification: string;
  } {
    if (input.notApplicable)
      return {
        status: 'NOT_APPLICABLE',
        compliant: true,
        message: null,
        classification: 'UNCLASSIFIED',
      };
    const type = text(item, 'response_type_code');
    if (type === 'EVIDENCIA')
      throw error(
        'EVIDENCE_ITEM_REQUIRES_FILE',
        'Esta etapa é respondida pelo envio de evidência.',
        422,
      );
    if (type === 'INSTRUCAO' || type === 'CONFIRMACAO') {
      if (input.booleanValue !== true)
        throw error(
          'BOOLEAN_CONFIRMATION_REQUIRED',
          'Confirme a leitura ou execução da etapa.',
          422,
        );
      return { status: 'ANSWERED', compliant: true, message: null, classification: 'UNCLASSIFIED' };
    }
    if (type === 'OK_NOK') {
      if (!input.optionValue || !['OK', 'NOK', 'NA'].includes(input.optionValue.toUpperCase()))
        throw error('OK_NOK_RESPONSE_INVALID', 'Responda OK, NOK ou NA.', 422);
      const compliant = input.optionValue.toUpperCase() !== 'NOK';
      return {
        status: compliant ? 'ANSWERED' : 'NONCOMPLIANT',
        compliant,
        message: compliant ? null : 'Condição não conforme registrada.',
        classification: 'UNCLASSIFIED',
      };
    }
    if (type === 'NUMERO' || type === 'PARAMETRO' || type === 'LEITURA_OPERACIONAL') {
      if (input.numberValue === null || !Number.isFinite(input.numberValue))
        throw error('NUMERIC_RESPONSE_REQUIRED', 'Informe uma leitura numérica válida.', 422);
      const minimum = numberOrNull(item.minimum_value_snapshot);
      const maximum = numberOrNull(item.maximum_value_snapshot);
      const below = minimum !== null && input.numberValue < minimum;
      const above = maximum !== null && input.numberValue > maximum;
      const compliant = !below && !above;
      return {
        status: compliant ? 'ANSWERED' : 'NONCOMPLIANT',
        compliant,
        message: below
          ? `Valor abaixo do mínimo ${minimum}.`
          : above
            ? `Valor acima do máximo ${maximum}.`
            : null,
        classification: below ? 'WARNING_LOW' : above ? 'WARNING_HIGH' : 'NORMAL',
      };
    }
    if (type === 'SELECAO') {
      const options = Array.isArray(item.options_snapshot) ? item.options_snapshot : [];
      if (!input.optionValue || !options.includes(input.optionValue))
        throw error('OPTION_RESPONSE_INVALID', 'Selecione uma das opções configuradas.', 422);
      return { status: 'ANSWERED', compliant: true, message: null, classification: 'UNCLASSIFIED' };
    }
    if (type === 'TEXTO') {
      if (!nullableText(input.textValue))
        throw error('TEXT_RESPONSE_REQUIRED', 'Informe a resposta da etapa.', 422);
      return { status: 'ANSWERED', compliant: true, message: null, classification: 'UNCLASSIFIED' };
    }
    throw error(
      'RESPONSE_TYPE_UNSUPPORTED',
      'O tipo de resposta não é suportado nesta execução.',
      422,
    );
  }

  private normalizeBatchResponse(
    item: OperationsRow,
    input: ExecutionBatchItemInput,
  ): ExecutionResponseInput {
    const type = text(item, 'response_type_code');
    const raw = nullableText(input.response);
    const normalized = raw
      ?.normalize('NFD')
      .replaceAll(/[\u0300-\u036f]/gu, '')
      .trim()
      .toUpperCase();
    const numeric = input.numericValue;
    return {
      textValue: type === 'TEXTO' ? raw : null,
      numberValue: ['NUMERO', 'PARAMETRO', 'LEITURA_OPERACIONAL'].includes(type) ? numeric : null,
      booleanValue: ['INSTRUCAO', 'CONFIRMACAO'].includes(type)
        ? ['SIM', 'LIDO', 'TRUE', 'OK', 'CONFIRMADO'].includes(normalized ?? '')
        : null,
      optionValue: ['OK_NOK', 'SELECAO'].includes(type)
        ? normalized === 'N/A' || normalized === 'NAO APLICAVEL'
          ? 'NA'
          : raw
        : null,
      observation: nullableText(input.observation),
      notApplicable: false,
    };
  }

  private async ownedExecution(
    client: PoolClient,
    executionId: string,
    user: AuthenticatedUser,
  ): Promise<OperationsRow> {
    const execution = await this.repository.findExecution(client, executionId, true);
    if (!execution) throw error('EXECUTION_NOT_FOUND', 'Execução não encontrada.', 404);
    const participant = await this.repository.findActionParticipant(
      client,
      text(execution, 'work_order_action_id'),
      user.id,
    );
    if (
      execution.operator_id !== user.id &&
      (!participant || !['PRIMARY', 'ACCEPTED'].includes(text(participant, 'invitation_status')))
    )
      throw error(
        'EXECUTION_OWNERSHIP_REQUIRED',
        'Somente um participante aceito pode alterar esta execução.',
        403,
      );
    if (
      !(await this.canAccessOperationalAction(
        client,
        text(execution, 'work_order_action_id'),
        user,
      ))
    ) {
      throw error('EXECUTION_NOT_FOUND', 'Execução não encontrada.', 404);
    }
    return execution;
  }

  private async operatorCanSeeAction(
    client: PoolClient,
    action: OperationsRow,
    user: AuthenticatedUser,
  ): Promise<boolean> {
    const status = typeof action.status === 'string' ? action.status : '';
    if (!(await this.canAccessOperationalAction(client, text(action, 'id'), user))) return false;
    const participant = await this.repository.findActionParticipant(
      client,
      text(action, 'id'),
      user.id,
    );
    if (status === 'READY' && action.responsavel_id === null && !participant) return true;
    if (status === 'COMPLETED') {
      return (
        action.responsavel_id === user.id ||
        Boolean(
          participant && ['PRIMARY', 'ACCEPTED'].includes(text(participant, 'invitation_status')),
        )
      );
    }
    if (!['READY', 'IN_PROGRESS', 'BLOCKED'].includes(status)) return false;
    if (
      participant &&
      ['PRIMARY', 'ACCEPTED', 'INVITED'].includes(text(participant, 'invitation_status'))
    )
      return true;
    const responsibleId = typeof action.responsavel_id === 'string' ? action.responsavel_id : null;
    return responsibleId === user.id;
  }

  private async canAccessOperationalAction(
    client: PoolClient,
    actionId: string,
    user: AuthenticatedUser,
  ): Promise<boolean> {
    if (user.roles.includes('TECNICO')) {
      if (await this.repository.activeTechnicianExists(client, user.id, actionId)) return true;
      const participant = await this.repository.findActionParticipant(client, actionId, user.id);
      return Boolean(
        participant &&
          ['PRIMARY', 'ACCEPTED'].includes(text(participant, 'invitation_status')) &&
          (await this.repository.userCanAccessActionPlant(client, actionId, user.id)),
      );
    }
    return this.repository.userCanAccessActionPlant(client, actionId, user.id);
  }

  private normalizeCompletion(
    input: CompletionInput,
    action: OperationsRow | null,
  ): CompletionInput {
    const report = input.technicalReport;
    const outcome = report?.desfecho;
    if (!report || !outcome) {
      return {
        ...input,
        result: input.result.trim(),
        observation: nullableText(input.observation),
      };
    }

    const analysis = action?.technical_analysis as Record<string, unknown> | null | undefined;
    if (analysis?.pcm_decision !== 'VERIFY') {
      throw error(
        'VERIFICATION_OUTCOME_NOT_ALLOWED',
        'O resultado Sem intervenção é exclusivo das OS de verificação.',
        422,
      );
    }
    const justification = outcome.justificativa.trim();
    if (!justification) {
      throw error(
        'VERIFICATION_JUSTIFICATION_REQUIRED',
        'Informe a justificativa para concluir sem intervenção.',
        422,
      );
    }
    return {
      ...input,
      result: 'Sem intervenção',
      observation: justification,
      technicalReport: { ...report, desfecho: { ...outcome, justificativa: justification } },
    };
  }

  private async ownedActionExecution(
    client: PoolClient,
    actionId: string,
    user: AuthenticatedUser,
    lock: boolean,
  ): Promise<{ readonly action: OperationsRow; readonly execution: OperationsRow }> {
    const action = await this.repository.findAction(client, actionId, lock);
    if (!action) throw error('OPERATOR_ACTION_NOT_FOUND', 'Ação operacional não encontrada.', 404);
    const execution = await this.repository.findExecutionByAction(client, actionId, lock);
    const participant = execution
      ? await this.repository.findActionParticipant(client, actionId, user.id)
      : null;
    if (
      !execution ||
      (execution.operator_id !== user.id &&
        (!participant || !['PRIMARY', 'ACCEPTED'].includes(text(participant, 'invitation_status'))))
    ) {
      throw error('EXECUTION_NOT_FOUND', 'Execução do Operador não encontrada.', 404);
    }
    if (!(await this.canAccessOperationalAction(client, actionId, user))) {
      throw error('EXECUTION_NOT_FOUND', 'Execução do Operador não encontrada.', 404);
    }
    return { action, execution };
  }

  private completionState(
    execution: OperationsRow,
    blockers: OperationsRow,
    detail: OperationsRow,
  ) {
    const items = Array.isArray(detail.itens) ? detail.itens : [];
    const pendingItems = Array.isArray(blockers.pendencias) ? blockers.pendencias : [];
    const pending = integer(blockers, 'pendentes');
    const missingEvidence = integer(blockers, 'evidencias_pendentes');
    const noncompliant = integer(blockers, 'nao_conformes_bloqueantes');
    const partShortages = integer(blockers, 'part_shortages_bloqueantes');
    return {
      execucao_id: execution.id,
      pode_concluir:
        text(execution, 'status') === 'IN_PROGRESS' &&
        pending === 0 &&
        missingEvidence === 0 &&
        noncompliant === 0 &&
        partShortages === 0,
      total: items.length,
      respondidos: items.filter((item) => {
        if (!isRecord(item)) return false;
        const status = item.status;
        return status === 'ANSWERED' || status === 'NOT_APPLICABLE';
      }).length,
      respostas_pendentes: pending,
      evidencias_pendentes: missingEvidence,
      nao_conformes_bloqueantes: noncompliant,
      pendencias_peca_impeditivas: partShortages,
      pendencias: pendingItems,
    };
  }

  private async requiredWorkOrderDetail(
    client: PoolClient,
    id: string,
    user: AuthenticatedUser,
  ): Promise<OperationsRow> {
    const detail = await this.repository.getWorkOrderDetail(client, id);
    if (!detail) throw error('WORK_ORDER_NOT_FOUND', 'Ordem de serviço não encontrada.', 404);
    if (!user.capabilities.includes('access.get.maintenance.work_orders.workOrderId.external_services')) {
      delete detail.custos;
      delete detail.servicos_externos;
    }
    return detail;
  }

  private async requiredWorkOrderDetailForDemand(
    client: PoolClient,
    user: AuthenticatedUser,
    demandId: string,
  ): Promise<OperationsRow> {
    const detail = await this.repository.getWorkOrderDetailForDemand(
      client,
      user.tenantId,
      demandId,
    );
    if (!detail) throw error('WORK_ORDER_NOT_FOUND', 'Ordem de serviço vinculada à demanda não encontrada.', 404);
    if (!user.capabilities.includes('access.get.maintenance.work_orders.workOrderId.external_services')) {
      delete detail.custos;
      delete detail.servicos_externos;
    }
    return detail;
  }

  private async requiredExecutionDetail(client: PoolClient, id: string): Promise<OperationsRow> {
    const detail = await this.repository.getExecutionDetail(client, id);
    if (!detail) throw error('EXECUTION_NOT_FOUND', 'Execução não encontrada.', 404);
    return detail;
  }
}
