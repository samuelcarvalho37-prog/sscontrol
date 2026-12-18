import './TechnicianWorkspace.css'
import { Component, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ErrorInfo, type ReactNode } from 'react'
import type { TechnicianArea } from './TechnicianSidebar'
import { workLabels } from '../../../frontend/src/components/sharedWorkModel'
import {
  completeOperatorAction,
  claimOperatorAction,
  transferPausedOperatorAction,
  consumeOperatorMaterial,
  createImprovementRequest,
  getOperatorAction,
  listOperatorActions,
  listOperatorMaterials,
  inviteActionCollaborator,
  respondToCollaboratorInvite,
  startParticipantSession,
  pauseParticipantSession,
  endParticipantSession,
  pauseExecution,
  resumeExecution,
  createPartShortage,
  createShiftHandoff,
  saveOperatorResponses,
  uploadExecutionEvidence,
  validateOperatorActionCompletion,
} from '../services/api/operatorActions'
import { createOperatorActionDetailLoader } from './operatorActionDetailLoader'
import { isClosedPlantOrder, isOpenCriticalPlantOrder } from './technicianPlantOrders'
import { completionButtonLabel, completionErrorMessage, requiresPostInterventionRelease, submitTechnicalCompletion } from './technicianCompletion'
import { getApiUrl, getGestorToken } from '../services/api/config'
import { ApiRequestError } from '../services/api/client'
import type { ConsumableMaterial, EligibleSupportTechnician, Execution, ExecutionCompletionBlocker, ExecutionItem, ExecutionParticipant, ImprovementCategory, OperatorAction, OperatorActionDetail, StopMode, TechnicalCompletionInput } from '../types/operatorActions'

const stopModeLabels: Record<StopMode, string> = {
  NO_STOP: 'Sem parada',
  STOPPED: 'Equipamento parado',
  EXECUTOR_DECISION: 'Decisão do técnico',
}

function label(value: string | null | undefined) {
  const normalized = String(value ?? '').trim().toUpperCase()
  const labels: Record<string, string> = {
    LOW: 'Baixa',
    MEDIUM: 'Média',
    HIGH: 'Alta',
    CRITICAL: 'Crítica',
    PREVENTIVE: 'Preventiva',
    PREVENTIVA: 'Preventiva',
    LUBRICATION: 'Lubrificação',
    LUBRIFICACAO: 'Lubrificação',
    CORRECTIVE: 'Corretiva',
    CORRETIVA: 'Corretiva',
    INSPECTION: 'Inspeção',
    INSPECAO: 'Inspeção',
    EXECUTE_CHECKLIST: 'Execução de checklist',
    PREDICTIVE: 'Preditiva',
    PREDITIVA: 'Preditiva',
    IMPROVEMENT: 'Melhoria',
    MELHORIA: 'Melhoria',
    INTERNAL: 'Interna',
    EXTERNAL: 'Externa',
    MIXED: 'Mista',
    IN_PROGRESS: 'Em execução',
    COMPLETED: 'Concluída',
    READY: 'Pronta para execução',
    BLOCKED: 'Bloqueada',
    PAUSED: 'Pausada',
    OPEN: 'Aberta',
    PRIMARY: 'Responsável',
    INVITED: 'Convite pendente',
    ACCEPTED: 'Convite aceito',
    DECLINED: 'Convite recusado',
    REMOVED: 'Removido da equipe',
    RESOLVED: 'Resolvida',
    CANCELLED: 'Cancelada',
  }
  return labels[normalized] ?? (String(value ?? '').replaceAll('_', ' ') || 'Não informado')
}

function date(value: string | null | undefined) {
  return value ? new Date(value).toLocaleString('pt-BR') : 'Não programada'
}

function elapsed(value: string | null | undefined) {
  if (!value) return 'Não informado'
  const seconds = Math.max(0, Math.floor((Date.now() - new Date(value).getTime()) / 1000))
  const days = Math.floor(seconds / 86400)
  const hours = Math.floor((seconds % 86400) / 3600)
  return days ? `${days}d ${hours}h` : `${hours}h`
}

function duration(value: number | null | undefined) {
  const total = Math.max(0, Math.floor(Number(value ?? 0)))
  const hours = Math.floor(total / 3600)
  const minutes = Math.floor((total % 3600) / 60)
  const seconds = total % 60
  if (hours > 0) return `${hours}h ${minutes}min`
  if (minutes > 0) return `${minutes}min ${seconds}s`
  return `${seconds}s`
}

function currency(value: number | null | undefined) {
  if (value === null || value === undefined) return 'Preço pendente'
  return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(Number(value ?? 0))
}

function overdue(action: OperatorAction) {
  return Boolean(action.programada_para && new Date(action.programada_para).getTime() < Date.now() && action.status !== 'COMPLETED')
}

type ScheduleIndicator = { label: string; tone: 'early' | 'on-time' | 'late' | 'scheduled' | 'unscheduled'; description: string }

function scheduleIndicator(plannedAt: string | null | undefined, actualAt: string | null | undefined, status: string): ScheduleIndicator {
  if (!plannedAt || Number.isNaN(new Date(plannedAt).getTime())) return { label: 'Sem programação', tone: 'unscheduled', description: 'A OS não possui data planejada.' }
  const planned = new Date(plannedAt).getTime()
  const actual = actualAt ? new Date(actualAt).getTime() : NaN
  const comparedAt = Number.isFinite(actual) ? actual : Date.now()
  const isCompletedOrStarted = Boolean(actualAt) || ['IN_PROGRESS', 'COMPLETED'].includes(status)

  if (!isCompletedOrStarted && planned > Date.now()) return { label: 'Pode antecipar', tone: 'scheduled', description: 'A OS está programada para o futuro e pode ser executada antecipadamente.' }
  if (comparedAt < planned) return { label: 'Antecipada', tone: 'early', description: 'A execução foi iniciada ou concluída antes da programação.' }
  if (comparedAt <= planned + 86400000) return { label: 'No prazo', tone: 'on-time', description: 'A execução ocorreu dentro da janela de um dia da programação.' }
  return { label: 'Atrasada', tone: 'late', description: 'A execução ocorreu após a janela planejada.' }
}

function itemText(item: ExecutionItem) {
  return item.resposta_texto ?? item.resposta_opcao ?? (item.resposta_booleano === true ? 'SIM' : item.resposta_booleano === false ? 'NÃO' : '')
}

type ActionFilter = 'PENDING' | 'IN_PROGRESS' | 'CRITICAL' | 'OVERDUE' | null

type TechnicianNotificationFocus = { actionId?: string; workOrderId?: string } | null
type PlantOrderFilter = 'OPEN' | 'IN_PROGRESS' | 'COMPLETED' | 'CRITICAL' | null
type PlantOrderSummary = { id: string; code: string; title: string; asset: string; status: string; priority: string; responsible: string }
type PlantOrderSnapshot = { total: number; open: number; progress: number; completed: number; critical: number; orders: PlantOrderSummary[] }

type InspectedOrder = { order: PlantOrderSummary; historyAction?: OperatorAction }

function plantOrderSummary(order: Record<string, unknown>): PlantOrderSummary {
  const asset = [order.ativo_tag, order.ativo_nome].filter((value): value is string => typeof value === 'string' && Boolean(value.trim())).join(' · ')
  return {
    id: String(order.id ?? order.ordem_id ?? order.codigo ?? crypto.randomUUID()),
    code: String(order.codigo ?? order.os_codigo ?? 'OS sem código'),
    title: String(order.titulo ?? order.os_titulo ?? 'Ordem de serviço sem título'),
    asset: asset || 'Equipamento não informado',
    status: String(order.os_status ?? order.status ?? '').trim().toUpperCase(),
    priority: String(order.prioridade ?? '').trim().toUpperCase(),
    responsible: String(order.responsavel ?? order.executor ?? '').trim(),
  }
}

type TechnicianDashboardProps = {
  onSessionExpired: () => void
  destination?: { area: TechnicianArea }
  notificationFocus?: TechnicianNotificationFocus
  onNotificationFocusHandled?: () => void
}

export function TechnicianDashboard(props: TechnicianDashboardProps) {
  return <TechnicianDashboardBoundary><TechnicianDashboardContent {...props} /></TechnicianDashboardBoundary>
}

class TechnicianDashboardBoundary extends Component<{ children: ReactNode }, { message: string | null }> {
  state: { message: string | null } = { message: null }

  static getDerivedStateFromError(cause: Error) {
    return { message: cause.message || 'Falha inesperada ao exibir a Central do Técnico.' }
  }

  componentDidCatch(cause: Error, info: ErrorInfo) {
    console.error('Falha na Central do Técnico.', cause, info)
  }

  render() {
    if (this.state.message) return <section className="technician-dashboard"><section className="technician-dashboard__panel technician-dashboard__fatal-error" role="alert"><h1>Não foi possível atualizar esta tela</h1><p>{this.state.message}</p><button type="button" onClick={() => window.location.reload()}>Recarregar Central do Técnico</button></section></section>
    return this.props.children
  }
}

function TechnicianDashboardContent({ onSessionExpired, destination, notificationFocus, onNotificationFocusHandled }: TechnicianDashboardProps) {
  const dashboard = useRef<HTMLElement>(null)
  const backToQueueFrame = useRef<number>(0)
  const [actions, setActions] = useState<OperatorAction[]>([])
  const [history, setHistory] = useState<OperatorAction[]>([])
  const [plantOrders, setPlantOrders] = useState<PlantOrderSnapshot>({ total: 0, open: 0, progress: 0, completed: 0, critical: 0, orders: [] })
  const [plantOrderFilter, setPlantOrderFilter] = useState<PlantOrderFilter>(null)
  const [inspectedPlantOrder, setInspectedPlantOrder] = useState<InspectedOrder | null>(null)
  const inspectionTrigger = useRef<HTMLButtonElement>(null)
  const [unavailableActionId, setUnavailableActionId] = useState<string | null>(null)
  const [selected, setSelected] = useState<OperatorActionDetail | null>(null)
  const [execution, setExecution] = useState<Execution | null>(null)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [mode, setMode] = useState<StopMode>('NO_STOP')
  const [pauseReason, setPauseReason] = useState('')
  const [pauseReasonCode, setPauseReasonCode] = useState('AGUARDANDO_PRODUCAO')
  const [responses, setResponses] = useState<Record<string, { resposta: string; valor: string; observacao: string }>>({})
  const [completion, setCompletion] = useState<TechnicalCompletionInput>({ resultado: '', observacao: null, modo_parada: 'NO_STOP' })
  const [noIntervention, setNoIntervention] = useState(false)
  const [eligibleSupportTechnicians, setEligibleSupportTechnicians] = useState<EligibleSupportTechnician[]>([])
  const [participants, setParticipants] = useState<ExecutionParticipant[]>([])
  const [inviteUserId, setInviteUserId] = useState('')
  const [transferUserId, setTransferUserId] = useState('')
  const [transferReason, setTransferReason] = useState('')
  const [hasSupportTechnicians, setHasSupportTechnicians] = useState(false)
  const [supportTechnicianIds, setSupportTechnicianIds] = useState<[string, string]>(['', ''])
  const [blockers, setBlockers] = useState<ExecutionCompletionBlocker[]>([])
  const [actionFilter, setActionFilter] = useState<ActionFilter>(null)
  const [showAllActions, setShowAllActions] = useState(false)
  const [showAllHistory, setShowAllHistory] = useState(false)
  const [materials, setMaterials] = useState<ConsumableMaterial[]>([])
  const [materialId, setMaterialId] = useState('')
  const [materialQuantity, setMaterialQuantity] = useState('1')
  const [materialObservation, setMaterialObservation] = useState('')
  const [improvementCategory, setImprovementCategory] = useState<ImprovementCategory>('MODIFICATION')
  const [improvementSuggestion, setImprovementSuggestion] = useState('')
  const [improvementReason, setImprovementReason] = useState('')
  const [improvementNotice, setImprovementNotice] = useState('')
  const [shortageCode,setShortageCode]=useState('')
  const [shortageDescription,setShortageDescription]=useState('')
  const [shortageQuantity,setShortageQuantity]=useState('1')
  const [shortageUnit,setShortageUnit]=useState('un')
  const [shortageObservation,setShortageObservation]=useState('')
  const [shortageBlocking,setShortageBlocking]=useState(true)
  const [shortagePhoto,setShortagePhoto]=useState<File|null>(null)
  const [handoffCondition,setHandoffCondition]=useState('')
  const [handoffPending,setHandoffPending]=useState('')
  const [handoffNextStep,setHandoffNextStep]=useState('')
  const [handoffHasPending,setHandoffHasPending]=useState(true)
  const lastNotificationFocus = useRef('')
  const lastOpenedAction = useRef('')
  const detailTitle = useRef<HTMLHeadingElement>(null)

  const loadPlantSnapshot = useCallback(async (): Promise<PlantOrderSnapshot> => {
    const token = getGestorToken()
    const apiUrl = getApiUrl().replace(/\/+$/, '').replace(/\/v1$/, '')
    if (!token || !apiUrl) return { total: 0, open: 0, progress: 0, completed: 0, critical: 0, orders: [] }
    const response = await fetch(`${apiUrl}/v1/shared/orders?${new URLSearchParams({ busca: '', pagina: '1', situacao: 'ALL' })}`, {
      headers: { Authorization: `Bearer ${token}` },
    })
    const payload = await response.json() as { ok?: boolean; data?: { itens?: Array<Record<string, unknown>>; total?: number } }
    if (!response.ok || !payload.ok) throw new Error('Não foi possível consultar o acompanhamento da planta.')
    const orders = (payload.data?.itens ?? []).map(plantOrderSummary)
    return {
      total: Number(payload.data?.total ?? orders.length),
      open: orders.filter(order => !isClosedPlantOrder(order.status)).length,
      progress: orders.filter(order => order.status === 'IN_PROGRESS').length,
      completed: orders.filter(order => isClosedPlantOrder(order.status)).length,
      critical: orders.filter(isOpenCriticalPlantOrder).length,
      orders,
    }
  }, [])

  const reload = useCallback(async () => {
    setLoading(true); setError('')
    try {
      const [operatorActions, completedActions, plantSnapshot] = await Promise.all([listOperatorActions(), listOperatorActions(true), loadPlantSnapshot().catch(() => null)])
      setActions(operatorActions)
      setHistory(completedActions)
      if (plantSnapshot) setPlantOrders(plantSnapshot)
    }
    catch (cause) { const message = cause instanceof Error ? cause.message : 'Não foi possível carregar suas ações.'; if (/sessão|autentica|token/i.test(message)) onSessionExpired(); else setError(message) }
    finally { setLoading(false) }
  }, [loadPlantSnapshot, onSessionExpired])

  async function requestImprovement() {
    if (!selected || improvementSuggestion.trim().length < 3 || improvementReason.trim().length < 3) return
    setBusy(true); setImprovementNotice('')
    try {
      await createImprovementRequest({ assetId: selected.ativo_id, category: improvementCategory, suggestion: improvementSuggestion.trim(), reason: improvementReason.trim() })
      setImprovementSuggestion(''); setImprovementReason('')
      setImprovementNotice('Solicitação enviada ao PCM. Nenhuma OS foi criada automaticamente.')
    } catch (cause) {
      setImprovementNotice(cause instanceof Error ? cause.message : 'Não foi possível registrar a solicitação de melhoria.')
    } finally { setBusy(false) }
  }

  useEffect(() => { void reload() }, [reload])

  useEffect(() => {
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void reload()
    }, 20_000)
    return () => window.clearInterval(timer)
  }, [reload])

  const counts = useMemo(() => ({
    pending: actions.filter(action => action.status === 'READY').length,
    progress: actions.filter(action => action.status === 'IN_PROGRESS').length,
    critical: actions.filter(action => action.prioridade === 'CRITICAL').length,
    overdue: actions.filter(overdue).length,
  }), [actions])

  const filteredActions = useMemo(() => actions.filter((action) => {
    if (actionFilter === 'PENDING') return action.status === 'READY'
    if (actionFilter === 'IN_PROGRESS') return action.status === 'IN_PROGRESS'
    if (actionFilter === 'CRITICAL') return action.prioridade === 'CRITICAL'
    if (actionFilter === 'OVERDUE') return overdue(action)
    return true
  }), [actions, actionFilter])

  const prioritizedActions = useMemo(() => [...filteredActions].sort((left, right) => {
    const score = (action: OperatorAction) => {
      if (action.status === 'IN_PROGRESS') return 0
      if (action.prioridade === 'CRITICAL') return 1
      if (overdue(action)) return 2
      if (action.prioridade === 'HIGH') return 3
      return 4
    }
    return score(left) - score(right)
  }), [filteredActions])
  const nextAction = useMemo(() => [...actions].sort((left, right) => {
    const score = (action: OperatorAction) => action.status === 'IN_PROGRESS' ? 0 : action.prioridade === 'CRITICAL' ? 1 : overdue(action) ? 2 : action.prioridade === 'HIGH' ? 3 : 4
    return score(left) - score(right)
  })[0] ?? null, [actions])
  const visibleActions = showAllActions || actionFilter ? prioritizedActions : prioritizedActions.slice(0, 8)
  const visibleHistory = showAllHistory ? history : history.slice(0, 5)
  const visiblePlantOrders = useMemo(() => plantOrders.orders.filter((order) => {
    if (plantOrderFilter === 'OPEN') return !isClosedPlantOrder(order.status)
    if (plantOrderFilter === 'IN_PROGRESS') return order.status === 'IN_PROGRESS'
    if (plantOrderFilter === 'COMPLETED') return isClosedPlantOrder(order.status)
    if (plantOrderFilter === 'CRITICAL') return isOpenCriticalPlantOrder(order)
    return true
  }), [plantOrders.orders, plantOrderFilter])

  function openPlantOrders(filter: Exclude<PlantOrderFilter, null>) {
    setPlantOrderFilter(filter)
    window.setTimeout(() => document.querySelector('#technician-plant-orders')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 0)
  }

  const detailLoader = useMemo(() => createOperatorActionDetailLoader((data, availableMaterials) => {
    setSelected(data.acao); setExecution(data.execucao); setEligibleSupportTechnicians(data.tecnicos_elegiveis ?? []); setParticipants(data.participantes ?? []); setMaterials(availableMaterials); setMaterialId(availableMaterials[0]?.id ?? ''); setMode(data.execucao?.modo_parada ?? data.acao.modo_parada ?? 'NO_STOP'); setCompletion(current => ({ ...current, modo_parada: data.execucao?.modo_parada ?? data.acao.modo_parada ?? 'NO_STOP' }))
  }, setBusy, setError, setExecution), [])

  useEffect(() => () => detailLoader.clear(), [detailLoader])

  useLayoutEffect(() => {
    if (!destination) return
    detailLoader.clear()
    setBusy(false)
    setError('')
    setSelected(null)
    setExecution(null)
    setBlockers([])
    setPlantOrderFilter(null)
    setInspectedPlantOrder(null)
    setActionFilter(null)
    const frame = window.requestAnimationFrame(() => {
      const root = dashboard.current
      if (destination.area === 'panel') {
        root?.closest('.app-content')?.scrollTo({ top: 0, behavior: 'instant' })
      } else {
        const id = destination.area === 'history' ? 'technician-history' : 'technician-actions'
        root?.querySelector(`#${id}`)?.scrollIntoView({ block: 'start', behavior: 'instant' })
      }
    })
    return () => window.cancelAnimationFrame(frame)
  }, [destination, detailLoader])

  useEffect(() => () => window.cancelAnimationFrame(backToQueueFrame.current), [])

  function backToQueue() {
    detailLoader.clear()
    setBusy(false)
    setSelected(null)
    setExecution(null)
    setBlockers([])
    backToQueueFrame.current = window.requestAnimationFrame(() => {
      dashboard.current?.querySelector('#technician-actions')?.scrollIntoView({ block: 'start', behavior: 'instant' })
    })
  }

  const selectedActionId = selected?.id
  useEffect(() => {
    if (!selectedActionId) return
    const title = detailTitle.current
    title?.scrollIntoView({ block: 'center', behavior: 'instant' })
    title?.focus({ preventScroll: true })
  }, [selectedActionId])

  async function open(actionId: string) {
    setUnavailableActionId(null)
    if (lastOpenedAction.current !== actionId) {
      setCompletion({ resultado: '', observacao: null, modo_parada: 'NO_STOP' })
      setNoIntervention(false)
      setResponses({})
      setHasSupportTechnicians(false)
      setSupportTechnicianIds(['', ''])
      setPauseReason('')
      lastOpenedAction.current = actionId
    }
    setBlockers([])
    await detailLoader.open(actionId)
  }

  useEffect(() => {
    if (!notificationFocus) {
      lastNotificationFocus.current = ''
      return
    }
    if (loading) return

    const targetKey = `${notificationFocus.actionId ?? ''}:${notificationFocus.workOrderId ?? ''}`
    if (lastNotificationFocus.current === targetKey) return
    lastNotificationFocus.current = targetKey

    const availableActions = [...actions, ...history]
    const action = notificationFocus.actionId
      ? availableActions.find((item) => item.id === notificationFocus.actionId)
      : availableActions
        .filter((item) => item.ordem_id === notificationFocus.workOrderId)
        .sort((left, right) => {
          const rank = (item: OperatorAction) => item.status === 'IN_PROGRESS' ? 0 : item.status === 'READY' ? 1 : 2
          return rank(left) - rank(right)
        })[0]

    onNotificationFocusHandled?.()
    if (!action) {
      setError('A OS desta notificação não está disponível na sua fila ou histórico. Sincronize a fila; se continuar ausente, peça ao PCM para confirmar o responsável e o vínculo da notificação.')
      return
    }

    setError('')
    setActionFilter(null)
    setShowAllActions(true)
    void open(action.id)
  }, [actions, history, loading, notificationFocus, onNotificationFocusHandled])

  async function start() {
    if (!selected || busy || !canStartSelected) return
    if (await detailLoader.start(selected.id, mode)) await reload()
  }

  async function claim() {
    if (!selected || busy || !canClaimSelected) return
    const actionId = selected.id
    const claimed = await detailLoader.claim(actionId, async () => {
      try {
        await claimOperatorAction(actionId)
      } catch (cause) {
        if (cause instanceof ApiRequestError && ['OPERATOR_ACTION_CLAIMED', 'OPERATOR_ACTION_NOT_READY'].includes(cause.code)) {
          setUnavailableActionId(actionId)
          await reload()
        }
        throw cause
      }
    })
    if (claimed) await reload()
  }

  async function invite() {
    if (!selected || !inviteUserId) return
    setBusy(true); setError('')
    try { await inviteActionCollaborator(selected.id, inviteUserId); setInviteUserId(''); await detailLoader.open(selected.id) }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Não foi possível convidar o técnico.') }
    finally { setBusy(false) }
  }

  async function transferPausedAction() {
    if (!selected || !transferUserId || transferReason.trim().length < 3) return
    setBusy(true); setError('')
    try {
      await transferPausedOperatorAction(selected.id, transferUserId, transferReason.trim())
      setTransferUserId(''); setTransferReason('')
      await reload()
      detailLoader.clear()
      setSelected(null); setExecution(null)
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Não foi possível transferir a OS pausada.') }
    finally { setBusy(false) }
  }

  async function answerInvite(participant: ExecutionParticipant, accept: boolean) {
    if (!selected) return
    setBusy(true); setError('')
    try { await respondToCollaboratorInvite(selected.id, participant.id, accept); await detailLoader.open(selected.id); await reload() }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Não foi possível responder ao convite.') }
    finally { setBusy(false) }
  }

  async function pause() {
    if (!execution) return
    const reason = pauseReason.trim()
    if (reason.length < 3) {
      setError('Informe o motivo da pausa antes de continuar.')
      return
    }
    setBusy(true); setError('')
    try {
      setExecution(await pauseExecution(execution.id, pauseReasonCode, reason))
      setPauseReason('')
      await reload()
      if (selected) await detailLoader.open(selected.id)
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Não foi possível pausar a execução.') }
    finally { setBusy(false) }
  }

  async function resume() {
    if (!execution) return
    setBusy(true); setError('')
    try {
      setExecution(await resumeExecution(execution.id))
      await reload()
      if (selected) await detailLoader.open(selected.id)
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Não foi possível retomar a execução.') }
    finally { setBusy(false) }
  }

  async function updateParticipantSession(action: 'start' | 'pause' | 'end') {
    if (!execution) return
    if (action === 'pause' && pauseReason.trim().length < 3) { setError('Informe o motivo da pausa individual.'); return }
    setBusy(true); setError('')
    try {
      const updated = action === 'start' ? await startParticipantSession(execution.id)
        : action === 'pause' ? await pauseParticipantSession(execution.id, pauseReason.trim())
          : await endParticipantSession(execution.id)
      setExecution(updated)
      if (selected) await detailLoader.open(selected.id)
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Não foi possível atualizar sua sessão de trabalho.') }
    finally { setBusy(false) }
  }

  async function reportPartShortage(){
    if(!execution) return
    const quantity=Number(shortageQuantity)
    if(shortageDescription.trim().length<3 || !Number.isFinite(quantity) || quantity<=0 || !shortageUnit.trim()) {setError('Informe descrição, quantidade positiva e unidade da peça.');return}
    setBusy(true);setError('')
    try{
      setExecution(await createPartShortage(execution.id,{partCode:shortageCode.trim()||null,description:shortageDescription.trim(),quantity,unit:shortageUnit.trim(),observation:shortageObservation.trim()||null,blocking:shortageBlocking,photo:shortagePhoto}))
      setShortageCode('');setShortageDescription('');setShortageQuantity('1');setShortageObservation('');setShortagePhoto(null)
      if(selected) await detailLoader.open(selected.id)
    }catch(cause){setError(cause instanceof Error?cause.message:'Não foi possível registrar a falta de peça.')}
    finally{setBusy(false)}
  }

  async function submitShiftHandoff(){
    if(!execution || !handoffCondition.trim() || !handoffPending.trim() || handoffNextStep.trim().length<3){setError('Informe a condição do equipamento, o trabalho pendente e o próximo passo.');return}
    setBusy(true);setError('')
    try{
      setExecution(await createShiftHandoff(execution.id,{equipmentCondition:handoffCondition.trim(),pendingWork:handoffPending.trim(),recommendedNextStep:handoffNextStep.trim(),workPending:handoffHasPending}))
      setHandoffCondition('');setHandoffPending('');setHandoffNextStep('')
      if(selected) await detailLoader.open(selected.id)
      await reload()
    }catch(cause){setError(cause instanceof Error?cause.message:'Não foi possível registrar a passagem de turno.')}
    finally{setBusy(false)}
  }

  async function refreshBlockers(actionId: string | undefined) {
    if (!actionId) return
    try { setBlockers((await validateOperatorActionCompletion(actionId)).pendencias ?? []) }
    catch { /* A próxima validação explícita mostrará qualquer indisponibilidade da API. */ }
  }

  async function save(item: ExecutionItem) {
    if (!selected) return
    const answer = responses[item.id] ?? { resposta: itemText(item), valor: item.resposta_numero?.toString() ?? '', observacao: item.observacao ?? '' }
    setBusy(true); setError('')
    try {
      const numeric = answer.valor.trim() === '' ? null : Number(answer.valor)
      if (numeric !== null && !Number.isFinite(numeric)) throw new Error('Informe um valor numérico válido.')
      setExecution(await saveOperatorResponses(selected.id, [{ id: item.id, resposta: answer.resposta.trim() || null, valor: numeric, observacao: answer.observacao.trim() || null }]))
      await refreshBlockers(selected.id)
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Não foi possível salvar a resposta.') }
    finally { setBusy(false) }
  }

  async function uploadEvidence(item: ExecutionItem, file: File) {
    if (!execution) return
    setBusy(true); setError('')
    try {
      setExecution(await uploadExecutionEvidence(execution.id, item.id, file, responses[item.id]?.observacao?.trim() || item.observacao || null))
      await refreshBlockers(selected?.id)
    }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Não foi possível enviar a evidência.') }
    finally { setBusy(false) }
  }

  async function consumeMaterial() {
    if (!selected) return
    const quantity = Number(materialQuantity)
    if (!materialId || !Number.isFinite(quantity) || quantity <= 0) {
      setError('Selecione a peça e informe uma quantidade válida.')
      return
    }
    setBusy(true); setError('')
    try {
      setExecution(await consumeOperatorMaterial(selected.id, materialId, quantity, materialObservation.trim() || null))
      const availableMaterials = await listOperatorMaterials(selected.id)
      setMaterials(availableMaterials)
      setMaterialId(availableMaterials[0]?.id ?? '')
      setMaterialQuantity('1'); setMaterialObservation('')
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Não foi possível registrar a saída de material.') }
    finally { setBusy(false) }
  }

  async function validateAndComplete() {
    if (!selected) return
    setError(''); setBlockers([])
    if (isVerification && noIntervention && !completion.observacao?.trim()) {
      setError('Informe a justificativa para concluir sem intervenção.')
      return
    }
    const input = { ...completion, modo_parada: mode }
    if (isVerification && noIntervention) {
      input.resultado = 'Sem intervenção'
      if (input.relatorio_tecnico) {
        input.relatorio_tecnico = {
          ...input.relatorio_tecnico,
          desfecho: { tipo: 'NO_INTERVENTION', justificativa: input.observacao ?? '' },
        }
      }
    }
    setBusy(true)
    try {
      const submitted = await submitTechnicalCompletion(
        input,
        async (normalized) => {
          const validation = await validateOperatorActionCompletion(selected.id)
          if (!validation.pode_concluir) {
            setBlockers(validation.pendencias ?? [])
            return null
          }
          return completeOperatorAction(selected.id, normalized)
        },
      )
      if (!submitted.ok) {
        setError(submitted.issues.map(issue => issue.message).join(' '))
        return
      }
      const completedExecution = submitted.data
      if (!completedExecution) return
      setExecution(completedExecution)
      setSelected(current => current ? {
        ...current,
        status: 'COMPLETED',
        finalizada_em: completedExecution.concluida_em ?? current.finalizada_em,
      } : current)
      setActions(current => current.filter(action => action.id !== selected.id))
      await reload()
    } catch (cause) { setError(completionErrorMessage(cause)) }
    finally { setBusy(false) }
  }

  const items = execution?.itens ?? selected?.checklist_itens ?? []
  const isSupportTechnician = selected?.papel_na_equipe === 'COLABORADOR'
  const isPrimaryTechnician = selected?.papel_na_equipe === 'PRINCIPAL' && selected.participacao_status === 'PRIMARY'
  const canClaimSelected = selected?.status === 'READY' && selected.responsavel_id === null &&
    selected.papel_na_equipe === null && selected.id !== unavailableActionId
  const canStartSelected = isPrimaryTechnician && selected?.status === 'READY' &&
    (!execution || execution.status === 'OPEN')
  const myParticipation = participants.find(participant => participant.sou_destinatario)
  const requiresPostIntervention = requiresPostInterventionRelease(selected?.analise_tecnica ?? null)
  const isVerification = selected?.analise_tecnica?.pcm_decision === 'VERIFY'
  const selectedSchedule = selected ? scheduleIndicator(selected.programada_para, execution?.concluida_em ?? execution?.iniciada_em ?? selected.finalizada_em ?? selected.iniciada_em, selected.status) : null
  const itemGroups = useMemo(() => {
    const groups = new Map<string, ExecutionItem[]>()
    for (const item of items) {
      const category = String(item.categoria ?? 'GERAL').trim().toUpperCase() || 'GERAL'
      groups.set(category, [...(groups.get(category) ?? []), item])
    }
    return [...groups.entries()]
  }, [items])
  return <section className="technician-dashboard" ref={dashboard} aria-busy={loading || busy}>
    <header className="technician-dashboard__heading"><div><span className="technician-dashboard__eyebrow">CENTRAL DE EXECUÇÃO</span><h1>Painel do técnico</h1><p>Prioridades, execução e histórico da manutenção.</p></div><div className="technician-dashboard__heading-actions"><span className="technician-dashboard__queue-count">{actions.length} disponível(is)</span><button type="button" onClick={() => void reload()} disabled={loading || busy}>{loading ? 'Atualizando…' : 'Atualizar'}</button></div></header>
    {error && <p className="technician-dashboard__error" role="alert">{error}</p>}
    <div className="technician-dashboard__metrics" aria-label="Indicadores da planta"><Metric label="OS abertas" value={plantOrders.open} active={plantOrderFilter === 'OPEN'} onClick={() => openPlantOrders('OPEN')} /><Metric label="Em execução" value={plantOrders.progress} active={plantOrderFilter === 'IN_PROGRESS'} onClick={() => openPlantOrders('IN_PROGRESS')} /><Metric label="Concluídas" value={plantOrders.completed} tone="success" active={plantOrderFilter === 'COMPLETED'} onClick={() => openPlantOrders('COMPLETED')} /><Metric label="Críticas" value={plantOrders.critical} tone="danger" active={plantOrderFilter === 'CRITICAL'} onClick={() => openPlantOrders('CRITICAL')} /></div>
    {plantOrders.total > 0 ? <section className="technician-dashboard__panel technician-dashboard__plant-overview" aria-label="Minha fila individual">
      <div className="technician-dashboard__panel-heading"><div><span className="pcm-section-kicker">MINHA FILA INDIVIDUAL</span><h2>Execuções atribuídas a mim</h2></div><span>{actions.length} disponível(is)</span></div>
      <p>Os cartões acima representam a planta inteira. Aqui aparecem apenas as OS que você pode executar ou acompanhar diretamente.</p>
      <dl className="technician-dashboard__facts"><Fact label="Prontas para executar" value={String(counts.pending)} /><Fact label="Em minha execução" value={String(counts.progress)} /><Fact label="No meu histórico" value={String(history.length)} /></dl>
    </section> : null}
    {plantOrderFilter ? <section className="technician-dashboard__panel technician-dashboard__plant-orders" id="technician-plant-orders" aria-label="Consulta de ordens da planta">
      <div className="technician-dashboard__panel-heading"><div><span className="pcm-section-kicker">CONSULTA DA PLANTA</span><h2>{({ OPEN: 'OS abertas', IN_PROGRESS: 'OS em execução', COMPLETED: 'OS concluídas', CRITICAL: 'OS críticas' } as Record<Exclude<PlantOrderFilter, null>, string>)[plantOrderFilter]}</h2></div><button type="button" className="technician-dashboard__clear-filter" onClick={() => setPlantOrderFilter(null)}>Fechar consulta</button></div>
      <p>Consulta somente leitura. Para executar ou acompanhar diretamente, use a sua fila individual.</p>
      {visiblePlantOrders.length === 0 ? <p>Nenhuma OS encontrada neste filtro da planta.</p> : (
        <div className="technician-dashboard__list">
          {visiblePlantOrders.map(order => (
            <button type="button" className="technician-action technician-action--plant" key={order.id}
              aria-haspopup="dialog" onClick={event => {
                inspectionTrigger.current = event.currentTarget
                setInspectedPlantOrder({ order })
              }}>
              <span className="technician-action__top"><strong>{order.code}</strong><em>{workLabels[order.status] ?? 'Situação não informada'}</em></span>
              <strong>{order.title}</strong>
              <span>{order.asset}</span>
              <small>Prioridade {label(order.priority)} · Ver detalhes</small>
            </button>
          ))}
        </div>
      )}
    </section> : null}
    {inspectedPlantOrder ? <PlantOrderDialog {...inspectedPlantOrder} onClose={() => {
      setInspectedPlantOrder(null)
      inspectionTrigger.current?.focus({ preventScroll: true })
    }} /> : null}
    {!selected ? <>
      <section className="technician-dashboard__panel technician-dashboard__next-action" aria-label="Próxima ação recomendada">
        <div className="technician-dashboard__panel-heading"><div><span className="pcm-section-kicker">PRÓXIMA AÇÃO</span><h2>{nextAction ? 'Comece por aqui' : 'Fila em dia'}</h2></div>{nextAction ? <span>{label(nextAction.prioridade)}</span> : null}</div>
        {nextAction ? <button type="button" className="technician-action" onClick={() => void open(nextAction.id)}><span className="technician-action__top"><strong>{nextAction.ordem_codigo}</strong><em>{nextAction.status === 'IN_PROGRESS' ? 'Retomar agora' : 'Abrir OS'}</em></span><strong>{nextAction.titulo}</strong><span>{[nextAction.ativo_tag, nextAction.ativo_nome].filter(Boolean).join(' · ')}</span><small>{[nextAction.setor_nome, nextAction.linha_nome, label(nextAction.tipo)].filter(Boolean).join(' · ')}</small></button> : <p>Não há OS pendente ou em execução no momento.</p>}
      </section>

      <section className="technician-dashboard__panel" id="technician-actions"><div className="technician-dashboard__panel-heading"><div><span className="pcm-section-kicker">FILA DE EXECUÇÃO</span><h2>{actionFilter ? 'Ordens filtradas' : 'Ordens disponíveis'}</h2></div><span>{filteredActions.length} disponível(is)</span></div>{actionFilter ? <button type="button" className="technician-dashboard__clear-filter" onClick={() => setActionFilter(null)}>Limpar filtro</button> : null}{loading ? <p>Carregando suas ações…</p> : actions.length === 0 ? <p>Não há ordens disponíveis para você.</p> : filteredActions.length === 0 ? <p>Nenhuma ordem corresponde a este filtro.</p> : <><div className="technician-dashboard__list">{visibleActions.map(action => { const schedule = scheduleIndicator(action.programada_para, null, action.status); return <button type="button" className="technician-action" onClick={() => void open(action.id)} key={action.id}><span className="technician-action__top"><strong>{action.ordem_codigo}</strong><em>{label(action.prioridade)}</em></span><strong>{action.titulo}</strong><span>{[action.ativo_tag, action.ativo_nome].filter(Boolean).join(' · ')}</span><small>{[action.setor_nome, action.linha_nome, label(action.tipo)].filter(Boolean).join(' · ')} · {date(action.programada_para)}</small><span className={`technician-schedule-indicator technician-schedule-indicator--${schedule.tone}`}>{schedule.label}</span></button> })}</div>{!actionFilter && prioritizedActions.length > visibleActions.length ? <button type="button" className="technician-dashboard__clear-filter" onClick={() => setShowAllActions(true)}>Mostrar as demais {prioritizedActions.length - visibleActions.length} OS</button> : null}</>}</section>
      <section className="technician-dashboard__panel technician-dashboard__history" id="technician-history" aria-labelledby="technician-history-title">
        <div className="technician-dashboard__panel-heading">
          <div><span className="pcm-section-kicker">HISTÓRICO</span><h2 id="technician-history-title">Últimas execuções concluídas</h2></div>
          <span>{history.length} recente(s)</span>
        </div>
        {loading ? <p>Carregando histórico…</p> : history.length === 0 ? <p>Nenhuma execução concluída foi encontrada para este técnico.</p> : <>
          <div className="technician-dashboard__list">
            {visibleHistory.map(action => (
              <button type="button" className="technician-action technician-action--completed technician-action--plant" key={action.id}
                aria-haspopup="dialog" onClick={event => {
                  inspectionTrigger.current = event.currentTarget
                  setInspectedPlantOrder({
                    order: {
                      id: action.ordem_id,
                      code: action.ordem_codigo,
                      title: action.titulo,
                      asset: [action.ativo_tag, action.ativo_nome].filter(Boolean).join(' · ') || 'Equipamento não informado',
                      status: 'COMPLETED',
                      priority: action.prioridade,
                      responsible: '',
                    },
                    historyAction: action,
                  })
                }}>
                <span className="technician-action__top"><strong>{action.ordem_codigo}</strong><em>Concluída</em></span>
                <strong>{action.titulo}</strong>
                <span>{[action.ativo_tag, action.ativo_nome].filter(Boolean).join(' · ')}</span>
                <small>{[action.setor_nome, action.linha_nome, label(action.tipo)].filter(Boolean).join(' · ')} · Concluída em {date(action.concluida_em)}</small>
              </button>
            ))}
          </div>
          {history.length > visibleHistory.length ? <button type="button" className="technician-dashboard__clear-filter" onClick={() => setShowAllHistory(true)}>Ver histórico completo</button> : null}
        </>}
      </section>
    </> : <section className="technician-dashboard__detail">
      <button type="button" className="technician-dashboard__back" onClick={backToQueue}>← Voltar para minhas ordens</button>
      <div className="technician-dashboard__panel"><div className="technician-dashboard__panel-heading"><div><span className="pcm-section-kicker">{selected.ordem_codigo}</span><h2 ref={detailTitle} tabIndex={-1}>{selected.titulo}</h2></div><span>{label(selected.status)}</span></div>{canClaimSelected ? <div>
        <button type="button" onClick={() => void claim()} disabled={busy}>{busy ? 'Assumindo…' : 'Assumir OS'}</button>
        <p>O primeiro técnico elegível que assumir será o principal. A execução começa em uma etapa separada.</p>
      </div> : null}<p>{selected.descricao}</p>{selectedSchedule ? <div className={`technician-schedule-summary technician-schedule-summary--${selectedSchedule.tone}`}><strong>{selectedSchedule.label}</strong><span>{selectedSchedule.description}</span></div> : null}<dl className="technician-dashboard__facts"><Fact label="Equipamento" value={[selected.ativo_tag, selected.ativo_nome].filter(Boolean).join(' · ')} /><Fact label="Setor" value={[selected.setor_tag, selected.setor_nome].filter(Boolean).join(' · ')} /><Fact label="Linha" value={[selected.linha_tag, selected.linha_nome].filter(Boolean).join(' · ')} /><Fact label="Componente" value={[selected.componente_tag, selected.componente_nome].filter(Boolean).join(' · ')} /><Fact label="Prioridade" value={label(selected.prioridade)} /><Fact label="Tipo" value={label(selected.tipo)} /><Fact label="Modo" value={label(selected.modo_execucao)} /><Fact label="Programação" value={date(selected.programada_para)} /><Fact label="Tempo em aberto" value={elapsed(selected.gerada_em)} /></dl></div>
      <section className="technician-dashboard__panel"><span className="pcm-section-kicker">EQUIPE DA OS</span><h2>Participantes</h2>{participants.length === 0 ? <p>Nenhum colaborador foi convidado.</p> : <ul>{participants.map(participant => <li key={participant.id}><strong>{participant.nome}</strong> · {participant.papel === 'PRIMARY' ? 'Principal' : 'Colaborador'} · {label(participant.status)} · trabalhado {duration(participant.worked_seconds)}{participant.sou_destinatario && participant.status === 'INVITED' ? <span> <button type="button" disabled={busy} onClick={() => void answerInvite(participant, true)}>Aceitar</button> <button type="button" disabled={busy} onClick={() => void answerInvite(participant, false)}>Recusar</button></span> : null}</li>)}</ul>}{selected.papel_na_equipe === 'PRINCIPAL' ? <div className="technician-dashboard__report"><p><strong>Antes de concluir:</strong> convide cada técnico que participou. O técnico convidado precisa aceitar o convite para constar oficialmente no histórico e nos tempos da OS.</p><label>Convidar técnico elegível<select value={inviteUserId} onChange={event => setInviteUserId(event.target.value)} disabled={busy}><option value="">Selecione um técnico</option>{eligibleSupportTechnicians.filter(technician => !participants.some(participant => participant.user_id === technician.id)).map(technician => <option value={technician.id} key={technician.id}>{technician.nome}{technician.matricula ? ` · ${technician.matricula}` : ''}</option>)}</select></label><button type="button" onClick={() => void invite()} disabled={busy || !inviteUserId}>Convidar colaborador</button></div> : null}{selected.papel_na_equipe === 'PRINCIPAL' && execution?.status === 'PAUSED' ? <div className="technician-dashboard__report"><h3>Transferir OS pausada</h3><p>A execução e seu histórico serão mantidos. O técnico escolhido passa a ser o responsável e recebe um aviso na caixa de entrada.</p><label>Novo técnico responsável<select value={transferUserId} onChange={event => setTransferUserId(event.target.value)} disabled={busy}><option value="">Selecione um técnico</option>{eligibleSupportTechnicians.filter(technician => technician.id !== execution.operador_id).map(technician => <option value={technician.id} key={technician.id}>{technician.nome}{technician.matricula ? ` · ${technician.matricula}` : ''}</option>)}</select></label><label>Motivo da transferência<textarea value={transferReason} onChange={event => setTransferReason(event.target.value)} maxLength={500} disabled={busy} /></label><button type="button" onClick={() => void transferPausedAction()} disabled={busy || !transferUserId || transferReason.trim().length < 3}>{busy ? 'Transferindo…' : 'Transferir para o técnico'}</button></div> : null}{execution && execution.status === 'IN_PROGRESS' && myParticipation?.status !== 'INVITED' ? <div className="technician-dashboard__report"><p>Minha sessão: {myParticipation?.session_status === 'WORKING' ? 'Trabalhando' : 'Pausada'} · {duration(myParticipation?.worked_seconds)}</p>{myParticipation?.session_status === 'WORKING' ? <><label>Motivo para pausar minha sessão<input value={pauseReason} onChange={event => setPauseReason(event.target.value)} maxLength={500} /></label><button type="button" disabled={busy || pauseReason.trim().length < 3} onClick={() => void updateParticipantSession('pause')}>Pausar meu trabalho</button><button type="button" disabled={busy} onClick={() => void updateParticipantSession('end')}>Encerrar meu trabalho</button></> : <button type="button" disabled={busy} onClick={() => void updateParticipantSession('start')}>Iniciar/retomar meu trabalho</button>}</div> : null}</section>
      {execution ? <section className="technician-dashboard__panel"><span className="pcm-section-kicker">PEÇAS PENDENTES</span><h2>Falta de peça</h2><p>Registrar uma pendência não pausa a OS nem movimenta estoque. Se ainda houver trabalho possível, a equipe pode continuar.</p>{execution.part_shortages?.length?<ul>{execution.part_shortages.map(shortage=><li key={shortage.id}><strong>{shortage.codigo_peca||'Peça sem código'}</strong> · {shortage.descricao} · {shortage.quantidade} {shortage.unidade} · {shortage.impeditiva?'Impeditiva':'Não impeditiva'} · {label(shortage.status)}{shortage.evidence_url?<a href={shortage.evidence_url} target="_blank" rel="noreferrer"> · Abrir foto</a>:null}{shortage.justificativa?` · ${shortage.justificativa}`:''}</li>)}</ul>:<p>Nenhuma falta de peça registrada nesta OS.</p>}{execution.status==='IN_PROGRESS' && myParticipation?.session_status==='WORKING'?<div className="technician-dashboard__report"><label>Código da peça (opcional)<input value={shortageCode} maxLength={120} onChange={event=>setShortageCode(event.target.value)} disabled={busy}/></label><label>Descrição<input value={shortageDescription} maxLength={500} onChange={event=>setShortageDescription(event.target.value)} disabled={busy}/></label><label>Quantidade necessária<input type="number" min="0.0001" step="0.0001" value={shortageQuantity} onChange={event=>setShortageQuantity(event.target.value)} disabled={busy}/></label><label>Unidade<input value={shortageUnit} maxLength={40} onChange={event=>setShortageUnit(event.target.value)} disabled={busy}/></label><label>Observação<input value={shortageObservation} maxLength={2000} onChange={event=>setShortageObservation(event.target.value)} disabled={busy}/></label><label><input type="checkbox" checked={shortageBlocking} onChange={event=>setShortageBlocking(event.target.checked)} disabled={busy}/> Impede concluir enquanto não tratada</label><label>Foto opcional<input type="file" accept="image/*" capture="environment" onChange={event=>setShortagePhoto(event.target.files?.[0]??null)} disabled={busy}/></label><button type="button" onClick={()=>void reportPartShortage()} disabled={busy}>{busy?'Registrando…':'Registrar falta de peça'}</button></div>:null}</section>:null}
      {execution?.status==='IN_PROGRESS' && myParticipation?.session_status==='WORKING'?<section className="technician-dashboard__panel"><span className="pcm-section-kicker">PASSAGEM DE TURNO</span><h2>Encerrar meu turno</h2><p>Somente sua sessão será encerrada. Se você for o último em atividade e houver trabalho pendente, a OS será pausada para continuidade no próximo turno.</p><label>Condição do equipamento<textarea value={handoffCondition} maxLength={2000} onChange={event=>setHandoffCondition(event.target.value)} disabled={busy}/></label><label>Atividades/trabalho pendente<textarea value={handoffPending} maxLength={4000} onChange={event=>setHandoffPending(event.target.value)} disabled={busy}/></label><label>Próximo passo recomendado<textarea value={handoffNextStep} maxLength={2000} onChange={event=>setHandoffNextStep(event.target.value)} disabled={busy}/></label><label><input type="checkbox" checked={handoffHasPending} onChange={event=>setHandoffHasPending(event.target.checked)} disabled={busy}/> Ainda há trabalho pendente</label><button type="button" onClick={()=>void submitShiftHandoff()} disabled={busy||handoffCondition.trim().length<3||!handoffPending.trim()||handoffNextStep.trim().length<3}>{busy?'Registrando…':'Encerrar meu turno'}</button>{execution.shift_handoffs?.length?<ul>{execution.shift_handoffs.map(handoff=><li key={handoff.id}>{handoff.tecnico} · {date(handoff.registrado_em)} · próximo passo: {handoff.proximo_passo}</li>)}</ul>:null}</section>:null}
      <section className="technician-dashboard__panel"><span className="pcm-section-kicker">MELHORIA</span><h2>Sugerir melhoria ao PCM</h2><p>Registre a oportunidade sem criar uma OS diretamente. O PCM fará a avaliação.</p><div className="technician-dashboard__report"><label>Categoria<select value={improvementCategory} disabled={busy} onChange={event => setImprovementCategory(event.target.value as ImprovementCategory)}><option value="MODIFICATION">Modificação</option><option value="MANUFACTURE">Fabricação</option><option value="INSTALLATION">Instalação</option><option value="ADEQUACY">Adequação</option><option value="OTHER">Outra</option></select></label><label>Sugestão<textarea value={improvementSuggestion} maxLength={4000} onChange={event => setImprovementSuggestion(event.target.value)} /></label><label>Motivo<textarea value={improvementReason} maxLength={4000} onChange={event => setImprovementReason(event.target.value)} /></label></div><button type="button" disabled={busy || improvementSuggestion.trim().length < 3 || improvementReason.trim().length < 3} onClick={() => void requestImprovement()}>Enviar solicitação ao PCM</button>{improvementNotice ? <p role="status">{improvementNotice}</p> : null}</section>
      {isSupportTechnician ? <><section className="technician-dashboard__panel"><span className="pcm-section-kicker">EQUIPE DE APOIO</span><h2>OS acompanhada em equipe</h2><p>Você foi atribuído como apoio. Consulte o checklist e o andamento desta OS; o técnico líder registra a execução e realiza a conclusão.</p></section><section className="technician-dashboard__panel"><span className="pcm-section-kicker">CHECKLIST</span><h2>{selected.checklist_nome}</h2><p>{items.length} etapa(s) disponível(is) para acompanhamento.</p><ol>{items.map(item => <li key={item.id}><strong>{item.sequencia}. {item.titulo}</strong>{item.instrucao ? <span> — {item.instrucao}</span> : null}</li>)}</ol></section></> : selected.status === 'BLOCKED' && execution?.status !== 'PAUSED' ? <section className="technician-dashboard__panel"><h2>Ação bloqueada</h2><p>Esta ação não está disponível para início. Consulte o PCM para tratar o bloqueio.</p></section> : execution?.status === 'COMPLETED' ? <section className="technician-dashboard__panel"><span className="pcm-section-kicker">CONCLUÍDA</span><h2>Execução concluída</h2><p>A execução foi concluída e não aceita novas respostas, evidências ou finalização.</p><dl className="technician-dashboard__facts"><Fact label="Técnico principal" value={execution.operador_nome} /><Fact label="Técnicos auxiliares" value={execution.tecnicos_auxiliares?.map(technician => technician.nome).join(' · ') || 'Nenhum'} /><Fact label="Iniciada em" value={date(execution.iniciada_em)} /><Fact label="Finalizada em" value={date(execution.concluida_em)} /><Fact label="Tempo líquido" value={duration(execution.duracao_segundos)} /><Fact label="Pausas descontadas" value={duration(execution.segundos_pausados)} /></dl></section> : !execution || execution.status === 'OPEN' ? (canStartSelected ? <section className="technician-dashboard__panel"><h2>Iniciar execução</h2><p>Informe a condição da parada antes de iniciar.</p><div className="technician-dashboard__modes">{(Object.keys(stopModeLabels) as StopMode[]).map(value => <label key={value}><input type="radio" checked={mode === value} onChange={() => setMode(value)} name="stop-mode" /> {stopModeLabels[value]}</label>)}</div><button type="button" onClick={() => void start()} disabled={busy}>Iniciar execução</button></section> : null) : execution.status === 'PAUSED' ? <section className="technician-dashboard__panel"><span className="pcm-section-kicker">EXECUÇÃO PAUSADA</span><h2>O cronômetro está parado</h2><p>{execution.observacao || 'A execução está temporariamente pausada. Retome quando o trabalho puder continuar.'}</p><p>O período de pausa não será considerado no tempo de execução da OS.</p><button type="button" onClick={() => void resume()} disabled={busy}>{busy ? 'Retomando…' : 'Retomar execução'}</button></section> : <>
        <section className="technician-dashboard__panel"><span className="pcm-section-kicker">CONTROLE DE TEMPO</span><h2>Execução em andamento</h2><p>O tempo líquido da OS está sendo contabilizado. Se precisar interromper o trabalho, registre o motivo abaixo.</p><label>Motivo operacional<select value={pauseReasonCode} onChange={event => setPauseReasonCode(event.target.value)} disabled={busy}><option value="SUPER_URGENCIA">Super Urgência</option><option value="AGUARDANDO_PECA">Aguardando peça</option><option value="AGUARDANDO_PRODUCAO">Aguardando produção</option><option value="AGUARDANDO_TERCEIRO">Aguardando terceiro</option><option value="CONTINUIDADE_PROXIMO_TURNO">Continuidade no próximo turno</option><option value="DIAGNOSTICO_PENDENTE">Diagnóstico pendente</option><option value="OUTRO">Outro</option></select></label><label className="technician-dashboard__pause"><span>Detalhe da pausa</span><textarea value={pauseReason} onChange={event => setPauseReason(event.target.value)} placeholder="Descreva o motivo da interrupção" maxLength={500} /></label><button type="button" className="technician-dashboard__pause-button" onClick={() => void pause()} disabled={busy || pauseReason.trim().length < 3}>{busy ? 'Pausando…' : 'Pausar execução'}</button></section>
        <section className="technician-dashboard__panel"><span className="pcm-section-kicker">MATERIAL E CUSTO</span><h2>Registrar saída de peça</h2><p>Ao confirmar, o estoque é baixado e o custo fica vinculado de forma permanente a esta OS.</p><div className="technician-dashboard__report"><label>Peça por SKU ou nome<select value={materialId} onChange={event => setMaterialId(event.target.value)} disabled={busy || materials.length === 0}>{materials.length === 0 ? <option value="">Nenhum material disponível em estoque</option> : materials.map(material => <option value={material.id} key={material.id}>{material.sku} · {material.nome_facil || material.nome} · {currency(material.valor_unitario)} · saldo {material.estoque_atual} {material.unidade}{material.situacao_estoque === 'LOW' ? ' · estoque baixo' : ''}</option>)}</select></label><label>Quantidade<input type="number" min="0.0001" step="0.0001" value={materialQuantity} onChange={event => setMaterialQuantity(event.target.value)} disabled={busy || materials.length === 0} /></label><label>Observação (opcional)<input value={materialObservation} onChange={event => setMaterialObservation(event.target.value)} maxLength={500} disabled={busy} /></label></div><button type="button" onClick={() => void consumeMaterial()} disabled={busy || !materialId}>{busy ? 'Registrando…' : 'Baixar material e registrar custo'}</button>{execution?.materiais?.length ? <div className="technician-dashboard__report"><strong>Materiais desta OS · total {currency(execution.custo_materiais_total)}</strong>{execution.materiais.map(material => <p key={material.id}>{material.sku} · {material.nome_facil || material.nome} — {material.quantidade} {material.unidade} · {currency(material.valor_unitario)} cada · <strong>{currency(material.custo_total)}</strong></p>)}</div> : <p>Nenhum material foi consumido nesta execução.</p>}</section>
        <section className="technician-dashboard__panel"><div className="technician-dashboard__panel-heading"><div><span className="pcm-section-kicker">CHECKLIST</span><h2>{selected.checklist_nome}</h2></div><span>{items.length} item(ns)</span></div>{itemGroups.map(([category, group]) => <section className="technician-checklist-group" key={category}><h3>{checklistCategoryLabel(category)}</h3>{group.map(item => <ChecklistItemBoundary key={item.id}><ChecklistItem item={item} disabled={busy} value={responses[item.id]} onChange={value => setResponses(current => ({ ...current, [item.id]: { ...(current[item.id] ?? { resposta: itemText(item), valor: item.resposta_numero?.toString() ?? '', observacao: item.observacao ?? '' }), ...value } }))} onSave={() => void save(item)} onUpload={file => void uploadEvidence(item, file)} /></ChecklistItemBoundary>)}</section>)}</section>
        <section className="technician-dashboard__panel"><span className="pcm-section-kicker">CONCLUSÃO</span><h2>Relatório técnico</h2><section className="technician-dashboard__report" aria-label="Equipe da intervenção"><h3>Equipe da intervenção</h3><p><strong>Técnico principal:</strong> {execution.operador_nome}</p><label><input type="checkbox" checked={hasSupportTechnicians} disabled={busy} onChange={event => { setHasSupportTechnicians(event.target.checked); if (!event.target.checked) setSupportTechnicianIds(['', '']) }} /> Outros técnicos participaram?</label>{hasSupportTechnicians ? <><label>Técnico auxiliar 1<select value={supportTechnicianIds[0]} disabled={busy} onChange={event => setSupportTechnicianIds(current => [event.target.value, current[1]])}><option value="">Selecione o auxiliar</option>{eligibleSupportTechnicians.filter(technician => technician.id !== execution.operador_id && technician.id !== supportTechnicianIds[1]).map(technician => <option key={technician.id} value={technician.id}>{technician.nome}{technician.matricula ? ` · ${technician.matricula}` : ''}</option>)}</select></label><label>Técnico auxiliar 2 (opcional)<select value={supportTechnicianIds[1]} disabled={busy} onChange={event => setSupportTechnicianIds(current => [current[0], event.target.value])}><option value="">Nenhum</option>{eligibleSupportTechnicians.filter(technician => technician.id !== execution.operador_id && technician.id !== supportTechnicianIds[0]).map(technician => <option key={technician.id} value={technician.id}>{technician.nome}{technician.matricula ? ` · ${technician.matricula}` : ''}</option>)}</select></label></> : null}</section><div className="technician-dashboard__report">{([['diagnostico_tecnico', 'Diagnóstico técnico · Obrigatório'], ['acao_realizada', 'Ação realizada · Obrigatório'], ['pecas_materiais', 'Peças / materiais · Obrigatório'], ['medicoes', 'Medições · Obrigatório']] as const).map(([field, text]) => <label key={field}>{text}<textarea required aria-required="true" value={completion.relatorio_tecnico?.[field] ?? ''} onChange={event => setCompletion(current => ({ ...current, relatorio_tecnico: { diagnostico_tecnico: '', acao_realizada: '', pecas_materiais: '', medicoes: '', ...current.relatorio_tecnico, [field]: event.target.value } }))} /></label>)}
          {isVerification ? (
            <label>Desfecho da verificação
              <select value={noIntervention ? 'NO_INTERVENTION' : 'REPORTED'} onChange={event => setNoIntervention(event.target.value === 'NO_INTERVENTION')}>
                <option value="REPORTED">Informar resultado</option>
                <option value="NO_INTERVENTION">Sem intervenção</option>
              </select>
            </label>
          ) : null}
          {!noIntervention ? <label>Resultado · Obrigatório<textarea required aria-required="true" value={completion.resultado} onChange={event => setCompletion(current => ({ ...current, resultado: event.target.value }))} /></label> : null}
          <label>{noIntervention ? 'Justificativa · Obrigatória' : 'Observação · Obrigatório'}<textarea required aria-required="true" value={completion.observacao ?? ''} onChange={event => setCompletion(current => ({ ...current, observacao: event.target.value }))} /></label>
        </div>{blockers.length > 0 && <div className="technician-dashboard__blockers" role="alert"><strong>Conclusão bloqueada</strong><ul>{blockers.map(blocker => <li key={`${blocker.item_id}-${blocker.tipo}`}>{blocker.sequencia}. {blocker.titulo} — {blocker.mensagem}</li>)}</ul></div>}<button type="button" onClick={() => void validateAndComplete()} disabled={busy}>{completionButtonLabel(requiresPostIntervention, busy)}</button></section>
      </>}
    </section>}
  </section>
}

type SharedOrderDetail = {
  descricao?: string
  status?: string
  execucoes?: Array<{ executor?: string; status: string }>
  assinaturas?: Array<{ area?: string | null; perfil?: string | null; nome?: string; significado?: string; data?: string }>
}

function PlantOrderDialog({ order, historyAction, onClose }: InspectedOrder & { onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [detail, setDetail] = useState<SharedOrderDetail | null>(null)
  const [record, setRecord] = useState<Execution | null>(null)
  const [recordLoading, setRecordLoading] = useState(Boolean(historyAction))
  const [recordError, setRecordError] = useState('')
  const [error, setError] = useState('')

  useEffect(() => {
    dialog.current?.showModal()
  }, [])

  useEffect(() => {
    const request = new AbortController()
    const apiUrl = getApiUrl().replace(/\/+$/, '').replace(/\/v1$/, '')
    void fetch(`${apiUrl}/v1/shared/orders/${encodeURIComponent(order.id)}`, {
      headers: { Authorization: `Bearer ${getGestorToken()}` },
      signal: request.signal,
    }).then(async response => {
      const result = await response.json()
      if (!response.ok || !result.ok || !result.data) {
        throw new Error(result.error?.message || 'Não foi possível carregar os detalhes da OS.')
      }
      if (!request.signal.aborted) setDetail(result.data)
    }).catch(cause => {
      if (!request.signal.aborted) setError(cause instanceof Error ? cause.message : 'Não foi possível carregar os detalhes da OS.')
    })
    return () => request.abort()
  }, [order.id])

  useEffect(() => {
    if (!historyAction) return
    const request = new AbortController()
    void getOperatorAction(historyAction.id, request.signal).then(({ acao, execucao }) => {
      if (request.signal.aborted) return
      if (acao.ordem_id === order.id && execucao &&
          (!historyAction.execucao_id || execucao.id === historyAction.execucao_id)) {
        setRecord(execucao)
      }
    }).catch(() => {
      if (!request.signal.aborted) setRecordError('O registro da execução não está disponível na sua sessão.')
    }).finally(() => {
      if (!request.signal.aborted) setRecordLoading(false)
    })
    return () => request.abort()
  }, [historyAction, order.id])

  const status = detail?.status ?? order.status
  const responsible = record?.operador_nome || detail?.execucoes?.find(execution =>
    ['OPEN', 'IN_PROGRESS', 'PAUSED', 'BLOCKED'].includes(execution.status)
  )?.executor || order.responsible
  const qualitySignatures = detail?.assinaturas?.filter(signature =>
    ['QUALITY', 'QUALIDADE'].includes((signature.area || signature.perfil || '').trim().toUpperCase()),
  ) ?? []

  return (
    <dialog ref={dialog} className="technician-dashboard__panel technician-plant-order-dialog"
      aria-labelledby="technician-plant-order-title" onClose={onClose}>
      <header className="technician-dashboard__panel-heading">
        <div><span className="pcm-section-kicker">{order.code} · CONSULTA</span><h2 id="technician-plant-order-title">{order.title}</h2></div>
        <button type="button" onClick={() => dialog.current?.close()}>Fechar</button>
      </header>
      <dl className="technician-dashboard__facts">
        <Fact label="Situação" value={workLabels[status] ?? 'Situação não informada'} />
        <Fact label="Equipamento" value={order.asset} />
        <Fact label="Prioridade" value={label(order.priority)} />
        {responsible ? <Fact label="Responsável" value={responsible} /> : null}
      </dl>
      {order.status === 'DRAFT' ? <p>O PCM ainda precisa liberar esta OS para execução.</p> : null}
      {responsible && ['RELEASED', 'IN_PROGRESS', 'BLOCKED'].includes(status) ? <p>Esta OS já tem um responsável pela execução.</p> : null}
      {error ? <p role="alert">{error}</p> : detail ? (
        <><h3>Descrição</h3><p>{detail.descricao || 'Descrição não informada.'}</p></>
      ) : <p role="status">Carregando detalhes…</p>}
      {historyAction ? (
        <section aria-label="Execução registrada">
          <h3>Serviço executado</h3>
          <p>Concluído em {date(record?.concluida_em ?? historyAction.concluida_em)}</p>
          {recordLoading ? <p role="status">Carregando execução…</p> : null}
          {recordError ? <p role="alert">{recordError}</p> : null}
          {!recordLoading && !recordError && !record ? <p>Registro da execução indisponível.</p> : null}
          {record?.resultado ? <p><strong>Resultado:</strong> {record.resultado}</p> : null}
          {record?.observacao ? <p><strong>Observação:</strong> {record.observacao}</p> : null}
          {record?.itens.length ? <>
            <h3>Checklist</h3>
            <ol>
              {record.itens.map(item => (
                <li key={item.id}>
                  <strong>{item.titulo}</strong>
                  <p>{item.resposta_numero != null
                    ? [item.resposta_numero, item.unidade].filter(value => value != null).join(' ')
                    : itemText(item) || 'Sem resposta registrada'}</p>
                  {item.observacao ? <p>{item.observacao}</p> : null}
                </li>
              ))}
            </ol>
          </> : null}
          {qualitySignatures.length ? <>
            <h3>Validação da Qualidade</h3>
            <ul>{qualitySignatures.map((signature, index) => (
              <li key={`${signature.data ?? ''}-${signature.nome ?? ''}-${index}`}>
                {[signature.nome, signature.data ? date(signature.data) : null].filter(Boolean).join(' · ')}
                {signature.significado ? <p>{signature.significado}</p> : null}
              </li>
            ))}</ul>
          </> : null}
        </section>
      ) : null}
    </dialog>
  )
}

function Metric({ label, value, tone = '', active = false, onClick }: { label: string; value: number; tone?: string; active?: boolean; onClick?: () => void }) {
  const className = `technician-dashboard__metric ${tone} ${active ? 'is-active' : ''}`
  const content = <><span>{label}</span><strong>{value}</strong></>
  return onClick
    ? <button type="button" className={className} aria-pressed={active} aria-label={`${label}: ${value}. Abrir consulta da planta.`} onClick={onClick}>{content}</button>
    : <article className={className} aria-label={`${label}: ${value}`}>{content}</article>
}
function Fact({ label, value }: { label: string; value: string }) { return <div><dt>{label}</dt><dd>{value || 'Não informado'}</dd></div> }
function checklistCategoryLabel(category: string) {
  return ({ SEGURANCA: 'Segurança', MECANICA: 'Falha mecânica', ELETRICA: 'Falha elétrica', CONDICAO: 'Condição operacional', OPERACAO: 'Retorno à operação', RELATORIO: 'Registro técnico', DECISAO: 'Decisão final', EVIDENCIA: 'Evidências', GERAL: 'Etapas gerais' } as Record<string, string>)[category] ?? category.replaceAll('_', ' ')
}

function optionLabel(option: string) {
  return ({ OK: 'Normal', NOK: 'Falha encontrada', NA: 'Não aplicável', APTO: 'Apto', APTO_COM_RESTRICAO: 'Apto com restrição', NAO_APTO: 'Não apto' } as Record<string, string>)[option] ?? option.replaceAll('_', ' ')
}

function ChoiceButtons({ name, value, choices, onChange, disabled }: { name: string; value: string; choices: ReadonlyArray<{ value: string; label: string }>; onChange: (value: string) => void; disabled: boolean }) {
  return <div className="technician-choice-buttons" role="group" aria-label={name}>{choices.map(choice => <button type="button" className={value === choice.value ? 'is-selected' : ''} key={choice.value} aria-pressed={value === choice.value} disabled={disabled} onClick={() => onChange(choice.value)}>{choice.label}</button>)}</div>
}

class ChecklistItemBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  componentDidCatch(cause: Error, info: ErrorInfo) {
    console.error('Não foi possível renderizar uma etapa do checklist.', cause, info)
  }

  render() {
    if (this.state.failed) return <article className="technician-checklist-item technician-checklist-item--failed" role="alert"><strong>Não foi possível exibir esta etapa.</strong><p>Atualize a página e tente novamente. As demais etapas continuam disponíveis.</p></article>
    return this.props.children
  }
}

function ChecklistItem({ item, value, onChange, onSave, onUpload, disabled }: { item: ExecutionItem; value?: { resposta: string; valor: string; observacao: string }; onChange: (value: Partial<{ resposta: string; valor: string; observacao: string }>) => void; onSave: () => void; onUpload: (file: File) => void; disabled: boolean }) {
  const responseType = String(item.tipo_resposta ?? '').toUpperCase()
  const answer = String(value?.resposta ?? itemText(item) ?? '')
  const normalizedAnswer = answer.normalize('NFD').replace(/[\u0300-\u036f]/gu, '').toUpperCase()
  const confirmed = ['SIM', 'LIDO', 'TRUE', 'OK', 'CONFIRMADO'].includes(normalizedAnswer)
  const confirmation = confirmed ? 'SIM' : normalizedAnswer === 'NAO' ? 'NÃO' : ''
  const options = Array.isArray(item.opcoes) ? item.opcoes.filter((option): option is string => typeof option === 'string') : []
  const saveDisabled = disabled || ((responseType === 'CONFIRMACAO' || responseType === 'INSTRUCAO') && confirmation === 'NÃO')

  return <article className="technician-checklist-item"><header><strong>{item.sequencia}. {item.titulo}</strong>{item.obrigatorio && <span>Obrigatório</span>}</header>{item.instrucao && <p>{item.instrucao}</p>}{responseType === 'CONFIRMACAO' || responseType === 'INSTRUCAO' ? <><span className="technician-checklist-item__answer-label">Etapa executada?</span><ChoiceButtons name={`confirmation-${item.id}`} value={confirmation} choices={[{ value: 'SIM', label: 'Sim' }, { value: 'NÃO', label: 'Não' }]} disabled={disabled} onChange={resposta => onChange({ resposta })} />{confirmation === 'NÃO' ? <small>Esta etapa precisa ser confirmada como concluída antes de ser salva.</small> : null}</> : responseType === 'EVIDENCIA' ? <p className="technician-checklist-item__evidence-note">Esta etapa é atendida pelo envio da evidência abaixo.</p> : responseType.includes('NUMBER') || responseType.includes('NUM') || item.minimo !== null || item.maximo !== null ? <label>Valor <input type="number" value={value?.valor ?? item.resposta_numero ?? ''} onChange={event => onChange({ valor: event.target.value })} /> {item.unidade ?? ''}</label> : responseType === 'OK_NOK' ? <><span className="technician-checklist-item__answer-label">Condição encontrada</span><ChoiceButtons name={`condition-${item.id}`} value={answer} choices={[{ value: 'OK', label: 'Normal' }, { value: 'NOK', label: 'Falha encontrada' }, { value: 'NA', label: 'Não aplicável' }]} disabled={disabled} onChange={resposta => onChange({ resposta })} /></> : responseType.includes('BOOLEAN') || responseType.includes('SIM_NAO') ? <><span className="technician-checklist-item__answer-label">Resposta</span><ChoiceButtons name={`boolean-${item.id}`} value={answer} choices={[{ value: 'SIM', label: 'Sim' }, { value: 'NÃO', label: 'Não' }]} disabled={disabled} onChange={resposta => onChange({ resposta })} /></> : options.length > 0 ? <><span className="technician-checklist-item__answer-label">Resposta</span><ChoiceButtons name={`option-${item.id}`} value={answer} choices={options.map(option => ({ value: option, label: optionLabel(option) }))} disabled={disabled} onChange={resposta => onChange({ resposta })} /></> : <label>Resposta <input value={answer} onChange={event => onChange({ resposta: event.target.value })} /></label>}<details className="technician-checklist-item__observation" open={Boolean(value?.observacao ?? item.observacao)}><summary>Adicionar observação (opcional)</summary><label>Observação <input value={value?.observacao ?? item.observacao ?? ''} onChange={event => onChange({ observacao: event.target.value })} /></label></details>{item.evidencia_obrigatoria && <small>Exige ao menos {item.minimo_evidencias} evidência(s). Evidências: {item.quantidade_evidencias ?? 0}.</small>}{item.evidencias?.length ? <small>{item.evidencias.map(evidence => evidence.nome_arquivo || 'Evidência').join(', ')}</small> : null}{item.evidencia_obrigatoria && <label>Foto da evidência <input type="file" accept="image/*" capture="environment" disabled={disabled} onChange={event => { const file = event.target.files?.[0]; if (file) onUpload(file); event.currentTarget.value = '' }} /></label>}{item.mensagem_validacao && <small>{item.mensagem_validacao}</small>}<button type="button" onClick={onSave} disabled={saveDisabled}>{responseType === 'EVIDENCIA' ? 'Atualizar item' : 'Salvar item'}</button></article>
}
