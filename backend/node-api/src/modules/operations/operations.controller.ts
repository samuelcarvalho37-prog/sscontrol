import { Readable } from 'node:stream';

import type { FastifyReply, FastifyRequest } from 'fastify';

import { AppError } from '../../core/errors/app-error.js';
import { successEnvelope } from '../../core/http/envelope.js';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { routeCapability } from '../auth/capability-catalog.js';
import type { OperationsService } from './operations.service.js';
import type {
  EvidenceType,
  ExecutionStopMode,
  ExecutionMode,
  ImprovementCategory,
  Priority,
  SignaturePolicy,
  WorkOrderInputType,
} from './operations.types.js';

interface Params {
  readonly workOrderId?: string;
  readonly demandId?: string;
  readonly actionId?: string;
  readonly executionId?: string;
  readonly itemId?: string;
  readonly objectId?: string;
  readonly materialId?: string;
  readonly materialUsageId?: string;
  readonly serviceId?: string;
  readonly requestId?: string;
  readonly participantId?: string;
  readonly shortageId?: string;
}
interface WorkOrderQuery {
  readonly busca?: string;
  readonly status?: string;
  readonly ativo_id?: string;
  readonly limite?: number;
}
interface TechnicalDemandQuery {
  readonly busca?: string;
  readonly status?: string;
  readonly limite?: number;
}
interface MaintenanceActionQuery {
  readonly busca?: string;
  readonly status?: string;
  readonly ativo_id?: string;
  readonly limite?: number;
}
interface AssignActionBody { readonly responsavel_id: string; readonly tecnicos_apoio_ids?: readonly string[]; }
interface WorkOrderBody {
  readonly decisao_pcm?: 'RELEASE' | 'VERIFY';
  readonly checklist_versao_id?: string;
  readonly plano_versao_id?: string;
  readonly ativo_id?: string;
  readonly ativo_tag?: string;
  readonly tipo_origem: string;
  readonly entidade_origem_id: string | null;
  readonly tipo_trabalho: WorkOrderInputType;
  readonly modo_execucao: ExecutionMode;
  readonly categoria_melhoria?: ImprovementCategory | null;
  readonly titulo: string;
  readonly descricao: string;
  readonly prioridade: Priority;
  readonly responsavel_id: string | null;
  readonly programada_para: string | null;
  readonly analise_tecnica: Readonly<Record<string, unknown>>;
}
interface WorkOrderCorrectionBody {
  readonly titulo: string;
  readonly descricao: string;
  readonly prioridade: Priority;
  readonly responsavel_id: string | null;
  readonly programada_para: string | null;
  readonly analise_tecnica: Readonly<Record<string, unknown>>;
  readonly modo_execucao: ExecutionMode;
  readonly categoria_melhoria?: ImprovementCategory | null;
}
interface ExternalServiceBody {
  readonly categoria_custo?: "LABOR" | "PARTS" | "OTHER" | "UNCLASSIFIED";
  readonly prestador: string;
  readonly descricao: string;
  readonly valor: number | null;
  readonly data_servico: string | null;
  readonly observacao: string | null;
}
interface MaterialCostBody { readonly valor_unitario: number; }
interface ImprovementRequestBody {
  readonly ativo_id: string;
  readonly categoria: ImprovementCategory;
  readonly sugestao: string;
  readonly motivo: string;
  readonly ganho?: string;
  readonly objeto_evidencia_id?: string | null;
}
interface SubmitBody {
  readonly politica_assinatura: SignaturePolicy;
  readonly assinaturas_exigidas: number;
  readonly primeira_resposta_ate: string | null;
  readonly resolucao_ate: string | null;
}
interface SignatureBody {
  readonly declaracao: string;
  readonly significado: string;
}
interface ChangesBody {
  readonly motivo: string;
}
interface ResponseBody {
  readonly resposta_texto: string | null;
  readonly resposta_numero: number | null;
  readonly resposta_booleano: boolean | null;
  readonly resposta_opcao: string | null;
  readonly observacao: string | null;
  readonly nao_aplicavel: boolean;
}
interface BatchResponseBody {
  readonly itens: readonly {
    readonly item_id: string;
    readonly resposta: string | null;
    readonly valor: number | null;
    readonly observacao: string | null;
  }[];
}
interface EvidenceBody {
  readonly objeto_armazenamento_id: string;
  readonly tipo: EvidenceType;
  readonly observacao: string | null;
  readonly capturada_em: string | null;
}
interface StartBody {
  readonly modo_parada: ExecutionStopMode;
}
interface PauseBody {
  readonly motivo_codigo: import('./operations.types.js').ExecutionPauseReason;
  readonly motivo_detalhe?: string;
}
interface PauseParticipantBody { readonly motivo: string; }
interface ResolvePartShortageBody { readonly justificativa: string; }
interface CancelWorkOrderBody { readonly justificativa: string; }
interface ShiftHandoffBody {
  readonly condicao_equipamento: string;
  readonly trabalho_pendente: string;
  readonly proximo_passo: string;
  readonly ha_trabalho_pendente: boolean;
}
interface InviteCollaboratorBody { readonly usuario_id: string; }
interface TransferActionBody { readonly usuario_id: string; readonly justificativa: string; }
interface ConsumeMaterialBody {
  readonly material_id: string;
  readonly quantidade: number;
  readonly observacao?: string | null;
}
interface CompleteBody {
  readonly relatorio_tecnico?: import('./operations.types.js').CompletionInput['technicalReport'];
  readonly resultado: string;
  readonly observacao: string | null;
  readonly tecnicos_auxiliares_ids?: readonly string[];
  readonly modo_parada: ExecutionStopMode;
}
interface ActionReviewBody {
  readonly decisao: 'APPROVE' | 'REJECT';
  readonly comentario: string;
}

function user(request: FastifyRequest): AuthenticatedUser {
  if (request.auth) return request.auth.user;
  throw new AppError({
    code: 'AUTH_CONTEXT_MISSING',
    message: 'A sessão autenticada não está disponível.',
    statusCode: 401,
  });
}

function id(params: Params, key: keyof Params): string {
  const value = params[key];
  if (value) return value;
  throw new AppError({
    code: 'ROUTE_IDENTIFIER_MISSING',
    message: 'Identificador obrigatório ausente.',
    statusCode: 400,
  });
}

function audit(request: FastifyRequest) {
  const authenticated = user(request);
  const agent = request.headers['user-agent'];
  return {
    traceId: request.id,
    ipAddress: request.ip,
    userAgent: typeof agent === 'string' ? agent.slice(0, 2_048) : null,
    roleSnapshot: authenticated.roles.join(',') || authenticated.profile,
  };
}

function statuses(value: string | undefined): string[] {
  if (!value) return [];
  return [
    ...new Set(
      value
        .split(',')
        .map((item) => item.trim().toUpperCase())
        .filter(Boolean),
    ),
  ];
}

function multipartText(fields: Readonly<Record<string, unknown>>, name: string): string | null {
  const field = fields[name];
  if (field === null || typeof field !== 'object' || !('value' in field)) return null;
  const value = (field as { readonly value?: unknown }).value;
  if (typeof value !== 'string') return null;
  const normalized = value.trim();
  return normalized.length > 0 ? normalized : null;
}

function contentDisposition(fileName: string): string {
  const fallback = fileName.replaceAll(/[^\x20-\x7e]/gu, '_').replaceAll(/["\\]/gu, '_');
  return `inline; filename="${fallback}"; filename*=UTF-8''${encodeURIComponent(fileName)}`;
}

export class OperationsController {
  constructor(private readonly service: OperationsService) {}

  tracking = async (request: FastifyRequest<{ Querystring: {busca?:string;setor_id?:string;filtro?:string;pagina?:number} }>) =>
    successEnvelope(request,'pcm.tracking',await this.service.tracking(user(request),request.query.busca?.trim() ?? '',request.query.setor_id ?? null,request.query.filtro ?? 'all',request.query.pagina ?? 0));

  listWorkOrders = async (request: FastifyRequest<{ Querystring: WorkOrderQuery }>) =>
    successEnvelope(
      request,
      'maintenance.work-orders.list',
      await this.service.listWorkOrders(user(request), {
        search: request.query.busca?.trim() ?? '',
        status: request.query.status ?? null,
        assetId: request.query.ativo_id ?? null,
        limit: request.query.limite ?? 50,
      }),
    );

  getTechnicalContext = async (request: FastifyRequest) =>
    successEnvelope(
      request,
      'workflow.technical-context.get',
      await this.service.getTechnicalContext(user(request)),
    );

  listTechnicalDemands = async (request: FastifyRequest<{ Querystring: TechnicalDemandQuery }>) =>
    successEnvelope(
      request,
      'workflow.technical-demands.list',
      await this.service.listTechnicalDemands(user(request), {
        search: request.query.busca?.trim() ?? '',
        statuses: statuses(request.query.status),
        limit: request.query.limite ?? 100,
      }),
    );

  listTechnicalValidationReports = async (request: FastifyRequest) =>
    successEnvelope(
      request,
      'workflow.technical-reports.list',
      await this.service.listTechnicalValidationReports(user(request)),
    );

  assumeTechnicalDemand = async (request: FastifyRequest<{ Params: Params }>) =>
    successEnvelope(
      request,
      'workflow.technical-demands.assume',
      await this.service.assumeTechnicalDemand(
        user(request),
        id(request.params, 'demandId'),
        audit(request),
      ),
    );

  listMaintenanceActions = async (
    request: FastifyRequest<{ Querystring: MaintenanceActionQuery }>,
  ) =>
    successEnvelope(
      request,
      'maintenance.actions.list',
      await this.service.listMaintenanceActions(user(request), {
        search: request.query.busca?.trim() ?? '',
        statuses: statuses(request.query.status),
        assetId: request.query.ativo_id ?? null,
        limit: request.query.limite ?? 100,
      }),
    );

  getMaintenanceAction = async (request: FastifyRequest<{ Params: Params }>) =>
    successEnvelope(
      request,
      'maintenance.actions.get',
      await this.service.getMaintenanceAction(user(request), id(request.params, 'actionId')),
    );

  getWorkOrder = async (request: FastifyRequest<{ Params: Params }>) =>
    successEnvelope(
      request,
      'maintenance.work-orders.get',
      await this.service.getWorkOrder(user(request), id(request.params, 'workOrderId')),
    );

  createWorkOrder = async (request: FastifyRequest<{ Body: WorkOrderBody }>) => {
    const actor = user(request);
    if (request.body.decisao_pcm && [
      routeCapability('POST', '/v1/maintenance/work-orders/:workOrderId/submit-review', 'maintenance.work-orders.manage'),
      routeCapability('POST', '/v1/maintenance/work-orders/:workOrderId/release', 'maintenance.work-orders.release'),
      routeCapability('GET', '/v1/shared/requests/:id', 'maintenance.shared.read'),
    ].some(capability => !actor.capabilities.includes(capability))) {
      throw new AppError({ code: 'AUTH_CAPABILITY_REQUIRED', message: 'Seu perfil não possui permissão para decidir e liberar esta OS.', statusCode: 403 });
    }
    return successEnvelope(
      request,
      'maintenance.work-orders.create',
      await this.service.createWorkOrder(
        actor,
        {
          planVersionId: request.body.plano_versao_id ?? null,
          checklistVersionId: request.body.checklist_versao_id ?? null,
          assetId: request.body.ativo_id ?? null,
          assetTag: request.body.ativo_tag ?? null,
          originType: request.body.tipo_origem,
          originEntityId: request.body.entidade_origem_id,
          workType: request.body.tipo_trabalho,
          executionMode: request.body.modo_execucao,
          improvementCategory: request.body.categoria_melhoria ?? null,
          title: request.body.titulo,
          description: request.body.descricao,
          priority: request.body.prioridade,
          responsibleId: request.body.responsavel_id,
          scheduledFor: request.body.programada_para,
          technicalAnalysis: request.body.analise_tecnica,
        },
        audit(request),
        request.body.decisao_pcm,
      ),
    );
  };

  saveExternalBudget = async (request: FastifyRequest<{ Body: { mes: string; valor: number } }>) =>
    successEnvelope(
      request,
      'external-budget.save',
      await this.service.saveExternalBudget(
        user(request),
        request.body.mes,
        request.body.valor,
        audit(request),
      ),
    );
  enableExternalWork = async (
    request: FastifyRequest<{ Params: Params; Body: { justificativa: string } }>,
  ) =>
    successEnvelope(
      request,
      'work-orders.enable-external',
      await this.service.enableExternalWork(
        user(request),
        id(request.params, 'workOrderId'),
        request.body.justificativa,
        audit(request),
      ),
    );
  listHourlyRates = async (request: FastifyRequest) =>
    successEnvelope(request, 'labor-rates.list', await this.service.listHourlyRates(user(request)));
  recordHourlyRate = async (
    request: FastifyRequest<{
      Body: { usuario_id: string; custo_hora: number; vigente_desde?: string | null };
    }>,
  ) =>
    successEnvelope(
      request,
      'labor-rates.create',
      await this.service.recordHourlyRate(
        user(request),
        {
          userId: request.body.usuario_id,
          hourlyCost: request.body.custo_hora,
          effectiveFrom: request.body.vigente_desde ?? null,
        },
        audit(request),
      ),
    );

  listExternalServices = async (request: FastifyRequest<{ Params: Params }>) =>
    successEnvelope(
      request,
      'maintenance.work-orders.external-services.list',
      await this.service.listExternalServices(user(request), id(request.params, 'workOrderId')),
    );

  createExternalService = async (
    request: FastifyRequest<{ Params: Params; Body: ExternalServiceBody }>,
  ) => successEnvelope(
    request,
    'maintenance.work-orders.external-services.create',
    await this.service.createExternalService(
      user(request),
      id(request.params, 'workOrderId'),
      {
        costCategory: request.body.categoria_custo ?? "UNCLASSIFIED",
        providerName: request.body.prestador,
        description: request.body.descricao,
        amount: request.body.valor,
        serviceDate: request.body.data_servico,
        notes: request.body.observacao,
      },
      audit(request),
    ),
  );

  updateMaterialCost = async (
    request: FastifyRequest<{ Params: Params; Body: MaterialCostBody }>,
  ) => successEnvelope(
    request,
    'maintenance.material-usage.cost.update',
    await this.service.updateMaterialCost(
      user(request),
      id(request.params, 'materialUsageId'),
      { unitCost: request.body.valor_unitario },
      audit(request),
    ),
  );

  listImprovementRequests = async (request: FastifyRequest) =>
    successEnvelope(
      request,
      'maintenance.improvement-requests.list',
      await this.service.listImprovementRequests(user(request)),
    );

  createImprovementRequest = async (
    request: FastifyRequest<{ Body: ImprovementRequestBody }>,
  ) => successEnvelope(
    request,
    'maintenance.improvement-requests.create',
    await this.service.createImprovementRequest(
      user(request),
      {
        assetId: request.body.ativo_id,
        category: request.body.categoria,
        suggestion: request.body.sugestao,
        reason: request.body.motivo,
        gainSummary: request.body.ganho?.trim() || null,
        evidenceStorageObjectId: request.body.objeto_evidencia_id ?? null,
      },
      audit(request),
    ),
  );

  createImprovementRequestWithEvidence = async (request: FastifyRequest) => {
    const fields: Record<string, unknown> = {};
    let uploadedFile: { readonly filename: string; readonly mimetype: string; readonly buffer: Buffer } | null = null;
    for await (const part of request.parts({
      limits: { fileSize: request.server.environment.storage.maxEvidenceBytes + 1, files: 1, fields: 6, parts: 7 },
    })) {
      if (part.type === 'file') {
        const buffer = await part.toBuffer();
        if (part.file.truncated || buffer.byteLength > request.server.environment.storage.maxEvidenceBytes) {
          throw new AppError({ code: 'FILE_TOO_LARGE', message: 'A foto excede o tamanho máximo permitido.', statusCode: 413 });
        }
        uploadedFile = { filename: part.filename, mimetype: part.mimetype, buffer };
      } else fields[part.fieldname] = { value: part.value };
    }
    if (!uploadedFile) throw new AppError({ code: 'IMPROVEMENT_PHOTO_REQUIRED', message: 'Selecione uma foto para a melhoria.', statusCode: 400 });
    const category = multipartText(fields, 'categoria');
    if (!['MODIFICATION', 'MANUFACTURE', 'INSTALLATION', 'ADEQUACY', 'OTHER'].includes(category ?? '')) {
      throw new AppError({ code: 'IMPROVEMENT_CATEGORY_INVALID', message: 'A categoria da melhoria não é válida.', statusCode: 422 });
    }
    return successEnvelope(request, 'maintenance.improvement-requests.create', await this.service.createImprovementRequest(
      user(request),
      {
        assetId: multipartText(fields, 'ativo_id') ?? '',
        category: category as ImprovementCategory,
        suggestion: multipartText(fields, 'sugestao') ?? '',
        reason: multipartText(fields, 'motivo') ?? '',
        gainSummary: multipartText(fields, 'ganho'),
        evidenceStorageObjectId: null,
      },
      audit(request),
      {
        originalName: uploadedFile.filename,
        mediaType: uploadedFile.mimetype,
        stream: Readable.from(uploadedFile.buffer),
        observation: multipartText(fields, 'motivo'),
        capturedAt: null,
      },
    ));
  };

  correctWorkOrder = async (
    request: FastifyRequest<{ Params: Params; Body: WorkOrderCorrectionBody }>,
  ) =>
    successEnvelope(
      request,
      'maintenance.work-orders.correct',
      await this.service.correctWorkOrder(
        user(request),
        id(request.params, 'workOrderId'),
        {
          title: request.body.titulo,
          description: request.body.descricao,
          priority: request.body.prioridade,
          responsibleId: request.body.responsavel_id,
          scheduledFor: request.body.programada_para,
          technicalAnalysis: request.body.analise_tecnica,
          executionMode: request.body.modo_execucao,
          improvementCategory: request.body.categoria_melhoria ?? null,
        },
        audit(request),
      ),
    );

  cancelWorkOrder = async (
    request: FastifyRequest<{ Params: Params; Body: CancelWorkOrderBody }>,
  ) =>
    successEnvelope(
      request,
      'maintenance.work-orders.cancel',
      await this.service.cancelWorkOrder(
        user(request),
        id(request.params, 'workOrderId'),
        request.body.justificativa,
        audit(request),
      ),
    );

  submitReview = async (request: FastifyRequest<{ Params: Params; Body: SubmitBody }>) =>
    successEnvelope(
      request,
      'maintenance.work-orders.submit-review',
      await this.service.submitForReview(
        user(request),
        id(request.params, 'workOrderId'),
        {
          signaturePolicy: request.body.politica_assinatura,
          requiredSignatures: request.body.assinaturas_exigidas,
          firstResponseDueAt: request.body.primeira_resposta_ate,
          resolutionDueAt: request.body.resolucao_ate,
        },
        audit(request),
      ),
    );

  signDemand = async (request: FastifyRequest<{ Params: Params; Body: SignatureBody }>) =>
    successEnvelope(
      request,
      'workflow.technical-demands.sign',
      await this.service.signDemand(
        user(request),
        id(request.params, 'demandId'),
        {
          declaration: request.body.declaracao,
          meaning: request.body.significado,
        },
        audit(request),
      ),
    );

  requestChanges = async (request: FastifyRequest<{ Params: Params; Body: ChangesBody }>) =>
    successEnvelope(
      request,
      'workflow.technical-demands.request-changes',
      await this.service.requestChanges(
        user(request),
        id(request.params, 'demandId'),
        request.body.motivo,
        audit(request),
      ),
    );

  requestWorkOrderUpdate = async (request: FastifyRequest<{ Params: Params; Body: ChangesBody }>) =>
    successEnvelope(request, 'maintenance.work-orders.followup', await this.service.requestWorkOrderUpdate(user(request), id(request.params, 'workOrderId'), request.body.motivo, audit(request)));

  releaseWorkOrder = async (request: FastifyRequest<{ Params: Params }>) =>
    successEnvelope(
      request,
      'maintenance.work-orders.release',
      await this.service.releaseWorkOrder(
        user(request),
        id(request.params, 'workOrderId'),
        audit(request),
      ),
    );

  listActiveTechnicians = async (request: FastifyRequest) =>
    successEnvelope(request, 'maintenance.technicians.list', await this.service.listActiveTechnicians(user(request)));

  listWorkOrderSpecialties = async (request: FastifyRequest) =>
    successEnvelope(request, 'maintenance.work-order-specialties.list', await this.service.listWorkOrderSpecialties(user(request)));

  assignMaintenanceAction = async (
    request: FastifyRequest<{ Params: Params; Body: AssignActionBody }>,
  ) => successEnvelope(
    request,
    'maintenance.actions.assign',
    await this.service.assignMaintenanceAction(
      user(request), id(request.params, 'actionId'), request.body.responsavel_id, request.body.tecnicos_apoio_ids ?? [], audit(request),
    ),
  );

  listOperatorActions = async (
    request: FastifyRequest<{ Querystring: { readonly limite?: number; readonly historico?: boolean } }>,
  ) =>
    successEnvelope(
      request,
      'maintenance.operator-actions.list',
      await this.service.listOperatorActions(user(request), request.query.limite ?? 50, request.query.historico === true),
    );

  getOperatorAction = async (request: FastifyRequest<{ Params: Params }>) =>
    successEnvelope(
      request,
      'maintenance.operator-actions.get',
      await this.service.getOperatorAction(user(request), id(request.params, 'actionId')),
    );

  listActionParticipants = async (request: FastifyRequest<{ Params: Params }>) =>
    successEnvelope(request, 'maintenance.operator-actions.participants',
      await this.service.listActionParticipants(user(request), id(request.params, 'actionId')));

  inviteCollaborator = async (request: FastifyRequest<{ Params: Params; Body: InviteCollaboratorBody }>) =>
    successEnvelope(request, 'maintenance.operator-actions.collaborators.invite',
      await this.service.inviteCollaborator(user(request), id(request.params, 'actionId'), request.body.usuario_id, audit(request)));

  acceptCollaborator = async (request: FastifyRequest<{ Params: Params }>) =>
    successEnvelope(request, 'maintenance.operator-actions.collaborators.accept',
      await this.service.respondToCollaboratorInvite(user(request), id(request.params, 'actionId'), id(request.params, 'participantId'), 'ACCEPT', audit(request)));

  declineCollaborator = async (request: FastifyRequest<{ Params: Params }>) =>
    successEnvelope(request, 'maintenance.operator-actions.collaborators.decline',
      await this.service.respondToCollaboratorInvite(user(request), id(request.params, 'actionId'), id(request.params, 'participantId'), 'DECLINE', audit(request)));

  reviewMaintenanceAction = async (
    request: FastifyRequest<{ Params: Params; Body: ActionReviewBody }>,
  ) =>
    successEnvelope(
      request,
      'maintenance.actions.review',
      await this.service.reviewMaintenanceAction(
        user(request),
        id(request.params, 'actionId'),
        {
          decision: request.body.decisao,
          comment: request.body.comentario,
        },
        audit(request),
      ),
    );

  startOperatorAction = async (request: FastifyRequest<{ Params: Params; Body: StartBody }>) =>
    successEnvelope(
      request,
      'maintenance.operator-actions.start',
      await this.service.startOperatorAction(
        user(request),
        id(request.params, 'actionId'),
        request.body.modo_parada,
        audit(request),
      ),
    );

  saveOperatorResponses = async (
    request: FastifyRequest<{ Params: Params; Body: BatchResponseBody }>,
  ) =>
    successEnvelope(
      request,
      'maintenance.operator-actions.responses',
      await this.service.saveOperatorResponses(
        user(request),
        id(request.params, 'actionId'),
        request.body.itens.map((item) => ({
          itemId: item.item_id,
          response: item.resposta,
          numericValue: item.valor,
          observation: item.observacao,
        })),
        audit(request),
      ),
    );

  listOperatorMaterials = async (request: FastifyRequest<{ Params: Params }>) =>
    successEnvelope(
      request,
      'maintenance.operator-actions.materials.list',
      await this.service.listOperatorMaterials(user(request), id(request.params, 'actionId')),
    );

  consumeOperatorMaterial = async (
    request: FastifyRequest<{ Params: Params; Body: ConsumeMaterialBody }>,
  ) =>
    successEnvelope(
      request,
      'maintenance.operator-actions.materials.consume',
      await this.service.consumeOperatorMaterial(
        user(request),
        id(request.params, 'actionId'),
        {
          materialId: request.body.material_id,
          quantity: request.body.quantidade,
          observation: request.body.observacao ?? null,
        },
        audit(request),
      ),
    );

  validateOperatorAction = async (request: FastifyRequest<{ Params: Params }>) =>
    successEnvelope(
      request,
      'maintenance.operator-actions.validation',
      await this.service.validateOperatorActionCompletion(
        user(request),
        id(request.params, 'actionId'),
      ),
    );

  completeOperatorAction = async (
    request: FastifyRequest<{ Params: Params; Body: CompleteBody }>,
  ) =>
    successEnvelope(
      request,
      'maintenance.operator-actions.complete',
      await this.service.completeOperatorAction(
        user(request),
        id(request.params, 'actionId'),
        {
          result: request.body.resultado,
          observation: request.body.observacao,
          stopMode: request.body.modo_parada,
          supportTechnicianIds: request.body.tecnicos_auxiliares_ids ?? [],
          ...(request.body.relatorio_tecnico
            ? { technicalReport: request.body.relatorio_tecnico }
            : {}),
        },
        audit(request),
      ),
    );

  assumeAction = async (request: FastifyRequest<{ Params: Params }>) =>
    successEnvelope(
      request,
      'maintenance.operator-actions.assume',
      await this.service.assumeAction(
        user(request),
        id(request.params, 'actionId'),
        audit(request),
      ),
    );

  transferOperatorAction = async (request: FastifyRequest<{ Params: Params; Body: TransferActionBody }>) =>
    successEnvelope(
      request,
      'maintenance.operator-actions.transfer',
      await this.service.transferPausedAction(
        user(request),
        id(request.params, 'actionId'),
        request.body.usuario_id,
        request.body.justificativa,
        audit(request),
      ),
    );

  getExecution = async (request: FastifyRequest<{ Params: Params }>) =>
    successEnvelope(
      request,
      'maintenance.executions.get',
      await this.service.getExecution(user(request), id(request.params, 'executionId')),
    );

  validateExecutionCompletion = async (request: FastifyRequest<{ Params: Params }>) =>
    successEnvelope(
      request,
      'maintenance.executions.validation',
      await this.service.validateExecutionCompletion(
        user(request),
        id(request.params, 'executionId'),
      ),
    );

  startExecution = async (request: FastifyRequest<{ Params: Params; Body: StartBody }>) =>
    successEnvelope(
      request,
      'maintenance.executions.start',
      await this.service.startExecution(
        user(request),
        id(request.params, 'executionId'),
        request.body.modo_parada,
        audit(request),
      ),
    );

  pauseExecution = async (request: FastifyRequest<{ Params: Params; Body: PauseBody }>) =>
    successEnvelope(
      request,
      'maintenance.executions.pause',
      await this.service.pauseExecution(
        user(request),
        id(request.params, 'executionId'),
        request.body.motivo_codigo,
        request.body.motivo_detalhe ?? null,
        audit(request),
      ),
    );

  startParticipantSession = async (request: FastifyRequest<{ Params: Params }>) =>
    successEnvelope(request, 'maintenance.executions.sessions.start',
      await this.service.startParticipantSession(user(request), id(request.params, 'executionId'), audit(request)));

  pauseParticipantSession = async (request: FastifyRequest<{ Params: Params; Body: PauseParticipantBody }>) =>
    successEnvelope(request, 'maintenance.executions.sessions.pause',
      await this.service.pauseParticipantSession(user(request), id(request.params, 'executionId'), request.body.motivo, audit(request)));

  resumeParticipantSession = async (request: FastifyRequest<{ Params: Params }>) =>
    successEnvelope(request, 'maintenance.executions.sessions.resume',
      await this.service.startParticipantSession(user(request), id(request.params, 'executionId'), audit(request)));

  endParticipantSession = async (request: FastifyRequest<{ Params: Params }>) =>
    successEnvelope(request, 'maintenance.executions.sessions.end',
      await this.service.endParticipantSession(user(request), id(request.params, 'executionId'), audit(request)));

  resumeExecution = async (request: FastifyRequest<{ Params: Params }>) =>
    successEnvelope(
      request,
      'maintenance.executions.resume',
      await this.service.resumeExecution(
        user(request),
        id(request.params, 'executionId'),
        audit(request),
      ),
    );

  resumeExecutionForWorkOrder = async (request: FastifyRequest<{ Params: Params }>) =>
    successEnvelope(request, 'maintenance.work-orders.executions.resume',
      await this.service.resumeExecutionForWorkOrder(
        user(request), id(request.params, 'workOrderId'), id(request.params, 'executionId'), audit(request)));

  listExecutionPartShortages = async (request: FastifyRequest<{ Params: Params }>) =>
    successEnvelope(request, 'maintenance.executions.part-shortages.list',
      await this.service.listExecutionPartShortages(user(request), id(request.params, 'executionId')));

  listWorkOrderPartShortages = async (request: FastifyRequest<{ Params: Params }>) =>
    successEnvelope(request, 'maintenance.work-orders.part-shortages.list',
      await this.service.listWorkOrderPartShortages(user(request), id(request.params, 'workOrderId')));

  listPlantPartShortages = async (request: FastifyRequest) =>
    successEnvelope(request, 'maintenance.part-shortages.list', await this.service.listPlantPartShortages(user(request)));

  getPlantPartShortage = async (request: FastifyRequest<{ Params: Params }>) =>
    successEnvelope(request, 'maintenance.part-shortages.get', await this.service.getPlantPartShortage(user(request), id(request.params, 'shortageId')));

  createPartShortage = async (request: FastifyRequest<{ Params: Params }>) => {
    const fields: Record<string, unknown> = {};
    let uploadedFile: { readonly filename: string; readonly mimetype: string; readonly buffer: Buffer } | null = null;
    for await (const part of request.parts({
      limits: { fileSize: request.server.environment.storage.maxEvidenceBytes + 1, files: 1, fields: 6, parts: 7 },
    })) {
      if (part.type === 'file') {
        const buffer = await part.toBuffer();
        if (part.file.truncated || buffer.byteLength > request.server.environment.storage.maxEvidenceBytes) {
          throw new AppError({ code: 'FILE_TOO_LARGE', message: 'A foto excede o tamanho máximo permitido.', statusCode: 413 });
        }
        uploadedFile = { filename: part.filename, mimetype: part.mimetype, buffer };
      } else {
        fields[part.fieldname] = { value: part.value };
      }
    }
    const detail = await this.service.createPartShortage(
      user(request),
      id(request.params, 'executionId'),
      {
        partCode: multipartText(fields, 'codigo_peca'),
        description: multipartText(fields, 'descricao') ?? '',
        quantity: Number(multipartText(fields, 'quantidade')),
        unit: multipartText(fields, 'unidade') ?? '',
        observation: multipartText(fields, 'observacao'),
        blocking: multipartText(fields, 'impeditiva') === 'true',
      },
      uploadedFile ? {
        originalName: uploadedFile.filename,
        mediaType: uploadedFile.mimetype,
        stream: Readable.from(uploadedFile.buffer),
        observation: multipartText(fields, 'observacao'),
        capturedAt: null,
      } : null,
      audit(request),
    );
    return successEnvelope(request, 'maintenance.executions.part-shortages.create', detail);
  };

  resolvePartShortage = async (request: FastifyRequest<{ Params: Params; Body: ResolvePartShortageBody }>) =>
    successEnvelope(request, 'maintenance.work-orders.part-shortages.resolve',
      await this.service.transitionPartShortage(user(request), id(request.params, 'workOrderId'),
        id(request.params, 'shortageId'), 'RESOLVED', request.body.justificativa, audit(request)));

  cancelPartShortage = async (request: FastifyRequest<{ Params: Params; Body: ResolvePartShortageBody }>) =>
    successEnvelope(request, 'maintenance.work-orders.part-shortages.cancel',
      await this.service.transitionPartShortage(user(request), id(request.params, 'workOrderId'),
        id(request.params, 'shortageId'), 'CANCELLED', request.body.justificativa, audit(request)));

  createShiftHandoff = async (request: FastifyRequest<{ Params: Params; Body: ShiftHandoffBody }>) =>
    successEnvelope(request, 'maintenance.executions.shift-handoff',
      await this.service.createShiftHandoff(user(request), id(request.params, 'executionId'), {
        equipmentCondition: request.body.condicao_equipamento,
        pendingWork: request.body.trabalho_pendente,
        recommendedNextStep: request.body.proximo_passo,
        workPending: request.body.ha_trabalho_pendente,
      }, audit(request)));

  answerItem = async (request: FastifyRequest<{ Params: Params; Body: ResponseBody }>) =>
    successEnvelope(
      request,
      'maintenance.executions.items.answer',
      await this.service.answerItem(
        user(request),
        id(request.params, 'executionId'),
        id(request.params, 'itemId'),
        {
          textValue: request.body.resposta_texto,
          numberValue: request.body.resposta_numero,
          booleanValue: request.body.resposta_booleano,
          optionValue: request.body.resposta_opcao,
          observation: request.body.observacao,
          notApplicable: request.body.nao_aplicavel,
        },
        audit(request),
      ),
    );

  addEvidence = async (request: FastifyRequest<{ Params: Params; Body: EvidenceBody }>) =>
    successEnvelope(
      request,
      'maintenance.executions.items.evidence',
      await this.service.addEvidence(
        user(request),
        id(request.params, 'executionId'),
        id(request.params, 'itemId'),
        {
          storageObjectId: request.body.objeto_armazenamento_id,
          evidenceType: request.body.tipo,
          observation: request.body.observacao,
          capturedAt: request.body.capturada_em,
        },
        audit(request),
      ),
    );

  addEvidenceFile = async (request: FastifyRequest<{ Params: Params }>) => {
    const part = await request.file({
      limits: { fileSize: request.server.environment.storage.maxEvidenceBytes + 1, files: 1 },
    });
    if (!part) {
      throw new AppError({
        code: 'EVIDENCE_FILE_REQUIRED',
        message: 'Selecione uma foto para registrar a evidência.',
        statusCode: 400,
      });
    }

    const detail = await this.service.addEvidenceFile(
      user(request),
      id(request.params, 'executionId'),
      id(request.params, 'itemId'),
      {
        originalName: part.filename,
        mediaType: part.mimetype,
        stream: part.file,
        observation: multipartText(part.fields, 'observacao'),
        capturedAt: multipartText(part.fields, 'capturada_em'),
      },
      audit(request),
    );
    return successEnvelope(request, 'maintenance.executions.items.evidence.upload', detail);
  };

  openEvidenceFile = async (request: FastifyRequest<{ Params: Params }>, reply: FastifyReply) => {
    const file = await this.service.openEvidenceFile(user(request), id(request.params, 'objectId'));
    reply
      .header('Cache-Control', 'private, no-store, max-age=0')
      .header('Content-Disposition', contentDisposition(file.originalName))
      .header('Content-Length', String(file.byteSize))
      .header('Content-Type', file.mediaType)
      .header('ETag', `"sha256-${file.checksumSha256}"`)
      .header('X-Content-Type-Options', 'nosniff');
    return reply.send(file.stream);
  };

  openImprovementEvidence = async (request: FastifyRequest<{ Params: Params }>, reply: FastifyReply) => {
    const file = await this.service.openImprovementEvidence(user(request), id(request.params, 'requestId'));
    reply.header('Cache-Control', 'private, no-store, max-age=0')
      .header('Content-Disposition', contentDisposition(file.originalName))
      .header('Content-Length', String(file.byteSize)).header('Content-Type', file.mediaType)
      .header('ETag', `"sha256-${file.checksumSha256}"`).header('X-Content-Type-Options', 'nosniff');
    return reply.send(file.stream);
  };

  completeExecution = async (request: FastifyRequest<{ Params: Params; Body: CompleteBody }>) =>
    successEnvelope(
      request,
      'maintenance.executions.complete',
      await this.service.completeExecution(
        user(request),
        id(request.params, 'executionId'),
        {
          result: request.body.resultado,
          observation: request.body.observacao,
          stopMode: request.body.modo_parada,
          supportTechnicianIds: request.body.tecnicos_auxiliares_ids ?? [],
          ...(request.body.relatorio_tecnico
            ? { technicalReport: request.body.relatorio_tecnico }
            : {}),
        },
        audit(request),
      ),
    );
}
