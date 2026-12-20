import { Type } from '@fastify/type-provider-typebox';

const uuid = Type.String({ format: 'uuid' });
const nullableUuid = Type.Union([Type.Null(), uuid]);
const nullableDateTime = Type.Union([Type.Null(), Type.String({ format: 'date-time' })]);
const nullableText = Type.Union([Type.Null(), Type.String({ maxLength: 4_000 })]);
// A single JSON Schema type union prevents Ajv's anyOf coercion from turning
// valid zero/false responses into null before they reach the service.
const nullableNumber = Type.Unsafe<number | null>({ type: ['number', 'null'] });
const nullableBoolean = Type.Unsafe<boolean | null>({ type: ['boolean', 'null'] });

export const trackingListQuerySchema = Type.Object({
  busca: Type.Optional(Type.String({maxLength:160})), setor_id: Type.Optional(uuid),
  filtro: Type.Optional(Type.Union(['all','running','blocked','late','completed','queued'].map(value => Type.Literal(value)))),
  pagina: Type.Optional(Type.Integer({minimum:0,maximum:100000})),
}, {additionalProperties:false});

export const operationsIdentifierParamsSchema = Type.Object(
  {
    workOrderId: Type.Optional(uuid),
    demandId: Type.Optional(uuid),
    actionId: Type.Optional(uuid),
    executionId: Type.Optional(uuid),
    itemId: Type.Optional(uuid),
    objectId: Type.Optional(uuid),
    materialId: Type.Optional(uuid),
    materialUsageId: Type.Optional(uuid),
    serviceId: Type.Optional(uuid),
    requestId: Type.Optional(uuid),
    participantId: Type.Optional(uuid),
    shortageId: Type.Optional(uuid),
  },
  { additionalProperties: false },
);

export const workOrderListQuerySchema = Type.Object(
  {
    busca: Type.Optional(Type.String({ maxLength: 160 })),
    status: Type.Optional(Type.String({ maxLength: 40 })),
    ativo_id: Type.Optional(uuid),
    limite: Type.Optional(Type.Integer({ minimum: 1, maximum: 100 })),
  },
  { additionalProperties: false },
);

export const technicalDemandListQuerySchema = Type.Object(
  {
    busca: Type.Optional(Type.String({ maxLength: 160 })),
    status: Type.Optional(Type.String({ maxLength: 400 })),
    limite: Type.Optional(Type.Integer({ minimum: 1, maximum: 300 })),
  },
  { additionalProperties: false },
);

export const maintenanceActionListQuerySchema = Type.Object(
  {
    busca: Type.Optional(Type.String({ maxLength: 160 })),
    status: Type.Optional(Type.String({ maxLength: 240 })),
    ativo_id: Type.Optional(uuid),
    limite: Type.Optional(Type.Integer({ minimum: 1, maximum: 300 })),
  },
  { additionalProperties: false },
);

export const operatorActionListQuerySchema = Type.Object(
  {
    limite: Type.Optional(Type.Integer({ minimum: 1, maximum: 100 })),
    historico: Type.Optional(Type.Boolean()),
  },
  { additionalProperties: false },
);

export const assignActionBodySchema = Type.Object(
  { responsavel_id: uuid, tecnicos_apoio_ids: Type.Optional(Type.Array(uuid, { maxItems: 3, uniqueItems: true })) },
  { additionalProperties: false },
);

export const createWorkOrderBodySchema = Type.Object(
  {
    decisao_pcm: Type.Optional(Type.Union([Type.Literal('RELEASE'), Type.Literal('VERIFY')])),
    checklist_versao_id: Type.Optional(uuid),
    plano_versao_id: Type.Optional(uuid),
    ativo_id: Type.Optional(uuid),
    ativo_tag: Type.Optional(Type.String({ minLength: 1, maxLength: 120 })),
    tipo_origem: Type.String({ minLength: 1, maxLength: 80 }),
    entidade_origem_id: nullableUuid,
    tipo_trabalho: Type.Union([
      Type.Literal('CORRECTIVE'),
      Type.Literal('PREVENTIVE'),
      Type.Literal('LUBRICATION'),
      Type.Literal('IMPROVEMENT'),
    ]),
    modo_execucao: Type.Union([
      Type.Literal('INTERNAL'),
      Type.Literal('EXTERNAL'),
      Type.Literal('MIXED'),
    ]),
    categoria_melhoria: Type.Optional(Type.Union([
      Type.Null(),
      Type.Literal('MODIFICATION'),
      Type.Literal('MANUFACTURE'),
      Type.Literal('INSTALLATION'),
      Type.Literal('ADEQUACY'),
      Type.Literal('OTHER'),
    ])),
    titulo: Type.String({ minLength: 3, maxLength: 240 }),
    descricao: Type.String({ minLength: 3, maxLength: 8_000 }),
    prioridade: Type.Union([
      Type.Literal('LOW'),
      Type.Literal('MEDIUM'),
      Type.Literal('HIGH'),
      Type.Literal('CRITICAL'),
    ]),
    responsavel_id: nullableUuid,
    programada_para: nullableDateTime,
    analise_tecnica: Type.Record(Type.String({ minLength: 1, maxLength: 120 }), Type.Unknown()),
  },
  { additionalProperties: false },
);

export const externalServiceBodySchema = Type.Object(
  {
    categoria_custo: Type.Optional(Type.Union([Type.Literal("LABOR"),Type.Literal("PARTS"),Type.Literal("OTHER"),Type.Literal("UNCLASSIFIED")])),
    prestador: Type.String({ minLength: 2, maxLength: 240 }),
    descricao: Type.String({ minLength: 3, maxLength: 2_000 }),
    valor: Type.Union([Type.Null(), Type.Number({ minimum: 0, maximum: Number.MAX_SAFE_INTEGER })]),
    data_servico: Type.Union([Type.Null(), Type.String({ format: 'date' })]),
    observacao: Type.Union([Type.Null(), Type.String({ maxLength: 4_000 })]),
  },
  { additionalProperties: false },
);

export const materialCostBodySchema = Type.Object(
  { valor_unitario: Type.Number({ minimum: 0, maximum: Number.MAX_SAFE_INTEGER }) },
  { additionalProperties: false },
);

export const improvementRequestBodySchema = Type.Object(
  {
    ativo_id: uuid,
    categoria: Type.Union([
      Type.Literal('MODIFICATION'), Type.Literal('MANUFACTURE'),
      Type.Literal('INSTALLATION'), Type.Literal('ADEQUACY'), Type.Literal('OTHER'),
    ]),
    sugestao: Type.String({ minLength: 3, maxLength: 4_000 }),
    motivo: Type.String({ minLength: 3, maxLength: 4_000 }),
    ganho: Type.Optional(Type.String({ minLength: 3, maxLength: 2_000 })),
    objeto_evidencia_id: Type.Optional(nullableUuid),
  },
  { additionalProperties: false },
);

export const correctWorkOrderBodySchema = Type.Object(
  {
    titulo: Type.String({ minLength: 3, maxLength: 240 }),
    descricao: Type.String({ minLength: 3, maxLength: 8_000 }),
    prioridade: Type.Union([
      Type.Literal('LOW'),
      Type.Literal('MEDIUM'),
      Type.Literal('HIGH'),
      Type.Literal('CRITICAL'),
    ]),
    responsavel_id: nullableUuid,
    programada_para: nullableDateTime,
    analise_tecnica: Type.Record(Type.String({ minLength: 1, maxLength: 120 }), Type.Unknown()),
    modo_execucao: Type.Union([
      Type.Literal('INTERNAL'), Type.Literal('EXTERNAL'), Type.Literal('MIXED'),
    ]),
    categoria_melhoria: Type.Optional(Type.Union([
      Type.Null(), Type.Literal('MODIFICATION'), Type.Literal('MANUFACTURE'),
      Type.Literal('INSTALLATION'), Type.Literal('ADEQUACY'), Type.Literal('OTHER'),
    ])),
  },
  { additionalProperties: false },
);

export const cancelWorkOrderBodySchema = Type.Object(
  { justificativa: Type.String({ minLength: 10, maxLength: 1_000 }) },
  { additionalProperties: false },
);

export const submitReviewBodySchema = Type.Object(
  {
    politica_assinatura: Type.Union([
      Type.Literal('QUALIDADE_OU_SEGURANCA'),
      Type.Literal('QUALIDADE'),
      Type.Literal('SEGURANCA'),
      Type.Literal('QUALIDADE_E_SEGURANCA'),
    ]),
    assinaturas_exigidas: Type.Integer({ minimum: 1, maximum: 2 }),
    primeira_resposta_ate: nullableDateTime,
    resolucao_ate: nullableDateTime,
  },
  { additionalProperties: false },
);

export const signatureBodySchema = Type.Object(
  {
    declaracao: Type.String({ minLength: 10, maxLength: 2_000 }),
    significado: Type.String({ minLength: 3, maxLength: 240 }),
  },
  { additionalProperties: false },
);

export const requestChangesBodySchema = Type.Object(
  { motivo: Type.String({ minLength: 10, maxLength: 4_000 }) },
  { additionalProperties: false },
);

export const executionResponseBodySchema = Type.Object(
  {
    resposta_texto: nullableText,
    resposta_numero: nullableNumber,
    resposta_booleano: nullableBoolean,
    resposta_opcao: nullableText,
    observacao: nullableText,
    nao_aplicavel: Type.Boolean(),
  },
  { additionalProperties: false },
);

export const executionBatchResponseBodySchema = Type.Object(
  {
    itens: Type.Array(
      Type.Object(
        {
          item_id: uuid,
          resposta: nullableText,
          valor: nullableNumber,
          observacao: nullableText,
        },
        { additionalProperties: false },
      ),
      { minItems: 1, maxItems: 200 },
    ),
  },
  { additionalProperties: false },
);

export const evidenceBodySchema = Type.Object(
  {
    objeto_armazenamento_id: uuid,
    tipo: Type.Union([
      Type.Literal('PHOTO'),
      Type.Literal('VIDEO'),
      Type.Literal('DOCUMENT'),
      Type.Literal('AUDIO'),
      Type.Literal('OTHER'),
    ]),
    observacao: nullableText,
    capturada_em: nullableDateTime,
  },
  { additionalProperties: false },
);

export const startExecutionBodySchema = Type.Object(
  {
    modo_parada: Type.Union([
      Type.Literal('NO_STOP'),
      Type.Literal('STOPPED'),
      Type.Literal('EXECUTOR_DECISION'),
    ]),
  },
  { additionalProperties: false },
);
export const pauseExecutionBodySchema = Type.Object(
  {
    motivo_codigo: Type.Union([
      Type.Literal('AGUARDANDO_PECA'),
      Type.Literal('AGUARDANDO_PRODUCAO'), Type.Literal('AGUARDANDO_TERCEIRO'),
      Type.Literal('CONTINUIDADE_PROXIMO_TURNO'), Type.Literal('DIAGNOSTICO_PENDENTE'),
      Type.Literal('OUTRO'),
    ]),
    motivo_detalhe: Type.Optional(Type.String({ minLength: 3, maxLength: 500 })),
  },
  { additionalProperties: false },
);

export const inviteCollaboratorBodySchema = Type.Object(
  { usuario_id: uuid },
  { additionalProperties: false },
);

export const transferActionBodySchema = Type.Object(
  {
    usuario_id: uuid,
    justificativa: Type.String({ minLength: 3, maxLength: 500 }),
  },
  { additionalProperties: false },
);

export const pauseParticipantSessionBodySchema = Type.Object(
  { motivo: Type.String({ minLength: 3, maxLength: 500 }) },
  { additionalProperties: false },
);

export const resolvePartShortageBodySchema = Type.Object(
  { justificativa: Type.String({ minLength: 3, maxLength: 2_000 }) },
  { additionalProperties: false },
);

export const shiftHandoffBodySchema = Type.Object(
  {
    condicao_equipamento: Type.String({ minLength: 3, maxLength: 2_000 }),
    trabalho_pendente: Type.String({ minLength: 1, maxLength: 4_000 }),
    proximo_passo: Type.String({ minLength: 3, maxLength: 2_000 }),
    ha_trabalho_pendente: Type.Boolean(),
  },
  { additionalProperties: false },
);

export const consumeMaterialBodySchema = Type.Object(
  {
    material_id: uuid,
    quantidade: Type.Number({ exclusiveMinimum: 0, maximum: 1_000_000 }),
    observacao: Type.Optional(Type.Union([Type.String({ maxLength: 500 }), Type.Null()])),
  },
  { additionalProperties: false },
);

export const completeExecutionBodySchema = Type.Object(
  {
    relatorio_tecnico: Type.Optional(
      Type.Object(
        {
          diagnostico_tecnico: Type.String({ minLength: 3, maxLength: 8000 }),
          acao_realizada: Type.String({ minLength: 3, maxLength: 8000 }),
          pecas_materiais: Type.String({ minLength: 1, maxLength: 8000 }),
          medicoes: Type.String({ minLength: 1, maxLength: 8000 }),
          desfecho: Type.Optional(Type.Object({
            tipo: Type.Literal('NO_INTERVENTION'),
            justificativa: Type.String({ maxLength: 8000 }),
          }, { additionalProperties: false })),
        },
        { additionalProperties: false },
      ),
    ),
    resultado: Type.String({ minLength: 3, maxLength: 2_000 }),
    observacao: nullableText,
    tecnicos_auxiliares_ids: Type.Optional(Type.Array(uuid, { maxItems: 2, uniqueItems: true })),
    modo_parada: Type.Union([
      Type.Literal('NO_STOP'),
      Type.Literal('STOPPED'),
      Type.Literal('EXECUTOR_DECISION'),
    ]),
  },
  { additionalProperties: false },
);

export const actionReviewBodySchema = Type.Object(
  {
    decisao: Type.Union([Type.Literal('APPROVE'), Type.Literal('REJECT')]),
    comentario: Type.String({ minLength: 3, maxLength: 4_000 }),
  },
  { additionalProperties: false },
);
