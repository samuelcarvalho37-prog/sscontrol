import { type FastifyPluginAsyncTypebox } from '@fastify/type-provider-typebox';
import { Type } from 'typebox';

import { successEnvelopeSchema } from '../auth/auth.schemas.js';
import type { OperationsController } from './operations.controller.js';
import {
  actionReviewBodySchema,
  assignActionBodySchema,
  cancelWorkOrderBodySchema,
  completeExecutionBodySchema,
  correctWorkOrderBodySchema,
  consumeMaterialBodySchema,
  createWorkOrderBodySchema,
  evidenceBodySchema,
  externalServiceBodySchema,
  executionBatchResponseBodySchema,
  executionResponseBodySchema,
  maintenanceActionListQuerySchema,
  materialCostBodySchema,
  improvementRequestBodySchema,
  inviteCollaboratorBodySchema,
  operatorActionListQuerySchema,
  operationsIdentifierParamsSchema,
  pauseExecutionBodySchema,
  pauseParticipantSessionBodySchema,
  resolvePartShortageBodySchema,
  requestChangesBodySchema,
  signatureBodySchema,
  startExecutionBodySchema,
  shiftHandoffBodySchema,
  submitReviewBodySchema,
  technicalDemandListQuerySchema,
  transferActionBodySchema,
  workOrderListQuerySchema,
  trackingListQuerySchema,
} from './operations.schemas.js';

const secured = {
  response: { 200: successEnvelopeSchema },
  security: [{ bearerAuth: [] }],
  tags: ['Operations'],
};

export function createOperationsRoutes(
  controller: OperationsController,
): FastifyPluginAsyncTypebox {
  return (app) => {
    app.get('/v1/workflow/technical-context', {
      preHandler: (request) => app.authorize(request, 'maintenance.work-orders.review'),
      schema: {
        ...secured,
        summary: 'Consulta o escopo técnico e as capacidades do Gestor.',
      },
      handler: controller.getTechnicalContext,
    });
    app.get('/v1/workflow/technical-demands', {
      preHandler: (request) => app.authorize(request, 'maintenance.work-orders.review'),
      schema: {
        ...secured,
        querystring: technicalDemandListQuerySchema,
        summary: 'Consulta somente demandas visíveis no escopo técnico atual.',
      },
      handler: controller.listTechnicalDemands,
    });
    app.get('/v1/workflow/technical-reports', {
      preHandler: (request) => app.authorize(request, 'maintenance.work-orders.review'),
      schema: { ...secured, summary: 'Consulta relatórios auditáveis da área técnica atual.' },
      handler: controller.listTechnicalValidationReports,
    });
    app.post('/v1/workflow/technical-demands/:demandId/assume', {
      preHandler: (request) => app.authorize(request, 'maintenance.work-orders.review'),
      schema: {
        ...secured,
        params: operationsIdentifierParamsSchema,
        summary: 'Assume uma demanda elegível sem alterar sua política de assinatura.',
      },
      handler: controller.assumeTechnicalDemand,
    });
    app.get('/v1/maintenance/actions', {
      preHandler: (request) => app.authorize(request, 'maintenance.executions.read'),
      schema: {
        ...secured,
        querystring: maintenanceActionListQuerySchema,
        summary: 'Consulta ações ativas e concluídas para acompanhamento técnico.',
      },
      handler: controller.listMaintenanceActions,
    });
    app.get('/v1/maintenance/technicians', {
      preHandler: (request) => app.authorize(request, 'maintenance.actions.assign'),
      schema: { ...secured, summary: 'Lista técnicos ativos disponíveis para atribuição.' },
      handler: controller.listActiveTechnicians,
    });
    app.get('/v1/maintenance/technical-specialties', {
      preHandler: (request) => app.authorize(request, 'maintenance.work-orders.manage'),
      schema: { ...secured, summary: 'Lista especialidades técnicas ativas para definir a elegibilidade de uma OS.' },
      handler: controller.listWorkOrderSpecialties,
    });
    app.put('/v1/maintenance/actions/:actionId/assignment', {
      preHandler: (request) => app.authorize(request, 'maintenance.actions.assign'),
      schema: { ...secured, params: operationsIdentifierParamsSchema, body: assignActionBodySchema, summary: 'Atribui uma ação pronta a um técnico ativo.' },
      handler: controller.assignMaintenanceAction,
    });
    app.get('/v1/maintenance/actions/:actionId', {
      preHandler: (request) => app.authorize(request, 'maintenance.executions.read'),
      schema: {
        ...secured,
        params: operationsIdentifierParamsSchema,
        summary: 'Consulta a ação, o checklist materializado e suas evidências.',
      },
      handler: controller.getMaintenanceAction,
    });
    app.post('/v1/maintenance/actions/:actionId/review', {
      preHandler: (request) => app.authorize(request, 'maintenance.work-orders.review'),
      schema: {
        ...secured,
        params: operationsIdentifierParamsSchema,
        body: actionReviewBodySchema,
        summary: 'Aprova ou devolve uma execucao concluida pelo Operador.',
      },
      handler: controller.reviewMaintenanceAction,
    });
    app.post('/v1/maintenance/work-orders/:workOrderId/followup', {
      preHandler: (request) => app.authorize(request, 'maintenance.work-orders.manage'),
      schema: { ...secured, params: operationsIdentifierParamsSchema, body: requestChangesBodySchema, summary: 'Solicita atualização ao responsável e ao executor da OS.' },
      handler: controller.requestWorkOrderUpdate,
    });
    app.get('/v1/pcm/tracking', {
      preHandler: (request) => app.authorize(request,'maintenance.work-orders.read'),
      schema: {...secured,querystring:trackingListQuerySchema,summary:'Acompanhamento paginado com contadores completos.'}, handler:controller.tracking,
    });
    app.get('/v1/maintenance/work-orders', {
      preHandler: (request) => app.authorize(request, 'maintenance.work-orders.read'),
      schema: {
        ...secured,
        querystring: workOrderListQuerySchema,
        summary: 'Consulta a fila rastreável de ordens.',
      },
      handler: controller.listWorkOrders,
    });
    app.post('/v1/maintenance/work-orders', {
      preHandler: (request) => app.authorize(request, 'maintenance.work-orders.manage'),
      schema: {
        ...secured,
        body: createWorkOrderBodySchema,
        summary: 'Cria OS a partir de plano publicado.',
      },
      handler: controller.createWorkOrder,
    });
    app.get('/v1/maintenance/work-orders/:workOrderId', {
      preHandler: (request) => app.authorize(request, 'maintenance.work-orders.read'),
      schema: {
        ...secured,
        params: operationsIdentifierParamsSchema,
        summary: 'Consulta OS, validação, assinaturas e ações.',
      },
      handler: controller.getWorkOrder,
    });
    // Reuse the existing financial permissions; never grant cost access to executors.
    app.get('/v1/maintenance/labor-rates', {
      preHandler: request => app.authorize(request, 'maintenance.work-orders.manage'),
      schema: { ...secured },
      handler: controller.listHourlyRates,
    });
    app.post('/v1/maintenance/labor-rates', {
      preHandler: request => app.authorize(request, 'maintenance.work-orders.manage'),
      schema: { ...secured, body: Type.Object({
        usuario_id: Type.String({ format: 'uuid' }),
        custo_hora: Type.Number({ minimum: 0, maximum: 1000000 }),
        vigente_desde: Type.Optional(Type.Union([Type.Null(), Type.String({ format: 'date-time' })])),
      }, { additionalProperties: false }) },
      handler: controller.recordHourlyRate,
    });
    app.post('/v1/maintenance/external-labor-budget', {
      preHandler: request => app.authorize(request, 'maintenance.work-orders.manage'),
      schema: { ...secured, body: Type.Object({
        mes: Type.String({ pattern: '^[1-9][0-9]{3}-(0[1-9]|1[0-2])$' }),
        valor: Type.Number({ minimum: 0, maximum: Number.MAX_SAFE_INTEGER }),
      }, { additionalProperties: false }) },
      handler: controller.saveExternalBudget,
    });
    app.post('/v1/maintenance/work-orders/:workOrderId/enable-external', {
      preHandler: request => app.authorize(request, 'maintenance.work-orders.manage'),
      schema: { ...secured, params: operationsIdentifierParamsSchema,
        body: Type.Object({ justificativa: Type.String({ minLength: 10, maxLength: 1000 }) }, { additionalProperties: false }) },
      handler: controller.enableExternalWork,
    });
    app.get('/v1/maintenance/work-orders/:workOrderId/external-services', {
      preHandler: (request) => app.authorize(request, 'maintenance.work-orders.read'),
      schema: { ...secured, params: operationsIdentifierParamsSchema, summary: 'Lista serviços externos e custos vinculados à OS.' },
      handler: controller.listExternalServices,
    });
    app.post('/v1/maintenance/work-orders/:workOrderId/external-services', {
      preHandler: (request) => app.authorize(request, 'maintenance.work-orders.manage'),
      schema: { ...secured, params: operationsIdentifierParamsSchema, body: externalServiceBodySchema, summary: 'Registra serviço externo sem criar usuário técnico artificial.' },
      handler: controller.createExternalService,
    });
    app.patch('/v1/maintenance/material-usage/:materialUsageId/cost', {
      preHandler: (request) => app.authorize(request, 'maintenance.work-orders.manage'),
      schema: { ...secured, params: operationsIdentifierParamsSchema, body: materialCostBodySchema, summary: 'Complementa custo desconhecido de material com auditoria.' },
      handler: controller.updateMaterialCost,
    });
    app.get('/v1/maintenance/improvement-requests', {
      preHandler: (request) => app.authorize(request, 'maintenance.improvements.read'),
      schema: { ...secured, summary: 'Lista solicitações de melhoria para avaliação do PCM.' },
      handler: controller.listImprovementRequests,
    });
    app.get('/v1/maintenance/improvement-requests/:requestId/evidence', {
      preHandler: (request) => app.authorize(request, 'maintenance.improvements.read'),
      schema: { security: secured.security, tags: secured.tags, params: operationsIdentifierParamsSchema,
        summary: 'Abre a foto privada de uma melhoria no escopo autorizado.' },
      handler: controller.openImprovementEvidence,
    });
    app.post('/v1/maintenance/improvement-requests', {
      preHandler: (request) => app.authorize(request, 'maintenance.executions.perform'),
      schema: { ...secured, body: improvementRequestBodySchema, summary: 'Registra oportunidade de melhoria identificada pelo técnico.' },
      handler: controller.createImprovementRequest,
    });
    app.post('/v1/maintenance/improvement-requests/with-evidence', {
      preHandler: (request) => app.authorize(request, 'maintenance.executions.perform'),
      bodyLimit: 10 * 1024 * 1024,
      schema: { ...secured, consumes: ['multipart/form-data'], summary: 'Registra melhoria com foto privada.' },
      handler: controller.createImprovementRequestWithEvidence,
    });
    app.patch('/v1/maintenance/work-orders/:workOrderId', {
      preHandler: (request) => app.authorize(request, 'maintenance.work-orders.manage'),
      schema: {
        ...secured,
        params: operationsIdentifierParamsSchema,
        body: correctWorkOrderBodySchema,
        summary: 'Corrige uma OS devolvida e preserva a revisão anterior no histórico.',
      },
      handler: controller.correctWorkOrder,
    });
    app.post('/v1/maintenance/work-orders/:workOrderId/cancel', {
      preHandler: (request) => app.authorize(request, 'maintenance.work-orders.manage'),
      schema: {
        ...secured,
        params: operationsIdentifierParamsSchema,
        body: cancelWorkOrderBodySchema,
        summary: 'Cancela uma OS ainda em rascunho, preserva o histórico e libera sua ocorrência para nova OS.',
      },
      handler: controller.cancelWorkOrder,
    });
    app.post('/v1/maintenance/work-orders/:workOrderId/submit-review', {
      preHandler: (request) => app.authorize(request, 'maintenance.work-orders.manage'),
      schema: {
        ...secured,
        params: operationsIdentifierParamsSchema,
        body: submitReviewBodySchema,
        summary: 'Sela a OS e cria a demanda de validação.',
      },
      handler: controller.submitReview,
    });
    app.post('/v1/workflow/technical-demands/:demandId/sign', {
      // A assinatura é autorizada pela atribuição assinante e pelo requisito pendente
      // verificados no serviço; a capacidade genérica não substitui essa delegação.
      preHandler: app.authenticate,
      schema: {
        ...secured,
        params: operationsIdentifierParamsSchema,
        body: signatureBodySchema,
        summary: 'Registra assinatura técnica permanente.',
      },
      handler: controller.signDemand,
    });
    app.post('/v1/workflow/technical-demands/:demandId/request-changes', {
      preHandler: app.authenticate,
      schema: {
        ...secured,
        params: operationsIdentifierParamsSchema,
        body: requestChangesBodySchema,
        summary: 'Devolve a OS ao PCM com justificativa.',
      },
      handler: controller.requestChanges,
    });
    app.post('/v1/maintenance/work-orders/:workOrderId/release', {
      preHandler: (request) => app.authorize(request, 'maintenance.work-orders.release'),
      schema: {
        ...secured,
        params: operationsIdentifierParamsSchema,
        summary: 'Libera OS validada e cria a ação do Operador.',
      },
      handler: controller.releaseWorkOrder,
    });
    app.get('/v1/maintenance/operator-actions', {
      preHandler: (request) => app.authorize(request, 'maintenance.executions.perform'),
      schema: {
        ...secured,
        querystring: operatorActionListQuerySchema,
        summary: 'Consulta somente ações executáveis e não concluídas.',
      },
      handler: controller.listOperatorActions,
    });
    app.get('/v1/maintenance/operator-actions/:actionId', {
      preHandler: (request) => app.authorize(request, 'maintenance.executions.perform'),
      schema: {
        ...secured,
        params: operationsIdentifierParamsSchema,
        summary: 'Consulta o contexto executável da ação e seu checklist publicado.',
      },
      handler: controller.getOperatorAction,
    });
    app.get('/v1/maintenance/operator-actions/:actionId/participants', {
      preHandler: (request) => app.authorize(request, 'maintenance.executions.read'),
      schema: { ...secured, params: operationsIdentifierParamsSchema, summary: 'Lista participantes e convites da execução.' },
      handler: controller.listActionParticipants,
    });
    app.post('/v1/maintenance/operator-actions/:actionId/collaborators', {
      preHandler: (request) => app.authorize(request, 'maintenance.executions.perform'),
      schema: { ...secured, params: operationsIdentifierParamsSchema, body: inviteCollaboratorBodySchema, summary: 'Convida técnico para colaborar na execução.' },
      handler: controller.inviteCollaborator,
    });
    app.post('/v1/maintenance/operator-actions/:actionId/collaborators/:participantId/accept', {
      preHandler: (request) => app.authorize(request, 'maintenance.executions.perform'),
      schema: { ...secured, params: operationsIdentifierParamsSchema, summary: 'Aceita convite para colaborar.' },
      handler: controller.acceptCollaborator,
    });
    app.post('/v1/maintenance/operator-actions/:actionId/collaborators/:participantId/decline', {
      preHandler: (request) => app.authorize(request, 'maintenance.executions.perform'),
      schema: { ...secured, params: operationsIdentifierParamsSchema, summary: 'Recusa convite para colaborar.' },
      handler: controller.declineCollaborator,
    });
    app.post('/v1/maintenance/operator-actions/:actionId/start', {
      preHandler: (request) => app.authorize(request, 'maintenance.executions.perform'),
      schema: {
        ...secured,
        params: operationsIdentifierParamsSchema,
        body: startExecutionBodySchema,
        summary: 'Assume e inicia a ação de forma atômica e idempotente.',
      },
      handler: controller.startOperatorAction,
    });
    app.put('/v1/maintenance/operator-actions/:actionId/responses', {
      preHandler: (request) => app.authorize(request, 'maintenance.executions.perform'),
      schema: {
        ...secured,
        params: operationsIdentifierParamsSchema,
        body: executionBatchResponseBodySchema,
        summary: 'Salva um lote de respostas de forma transacional.',
      },
      handler: controller.saveOperatorResponses,
    });
    app.get('/v1/maintenance/operator-actions/:actionId/materials', {
      preHandler: (request) => app.authorize(request, 'maintenance.executions.perform'),
      schema: { ...secured, params: operationsIdentifierParamsSchema, summary: 'Consulta materiais ativos para consumo na execução.' },
      handler: controller.listOperatorMaterials,
    });
    app.post('/v1/maintenance/operator-actions/:actionId/materials', {
      preHandler: (request) => app.authorize(request, 'maintenance.executions.perform'),
      schema: { ...secured, params: operationsIdentifierParamsSchema, body: consumeMaterialBodySchema, summary: 'Baixa material do estoque e registra seu custo na OS.' },
      handler: controller.consumeOperatorMaterial,
    });
    app.get('/v1/maintenance/operator-actions/:actionId/validation', {
      preHandler: (request) => app.authorize(request, 'maintenance.executions.perform'),
      schema: {
        ...secured,
        params: operationsIdentifierParamsSchema,
        summary: 'Valida bloqueios da ação antes da conclusão.',
      },
      handler: controller.validateOperatorAction,
    });
    app.post('/v1/maintenance/operator-actions/:actionId/complete', {
      preHandler: (request) => app.authorize(request, 'maintenance.executions.perform'),
      schema: {
        ...secured,
        params: operationsIdentifierParamsSchema,
        body: completeExecutionBodySchema,
        summary: 'Conclui a ação do Operador após validar todos os bloqueios.',
      },
      handler: controller.completeOperatorAction,
    });
    app.post('/v1/maintenance/operator-actions/:actionId/assume', {
      preHandler: (request) => app.authorize(request, 'maintenance.executions.perform'),
      schema: {
        ...secured,
        params: operationsIdentifierParamsSchema,
        summary: 'Assume a ação e materializa o checklist publicado.',
      },
      handler: controller.assumeAction,
    });
    app.post('/v1/maintenance/operator-actions/:actionId/transfer', {
      preHandler: (request) => app.authorize(request, 'maintenance.executions.perform'),
      schema: {
        ...secured,
        params: operationsIdentifierParamsSchema,
        body: transferActionBodySchema,
        summary: 'Transfere uma execução pausada para outro técnico da empresa.',
      },
      handler: controller.transferOperatorAction,
    });
    app.get('/v1/maintenance/executions/:executionId', {
      preHandler: (request) => app.authorize(request, 'maintenance.executions.read'),
      schema: {
        ...secured,
        params: operationsIdentifierParamsSchema,
        summary: 'Consulta execução e respostas materializadas.',
      },
      handler: controller.getExecution,
    });
    app.get('/v1/maintenance/executions/:executionId/validation', {
      preHandler: (request) => app.authorize(request, 'maintenance.executions.read'),
      schema: {
        ...secured,
        params: operationsIdentifierParamsSchema,
        summary: 'Valida respostas e evidências antes da conclusão.',
      },
      handler: controller.validateExecutionCompletion,
    });
    app.post('/v1/maintenance/executions/:executionId/start', {
      preHandler: (request) => app.authorize(request, 'maintenance.executions.perform'),
      schema: {
        ...secured,
        params: operationsIdentifierParamsSchema,
        body: startExecutionBodySchema,
        summary: 'Inicia a execução atribuída.',
      },
      handler: controller.startExecution,
    });
    app.post('/v1/maintenance/executions/:executionId/pause', {
      preHandler: (request) => app.authorize(request, 'maintenance.executions.perform'),
      schema: {
        ...secured,
        params: operationsIdentifierParamsSchema,
        body: pauseExecutionBodySchema,
        summary: 'Pausa uma execução em andamento e registra o motivo.',
      },
      handler: controller.pauseExecution,
    });
    app.post('/v1/maintenance/executions/:executionId/resume', {
      preHandler: (request) => app.authorize(request, 'maintenance.executions.perform'),
      schema: {
        ...secured,
        params: operationsIdentifierParamsSchema,
        summary: 'Retoma uma execução pausada sem contabilizar o tempo de pausa.',
      },
      handler: controller.resumeExecution,
    });
    app.post('/v1/maintenance/work-orders/:workOrderId/executions/:executionId/resume', {
      preHandler: (request) => app.authorize(request, 'maintenance.work-orders.manage'),
      schema: { ...secured, params: operationsIdentifierParamsSchema, summary: 'PCM retoma execução dentro do escopo de planta.' },
      handler: controller.resumeExecutionForWorkOrder,
    });
    app.get('/v1/maintenance/executions/:executionId/part-shortages', {
      preHandler: (request) => app.authorize(request, 'maintenance.executions.read'),
      schema: { ...secured, params: operationsIdentifierParamsSchema, summary: 'Lista pendências de peça visíveis à equipe da execução.' },
      handler: controller.listExecutionPartShortages,
    });
    app.post('/v1/maintenance/executions/:executionId/part-shortages', {
      preHandler: (request) => app.authorize(request, 'maintenance.executions.perform'),
      schema: { ...secured, consumes: ['multipart/form-data'], params: operationsIdentifierParamsSchema, summary: 'Registra falta de peça sem pausar automaticamente a OS.' },
      handler: controller.createPartShortage,
    });
    app.post('/v1/maintenance/executions/:executionId/shift-handoffs', {
      preHandler: (request) => app.authorize(request, 'maintenance.executions.perform'),
      schema: { ...secured, params: operationsIdentifierParamsSchema, body: shiftHandoffBodySchema, summary: 'Registra passagem de turno e encerra somente a sessão do solicitante.' },
      handler: controller.createShiftHandoff,
    });
    app.get('/v1/maintenance/work-orders/:workOrderId/part-shortages', {
      preHandler: (request) => app.authorize(request, 'maintenance.work-orders.read'),
      schema: { ...secured, params: operationsIdentifierParamsSchema, summary: 'Lista pendências de peça no escopo PCM.' },
      handler: controller.listWorkOrderPartShortages,
    });
    app.get('/v1/maintenance/part-shortages', {
      preHandler: (request) => app.authorize(request, 'maintenance.work-orders.read'),
      schema: { ...secured, summary: 'Lista pendências de peça visíveis no escopo PCM do usuário.' },
      handler: controller.listPlantPartShortages,
    });
    app.get('/v1/maintenance/part-shortages/:shortageId', {
      preHandler: (request) => app.authorize(request, 'maintenance.work-orders.read'),
      schema: { ...secured, params: operationsIdentifierParamsSchema, summary: 'Busca pendência de peça pelo ID no escopo de planta do PCM.' },
      handler: controller.getPlantPartShortage,
    });
    app.post('/v1/maintenance/work-orders/:workOrderId/part-shortages/:shortageId/resolve', {
      preHandler: (request) => app.authorize(request, 'maintenance.work-orders.manage'),
      schema: { ...secured, params: operationsIdentifierParamsSchema, body: resolvePartShortageBodySchema, summary: 'Resolve pendência de peça com justificativa auditável.' },
      handler: controller.resolvePartShortage,
    });
    app.post('/v1/maintenance/work-orders/:workOrderId/part-shortages/:shortageId/cancel', {
      preHandler: (request) => app.authorize(request, 'maintenance.work-orders.manage'),
      schema: { ...secured, params: operationsIdentifierParamsSchema, body: resolvePartShortageBodySchema, summary: 'Cancela pendência de peça com justificativa auditável.' },
      handler: controller.cancelPartShortage,
    });
    app.post('/v1/maintenance/executions/:executionId/sessions/start', {
      preHandler: (request) => app.authorize(request, 'maintenance.executions.perform'),
      schema: { ...secured, params: operationsIdentifierParamsSchema, summary: 'Inicia intervalo individual de trabalho.' },
      handler: controller.startParticipantSession,
    });
    app.post('/v1/maintenance/executions/:executionId/sessions/pause', {
      preHandler: (request) => app.authorize(request, 'maintenance.executions.perform'),
      schema: { ...secured, params: operationsIdentifierParamsSchema, body: pauseParticipantSessionBodySchema, summary: 'Pausa somente o intervalo individual de trabalho.' },
      handler: controller.pauseParticipantSession,
    });
    app.post('/v1/maintenance/executions/:executionId/sessions/resume', {
      preHandler: (request) => app.authorize(request, 'maintenance.executions.perform'),
      schema: { ...secured, params: operationsIdentifierParamsSchema, summary: 'Abre novo intervalo individual de trabalho.' },
      handler: controller.resumeParticipantSession,
    });
    app.post('/v1/maintenance/executions/:executionId/sessions/end', {
      preHandler: (request) => app.authorize(request, 'maintenance.executions.perform'),
      schema: { ...secured, params: operationsIdentifierParamsSchema, summary: 'Encerra o intervalo individual de trabalho.' },
      handler: controller.endParticipantSession,
    });
    app.put('/v1/maintenance/executions/:executionId/items/:itemId/response', {
      preHandler: (request) => app.authorize(request, 'maintenance.executions.perform'),
      schema: {
        ...secured,
        params: operationsIdentifierParamsSchema,
        body: executionResponseBodySchema,
        summary: 'Registra e valida a resposta de uma etapa.',
      },
      handler: controller.answerItem,
    });
    app.post('/v1/maintenance/executions/:executionId/items/:itemId/evidence', {
      preHandler: (request) => app.authorize(request, 'maintenance.executions.perform'),
      schema: {
        ...secured,
        params: operationsIdentifierParamsSchema,
        body: evidenceBodySchema,
        summary: 'Vincula evidência previamente armazenada à etapa.',
      },
      handler: controller.addEvidence,
    });
    app.post('/v1/maintenance/executions/:executionId/items/:itemId/evidence-file', {
      preHandler: (request) => app.authorize(request, 'maintenance.executions.perform'),
      schema: {
        ...secured,
        consumes: ['multipart/form-data'],
        params: operationsIdentifierParamsSchema,
        summary: 'Armazena uma foto privada e a vincula à etapa da execução.',
      },
      handler: controller.addEvidenceFile,
    });
    app.get('/v1/maintenance/evidence-files/:objectId', {
      preHandler: (request) => app.authorize(request, 'maintenance.executions.read'),
      schema: {
        security: secured.security,
        tags: secured.tags,
        params: operationsIdentifierParamsSchema,
        summary: 'Lê uma evidência privada autorizada do tenant.',
      },
      handler: controller.openEvidenceFile,
    });
    app.post('/v1/maintenance/executions/:executionId/complete', {
      preHandler: (request) => app.authorize(request, 'maintenance.executions.perform'),
      schema: {
        ...secured,
        params: operationsIdentifierParamsSchema,
        body: completeExecutionBodySchema,
        summary: 'Conclui somente após validar respostas e evidências.',
      },
      handler: controller.completeExecution,
    });
    return Promise.resolve();
  };
}
