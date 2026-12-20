export type SharedRow = Record<string, unknown> & { id: string };
export function usesSharedHome(capabilities:readonly string[]|undefined,profile:string){
  return Boolean(capabilities?.includes('maintenance.shared.read')) && !capabilities?.includes('maintenance.work-orders.review')
    && !['TECNICO','PCM','GESTOR','ADMIN','SISTEMA'].includes(profile.trim().toUpperCase());
}
export type SharedAsset = {
  id: string;
  tag: string;
  nome: string;
  planta_id: string;
  planta: string;
  setor_id: string;
  setor: string;
  linha_id: string;
  linha: string;
};
export type SharedApi = <T>(
  path: string,
  body?: unknown,
  method?: string,
  signal?: AbortSignal,
) => Promise<T>;
const operationalText: Record<string, string> = {
  CORRECTIVE: "Corretiva", ANSWERED: "Respondida",
  WORK_ORDER_STATUS_CHANGED: "Situação da ordem de serviço alterada",
  "WORK ORDER STATUS CHANGED": "Situação da ordem de serviço alterada",
  EXECUTION_ITEM_ANSWERED: "Etapa respondida",
  WORK_ORDER_SUBMITTED: "Ordem de serviço enviada para validação",
  OPERATOR_ACTION_CLAIMED: "Técnico assumiu a ação",
  OPERATOR_ACTION_STARTED: "Execução iniciada pelo técnico",
  OPERATOR_ACTION_COMPLETED: "Ação do técnico concluída",
  EXECUTION_RESPONSES_SAVED: "Respostas do roteiro salvas",
  TECHNICAL_SIGNATURE_RECORDED: "Assinatura técnica registrada",
  WORK_ORDER: "Ordem de serviço", CRITICAL: "Crítica", HIGH: "Alta", MEDIUM: "Média", LOW: "Baixa",
  CRITICA: "Crítica", CRITICO: "Crítico", MEDIA: "Média", SEGURANCA: "Segurança",
  OPERATIONAL_OCCURRENCE_CREATED: "Ocorrência criada",
  OCCURRENCE_CREATED: "Ocorrência criada",
  OCCURRENCE_REPORTED: "Ocorrência registrada",
  WORK_ORDER_CREATED: "Ordem de serviço criada",
  WORK_ORDER_RELEASED: "Ordem de serviço liberada",
  EXECUTION_STARTED: "Execução iniciada",
  EXECUTION_COMPLETED: "Execução concluída",
  TECHNICAL_DEMAND_SIGNED: "Validação assinada",
  VALIDATION_SIGNED: "Validação assinada",
  WORK_ORDER_RELEASED_TO_OPERATION: "Ordem liberada para operação",
  RELEASED_TO_OPERATION: "Ordem liberada para operação",
  POST_INTERVENTION_RELEASE: "Validação pós-intervenção liberada",
  POST_INTERVENTION_VALIDATION_REQUESTED: "Validação pós-intervenção solicitada",
  POST_INTERVENTION_CHANGES_REQUESTED: "Ajustes pós-intervenção solicitados",
  EXECUTION_TECHNICAL_REPORT: "Parecer técnico registrado",
  EXECUTION_COLLABORATOR_INVITED: "Colaborador convidado para a execução",
  PART_SHORTAGE_REPORTED: "Falta de material registrada",
  PCM_PREVENTIVE_SCHEDULE: "Programação preventiva atualizada",
  PCM_OCCURRENCE_TREATMENT_DUE: "Tratamento da ocorrência atualizado",
  REQUEST_VERIFICATION: "Solicitação enviada para análise",
  TECHNICAL_DEMAND_APPROVED: "Validação aprovada",
  TECHNICAL_DEMAND_REJECTED: "Validação recusada",
  WORK_ORDER_COMPLETED: "Execução concluída",
  WORK_ORDER_CLOSED: "Ordem de serviço encerrada",
  SHARED_REQUEST_CORRECTED: "Solicitação corrigida",
  DEMAND_CREATED: "Demanda de validação criada",
  PCM_OCCURRENCE_DECISION: "Decisão do PCM registrada",
  SENT_TO_ADMIN: "Enviada ao PCM",
  TECHNICAL_ANALYSIS_SENT: "Análise técnica enviada",
  TECHNICAL_ANALYSIS_SENT_TO_PCM: "Análise técnica enviada ao PCM",
  OPERATIONAL_ALERT_ACKNOWLEDGED: "Alerta reconhecido",
  OPERATIONAL_ALERT_CONVERTED: "Alerta convertido em ocorrência",
  EQUIPMENT_STOP_CREATED: "Parada de equipamento registrada",
  EQUIPMENT_STOP_OPENED: "Parada de equipamento iniciada",
  EQUIPMENT_STOP_TRANSITIONED: "Estado da parada atualizado",
  EQUIPMENT_STOP_TREATMENT: "Tratamento da parada atualizado",
  EQUIPMENT_RETURNED_TO_OPERATION: "Equipamento devolvido à operação",
  POST_INTERVENTION_RELEASE_PENDING: "Aguardando validação pós-intervenção",
  ACKNOWLEDGED: "Reconhecido",
  CONVERTED: "Convertida",
  APPROVED: "Aprovada", REJECTED: "Recusada", RELEASED: "Liberada",
  QUALITY: "Qualidade", SAFETY: "Segurança", TECNICO: "Técnico",
  QUALIDADE_OU_SEGURANCA: "Qualidade ou Segurança",
  QUALIDADE_E_SEGURANCA: "Qualidade e Segurança",
  PERSONALIZADA: "Validadores definidos",
};
export const workText = (value: unknown) => {
  if (value == null || value === "") return "—";
  const raw = String(value);
  return operationalText[raw.trim().toUpperCase()] ?? raw;
};
export function normalizeWorkPriority(value: unknown): "LOW" | "MEDIUM" | "HIGH" | "CRITICAL" {
  const normalized = String(value ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .toUpperCase();
  if (["CRITICAL", "CRITICA", "CRITICO"].includes(normalized)) return "CRITICAL";
  if (["HIGH", "ALTA", "ALTO"].includes(normalized)) return "HIGH";
  if (["LOW", "BAIXA", "BAIXO"].includes(normalized)) return "LOW";
  return "MEDIUM";
}
export const workDate = (value: unknown) =>
  value ? new Date(String(value)).toLocaleString("pt-BR") : "—";
export const workLabels: Record<string, string> = {
  OPEN: "Aguardando PCM",
  AGUARDANDO_PCM: "Aguardando PCM",
  IN_TREATMENT: "Em avaliação pelo PCM",
  DRAFT: "Em preparação pelo PCM",
  CHANGES_REQUESTED: "Devolvida para correção",
  APPROVED: "Aprovada pelo PCM",
  RELEASED: "Liberada para execução",
  IN_PROGRESS: "Em execução",
  PAUSED: "Pausada",
  BLOCKED: "Bloqueada",
  IN_TECHNICAL_REVIEW: "Aguardando validação técnica",
  COMPLETED: "Concluída",
  RESOLVED: "Resolvida",
  CANCELLED: "Rejeitada ou cancelada",
  QUARANTINED: "Em quarentena",
  CLOSED: "Encerrada",
  CORRECTIVE: "Corretiva",
  PREVENTIVE: "Preventiva",
  LUBRICATION: "Lubrificação",
  INSPECTION: "Inspeção",
  IMPROVEMENT: "Melhoria",
  CRITICAL: "Crítica",
  HIGH: "Alta",
  MEDIUM: "Média",
  LOW: "Baixa",
  QUALITY: "Qualidade",
  SAFETY: "Segurança",
  SEGURANCA: "Segurança",
  PRODUCAO: "Produção",
  TECNICO: "Técnico",
  GESTOR: "PCM",
  PCM: "PCM",
  ANSWERED: "Respondida",
  WORK_ORDER_STATUS_CHANGED: "Situação da ordem de serviço alterada",
  "WORK ORDER STATUS CHANGED": "Situação da ordem de serviço alterada",
  WORK_ORDER_SUBMITTED: "OS enviada para validação",
  OPERATOR_ACTION_CLAIMED: "Ação assumida pelo técnico",
  OPERATOR_ACTION_STARTED: "Execução iniciada",
  OPERATOR_ACTION_COMPLETED: "Ação concluída pelo técnico",
  EXECUTION_RESPONSES_SAVED: "Respostas do roteiro salvas",
  TECHNICAL_SIGNATURE_RECORDED: "Assinatura técnica registrada",
  CRITICA: "Crítica",
  CRITICO: "Crítico",
  MEDIA: "Média",
};
export const assessmentQuestions = [
  ["equipamento_parado", "O equipamento está parado?"],
  ["risco_parada", "Existe risco de parada?"],
  ["risco_seguranca", "Existe risco de segurança?"],
  ["impacto_producao", "Há impacto na produção?"],
  ["impacto_qualidade", "Há impacto na qualidade?"],
  ["existe_redundancia", "Existe equipamento redundante disponível?"],
] as const;
export type Answers = Record<
  (typeof assessmentQuestions)[number][0],
  boolean | null
>;
export const blankAnswers = (): Answers => ({
  equipamento_parado: null,
  risco_parada: null,
  risco_seguranca: null,
  impacto_producao: null,
  impacto_qualidade: null,
  existe_redundancia: null,
});
export function workPriority(a: Answers) {
  if (
    a.risco_seguranca ||
    (a.equipamento_parado &&
      a.impacto_producao &&
      a.existe_redundancia === false)
  )
    return "CRITICAL";
  if (
    a.equipamento_parado ||
    a.impacto_qualidade ||
    (a.risco_parada && a.existe_redundancia === false)
  )
    return "HIGH";
  return a.risco_parada || a.impacto_producao ? "MEDIUM" : "LOW";
}
export function locationChoices(
  assets: SharedAsset[],
  level: "planta" | "setor" | "linha",
  plant = "",
  sector = "",
) {
  const rows = assets.filter(
    (a) =>
      (level === "planta" || a.planta_id === plant) &&
      (level !== "linha" || a.setor_id === sector),
  );
  return Array.from(
    new Map(
      rows.map((a) => [
        a[`${level}_id`],
        { id: a[`${level}_id`], nome: a[level] },
      ]),
    ).values(),
  ).sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
}
