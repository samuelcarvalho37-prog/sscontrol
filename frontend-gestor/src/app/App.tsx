import { pcmModuleCatalog, type PcmModuleId } from '../components/PcmModuleCatalog'
import type { MaintenanceModule } from '../components/PcmMaintenanceWorkspace'
import { additionalPcmModules, useModuleUpdates } from '../components/PcmAdditionalModules'
import { PcmModuleDrawer } from '../components/PcmModuleDrawer'
import { workspaceExperience } from '../services/auth/workspaceExperience'
import { PermissionTools, hasPermissionTools } from '../../../frontend/src/components/PermissionTools'
import { permitsAction } from '../../../frontend/src/services/auth/permissionActions'
import { accessBlockMessage, watchCompanyAccess } from '../../../frontend/src/services/auth/accessBlock'
import { callApi } from '../services/api/client'
import { PreventiveCatalog, type PreventiveCatalogPage } from '../../../frontend/src/components/PreventiveCatalog'

import '../styles/pcm-workspace-shell.css'
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react'
import { usesSharedHome } from '../../../frontend/src/components/sharedWorkModel'
import { technicalContextLandingSection } from '../components/workspaceNavigation'
import { getApiUrl, usesNodeApi } from '../services/api/config'
import {
  AppNavigation,
  type GestorSection,
} from '../components/AppNavigation'
import { BellIcon } from '../components/Icons'
import { QualitySafetySidebar } from '../components/QualitySafetySidebar'
import { ProductionSidebar } from '../components/ProductionSidebar'
import { NotificationCenter } from '../components/NotificationCenter'
import { notificationNavigation, validationDemandFromSearch } from '../components/notificationPolicy'
import { WorkspaceStartupGate } from '../components/WorkspaceStartupGate'
import { useAdaptiveDevice } from '../hooks/useAdaptiveDevice'
import type { AdminModule } from '../pages/AdminPage'
import type { GestorDecisionFocus } from '../pages/GestorDecisionWorkspace'
import { LoginPage } from '../pages/LoginPage'
import { MorePage } from '../pages/MorePage'
import { WorkspaceLoadBoundary } from '../components/WorkspaceLoadBoundary'
import {
  revokeGestorSession,
  type GestorSession,
} from '../services/api/auth'
import {
  getGestorTechnicalContext,
  getUnreadNotificationCount,
  isGestorAuthenticationError,
} from '../services/api/gestor'
import {
  clearGestorSession,
  hasCompletedStartup,
  markExpiredGestorSession,
  markBlockedGestorSession,
  markStartupCompleted,
  readGestorSession,
  saveGestorSession,
} from '../services/auth/session'
import type {
  GestorNotification,
  GestorTechnicalContext,
  GestorWorkView,
} from '../types/gestor'
import { applyVorqixTheme } from '../../../frontend/src/services/ui/themePreference'
import { isTecnicoRoute } from '../routes'

const SharedWorkPanel=lazy(()=>import('../../../frontend/src/components/SharedWorkPanel').then(m=>({default:m.SharedWorkPanel})))
const OccurrenceWizard=lazy(()=>import('../../../frontend/src/components/OccurrenceWizard').then(m=>({default:m.OccurrenceWizard})))
const PcmDashboard=lazy(()=>import('../components/PcmDashboard').then(m=>({default:m.PcmDashboard})))
const PcmFinancialWorkspace=lazy(()=>import('../components/PcmFinancialWorkspace').then(m=>({default:m.PcmFinancialWorkspace})))
const PcmMaintenanceWorkspace=lazy(()=>import('../components/PcmMaintenanceWorkspace').then(m=>({default:m.PcmMaintenanceWorkspace})))
const PcmTrackingWorkspace=lazy(()=>import('../components/PcmTrackingWorkspace').then(m=>({default:m.PcmTrackingWorkspace})))
const TecnicoAppV18=lazy(()=>import('../tecnico-v18/App').then(m=>({default:m.TecnicoApp})))
const AdminWorkspace=lazy(()=>import('../components/AdminWorkspace').then(m=>({default:m.AdminWorkspace})))
const PlatformConsole=lazy(()=>import('../components/PlatformConsole').then(m=>({default:m.PlatformConsole})))
const PlatformMotorWorkspace=lazy(()=>import('../components/PlatformMotorWorkspace').then(m=>({default:m.PlatformMotorWorkspace})))
const GestorAnalyticsWorkspace=lazy(()=>import('../pages/GestorAnalyticsWorkspace').then(m=>({default:m.GestorAnalyticsWorkspace})))
const GestorDecisionWorkspace=lazy(()=>import('../pages/GestorDecisionWorkspace').then(m=>({default:m.GestorDecisionWorkspace})))
const MaintenanceAccessPage=lazy(()=>import('../pages/MaintenanceAccessPage').then(m=>({default:m.MaintenanceAccessPage})))
const GestorQrWorkspace=lazy(()=>import('../pages/GestorQrWorkspace').then(m=>({default:m.GestorQrWorkspace})))

const PROFILE_TAB_TITLES: Record<string, string> = {
  ADMIN: 'TI',
  SISTEMA: 'Administração',
  GESTOR: 'PCM',
  PCM: 'PCM',
  TECNICO: 'Técnico',
  PRODUCAO: 'Produção',
  QUALIDADE: 'Qualidade',
  SEGURANCA: 'Segurança',
  OPERADOR: 'Produção',
}

const PROFILE_EXPERIENCE: Record<string, { eyebrow: string; title: string; description: string; primary: string }> = {
  PCM: {
    eyebrow: 'PLANEJAMENTO E CONTROLE',
    title: 'Central de decisões',
    description: 'Priorize ordens, acompanhe riscos e mantenha a programação sob controle.',
    primary: 'Abrir fila de decisões',
  },
  GESTOR: {
    eyebrow: 'PLANEJAMENTO E CONTROLE',
    title: 'Central de decisões',
    description: 'Priorize ordens, acompanhe riscos e mantenha a programação sob controle.',
    primary: 'Abrir fila de decisões',
  },
  PRODUCAO: {
    eyebrow: 'OPERAÇÃO INDUSTRIAL',
    title: 'Acompanhamento da produção',
    description: 'Visualize impactos na linha, sinalize ocorrências e acompanhe a retomada operacional.',
    primary: 'Acompanhar operação',
  },
  QUALIDADE: {
    eyebrow: 'GARANTIA DA QUALIDADE',
    title: 'Validações e conformidade',
    description: 'Analise solicitações pendentes e registre decisões com rastreabilidade.',
    primary: 'Abrir validações',
  },
  SEGURANCA: {
    eyebrow: 'SEGURANÇA OPERACIONAL',
    title: 'Controle de liberações',
    description: 'Acompanhe riscos e execute as validações necessárias antes do retorno à operação.',
    primary: 'Abrir validações',
  },
}

function profileTabTitle(profile?: string) {
  const normalizedProfile = profile?.trim().toUpperCase() ?? ''
  return PROFILE_TAB_TITLES[normalizedProfile] ?? 'Gestão Industrial'
}

const loadPreventiveCatalog = (token: string, busca: string, pagina: number, signal: AbortSignal) =>
  callApi<PreventiveCatalogPage>('maintenance.preventive-catalog.list', { token, busca, pagina }, signal)

function TenantApp() {
  const [session, setSession] = useState<GestorSession | null>(readGestorSession)
  const [settingsFocus, setSettingsFocus] = useState<'appearance' | 'maintenance' | 'parameters'>('appearance')
  const [accountView, setAccountView] = useState<'account' | 'settings'>('account')
  const [toolsMode] = useState<'parameter' | 'review'>('parameter')
  const [moduleMenuOpen, setModuleMenuOpen] = useState(false)
  const themeAccountId = session?.user.id ?? null
  const theme = 'light' as const
  useEffect(() => { applyVorqixTheme('light', themeAccountId) }, [themeAccountId])
  const [maintenanceEntry, setMaintenanceEntry] = useState(
    () => new URLSearchParams(window.location.search).get('maintenance') === '1',
  )
  const [section, setSection] = useState<GestorSection>('home')
  const [maintenanceModule, setMaintenanceModule] = useState<MaintenanceModule | null>(null)
  const contentRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    contentRef.current?.scrollTo({ top: 0, behavior: 'instant' })
  }, [section])
  const [trackingChecklistId,setTrackingChecklistId] = useState('')
  const [qualityRequestFormIntent, setQualityRequestFormIntent] = useState(false)
  const [technicianHistoryView, setTechnicianHistoryView] = useState(false)
  const [trackingTab, setTrackingTab] = useState<'orders' | 'occurrences' | 'requests'>('orders')
  const [sharedStatus, setSharedStatus] = useState<'ALL' | 'OPEN' | 'SIGNATURES'>('ALL')
  const [trackingOrderId, setTrackingOrderId] = useState<string | undefined>();
  const [trackingRequestFocus, setTrackingRequestFocus] = useState<{ id: string; revision: number } | null>(null)
  const [decisionView, setDecisionView] = useState<GestorWorkView>('demands')
  const [decisionFocus, setDecisionFocus] = useState<GestorDecisionFocus | null>(() => {
    const demandId = validationDemandFromSearch(window.location.search)
    return demandId ? { kind: 'demand', id: demandId } : null
  })
  const [analyticsFocusAsset, setAnalyticsFocusAsset] = useState('')
  const [analyticsFocusOccurrence, setAnalyticsFocusOccurrence] = useState('')
  const [partShortageFocusId, setPartShortageFocusId] = useState('')
  const [technicianActionFocus, setTechnicianActionFocus] = useState<{ actionId?: string; workOrderId?: string } | null>(null)
  const [detailedAnalytics, setDetailedAnalytics] = useState(false)
  const [adminModule, setAdminModule] = useState<AdminModule>('overview')
  const [validationCount, setValidationCount] = useState(0)
  const [validationQueueFocus, setValidationQueueFocus] = useState(false)
  const [notificationCount, setNotificationCount] = useState(0)

  const [notificationOpen, setNotificationOpen] = useState(false)
  useEffect(() => {
    const open = () => setNotificationOpen(true)
    const close = () => setNotificationOpen(false)
    window.addEventListener('vorqix:pcm-open-notifications', open)
    window.addEventListener('vorqix:pcm-close-notifications', close)
    return () => { window.removeEventListener('vorqix:pcm-open-notifications', open); window.removeEventListener('vorqix:pcm-close-notifications', close) }
  }, [])
  const [loggingOut, setLoggingOut] = useState(false)
  const [workspaceReady, setWorkspaceReady] = useState(hasCompletedStartup)
  const [technicalContext, setTechnicalContext] =
    useState<GestorTechnicalContext | null>(null)
  const experience = workspaceExperience(session?.user)
  const isAdmin = experience === 'ti'
  const canReadWork = permitsAction(session?.user.capacidades, 'GET', '/v1/maintenance/work-orders', 'maintenance.work-orders.read')
  const canReadTrackingOrders = permitsAction(session?.user.capacidades, 'GET', '/v1/pcm/tracking', 'maintenance.work-orders.read')
  const canReadOccurrences = permitsAction(session?.user.capacidades, 'GET', '/v1/maintenance/occurrences', 'maintenance.occurrences.read')
  const canReadRequests = permitsAction(session?.user.capacidades, 'GET', '/v1/shared/requests', 'maintenance.shared.read')
  const canCreateSharedRequest = permitsAction(session?.user.capacidades, 'POST', '/v1/shared/requests', 'maintenance.shared.request')
  const canReadSharedOrders = permitsAction(session?.user.capacidades, 'GET', '/v1/shared/orders', 'maintenance.shared.read')
  const canReviewWork = session?.user.capacidades?.includes('maintenance.work-orders.review') ?? false
  const canAccessDecisionWorkspace = canReadWork || canReviewWork
  const canReportOccurrence = session?.user.capacidades?.includes('maintenance.occurrences.report') ?? false
  const canReadAnalytics = session?.user.capacidades === undefined || session.user.capacidades.includes('analytics.technical.read')
  const canReadNotices = permitsAction(session?.user.capacidades,'GET','/v1/notifications','workflow.notifications.read')
  const canScan = permitsAction(session?.user.capacidades,'GET','/v1/cmms/qr-context/:code','cmms.assets.read')
  const canReadPreventives = usesNodeApi() && permitsAction(session?.user.capacidades, 'GET', '/v1/cmms/assets', 'cmms.assets.read')
  const canTools = hasPermissionTools(session?.user.capacidades)
  const canTracking = (canReadTrackingOrders || canReadOccurrences || canReadRequests) && (
    session?.user.perfil.trim().toUpperCase() === 'TECNICO'
    || Boolean(session?.user.capacidades?.includes('workspace.tracking.open'))
  )
  const isSystem = session?.user.perfil.trim().toUpperCase() === 'SISTEMA'
  const isTechnician = session?.user.perfil.trim().toUpperCase() === 'TECNICO'
  const normalizedProfile = session?.user.perfil.trim().toUpperCase() ?? ''
  const isQualitySafetyProfile = ['QUALIDADE', 'SEGURANCA'].includes(normalizedProfile)
  const isProductionProfile = normalizedProfile === 'PRODUCAO'
  const canUseSharedHome = usesSharedHome(session?.user.capacidades,normalizedProfile)
  const isPcmWorkspace = experience === 'pcm'
  const [networkOnline, setNetworkOnline] = useState(() => navigator.onLine)
  useEffect(() => {
    const update = () => setNetworkOnline(navigator.onLine)
    window.addEventListener('online', update)
    window.addEventListener('offline', update)
    return () => { window.removeEventListener('online', update); window.removeEventListener('offline', update) }
  }, [])
  useEffect(() => {
    if (isPcmWorkspace) setSection(current => current === 'home' ? (canReadAnalytics ? 'validations' : 'more') : current)
  }, [isPcmWorkspace, canReadAnalytics])
  const pcmTheme: 'light' | 'dark' = theme
  useEffect(() => {
    if (!isPcmWorkspace) return
    document.documentElement.dataset.pcmDashboardTheme = pcmTheme
    return () => { delete document.documentElement.dataset.pcmDashboardTheme }
  }, [isPcmWorkspace, pcmTheme])

  const canManageMaintenance = Boolean(session?.user.capacidades?.includes('workspace.maintenance.open'))
  useEffect(() => {
    if ((section === 'tools' && !canTools) || (section === 'scan' && !canScan) || (section === 'tracking' && !canTracking) || (section === 'maintenance' && !canManageMaintenance)) setSection(isPcmWorkspace ? 'validations' : 'home')
  }, [section,canTools,canScan,canTracking,canManageMaintenance,isPcmWorkspace])
  const pcmModules = pcmModuleCatalog(session?.user.capacidades)
  const additionalModules = additionalPcmModules(session?.user.capacidades, canTracking)
  const { updates: moduleUpdates, acknowledge: acknowledgeModules } = useModuleUpdates(`vorqix.pcm.modules.v2:${getApiUrl()}:${new URLSearchParams(window.location.search).get('tenant') ?? ''}:${session?.user.id ?? ''}`, pcmModules, isPcmWorkspace && Boolean(session))
  useEffect(() => { if (!additionalModules.length) setModuleMenuOpen(false) }, [additionalModules.length])
  useEffect(() => { if (isPcmWorkspace && detailedAnalytics && !pcmModules.some(item => item.id === 'indicators')) setDetailedAnalytics(false) }, [isPcmWorkspace, detailedAnalytics, pcmModules.some(item => item.id === 'indicators')])
  const canMaintenanceSettings = canReadAnalytics
  const profileExperience = PROFILE_EXPERIENCE[normalizedProfile]
  const compactDevice = useAdaptiveDevice()

  useEffect(() => {
    document.title = session
      ? `VORQIX ${profileTabTitle(session.user.perfil)}`
      : 'VORQIX — Unidade Industrial'
  }, [session])

  const expireSession = useCallback(() => {
    markExpiredGestorSession()
    setSession(null)
    setSection('home')
    setNotificationOpen(false)
    setNotificationCount(0)
    setWorkspaceReady(false)
  }, [])
  useEffect(() => {
    if (!session || !usesNodeApi()) return
    return watchCompanyAccess(
      async signal => {
        const result = await callApi<{usuario?: GestorSession['user']}>('sistema.warmup', { token: session.token }, signal, { dedupe: false });
        if (result.data?.usuario) setSession(current => {
          if (!current || current.token !== session.token || JSON.stringify(current.user) === JSON.stringify(result.data?.usuario)) return current;
          const next = {...current,user:result.data?.usuario!}; saveGestorSession(next); return next;
        });
        return result;
      },
      code => {
        expireSession()
        markBlockedGestorSession(accessBlockMessage(code, isAdmin))
      },
    )
  }, [session?.token, isAdmin, expireSession])

  useEffect(() => {
    if (!session || isAdmin || isSystem || isTechnician || !workspaceReady || (session.user.capacidades !== undefined && !session.user.capacidades.includes('workflow.notifications.read'))) return
    const controller = new AbortController()

    async function refreshNotifications() {
      try {
        const count = await getUnreadNotificationCount(controller.signal)
        setNotificationCount(count)
      } catch (cause) {
        if (controller.signal.aborted) return
        if (isGestorAuthenticationError(cause)) expireSession()
      }
    }

    void refreshNotifications()
    const refreshWhenVisible = () => {
      if (document.visibilityState === 'visible') void refreshNotifications()
    }
    const timer = window.setInterval(() => void refreshNotifications(), 12_000)
    document.addEventListener('visibilitychange', refreshWhenVisible)
    window.addEventListener('focus', refreshNotifications)
    window.addEventListener('online', refreshNotifications)
    return () => {
      controller.abort()
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', refreshWhenVisible)
      window.removeEventListener('focus', refreshNotifications)
      window.removeEventListener('online', refreshNotifications)
    }
  }, [expireSession, isAdmin, isSystem, isTechnician, session, workspaceReady])

  useEffect(() => {
    if (!session || isAdmin || isSystem || isTechnician || !workspaceReady || !canAccessDecisionWorkspace || (canUseSharedHome && !isQualitySafetyProfile)) return
    const controller = new AbortController()
    void getGestorTechnicalContext(controller.signal)
      .then((context) => {
        setTechnicalContext(context)
        setSection(current => technicalContextLandingSection(current, context.pode_validar, isTechnician, canReadAnalytics))
      })
      .catch((cause) => {
        if (controller.signal.aborted) return
        if (isGestorAuthenticationError(cause)) expireSession()
      })
    return () => controller.abort()
  }, [expireSession, isAdmin, isSystem, isTechnician, isQualitySafetyProfile, session, workspaceReady, canAccessDecisionWorkspace, canReadAnalytics, canUseSharedHome])

  useEffect(() => {
    if (!session) return

    const remaining = session.expiresAt - Date.now()
    if (remaining <= 0) {
      expireSession()
      return
    }

    const timer = window.setTimeout(expireSession, remaining)
    return () => window.clearTimeout(timer)
  }, [expireSession, session])

  function leaveMaintenanceEntry() {
    const url = new URL(window.location.href)
    url.searchParams.delete('maintenance')
    window.history.replaceState({}, '', `${url.pathname}${url.search}${url.hash}`)
    setMaintenanceEntry(false)
  }

  function handleAuthenticated(nextSession: GestorSession) {
    saveGestorSession(nextSession)
    setSession(nextSession)
    setSection('home')
    setAdminModule('overview')
    setDecisionView('demands')
    const validationDemandId = validationDemandFromSearch(window.location.search)
    setDecisionFocus(validationDemandId ? { kind: 'demand', id: validationDemandId } : null)
    setAnalyticsFocusAsset('')
    setAnalyticsFocusOccurrence('')
    setNotificationCount(0)
    setTechnicalContext(null)
    setWorkspaceReady(false)
  }

  const completeWorkspaceStartup = useCallback(() => {
    markStartupCompleted()
    setWorkspaceReady(true)
  }, [])

  function openPcmModule(id: PcmModuleId) {
    acknowledgeModules([id])
    if (id === 'scan') { handleNavigate('scan'); return }
    if (id === 'parameter' || id === 'financial-settings') { setSettingsFocus(id === 'parameter' ? 'parameters' : 'maintenance'); setAccountView('settings'); handleNavigate('more'); return }
    if (id === 'indicators') { handleNavigate('validations'); setDetailedAnalytics(true); return }
    if (id === 'shared' && !canTracking) { handleNavigate('shared'); return }
    if (id === 'orders' || id === 'occurrences' || id === 'shared') { setTrackingTab(id === 'shared' ? 'requests' : id); setTrackingChecklistId(''); handleNavigate('tracking'); return }
    handleNavigate('maintenance'); setMaintenanceModule(id)
  }
  function handleNavigate(nextSection: GestorSection) {
    if (nextSection !== 'shared') setValidationQueueFocus(false)
    setTrackingOrderId(undefined)
    setTrackingRequestFocus(null)
    setMaintenanceModule(null)
    if (nextSection === 'home') setDecisionFocus(null)
    setSection(nextSection)
    window.scrollTo({ top: 0, behavior: 'auto' })
  }

  function openQualitySafetyValidations() {
    setValidationQueueFocus(true)
    setTrackingRequestFocus(null)
    setSharedStatus('OPEN')
    setTrackingTab('requests')
    handleNavigate('shared')
  }

  function openQualitySafetySignatures() {
    setValidationQueueFocus(false)
    setTrackingRequestFocus(null)
    setSharedStatus('SIGNATURES')
    setTrackingTab('orders')
    handleNavigate('shared')
  }

  function openTrackingWorkspace() {
    setTechnicianHistoryView(false)
    setSharedStatus('ALL')
    setTrackingTab(canReadTrackingOrders ? 'orders' : canReadOccurrences ? 'occurrences' : 'requests')
    setTrackingChecklistId('')
    handleNavigate('tracking')
  }

  function openQualitySafetyOrders() {
    setValidationQueueFocus(false)
    setTrackingRequestFocus(null)
    setSharedStatus('ALL')
    setTrackingTab('orders')
    setTrackingOrderId(undefined)
    handleNavigate('shared')
  }

  function openTechnicianHistory() {
    setTechnicianHistoryView(true)
    setTrackingTab('orders')
    setTrackingChecklistId('')
    handleNavigate('tracking')
  }

  function handleOpenDecision(
    view: GestorWorkView = 'demands',
    focus: GestorDecisionFocus | null = null,
  ) {
    setDecisionView(view)
    setDecisionFocus(focus)
    setSection('home')
    window.scrollTo({ top: 0, behavior: 'auto' })
  }

  function preserveValidationDemandInUrl(demandId: string) {
    const url = new URL(window.location.href)
    url.searchParams.set('validationDemand', demandId)
    window.history.replaceState({}, '', `${url.pathname}${url.search}${url.hash}`)
  }

  function handleOpenAnalytics(assetId = '', occurrenceId = '') {
    setAnalyticsFocusAsset(assetId)
    setAnalyticsFocusOccurrence(occurrenceId)
    setDetailedAnalytics(true)
    setSection('validations')
    window.scrollTo({ top: 0, behavior: 'auto' })
  }

  function handleOpenNotification(notification: GestorNotification) {
    if (String(notification.tipo ?? '').startsWith('SHARED_WORK_ORDER_') && session?.user.capacidades?.includes('maintenance.shared.read')) { setSection('shared'); setNotificationOpen(false); return }
    const entityType = String(notification.entidade_tipo ?? '').trim().toUpperCase()
    const entityId = String(notification.entidade_id ?? '').trim()
    if (!entityId) {
      throw new Error('Esta notificação não possui um registro de destino válido.')
    }
    const destination = notificationNavigation(notification, normalizedProfile)
    if (destination?.kind === 'work-order-action') {
      setTechnicianActionFocus({ actionId: destination.id })
      setSection('home')
      window.scrollTo({ top: 0, behavior: 'auto' })
      return
    }
    if (destination?.kind === 'technician-action') {
      setTechnicianActionFocus({ actionId: destination.actionId, workOrderId: destination.workOrderId })
      setSection('home')
      window.scrollTo({ top: 0, behavior: 'auto' })
      return
    }
    if (destination?.kind === 'technical-demand') {
      preserveValidationDemandInUrl(destination.id)
      handleOpenDecision('demands', { kind: 'demand', id: destination.id })
      return
    }
    if (destination?.kind === 'part-shortage') {
      setPartShortageFocusId(destination.id)
      setDetailedAnalytics(false)
      setSection('validations')
      return
    }
    if (destination?.kind === 'occurrence') {
      if (isPcmWorkspace && canTracking && notification.solicitacao_pcm === true) {
        setTrackingChecklistId('')
        setTrackingRequestFocus(previous => ({ id: destination.id, revision: (previous?.revision ?? 0) + 1 }))
        setSection('tracking')
        return
      }
      handleOpenAnalytics('', destination.id)
      return
    }
    if (destination?.kind === 'shared-request') {
      if (!canReadRequests) {
        throw new Error('Seu perfil não tem acesso aos detalhes desta solicitação. Peça ao TI a capacidade “Consultar solicitações”.')
      }
      setTrackingRequestFocus(previous => ({ id: destination.id, revision: (previous?.revision ?? 0) + 1 }))
      setSection('shared')
      window.scrollTo({ top: 0, behavior: 'auto' })
      return
    }
    if (
      entityType === 'OCORRENCIAS_OPERACIONAIS' ||
      entityType === 'OPERATIONAL_OCCURRENCE'
    ) {
      if (isTechnician) {
        throw new Error('Esta ocorrência ainda não está vinculada a uma OS disponível na sua fila. Atualize a Central do Técnico ou peça ao PCM para verificar o vínculo.')
      }
      throw new Error('Ocorrências operacionais são tratadas pelo PCM e não geram validação desta área.')
    }
    if (isTechnician && ['ANALISES_TECNICAS', 'TECHNICAL_ANALYSIS'].includes(entityType)) {
      throw new Error('Esta análise técnica não contém vínculo com uma OS da sua fila. Abra a OS em Ordens ou solicite ao PCM que confira a associação.')
    }
    if (entityType === 'ATIVOS') {
      handleOpenAnalytics(entityId)
      return
    }
    if (entityType === 'DEMANDAS_TECNICAS') {
      handleOpenDecision('demands', { kind: 'demand', id: entityId })
      return
    }
    if (entityType === 'OS_ACOES') {
      handleOpenDecision('actions', { kind: 'action', id: entityId })
      return
    }
    if (
      entityType === 'WORK_ORDER' ||
      entityType === 'ORDEM_SERVICO' ||
      entityType === 'MAINTENANCE_WORK_ORDER' || entityType === 'ORDENS_SERVICO'
    ) {
      handleOpenDecision('demands', { kind: 'workOrder', id: entityId })
      return
    }
    if (
      entityType === 'PLANOS_MANUTENCAO' ||
      entityType === 'CHECKLIST_MODELO' ||
      entityType === 'PLANO_CHECKLIST'
    ) {
      handleOpenDecision('models', { kind: 'model', id: entityId })
      return
    }
    throw new Error(`O destino ${entityType || 'desconhecido'} não está disponível neste perfil.`)
  }

  async function handleLogout() {
    if (!session || loggingOut) return

    const systemSession = session.user.perfil.trim().toUpperCase() === 'SISTEMA'
    setLoggingOut(true)
    try {
      await revokeGestorSession(session.token)
    } catch {
      // O encerramento local continua mesmo sem resposta da API.
    } finally {
      clearGestorSession()
      setSession(null)
      setSection('home')
      setNotificationOpen(false)
      setNotificationCount(0)
      setTechnicalContext(null)
      setWorkspaceReady(false)
      if (systemSession) leaveMaintenanceEntry()
      setLoggingOut(false)
    }
  }

  if (!session) {
    if (maintenanceEntry) {
      return (
        <MaintenanceAccessPage
          onAuthenticated={handleAuthenticated}
          onReturn={leaveMaintenanceEntry}
        />
      )
    }
    return <LoginPage onAuthenticated={handleAuthenticated} />
  }

  if (isSystem) {
    return (
      <PlatformMotorWorkspace
        session={session}
        loggingOut={loggingOut}
        onSessionExpired={expireSession}
        onLogout={() => void handleLogout()}
      />
    )
  }

  if (!workspaceReady) {
    return (
      <WorkspaceStartupGate
        session={session}
        onReady={completeWorkspaceStartup}
        onSessionExpired={expireSession}
        onLogout={() => void handleLogout()}
      />
    )
  }

  if (isAdmin) {
    return (
      <AdminWorkspace
        session={session}
        preventiveCatalog={canReadPreventives ? <PreventiveCatalog token={session.token} load={loadPreventiveCatalog} /> : null}
        activeModule={adminModule}
        loggingOut={loggingOut}
        theme={theme}
        onModuleChange={setAdminModule}
        onSessionExpired={expireSession}
        onLogout={() => void handleLogout()}
      />
    )
  }

  if (isTechnician) {
    if (!isTecnicoRoute(window.location.pathname)) {
      const url = new URL(window.location.href)
      url.pathname = '/tecnico'
      window.history.replaceState({}, '', `${url.pathname}${url.search}${url.hash}`)
    }
    return <Suspense fallback={<div className="workspace-loading" role="status">Carregando área do Técnico…</div>}><TecnicoAppV18 onSessionExpired={expireSession} /></Suspense>
  }

  return (
    <div className="manager-app-stage">
      <div data-technician-workspace={isTechnician || undefined} data-pcm-workspace={isPcmWorkspace || undefined} data-pcm-theme={isPcmWorkspace ? pcmTheme : undefined} className={`app-shell app-shell--manager profile-shell--${normalizedProfile.toLowerCase() || 'default'}`}>
        <header className="topbar">
        <div className="topbar__identity topbar__identity--manager">
          <div>
            {isPcmWorkspace ? <button className="pcm-logo-menu" type="button" aria-label="Abrir menu do ambiente" aria-expanded={moduleMenuOpen} disabled={!additionalModules.length} title={additionalModules.length ? 'Módulos adicionais habilitados pelo TI' : 'Nenhum módulo adicional habilitado'} onClick={() => { if (additionalModules.length) { setModuleMenuOpen(true); acknowledgeModules(additionalModules.map(item => item.id)) } }}><img className="vorqix-logo vorqix-logo--compact" src="/vorqix-logo-transparent.svg" alt="VORQIX — Unidade Industrial" /></button> : <img className="vorqix-logo vorqix-logo--compact" src="/vorqix-logo-transparent.svg" alt="VORQIX — Unidade Industrial" />}
            <span>
              {isPcmWorkspace ? null : isTechnician ? 'Técnico' : technicalContext?.pode_validar
                ? `Validação técnica · ${technicalContext.identidade.area_nome || 'Qualidade e segurança'}`
                : (() => {
                    const role = technicalContext?.identidade.cargo_nome || 'Acompanhamento técnico'
                    const area = technicalContext?.identidade.area_nome || 'Área técnica'
                    return role.toLocaleLowerCase('pt-BR').includes(area.toLocaleLowerCase('pt-BR'))
                      ? role
                      : `${role} · ${area}`
                  })()}
            </span>
          </div>
        </div>

        <div className={`topbar__actions${isTechnician ? ' topbar__actions--technician' : ''}`}>
          {canReadPreventives && !isPcmWorkspace && <PreventiveCatalog token={session.token} load={loadPreventiveCatalog} />}
          <span className="connection-chip" data-online={networkOnline} role="status" aria-label={networkOnline ? 'Rede conectada' : 'Sem conexão de rede'} title={networkOnline ? 'Rede conectada' : 'Sem conexão de rede'}>
            <i aria-hidden="true" />
            {networkOnline ? 'Conectado' : 'Sem conexão'}
          </span>

          <div className="user-badge" hidden={isPcmWorkspace}>
            <strong>{session.user.nome}</strong>
            {!['PCM', 'GESTOR'].includes(normalizedProfile) ? <span>{profileTabTitle(session.user.perfil)}</span> : null}
          </div>


          {(canReadNotices || (isPcmWorkspace && moduleUpdates.length > 0)) ? <button
            className="manager-notification-trigger"
            type="button"
            onClick={() => setNotificationOpen(true)}
            aria-label={
              (notificationCount + moduleUpdates.length)
                ? `Abrir ${notificationCount + moduleUpdates.length} notificações não lidas`
                : 'Abrir notificações'
            }
          >
            <BellIcon />
            {notificationCount + moduleUpdates.length > 0 ? (
              <span>{notificationCount + moduleUpdates.length > 99 ? '99+' : notificationCount + moduleUpdates.length}</span>
            ) : null}
          </button> : null}
          {isPcmWorkspace && <details className="pcm-profile-menu" onClick={event => { if ((event.target as HTMLElement).closest('button')) event.currentTarget.open = false }}>
            <summary aria-label="Abrir opções do perfil" title="Opções do perfil"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true"><circle cx="12" cy="8" r="3.5"/><path d="M4 21v-2a8 8 0 0 1 16 0v2"/></svg></summary>
            <div><strong>{session.user.nome}</strong><button type="button" onClick={() => { setAccountView('account'); handleNavigate('more') }}>Minha conta</button><button type="button" onClick={() => { setSettingsFocus('appearance'); setAccountView('settings'); handleNavigate('more') }}>Configurações</button><button type="button" disabled={loggingOut} onClick={() => void handleLogout()}>{loggingOut ? 'Saindo…' : 'Sair'}</button></div>
          </details>}
          <button hidden={isPcmWorkspace}
            className="logout-button"
            type="button"
            disabled={loggingOut}
            onClick={() => void handleLogout()}
          >
            {loggingOut ? 'Saindo…' : 'Sair'}
          </button>
        </div>
        {isPcmWorkspace && moduleMenuOpen && additionalModules.length > 0 && <PcmModuleDrawer onClose={() => setModuleMenuOpen(false)} entries={additionalModules.map(item => ({ ...item, onSelect: () => openPcmModule(item.id) }))} />}
        {isPcmWorkspace ? <>
          <nav className="pcm-header-navigation" aria-label="Áreas do PCM"><button hidden={!canReadAnalytics} type="button" aria-current={section === 'validations' && !detailedAnalytics ? 'page' : undefined} onClick={() => { setDetailedAnalytics(false); handleNavigate('validations') }}>Início</button>{canManageMaintenance ? <button type="button" aria-current={section === 'maintenance' && maintenanceModule !== 'costs' ? 'page' : undefined} onClick={() => handleNavigate('maintenance')}>Manutenção</button> : null}{canTracking ? <button type="button" aria-current={section === 'tracking' ? 'page' : undefined} onClick={() => { setTrackingTab(canReadWork ? 'orders' : canReadOccurrences ? 'occurrences' : 'requests'); setTrackingChecklistId(''); handleNavigate('tracking') }}>Acompanhamento</button> : null}{canManageMaintenance && canReadAnalytics ? <button type="button" title="Custos, metas, orçamento e custo-hora" aria-current={section === 'maintenance' && maintenanceModule === 'costs' ? 'page' : undefined} onClick={() => { handleNavigate('maintenance'); setMaintenanceModule('costs') }}>Gestão</button> : null}</nav>
          <div id="pcm-toolbar-slot" className="pcm-header-toolbar-slot" />
        </> : null}
        </header>

        {isQualitySafetyProfile ? <QualitySafetySidebar
          area={normalizedProfile as 'QUALIDADE' | 'SEGURANCA'}
          active={isQualitySafetyProfile && section === 'shared' && trackingTab === 'orders' ? 'tracking' : section}
          canRequest={canReadRequests && canCreateSharedRequest}
          canTrack={canTracking}
          canScan={canScan}
          canValidate={technicalContext?.pode_validar ?? false}
          canReadAnalytics={canReadAnalytics}
          onNavigate={nextSection => {
            if (nextSection === 'shared' && normalizedProfile === 'QUALIDADE' && canCreateSharedRequest) {
              setQualityRequestFormIntent(true)
              setTrackingTab('requests')
              setSharedStatus('ALL')
            }
            handleNavigate(nextSection)
          }}
          onTrack={openQualitySafetyOrders}
          onOpenValidations={openQualitySafetyValidations}
        /> : null}
        {isProductionProfile ? <ProductionSidebar
          active={section}
          canRequest={session.user.capacidades?.includes('maintenance.shared.request') ?? false}
          canScan={canScan}
          onNavigate={handleNavigate}
        /> : null}

        <div className="app-content" ref={contentRef}>
          {section === 'home' && !isPcmWorkspace && !isTechnician && profileExperience && !['QUALIDADE', 'SEGURANCA'].includes(normalizedProfile) ? (
            <section className="profile-experience-hero" aria-label={`Resumo de ${profileTabTitle(normalizedProfile)}`}>
              <div>
                <span>{profileExperience.eyebrow}</span>
                <h1>{profileExperience.title}</h1>
                <p>{profileExperience.description}</p>
              </div>
              <div className="profile-experience-hero__actions">
                <button
                  className="primary-button"
                  type="button"
                  onClick={() => {
                    const workspace = document.querySelector('.manager-decision-workspace')
                    if (workspace) {
                      workspace.scrollIntoView({ behavior: 'smooth', block: 'start' })
                      return
                    }
                    handleNavigate(canReadAnalytics ? 'validations' : 'home')
                  }}
                >
                  {profileExperience.primary}
                </button>
                {isPcmWorkspace ? (
                  <button className="secondary-button" type="button" onClick={() => handleNavigate('validations')}>
                    Ver indicadores
                  </button>
                ) : null}
                {canScan ? (
                  <button className="profile-experience-hero__scan" type="button" onClick={() => handleNavigate('scan')}>
                    Ler QR
                  </button>
                ) : null}
              </div>
            </section>
          ) : null}
          {section === 'home' && isQualitySafetyProfile && canReadSharedOrders ? <SharedWorkPanel apiUrl={getApiUrl()} token={session.token} capabilities={session.user.capacidades} profile={normalizedProfile} onOpenQr={canScan ? () => handleNavigate('scan') : undefined} onOpenValidations={canReadRequests ? openQualitySafetyValidations : undefined} onOpenSignatures={canReadSharedOrders ? openQualitySafetySignatures : undefined} /> : null}
          {section === 'home' && isQualitySafetyProfile && !canReadSharedOrders && (technicalContext?.pode_validar === false || (!technicalContext && !canAccessDecisionWorkspace)) ? (
            <section className="quality-safety-home" aria-labelledby="quality-safety-home-title">
              <header>
                <span className="quality-safety-home__eyebrow">ACOMPANHAMENTO TÉCNICO</span>
                <h1 id="quality-safety-home-title">{normalizedProfile === 'QUALIDADE' ? 'Qualidade em campo' : 'Segurança em campo'}</h1>
                <p>Consulte ativos, indicadores, paradas e ocorrências dentro das permissões do seu perfil.</p>
              </header>
              <div className="quality-safety-home__actions">
                {canReadAnalytics ? <button className="primary-button" type="button" onClick={() => handleNavigate('validations')}>Abrir acompanhamento</button> : null}
                {canTracking ? <button className="secondary-button" type="button" onClick={openQualitySafetyOrders}>Ordens e ocorrências</button> : null}
                {canReadRequests && canCreateSharedRequest ? <button className="secondary-button" type="button" onClick={() => handleNavigate('shared')}>Solicitar OS</button> : null}
                {canScan ? <button className="secondary-button" type="button" onClick={() => handleNavigate('scan')}>Ler QR Code</button> : null}
              </div>
            </section>
          ) : null}
          {section === 'home' && !isQualitySafetyProfile && (canUseSharedHome || (canReportOccurrence && !canReadWork)) && (canReadSharedOrders ? <SharedWorkPanel apiUrl={getApiUrl()} token={session.token} capabilities={session.user.capacidades} profile={normalizedProfile} onOpenQr={canScan ? () => handleNavigate('scan') : undefined} onOpenValidations={canAccessDecisionWorkspace ? () => handleNavigate('validations') : undefined} /> : <OccurrenceWizard apiUrl={getApiUrl()} token={session.token} />)}
          {section === 'home' && !isPcmWorkspace && canAccessDecisionWorkspace && !isTechnician && technicalContext?.pode_validar !== false && (!canUseSharedHome || isQualitySafetyProfile) ? (
            <GestorDecisionWorkspace
              capabilities={session.user.capacidades}
              initialView={decisionView}
              focus={decisionFocus}
              onQueueCountChange={setValidationCount}
              onOpenAnalytics={(assetId) => handleOpenAnalytics(assetId)}
              onSessionExpired={expireSession}
            />
          ) : null}
          {section === 'validations' && canReadAnalytics ? (
            <>
            {usesNodeApi() && isPcmWorkspace && detailedAnalytics ? <nav className="pcm-view-switch pcm-view-switch--return" aria-label="Área do PCM">
              <button type="button" aria-pressed="false" onClick={() => setDetailedAnalytics(false)}>Voltar ao painel do PCM</button>
            </nav> : null}
            {usesNodeApi() && !detailedAnalytics && isPcmWorkspace ? <PcmDashboard canReadNotifications={canReadNotices} onOpenPlanning={canManageMaintenance ? () => handleNavigate('maintenance') : undefined} onOpenStock={canManageMaintenance && permitsAction(session.user.capacidades, 'GET', '/v1/cmms/materials', 'cmms.materials.read') ? () => { handleNavigate('maintenance'); setMaintenanceModule('materials') } : undefined} onOpenRequest={canReadRequests ? requestId => { setTrackingRequestFocus(previous => ({ id: requestId, revision: (previous?.revision ?? 0) + 1 })); setTrackingTab('requests'); setTrackingChecklistId(''); setSection('tracking'); window.scrollTo({ top: 0, behavior: 'auto' }) } : undefined} onOpenRequests={canReadRequests ? () => { setTrackingRequestFocus(null); setTrackingTab('requests'); setTrackingChecklistId(''); setSection('tracking'); window.scrollTo({ top: 0, behavior: 'auto' }) } : undefined} onSessionExpired={expireSession} partShortageFocusId={partShortageFocusId} onOpenHistory={() => setDetailedAnalytics(true)} /> :
            <GestorAnalyticsWorkspace
              focusAssetId={analyticsFocusAsset}
              focusOccurrenceId={analyticsFocusOccurrence}
              onClearFocusOccurrence={() => setAnalyticsFocusOccurrence('')}
              technicalContext={technicalContext}
              onOpenNotifications={() => setNotificationOpen(true)}
              onOpenDecision={(kind, id) => {
                if (kind === 'occurrence') {
                  handleOpenAnalytics('', id)
                  return
                }
                const view: GestorWorkView =
                  kind === 'action'
                    ? 'actions'
                    : kind === 'model'
                      ? 'models'
                      : 'demands'
                handleOpenDecision(view, { kind, id })
              }}
              onSessionExpired={expireSession}
            />
            }
            </>
          ) : null}
          {section === 'shared' && (canReadRequests || canReadSharedOrders) ? <SharedWorkPanel key={trackingRequestFocus ? `shared-request-${trackingRequestFocus.id}-${trackingRequestFocus.revision}` : 'shared-requests'} apiUrl={getApiUrl()} token={session.token} capabilities={session.user.capacidades} profile={normalizedProfile} showProfileOverview={false} openRequestOnMount={qualityRequestFormIntent} onRequestOpened={() => setQualityRequestFormIntent(false)} fixedTab={trackingRequestFocus ? 'requests' : undefined} initialTab={trackingRequestFocus || trackingTab === 'requests' ? 'requests' : 'orders'} initialStatus={trackingRequestFocus ? 'OPEN' : trackingTab === 'requests' ? 'OPEN' : sharedStatus} initialValidationQueueOnly={validationQueueFocus} focusedRequestId={trackingRequestFocus?.id} onOpenQr={canScan ? () => handleNavigate('scan') : undefined} onOpenValidations={canAccessDecisionWorkspace ? (isQualitySafetyProfile ? openQualitySafetyValidations : () => handleNavigate('validations')) : undefined} onOpenSignatures={canReadSharedOrders ? openQualitySafetySignatures : undefined} onRequestCancel={normalizedProfile === 'QUALIDADE' ? () => handleNavigate('home') : undefined} /> : null}
          {section === 'tracking' && canTracking ? <PcmTrackingWorkspace requestsContent={canReadRequests ? <SharedWorkPanel apiUrl={getApiUrl()} token={session.token} capabilities={session.user.capacidades} fixedTab="requests" focusedRequestId={trackingRequestFocus?.id} embedded /> : undefined} canRequestShared={canCreateSharedRequest} canReadOrders={canReadTrackingOrders} canReadOccurrences={canReadOccurrences} initialOrderId={trackingOrderId} key={trackingOrderId || ((technicianHistoryView ? 'tech-history-' : '') + trackingTab + (trackingRequestFocus ? `request-${trackingRequestFocus.id}-${trackingRequestFocus.revision}` : trackingChecklistId || 'tracking'))} initialView={trackingRequestFocus ? 'requests' : trackingTab} initialFilter={normalizedProfile === 'TECNICO' && technicianHistoryView ? 'completed' : 'all'} initialChecklistId={trackingChecklistId} canManage={Boolean(session.user.capacidades?.includes('maintenance.work-orders.manage'))} onSessionExpired={expireSession} /> : null}
          {section === 'maintenance' && canManageMaintenance ? (
            <PcmMaintenanceWorkspace managementContent={isPcmWorkspace && pcmModules.some(item => item.id === 'indicators') ? <nav className="pcm-context-modules" aria-label="Funções da gestão"><button type="button" onClick={() => openPcmModule('indicators')}>Análises técnicas</button></nav> : undefined} onOpenSettings={isPcmWorkspace ? () => { setSettingsFocus('maintenance'); setAccountView('settings'); handleNavigate('more') } : undefined} key={maintenanceModule ?? 'maintenance'} onOpenOrder={id => { setTrackingChecklistId(''); handleNavigate('tracking'); setTrackingOrderId(id) }} initialModule={maintenanceModule} onSessionExpired={expireSession} onCreateOrder={id => { setTrackingChecklistId(id); handleNavigate('tracking') }} />
          ) : null}
          {section === 'scan' && canScan ? (
            <GestorQrWorkspace
              onOpenAsset={(assetId) => handleOpenAnalytics(assetId)}
              onSessionExpired={expireSession}
            />
          ) : null}
          {section === 'tools' && canTools ? <PermissionTools key={toolsMode} initialMode={toolsMode} apiUrl={getApiUrl()} token={session.token} capabilities={session.user.capacidades ?? []} onSessionExpired={expireSession} /> : null}
          {section === 'more' || (section === 'home' && !isTechnician && !canUseSharedHome && !canAccessDecisionWorkspace && !canReportOccurrence) || (section === 'validations' && !canReadAnalytics) ? (
            <MorePage key={`${accountView}-${settingsFocus}`} initialSettingsTab={settingsFocus} parameterSettings={isPcmWorkspace && pcmModules.some(item => item.id === 'parameter') ? <PermissionTools key="parameter-settings" initialMode="parameter" apiUrl={getApiUrl()} token={session.token} capabilities={session.user.capacidades ?? []} onSessionExpired={expireSession} /> : undefined} session={session} view={isPcmWorkspace ? accountView : 'account'} maintenanceSettings={isPcmWorkspace && canMaintenanceSettings ? <PcmFinancialWorkspace mode="settings" onSessionExpired={expireSession} onOpenOrder={id => { setTrackingChecklistId(''); handleNavigate('tracking'); setTrackingOrderId(id) }} /> : undefined} />
          ) : null}
        </div>

        {!isPcmWorkspace ? <AppNavigation
          active={section}
          validationCount={validationCount}
          showAdmin={false}
          canValidate={technicalContext?.pode_validar ?? false}
          canShared={canReadRequests && canCreateSharedRequest}
          canTracking={canTracking}
          canReportOccurrence={canReportOccurrence}
          isTechnician={isTechnician}
          isProduction={isProductionProfile}
          canReadAnalytics={canReadAnalytics}
          canScan={canScan}
          canTools={canTools}
          canManageMaintenance={canManageMaintenance}
          compactDevice={compactDevice}
          onNavigate={nextSection => nextSection === 'tracking' ? openTrackingWorkspace() : handleNavigate(nextSection)}
        /> : null}

        <NotificationCenter
          onOpenModule={isPcmWorkspace ? id => { const module = pcmModules.find(item => item.id === id); if (module) { setNotificationOpen(false); openPcmModule(module.id) } } : undefined}
          pcmWorkspace={isPcmWorkspace}
          moduleUpdates={isPcmWorkspace ? moduleUpdates : undefined}
          onOpenModules={() => { setNotificationOpen(false); if (additionalModules.length) setModuleMenuOpen(true); acknowledgeModules(additionalModules.map(item => item.id)) }}
          canRead={canReadNotices}
          open={notificationOpen}
          audience="manager"
          profile={session.user.perfil}
          onClose={() => setNotificationOpen(false)}
          onOpenNotification={handleOpenNotification}
          onUnreadChange={setNotificationCount}
          onSessionExpired={expireSession}
        />
      </div>
    </div>
  )
}

export function App() {
  const isPlatformRoute = window.location.pathname === '/plataforma'
    || window.location.pathname.startsWith('/plataforma/')
  return <WorkspaceLoadBoundary><Suspense fallback={<main role="status" aria-live="polite" className="content workspace-loading"><h1>Carregando área de trabalho…</h1><p>Aguarde enquanto os recursos desta área são preparados.</p></main>}>{isPlatformRoute ? <PlatformConsole /> : <TenantApp />}</Suspense></WorkspaceLoadBoundary>
}
