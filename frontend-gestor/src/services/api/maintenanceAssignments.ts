import { API_TIMEOUT_MS, ApiRequestError, callApi } from './client'
import { getGestorToken } from './config'

export interface ActiveTechnician { id: string; nome: string; matricula: string | null }
export interface WorkOrderSpecialty { id: string; nome: string; area_nome: string }

function token(): string {
  const value = getGestorToken()
  if (!value) throw new ApiRequestError('Sessão não encontrada. Entre novamente.', 'GESTOR_SESSION_MISSING')
  return value
}

export async function listActiveTechnicians(): Promise<ActiveTechnician[]> {
  const response = await callApi<{ tecnicos?: ActiveTechnician[] }>('maintenance.technicians.list', { token: token() }, undefined, { timeoutMs: API_TIMEOUT_MS.DETAIL_READ, dedupe: true })
  if (!response.data) throw new ApiRequestError('A API não retornou os técnicos ativos.', 'TECHNICIANS_EMPTY')
  return Array.isArray(response.data.tecnicos) ? response.data.tecnicos : []
}

export async function listWorkOrderSpecialties(): Promise<WorkOrderSpecialty[]> {
  const response = await callApi<{ especialidades?: WorkOrderSpecialty[] }>(
    'maintenance.work-order-specialties.list',
    { token: token() },
    undefined,
    { timeoutMs: API_TIMEOUT_MS.DETAIL_READ, dedupe: true },
  )
  if (!response.data) throw new ApiRequestError('A API não retornou o catálogo de especialidades.', 'WORK_ORDER_SPECIALTIES_EMPTY')
  return Array.isArray(response.data.especialidades) ? response.data.especialidades : []
}

export async function assignMaintenanceAction(actionId: string, technicianId: string, supportTechnicianIds: string[] = []): Promise<void> {
  const response = await callApi('maintenance.actions.assign', { token: token(), acao_id: actionId, responsavel_id: technicianId, tecnicos_apoio_ids: supportTechnicianIds }, undefined, { timeoutMs: API_TIMEOUT_MS.CRITICAL_WRITE })
  if (!response.data) throw new ApiRequestError('A API não confirmou a atribuição.', 'ACTION_ASSIGNMENT_EMPTY')
}

export async function releaseMaintenanceWorkOrder(workOrderId: string): Promise<void> {
  const response = await callApi('maintenance.work-orders.release', { token: token(), ordem_id: workOrderId }, undefined, { timeoutMs: API_TIMEOUT_MS.CRITICAL_WRITE })
  if (!response.data) throw new ApiRequestError('A API não confirmou a liberação da OS.', 'WORK_ORDER_RELEASE_EMPTY')
}

export async function requestWorkOrderUpdate(workOrderId: string, message: string): Promise<void> {
  const response = await callApi<{ sent: boolean }>('maintenance.work-orders.followup', { token: token(), ordem_id: workOrderId, motivo: message }, undefined, { timeoutMs: API_TIMEOUT_MS.CRITICAL_WRITE })
  if (!response.data?.sent) throw new ApiRequestError('A API não confirmou a solicitação.', 'FOLLOWUP_EMPTY')
}

export interface WorkOrderPlanPromotionInput {
  codigo: string
  nome: string
  ativo_id: string
  componente_id: string | null
  tipo: 'PREVENTIVE' | 'INSPECTION' | 'LUBRICATION' | 'CORRECTIVE' | 'CONDITION_BASED' | 'IMPROVEMENT'
  checklist_versao_id: string | null
  criticidade: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL'
  recorrencia_dias: number
  duracao_estimada_minutos: number | null
  exige_loto: boolean
  exige_evidencia: boolean
  maximo_sessoes: number | null
  modo_parada: 'NO_STOP' | 'MANDATORY_STOP' | 'EXECUTOR_DECISION'
  analise_tecnica: Record<string, unknown>
  area_tecnica_id: string | null
}

export async function promoteWorkOrderToPlan(workOrderId: string, input: WorkOrderPlanPromotionInput): Promise<void> {
  const response = await callApi('maintenance.work-orders.promote-to-plan', {
    token: token(),
    work_order_id: workOrderId,
    dados: input,
  }, undefined, { timeoutMs: API_TIMEOUT_MS.CRITICAL_WRITE })
  if (!response.data) throw new ApiRequestError('A API não confirmou a promoção da OS a plano.', 'WORK_ORDER_PLAN_PROMOTION_EMPTY')
}
