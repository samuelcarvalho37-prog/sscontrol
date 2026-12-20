import { platformCustomerTenants } from "../services/platformTenantVisibility";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { FormEvent } from "react";
import {
  Activity, Bell, Building2, CreditCard,
  FileText, LifeBuoy, Megaphone, Search, Settings, ShieldCheck, Users,
  Wallet, Blocks, Rocket, ScrollText, LayoutDashboard, Inbox, X,
  Copy, Download, ChevronRight, Menu,
} from "lucide-react";
import { platformV7 } from "./platformConsoleStyles";
import { SupportAttachments } from "./SupportAttachments";
import "../styles/platform-console.css";
import {
  getPlatformSession,
  changePlatformPassword,
  createPlatformTenant,
  createPlatformSalesOpportunity,
  listPlatformSupportRequests,
  listPlatformTenants,
  listPlatformSalesOpportunities,
  listPlatformOperators,
  listPlatformPlans,
  listPlatformFeatures,
  listPlatformAuditEvents,
  savePlatformPlan,
  getPlatformPermissionCatalog,
  getPlatformPlanPermissions,
  type PlatformPermissionDefinition,
  updatePlatformTenantSubscription,
  updatePlatformTenantStatus,
  loginPlatform,
  logoutPlatform,
  readPlatformTelemetry,
  updatePlatformSupportRequest,
  updatePlatformSalesOpportunityStage,
  type PlatformModuleMetric,
  type PlatformSession,
  type PlatformSupportRequest,
  type PlatformTenantSummary,
  type PlatformPlan,
  type PlatformFeature,
  type PlatformAuditEvent,
  type PlatformSalesOpportunity,
  type PlatformSalesStage,
  type PlatformOperatorSummary,
} from "../services/api/platform";
import {
  PLATFORM_DEMO_REQUESTS,
  PLATFORM_DEMO_TELEMETRY,
  PLATFORM_DEMO_TENANTS,
} from "./platformDemoData";

type PlanPreset = "BASIC" | "INITIAL" | "BUSINESS" | "COMPLETE" | "CUSTOM";
const PLAN_PRESET_LABELS: Record<PlanPreset, string> = { BASIC: "Básico", INITIAL: "Inicial", BUSINESS: "Empresarial", COMPLETE: "Completo", CUSTOM: "Personalizado" };
const MODULE_HEALTH_LABELS: Record<string, string> = {
  INTEGRIDADE: "Integridade",
  GOVERNANCA: "Governança",
  BACKUPS: "Cópias de segurança",
  NOTIFICACOES: "Notificações",
  CONFIGURACAO: "Configuração",
  DOCUMENTOS: "Documentos",
  IMPORTACOES: "Importações",
  IDENTIDADES: "Identidades e acesso",
  EQUIPES_TECNICAS: "Equipes técnicas",
  ESTRUTURA: "Estrutura",
  ATIVOS: "Ativos e componentes",
  MATERIAIS: "Materiais e estoque",
  CHECKLISTS: "Checklists",
  PLANOS: "Planos de manutenção",
  ORDENS_E_EXECUCOES: "Ordens e execuções",
  OCORRENCIAS_E_ALERTAS: "Ocorrências e alertas",
  INDICADORES: "Indicadores",
};

const SESSION_KEY = "vorqix.platform.session.v1";

const PLATFORM_NAV_GROUPS = [
  { label: "VENDA E EMPRESAS", items: [
    { key: "overview", label: "Visão geral", icon: LayoutDashboard },
    { key: "requests", label: "Solicitações", icon: Inbox },
    { key: "marketing", label: "Marketing", icon: Megaphone },
    { key: "companies", label: "Empresas", icon: Building2 },
  ] },
  { label: "EQUIPE E SUPORTE", items: [
    { key: "team", label: "Equipe", icon: Users },
    { key: "support", label: "Chamados", icon: LifeBuoy },
    { key: "notifications", label: "Notificações", icon: Bell },
  ] },
  { label: "CATÁLOGO E DINHEIRO", items: [
    { key: "finance", label: "Financeiro", icon: Wallet },
    { key: "plans", label: "Planos", icon: CreditCard },
    { key: "modules", label: "Módulos e integrações", icon: Blocks },
    { key: "permissions", label: "Permissões", icon: ShieldCheck },
  ] },
  { label: "SISTEMA", items: [
    { key: "updates", label: "Atualizações", icon: Rocket },
    { key: "audit", label: "Auditoria", icon: ScrollText },
    { key: "settings", label: "Configurações", icon: Settings },
  ] },
] as const;

type PlatformPage = typeof PLATFORM_NAV_GROUPS[number]["items"][number]["key"];
const PLATFORM_PAGE_TITLES: Record<PlatformPage, string> = {
  overview: "Visão geral",
  requests: "Solicitações — novos clientes",
  marketing: "Marketing e remarketing",
  companies: "Empresas",
  team: "Equipe da Plataforma",
  support: "Chamados",
  notifications: "Centro de notificações",
  finance: "Financeiro",
  plans: "Planos",
  modules: "Módulos e integrações",
  permissions: "Permissões",
  updates: "Atualizações",
  audit: "Auditoria",
  settings: "Configurações",
};

interface StoredSession {
  token: string;
  expires_at: string;
  operator: PlatformSession["operator"];
  development?: boolean;
  password_change_required?: boolean;
}

const DEVELOPMENT_DEMO_SESSION_MINUTES = 30;

function readStoredSession(): StoredSession | null {
  try {
    const parsed = JSON.parse(
      window.sessionStorage.getItem(SESSION_KEY) ?? "null",
    ) as StoredSession | null;
    if (
      !parsed?.token ||
      !parsed.expires_at ||
      new Date(parsed.expires_at).getTime() <= Date.now()
    )
      return null;
    return parsed;
  } catch {
    return null;
  }
}

function formatDate(value: string | null | undefined): string {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "—"
    : new Intl.DateTimeFormat("pt-BR", {
        dateStyle: "short",
        timeStyle: "short",
      }).format(date);
}

function formatBytes(value: string | number): string {
  let bytes = Math.max(0, Number(value) || 0);
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let unitIndex = 0;
  while (bytes >= 1024 && unitIndex < units.length - 1) {
    bytes /= 1024;
    unitIndex += 1;
  }
  return `${bytes.toLocaleString('pt-BR', { maximumFractionDigits: unitIndex ? 2 : 0 })} ${units[unitIndex]}`;
}

function companyState(modules: PlatformModuleMetric[]): {
  label: string;
  tone: string;
} {
  if (modules.some((module) => module.state === "CRITICAL"))
    return { label: "Instabilidade", tone: "critical" };
  if (modules.some((module) => module.state === "WARNING"))
    return { label: "Atenção", tone: "warning" };
  if (modules.some((module) => module.state === "HEALTHY"))
    return { label: "Operando", tone: "healthy" };
  return { label: "Sem amostras", tone: "neutral" };
}

function moduleHealthLabel(module: string): string {
  if (module.startsWith("CAPACIDADE_NAO_MAPEADA:")) {
    return `Capacidade sem módulo mapeado · ${module.slice("CAPACIDADE_NAO_MAPEADA:".length)}`;
  }
  return MODULE_HEALTH_LABELS[module] ?? module.replaceAll("_", " ");
}

function auditActionLabel(action: string): string {
  const labels: Record<string, string> = {
    PLATFORM_LOGIN_SUCCEEDED: "Acesso à Plataforma realizado",
    PLATFORM_LOGIN_FAILED: "Tentativa de acesso recusada",
    PLATFORM_TENANT_CREATED: "Empresa cadastrada",
    PLATFORM_TENANT_STATUS_CHANGED: "Situação da empresa alterada",
    PLATFORM_TENANT_SUBSCRIPTION_UPDATED: "Contrato da empresa atualizado",
    PLATFORM_PLAN_CREATED: "Plano criado",
    PLATFORM_PLAN_UPDATED: "Plano atualizado",
    PLATFORM_TENANT_INITIAL_ADMIN_CREATED: "Acesso inicial do TI criado",
    PLATFORM_TENANT_INITIAL_ADMIN_PASSWORD_RESET: "Redefinição de acesso TI solicitada",
  };
  return labels[action] ?? action.toLocaleLowerCase("pt-BR").replaceAll("_", " ");
}

function tenantEnvironmentLabel(environment: string): string {
  return environment === "DEVELOPMENT" ? "Desenvolvimento" : environment === "HOMOLOGATION" ? "Homologação" : environment === "PRODUCTION" ? "Produção" : "Ambiente não identificado";
}

function tenantStatusLabel(status: string): string {
  return status === "ACTIVE" ? "Ativa" : status === "SUSPENDED" ? "Suspensa" : status === "ARCHIVED" ? "Arquivada" : "Situação não identificada";
}

function subscriptionStatusLabel(status: string | null): string {
  if (status === "ACTIVE") return "Ativa";
  if (status === "TRIAL") return "Em avaliação";
  if (status === "PAST_DUE") return "Pagamento pendente";
  if (status === "SUSPENDED") return "Suspensa";
  if (status === "CANCELLED") return "Cancelada";
  if (status === "EXPIRED") return "Encerrada";
  return "Sem assinatura";
}

function planStatusLabel(status: PlatformPlan["status"]): string {
  return status === "ACTIVE" ? "Ativo" : status === "DRAFT" ? "Rascunho" : "Retirado";
}

function salesStageLabel(stage: PlatformSalesStage): string {
  return stage === "NEW" ? "Nova solicitação" : stage === "ANALYSIS" ? "Em análise" : stage === "PROPOSAL" ? "Proposta enviada" : stage === "CLOSED_TO_ACTIVATE" ? "Fechou — ativar" : stage === "ACTIVATED" ? "Empresa ativada" : "Perdida";
}


export function PlatformConsole() {
  const [viewportWidth, setViewportWidth] = useState(1280);
  const [session, setSession] = useState<StoredSession | null>(
    readStoredSession,
  );
  const [sessionChecked, setSessionChecked] = useState(false);
  const [specificationOpen, setSpecificationOpen] = useState(false);
  const [globalSearch, setGlobalSearch] = useState("");
  const [mobileNavigationOpen, setMobileNavigationOpen] = useState(false);
  const [login, setLogin] = useState("");
  const [password, setPassword] = useState("");
  const [currentPasswordForChange, setCurrentPasswordForChange] = useState("");
  const [newPlatformPassword, setNewPlatformPassword] = useState("");
  const [confirmPlatformPassword, setConfirmPlatformPassword] = useState("");
  const [code, setCode] = useState("");
  const [tenants, setTenants] = useState<PlatformTenantSummary[]>([]);
  const [statusTenant, setStatusTenant] = useState<PlatformTenantSummary | null>(null);
  const [telemetry, setTelemetry] = useState<
    Array<{ tenant_id: string; modules: PlatformModuleMetric[] }>
  >([]);
  const [backupStorage, setBackupStorage] = useState<Array<{ tenant_id: string; backups_count: number; bytes_total: string; latest_backup_at: string | null }>>([]);
  const [requests, setRequests] = useState<PlatformSupportRequest[]>([]);
  const [salesOpportunities, setSalesOpportunities] = useState<PlatformSalesOpportunity[]>([]);
  const [platformOperators, setPlatformOperators] = useState<PlatformOperatorSummary[]>([]);
  const [auditEvents, setAuditEvents] = useState<PlatformAuditEvent[]>([]);
  const [auditLoading, setAuditLoading] = useState(false);
  const [auditError, setAuditError] = useState("");
  const [permissionViewCatalog, setPermissionViewCatalog] = useState<PlatformPermissionDefinition[]>([]);
  const [permissionViewPolicies, setPermissionViewPolicies] = useState<Record<string, { personalizavel: boolean; permissoes: string[] | null }>>({});
  const [permissionViewLoading, setPermissionViewLoading] = useState(false);
  const [permissionViewError, setPermissionViewError] = useState("");
  const supportRequestIdsRef = useRef<Set<string> | null>(null);
  const [respondingRequestId, setRespondingRequestId] = useState<string | null>(null);
  const [plans, setPlans] = useState<PlatformPlan[]>([]);
  const [features, setFeatures] = useState<PlatformFeature[]>([]);
  const [section, setSection] = useState<PlatformPage>("overview");
  const [selectedPlanTenantId, setSelectedPlanTenantId] = useState("");
  const [editingTenant, setEditingTenant] = useState<PlatformTenantSummary | null>(null);
  const [contractFeatureCodes, setContractFeatureCodes] = useState<string[]>([]);
  const [companyEditorOpen, setCompanyEditorOpen] = useState(false);
  const [salesOpportunityEditorOpen, setSalesOpportunityEditorOpen] = useState(false);
  const [companyName, setCompanyName] = useState("");
  const [companySlug, setCompanySlug] = useState("");
  const [editingPlan, setEditingPlan] = useState<PlatformPlan | null>(null);
  const [planEditorOpen, setPlanEditorOpen] = useState(false);
  const [planPreset, setPlanPreset] = useState<PlanPreset>("CUSTOM");
  const [planName, setPlanName] = useState("");
  const [planCode, setPlanCode] = useState("");
  const [planCodeTouched, setPlanCodeTouched] = useState(false);
  const [planDescription, setPlanDescription] = useState("");
  const [planStatus, setPlanStatus] = useState<PlatformPlan["status"]>("DRAFT");
  const [planPrice, setPlanPrice] = useState("0");
  const [planFeatureCodes, setPlanFeatureCodes] = useState<string[]>([]);
  const [permissionCatalog, setPermissionCatalog] = useState<PlatformPermissionDefinition[]>([]);
  const [planPermissionCodes, setPlanPermissionCodes] = useState<string[] | null>([]);
  const [planPersonalizable, setPlanPersonalizable] = useState(false);
  const [planPolicyLoading, setPlanPolicyLoading] = useState(false);
  const [planPolicyError, setPlanPolicyError] = useState("");
  const [planPermissionSearch, setPlanPermissionSearch] = useState("");
  const [changedPlanPermissions, setChangedPlanPermissions] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    const updateViewport = () => setViewportWidth(window.innerWidth);
    updateViewport();
    window.addEventListener("resize", updateViewport, { passive: true });
    return () => window.removeEventListener("resize", updateViewport);
  }, []);

  useEffect(() => {
    setError('');
    setNotice('');
  }, [section]);

  useEffect(() => {
    if (!companyEditorOpen) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || saving) return;
      setCompanyEditorOpen(false);
      setError('');
      setNotice('');
    };
    document.addEventListener('keydown', closeOnEscape);
    return () => document.removeEventListener('keydown', closeOnEscape);
  }, [companyEditorOpen, saving]);

  function generatedPlanCode(value: string): string {
    return value.trim().replace(/^plano\s+/iu, "").normalize("NFD")
      .replace(/[\u0300-\u036f]/gu, "").toUpperCase()
      .replace(/[^A-Z0-9]+/gu, "-").replace(/^-|-$/gu, "").slice(0, 40);
  }

  function generatedTenantSlug(value: string): string {
    return value.trim().normalize("NFD").replace(/[\u0300-\u036f]/gu, "")
      .toLowerCase().replace(/[^a-z0-9]+/gu, "-").replace(/^-|-$/gu, "").slice(0, 80);
  }

  function applyPlanPreset(preset: PlanPreset) {
    setPlanPreset(preset);
    setChangedPlanPermissions([]);
    setPlanName(preset === "CUSTOM" ? "" : `Plano ${PLAN_PRESET_LABELS[preset]}`);
    setPlanCode(preset === "BASIC" ? "BASICO" : preset === "INITIAL" ? "INICIAL" : preset === "BUSINESS" ? "EMPRESARIAL" : preset === "COMPLETE" ? "COMPLETO" : "");
    setPlanCodeTouched(false);
    setPlanDescription("");
    setPlanStatus("DRAFT");
    setPlanPrice("0");
    setPlanFeatureCodes(preset === "CUSTOM" ? [] : features.map((feature) => feature.code));
    setPlanPersonalizable(preset === "BUSINESS" || preset === "COMPLETE");
    setPlanPermissionCodes(preset === "CUSTOM" ? [] : preset === "BASIC" ? permissionCatalog.filter((item) => item.id !== "workspace.tracking.open").map((item) => item.id) : null);
  }

  function openPlanEditor(plan: PlatformPlan | null, preset: PlanPreset = "CUSTOM") {
    setError("");
    setNotice("");
    setChangedPlanPermissions([]);
    setPlanPolicyError("");
    setPlanPermissionSearch("");
    setEditingPlan(plan);
    if (plan) {
      setPlanPreset("CUSTOM");
      setPlanName(plan.name);
      setPlanCode(plan.code);
      setPlanCodeTouched(true);
      setPlanDescription(plan.description);
      setPlanStatus(plan.status);
      setPlanPrice(String(plan.monthly_price));
      setPlanFeatureCodes(plan.features.map((feature) => feature.code));
      setPlanPermissionCodes([]);
      setPlanPersonalizable(false);
    } else applyPlanPreset(preset);
    setPlanPolicyLoading(true);
    setPlanEditorOpen(true);
  }

  useEffect(() => {
    if (!planEditorOpen || !session || session.development) return;
    const controller = new AbortController();
    setPlanPolicyLoading(true);
    setPlanPolicyError("");
    void Promise.all([
      getPlatformPermissionCatalog(session.token, controller.signal),
      editingPlan ? getPlatformPlanPermissions(session.token, editingPlan.plan_id, controller.signal) : Promise.resolve(null),
    ]).then(([catalog, policy]) => {
      if (controller.signal.aborted) return;
      setPermissionCatalog(catalog.items);
      if (policy) {
        setPlanPersonalizable(policy.personalizavel);
        setPlanPermissionCodes(policy.permissoes);
      } else {
        setPlanPermissionCodes(planPreset === "CUSTOM" ? [] : planPreset === "BASIC" ? catalog.items.filter((item) => item.id !== "workspace.tracking.open").map((item) => item.id) : null);
      }
    }).catch((cause) => {
      if (!controller.signal.aborted) setPlanPolicyError(cause instanceof Error ? cause.message : "Não foi possível carregar as permissões do plano.");
    }).finally(() => { if (!controller.signal.aborted) setPlanPolicyLoading(false); });
    return () => controller.abort();
  }, [planEditorOpen, editingPlan?.plan_id, session?.token, session?.development, planPreset]);

  function togglePlanPermission(id: string, allowed: boolean) {
    setChangedPlanPermissions((current) => [...new Set([...current, id])]);
    const selected = planPermissionCodes ?? permissionCatalog.map((item) => item.id);
    setPlanPermissionCodes(allowed ? [...new Set([...selected, id])] : selected.filter((code) => code !== id));
  }

  const planPermissionGroups = [...new Set(permissionCatalog.map((item) => item.grupo))].map((group) => ({
    group,
    items: permissionCatalog.filter((item) => item.grupo === group && `${item.nome} ${item.acao} ${item.impacto}`.normalize("NFD").replace(/[\u0300-\u036f]/gu, "").toLocaleLowerCase("pt-BR").includes(planPermissionSearch.normalize("NFD").replace(/[\u0300-\u036f]/gu, "").toLocaleLowerCase("pt-BR"))),
  })).filter(({ items }) => items.length);

  function openTenantPlan(tenant: PlatformTenantSummary | null) {
    setEditingTenant(tenant);
    const existingPlan = tenant?.plan_code ? plans.find((plan) => plan.code === tenant.plan_code) : undefined;
    const plan = existingPlan ?? plans.find((item) => item.status === "ACTIVE");
    setContractFeatureCodes(tenant?.subscription_id ? tenant.feature_codes : plan?.features.map((feature) => feature.code) ?? []);
  }

  const loadConsole = useCallback(async (currentSession: StoredSession) => {
    setLoading(true);
    setError("");
    if (currentSession.development && import.meta.env.DEV) {
      setTenants(PLATFORM_DEMO_TENANTS);
      setPlans([]);
      setTelemetry(PLATFORM_DEMO_TELEMETRY);
      setBackupStorage([]);
      setRequests(PLATFORM_DEMO_REQUESTS);
      setSalesOpportunities([]);
      setPlatformOperators([]);
      setLoading(false);
      return;
    }
    try {
      const [tenantResult, telemetryResult, supportResult, planResult, featureResult, salesResult, operatorsResult] = await Promise.all([
        listPlatformTenants(currentSession.token),
        readPlatformTelemetry(currentSession.token),
        listPlatformSupportRequests(currentSession.token),
        listPlatformPlans(currentSession.token),
        listPlatformFeatures(currentSession.token),
        listPlatformSalesOpportunities(currentSession.token),
        listPlatformOperators(currentSession.token),
      ]);
      setTenants(tenantResult.items);
      setTelemetry(telemetryResult.tenants);
      setBackupStorage(telemetryResult.backup_storage);
      setRequests(supportResult.items);
      supportRequestIdsRef.current = new Set(supportResult.items.map((item) => item.request_id));
      setPlans(planResult.items);
      setFeatures(featureResult.items);
      setSalesOpportunities(salesResult.items);
      setPlatformOperators(operatorsResult.items);
    } catch (cause) {
      const message =
        cause instanceof Error
          ? cause.message
          : "Não foi possível carregar o console.";
      setError(message);
      if (/sessão|autenticação|entre novamente/iu.test(message)) {
        window.sessionStorage.removeItem(SESSION_KEY);
        setSession(null);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    document.title = "VORQIX · Plataforma";
    const current = readStoredSession();
    if (!current) {
      window.sessionStorage.removeItem(SESSION_KEY);
      setSession(null);
      setSessionChecked(true);
      return;
    }
    if (current.development && import.meta.env.DEV) {
      setSession(current);
      setSessionChecked(true);
      return;
    }
    void getPlatformSession(current.token)
      .then(({ operator, password_change_required }) => setSession({ ...current, operator, password_change_required }))
      .catch(() => {
        window.sessionStorage.removeItem(SESSION_KEY);
        setSession(null);
      })
      .finally(() => setSessionChecked(true));
  }, []);

  useEffect(() => {
    if (session && !session.password_change_required) void loadConsole(session);
  }, [loadConsole, session]);

  useEffect(() => {
    if (!session || session.development || session.password_change_required || section !== "audit") return;
    const controller = new AbortController();
    setAuditLoading(true);
    setAuditError("");
    void listPlatformAuditEvents(session.token, 100)
      .then((result) => { if (!controller.signal.aborted) setAuditEvents(result.items); })
      .catch((cause) => { if (!controller.signal.aborted) setAuditError(cause instanceof Error ? cause.message : "Não foi possível carregar a auditoria."); })
      .finally(() => { if (!controller.signal.aborted) setAuditLoading(false); });
    return () => controller.abort();
  }, [session, section]);

  useEffect(() => {
    if (!session || session.development || session.password_change_required || section !== "permissions") return;
    const controller = new AbortController();
    setPermissionViewLoading(true);
    setPermissionViewError("");
    void Promise.all([
      getPlatformPermissionCatalog(session.token, controller.signal),
      Promise.all(plans.map(async (plan) => [plan.plan_id, await getPlatformPlanPermissions(session.token, plan.plan_id, controller.signal)] as const)),
    ]).then(([catalog, policies]) => {
      if (controller.signal.aborted) return;
      setPermissionViewCatalog(catalog.items);
      setPermissionViewPolicies(Object.fromEntries(policies));
    }).catch((cause) => {
      if (!controller.signal.aborted) setPermissionViewError(cause instanceof Error ? cause.message : "Não foi possível consultar permissões e planos.");
    }).finally(() => { if (!controller.signal.aborted) setPermissionViewLoading(false); });
    return () => controller.abort();
  }, [session, section, plans]);

  useEffect(() => {
    if (!session || session.password_change_required || session.development) return;
    let active = true;
    const refreshSupportRequests = async () => {
      if (document.visibilityState !== "visible") return;
      try {
        const result = await listPlatformSupportRequests(session.token);
        if (!active) return;
        const knownIds = supportRequestIdsRef.current;
        const incoming = knownIds
          ? result.items.filter((item) => !knownIds.has(item.request_id))
          : [];
        supportRequestIdsRef.current = new Set(result.items.map((item) => item.request_id));
        setRequests(result.items);
        if (incoming.length) {
          const first = incoming[0];
          setSection("support");
          setNotice(
            incoming.length === 1
              ? `Novo chamado de ${first.tenant_name}: ${first.summary}`
              : `${incoming.length} novos chamados de suporte aguardam a Plataforma.`,
          );
        }
      } catch (cause) {
        if (!active) return;
        setError(cause instanceof Error ? cause.message : "Não foi possível atualizar os chamados de suporte.");
      }
    };
    const interval = window.setInterval(() => void refreshSupportRequests(), 20_000);
    return () => {
      active = false;
      window.clearInterval(interval);
    };
  }, [session]);

  useEffect(() => {
    const handleShortcut = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        document.getElementById("platform-global-search")?.focus();
      }
      if (event.key === "Escape") {
        setSpecificationOpen(false);
        setMobileNavigationOpen(false);
      }
    };
    window.addEventListener("keydown", handleShortcut);
    return () => window.removeEventListener("keydown", handleShortcut);
  }, []);

  const visibleNavigation = PLATFORM_NAV_GROUPS.map((group) => ({
    ...group,
    items: group.items.filter((item) =>
      `${item.label} ${group.label}`.toLocaleLowerCase("pt-BR").includes(globalSearch.trim().toLocaleLowerCase("pt-BR")),
    ),
  })).filter((group) => group.items.length > 0);
  const activePageTitle = PLATFORM_PAGE_TITLES[section];
  const searchTerm = globalSearch.trim().toLocaleLowerCase("pt-BR");
  const globalSearchResults = searchTerm.length < 2 ? [] : [
    ...customerTenants.filter((tenant) => `${tenant.display_name} ${tenant.slug}`.toLocaleLowerCase("pt-BR").includes(searchTerm)).slice(0, 5).map((tenant) => ({ key: `tenant-${tenant.tenant_id}`, title: tenant.display_name, detail: `Empresa · ${tenant.slug}`, page: "companies" as const })),
    ...requests.filter((request) => `${request.summary} ${request.tenant_name} ${request.topic}`.toLocaleLowerCase("pt-BR").includes(searchTerm)).slice(0, 5).map((request) => ({ key: `request-${request.request_id}`, title: request.summary, detail: `Chamado · ${request.tenant_name}`, page: "support" as const })),
    ...plans.filter((plan) => `${plan.name} ${plan.code}`.toLocaleLowerCase("pt-BR").includes(searchTerm)).slice(0, 5).map((plan) => ({ key: `plan-${plan.plan_id}`, title: plan.name, detail: `Plano · ${plan.code}`, page: "plans" as const })),
    ...features.filter((feature) => `${feature.name} ${feature.code}`.toLocaleLowerCase("pt-BR").includes(searchTerm)).slice(0, 5).map((feature) => ({ key: `feature-${feature.code}`, title: feature.name, detail: `Módulo · ${feature.code}`, page: "modules" as const })),
  ].slice(0, 8);

  async function copyPlatformSpecification() {
    try {
      const response = await fetch("/vorqix-plataforma-2.0-especificacao.md", { cache: "no-store" });
      if (!response.ok) throw new Error("Não foi possível carregar a especificação.");
      await navigator.clipboard.writeText(await response.text());
      setNotice("Especificação copiada para a área de transferência.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Não foi possível copiar a especificação.");
    }
  }

  const metricsByTenant = useMemo(
    () => new Map(telemetry.map((item) => [item.tenant_id, item.modules])),
    [telemetry],
  );
  const customerTenants = useMemo(() => platformCustomerTenants(tenants), [tenants]);
  const moduleHealth = useMemo(() => {
    const aggregate = new Map<string, {
      calls: number;
      serverErrors: number;
      deniedRequests: number;
      maxP95Ms: number;
      weightedAverageMs: number;
      tenantIds: Set<string>;
      states: PlatformModuleMetric["state"][];
    }>();
    for (const tenant of telemetry) {
      for (const module of tenant.modules) {
        const item = aggregate.get(module.module) ?? {
          calls: 0,
          serverErrors: 0,
          deniedRequests: 0,
          maxP95Ms: 0,
          weightedAverageMs: 0,
          tenantIds: new Set<string>(),
          states: [],
        };
        const previousCalls = item.calls;
        item.calls += module.calls;
        item.serverErrors += module.serverErrors;
        item.deniedRequests += module.deniedRequests;
        item.maxP95Ms = Math.max(item.maxP95Ms, module.p95Ms);
        item.weightedAverageMs = item.calls
          ? Math.round((item.weightedAverageMs * previousCalls + module.averageMs * module.calls) / item.calls)
          : 0;
        item.tenantIds.add(tenant.tenant_id);
        item.states.push(module.state);
        aggregate.set(module.module, item);
      }
    }
    const priority: Record<PlatformModuleMetric["state"], number> = {
      CRITICAL: 0,
      WARNING: 1,
      INSUFFICIENT_DATA: 2,
      HEALTHY: 3,
    };
    return [...aggregate.entries()].map(([module, item]) => ({
      module,
      ...item,
      state: [...item.states].sort((first, second) => priority[first] - priority[second])[0] ?? "INSUFFICIENT_DATA",
    })).sort((first, second) => priority[first.state] - priority[second.state] || first.module.localeCompare(second.module));
  }, [telemetry]);
  const openRequests = requests.filter(
    (item) => !["RESOLVED", "CLOSED"].includes(item.status),
  ).length;
  const salesStageCounts: Record<PlatformSalesStage, number> = {
    NEW: salesOpportunities.filter((item) => item.stage === "NEW").length,
    ANALYSIS: salesOpportunities.filter((item) => item.stage === "ANALYSIS").length,
    PROPOSAL: salesOpportunities.filter((item) => item.stage === "PROPOSAL").length,
    CLOSED_TO_ACTIVATE: salesOpportunities.filter((item) => item.stage === "CLOSED_TO_ACTIVATE").length,
    ACTIVATED: salesOpportunities.filter((item) => item.stage === "ACTIVATED").length,
    LOST: salesOpportunities.filter((item) => item.stage === "LOST").length,
  };
  const activeSalesRevenue = salesOpportunities
    .filter((item) => ["ANALYSIS", "PROPOSAL", "CLOSED_TO_ACTIVATE"].includes(item.stage))
    .reduce((sum, item) => sum + Number(item.monthly_revenue || 0), 0);
  const salesCreatedThisMonth = salesOpportunities.filter((item) => {
    const created = new Date(item.created_at);
    const now = new Date();
    return created.getFullYear() === now.getFullYear() && created.getMonth() === now.getMonth();
  }).length;
  const salesActivatedThisMonth = salesOpportunities.filter((item) => {
    const activated = item.activated_at ? new Date(item.activated_at) : null;
    const now = new Date();
    return item.stage === "ACTIVATED" && activated !== null && activated.getFullYear() === now.getFullYear() && activated.getMonth() === now.getMonth();
  }).length;
  const salesConversionPercent = salesCreatedThisMonth
    ? Math.round((salesActivatedThisMonth / salesCreatedThisMonth) * 100)
    : 0;
  const criticalModules = moduleHealth.filter((module) => module.state === "CRITICAL").length;

  async function createSalesOpportunity(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!session || session.development) return;
    const form = new FormData(event.currentTarget);
    setSaving(true);
    setError("");
    try {
      await createPlatformSalesOpportunity(session.token, {
        company_name: String(form.get("company_name") ?? "").trim(),
        contact_name: String(form.get("contact_name") ?? "").trim(),
        contact_email: String(form.get("contact_email") ?? "").trim(),
        city: String(form.get("city") ?? "").trim(),
        state_code: String(form.get("state_code") ?? "").trim().toUpperCase(),
        plan_name: String(form.get("plan_name") ?? "").trim(),
        monthly_revenue: Number(form.get("monthly_revenue") ?? 0),
        user_count: Number(form.get("user_count") ?? 0),
        equipment_count: Number(form.get("equipment_count") ?? 0),
        summary: String(form.get("summary") ?? "").trim(),
      });
      setSalesOpportunities((await listPlatformSalesOpportunities(session.token)).items);
      setSalesOpportunityEditorOpen(false);
      setNotice("Solicitação registrada na fila comercial.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Não foi possível registrar a solicitação.");
    } finally {
      setSaving(false);
    }
  }

  async function moveSalesOpportunity(opportunityId: string, stage: PlatformSalesStage) {
    if (!session || session.development) return;
    setSaving(true);
    setError("");
    try {
      await updatePlatformSalesOpportunityStage(session.token, opportunityId, stage);
      setSalesOpportunities((await listPlatformSalesOpportunities(session.token)).items);
      setNotice("Etapa comercial atualizada.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Não foi possível atualizar a etapa.");
    } finally {
      setSaving(false);
    }
  }

  async function submitLogin(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setLoading(true);
    setError("");
    try {
      const authenticated = await loginPlatform(login, password, code);
      const next = { ...authenticated, token: authenticated.token };
      window.sessionStorage.setItem(SESSION_KEY, JSON.stringify(next));
      setSession(next);
      setCurrentPasswordForChange(authenticated.password_change_required ? password : "");
      setPassword("");
      setCode("");
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Não foi possível iniciar a sessão.",
      );
    } finally {
      setLoading(false);
    }
  }

  async function submitPlatformPasswordChange(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!session?.password_change_required) return;
    setLoading(true);
    setError("");
    setNotice("");
    if (newPlatformPassword !== confirmPlatformPassword) {
      setError("A confirmação da nova senha não confere.");
      setLoading(false);
      return;
    }
    try {
      await changePlatformPassword(session.token, currentPasswordForChange, newPlatformPassword);
      const next = { ...session, password_change_required: false };
      window.sessionStorage.setItem(SESSION_KEY, JSON.stringify(next));
      setSession(next);
      setCurrentPasswordForChange("");
      setNewPlatformPassword("");
      setConfirmPlatformPassword("");
      setNotice("Senha emergencial substituída. As outras sessões da Plataforma foram encerradas.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Não foi possível concluir a troca da senha da Plataforma.");
    } finally {
      setLoading(false);
    }
  }

  async function endSession() {
    if (session && !session.development)
      await logoutPlatform(session.token).catch(() => undefined);
    window.sessionStorage.removeItem(SESSION_KEY);
    setSession(null);
    setTenants([]);
    setTelemetry([]);
    setBackupStorage([]);
    setRequests([]);
  }

  function openDevelopmentDemo() {
    if (!import.meta.env.DEV) return;
    const next: StoredSession = {
      token: "local-development-demo-session",
      expires_at: new Date(
        Date.now() + DEVELOPMENT_DEMO_SESSION_MINUTES * 60_000,
      ).toISOString(),
      operator: {
        id: "local-development-operator",
        login: "equipe.plataforma.local",
        name: "Equipe da Plataforma · Desenvolvimento",
      },
      development: true,
    };
    window.sessionStorage.setItem(SESSION_KEY, JSON.stringify(next));
    setError("");
    setSession(next);
  }

  async function changeRequestStatus(
    item: PlatformSupportRequest,
    status: PlatformSupportRequest["status"],
    scheduledAt: string | null = item.scheduled_at,
    serviceMode: "REMOTE" | "ONSITE" = item.service_mode,
    responseNote?: string | null,
  ): Promise<boolean> {
    if (!session || session.development) return false;
    setError("");
    try {
      await updatePlatformSupportRequest(
        session.token,
        item.request_id,
        status,
        scheduledAt,
        serviceMode,
        responseNote,
      );
      setRequests((current) =>
        current.map((request) =>
          request.request_id === item.request_id
            ? { ...request, status, scheduled_at: scheduledAt, service_mode: serviceMode, ...(responseNote !== undefined ? { response_note: responseNote, responded_at: new Date().toISOString() } : {}), updated_at: new Date().toISOString() }
            : request,
        ),
      );
      setNotice(`Chamado atualizado · ${item.tenant_name}`);
      window.setTimeout(() => setNotice(""), 3_500);
      return true;
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Não foi possível atualizar o chamado.",
      );
      return false;
    }
  }

  async function changeTenantStatus() {
    if (!session || !statusTenant || session.development || saving) return;
    const target = statusTenant;
    const nextStatus = target.tenant_status === 'ACTIVE' ? 'SUSPENDED' : 'ACTIVE';
    setSaving(true); setError('');
    try {
      await updatePlatformTenantStatus(session.token, target.tenant_id, nextStatus);
      setStatusTenant(null);
      await loadConsole(session);
      setNotice(`${target.display_name}: ${nextStatus === 'ACTIVE' ? 'empresa reativada' : 'acesso desativado'}.`);
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Não foi possível alterar o acesso da empresa.'); }
    finally { setSaving(false); }
  }

  async function saveTenant(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!session || !editingTenant) return;
    const form = new FormData(event.currentTarget);
    const planId = String(form.get("plan_id"));
    const selectedPlan = plans.find((plan) => plan.plan_id === planId);
    if (!selectedPlan) { setError("Selecione um plano ativo para a empresa."); return; }
    setSaving(true); setError("");
    try {
      await updatePlatformTenantSubscription(session.token, editingTenant.tenant_id, {
        plan_id: planId, status: String(form.get("status")),
        monthly_price: Number(form.get("monthly_price")),
        discount_percent: Number(form.get("discount_percent")),
        implementation_days: Number(form.get("implementation_days")), feature_codes: contractFeatureCodes,
      });
      setEditingTenant(null); await loadConsole(session);
      setNotice(`Plano atualizado · ${editingTenant.display_name}`);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Não foi possível salvar a assinatura."); }
    finally { setSaving(false); }
  }

  async function createTenant(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!session || session.development) return;
    const form = new FormData(event.currentTarget);
    setSaving(true); setError("");
    try {
      await createPlatformTenant(session.token, {
        display_name: String(form.get("display_name")).trim(),
        legal_name: String(form.get("legal_name")).trim(),
        tax_identifier: String(form.get("tax_identifier")).trim() || undefined,
        slug: String(form.get("slug")).trim().toLowerCase(),
        environment: "HOMOLOGATION",
      });
      const tenantName = String(form.get("display_name")).trim();
      setCompanyEditorOpen(false); setCompanyName(""); setCompanySlug("");
      await loadConsole(session);
      setNotice(`Empresa cadastrada · ${tenantName}. Agora ative o plano e crie o primeiro acesso TI na lista.`);
    } catch (cause) {
      await loadConsole(session);
      setError(cause instanceof Error ? `A empresa pode ter sido cadastrada, mas o acesso TI não foi concluído: ${cause.message} Use “Gerar acesso TI” na linha da empresa para tentar novamente.` : "Não foi possível concluir o cadastro da empresa.");
    } finally { setSaving(false); }
  }

  async function savePlan(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!session || saving || planPolicyLoading || planPolicyError) return;
    const form = new FormData(event.currentTarget);
    setSaving(true); setError("");
    try {
      const allowed = permissionCatalog.filter((item) => (!item.feature || planFeatureCodes.includes(item.feature)) && (planPermissionCodes === null || planPermissionCodes.includes(item.id))).map((item) => item.id);
      await savePlatformPlan(session.token, {
        ...(editingPlan ? { plan_id: editingPlan.plan_id } : {}),
        code: String(form.get("code")).trim().toUpperCase(), name: String(form.get("name")).trim(),
        description: String(form.get("description")).trim(), status: String(form.get("status")) as PlatformPlan["status"],
        monthly_price: Number(form.get("monthly_price")),
        feature_codes: planFeatureCodes,
        permission_policy: { personalizavel: planPersonalizable, permissoes: planPermissionCodes === null && allowed.length === permissionCatalog.length ? null : allowed },
      });
      setEditingPlan(null); setPlanEditorOpen(false); await loadConsole(session); setNotice("Plano e permissões salvos no catálogo comercial.");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Não foi possível salvar o plano e suas permissões."); }
    finally { setSaving(false); }
  }

  if (!sessionChecked)
    return (
    <main className="platform-v7 platform-v7--login" style={platformV7.loginRoot}>
        <div className="platform-v7__loading">Validando sessão…</div>
      </main>
    );

  if (!session)
    return (
      <main className="platform-v7 platform-v7--login" style={platformV7.loginRoot}>
        <form
          className="platform-v7__login"
          onSubmit={(event) => void submitLogin(event)}
        >
          <img className="vorqix-logo" src="/vorqix-logo-transparent.svg" alt="VORQIX" />
          <span className="platform-v7__eyebrow">PAINEL DA PLATAFORMA</span>
          <h1>Console VORQIX</h1>
          <p>Acesso exclusivo da equipe da plataforma.</p>
          <label>
            Identificação
            <input
              autoComplete="username"
              required
              value={login}
              onChange={(event) => setLogin(event.target.value)}
            />
          </label>
          <label>
            Senha
            <input
              type="password"
              autoComplete="current-password"
              required
              value={password}
              onChange={(event) => setPassword(event.target.value)}
            />
          </label>
          {!import.meta.env.DEV ? <label>
            Código autenticador
            <input
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="[0-9]{6}"
              maxLength={6}
              required
              value={code}
              onChange={(event) =>
                setCode(event.target.value.replace(/\D/gu, "").slice(0, 6))
              }
            />
          </label> : <small className="platform-dev-auth-note">Segundo fator desativado apenas no servidor local de desenvolvimento.</small>}
          {error ? (
            <div className="platform-v7__error" role="alert">
              {error}
            </div>
          ) : null}
          <button className="platform-v7__primary" type="submit" disabled={loading}>
            {loading ? "Validando…" : "Acessar plataforma"}
          </button>
          {import.meta.env.DEV ? (
            <div className="platform-demo-access">
              <span>Ambiente local de desenvolvimento</span>
              <button
                className="platform-demo-button"
                type="button"
                onClick={openDevelopmentDemo}
                disabled={loading}
              >
                Abrir demonstração local
              </button>
              <small>Dados fictícios · somente leitura · sessão de 30 min</small>
            </div>
          ) : null}
          <a href="/">Voltar ao VORQIX da empresa</a>
        </form>
      </main>
    );

  if (session.password_change_required)
    return (
      <main className="platform-v7 platform-v7--login" style={platformV7.loginRoot}>
        <form className="platform-v7__login" onSubmit={(event) => void submitPlatformPasswordChange(event)}>
          <img className="vorqix-logo" src="/vorqix-logo-transparent.svg" alt="VORQIX" />
          <span className="platform-v7__eyebrow">QUEBRA-VIDRO DA PLATAFORMA</span>
          <h1>Troque a senha temporária</h1>
          <p>A senha emergencial é de uso único. Defina uma senha nova para continuar no console.</p>
          <label>
            Senha temporária atual
            <input autoComplete="current-password" type="password" required value={currentPasswordForChange} onChange={(event) => setCurrentPasswordForChange(event.target.value)} />
          </label>
          <label>
            Nova senha
            <input autoComplete="new-password" type="password" minLength={14} required value={newPlatformPassword} onChange={(event) => setNewPlatformPassword(event.target.value)} />
          </label>
          <label>
            Confirmar nova senha
            <input autoComplete="new-password" type="password" minLength={14} required value={confirmPlatformPassword} onChange={(event) => setConfirmPlatformPassword(event.target.value)} />
          </label>
          <small>Use ao menos 14 caracteres, com maiúscula, minúscula, número e símbolo.</small>
          {error ? <div className="platform-v7__error" role="alert">{error}</div> : null}
          <button className="platform-v7__primary" type="submit" disabled={loading}>
            {loading ? "Atualizando senha…" : "Definir senha e continuar"}
          </button>
          <button className="platform-v7__secondary" type="button" disabled={loading} onClick={() => void endSession()}>
            Encerrar acesso emergencial
          </button>
        </form>
      </main>
    );

  return (
    <main className="platform-v7" style={platformV7.root}>
      <aside className={`platform-v7__sidebar${mobileNavigationOpen ? " is-mobile-open" : ""}`} style={{ ...platformV7.sidebar, width: viewportWidth <= 760 ? "min(300px,86vw)" : viewportWidth <= 1050 ? 224 : 252, transform: viewportWidth <= 760 && !mobileNavigationOpen ? "translateX(-102%)" : "translateX(0)", transition: "transform .18s ease" }}>
        <div className="platform-v7__brand" style={platformV7.brand}>
          <span className="platform-v7__mark" style={platformV7.mark} aria-hidden="true">V</span>
          <span className="platform-v7__brand-word" style={platformV7.brandWord}>VORQIX</span>
          <span className="platform-v7__brand-caption" style={platformV7.brandCaption}>Painel da Plataforma</span>
        </div>
        <div className="platform-v7__environment" style={platformV7.environment}>
          <span className="platform-v7__environment-dot" style={platformV7.environmentDot} />
          <span><strong style={platformV7.environmentTitle}>Homologação · v1.4.0</strong><small style={platformV7.environmentDetail}>API 2.0.0 · schema {import.meta.env.VITE_SCHEMA_VERSION ?? "local"}</small></span>
        </div>
        <nav className="platform-v7__nav" style={platformV7.nav} aria-label="Navegação da Plataforma">
          {visibleNavigation.map((group) => <section key={group.label} className="platform-v7__nav-group">
            <h2 style={platformV7.navHeading}>{group.label}</h2>
            {group.items.map(({ key, label, icon: Icon }) => <button
              key={key}
              type="button"
              className={`platform-v7__nav-item${section === key ? " is-active" : ""}`}
              style={platformV7.navItem(section === key)}
              aria-current={section === key ? "page" : undefined}
              onClick={() => { setSection(key); setMobileNavigationOpen(false); }}
            ><Icon size={18} strokeWidth={2} /><span>{label}</span>{key === "companies" ? <small style={platformV7.navCount}>{customerTenants.length}</small> : key === "support" && openRequests ? <small style={platformV7.navCount}>{openRequests}</small> : key === "plans" ? <small style={platformV7.navCount}>{plans.length}</small> : key === "modules" ? <small style={platformV7.navCount}>{features.length}</small> : null}</button>)}
          </section>)}
        </nav>
        <div className="platform-v7__operator" style={platformV7.operator}>
          <span className="platform-v7__operator-avatar" style={platformV7.operatorAvatar}>{session.operator.name.trim().slice(0, 1).toLocaleUpperCase("pt-BR") || "A"}</span>
          <span><strong style={platformV7.operatorName}>{session.operator.name}</strong><small style={platformV7.operatorRole}>Administrador geral · acesso total</small></span>
        </div>
      </aside>
      <div className="platform-v7__main" style={{ ...platformV7.main, width: viewportWidth <= 760 ? "100%" : `calc(100% - ${viewportWidth <= 1050 ? 224 : 252}px)`, marginLeft: viewportWidth <= 760 ? 0 : viewportWidth <= 1050 ? 224 : 252, paddingBottom: viewportWidth <= 760 ? 64 : 0 }}>
        <header className="platform-v7__topbar" style={{ ...platformV7.topbar, gap: viewportWidth <= 760 ? 6 : viewportWidth <= 1050 ? 8 : 12, paddingInline: viewportWidth <= 760 ? 12 : viewportWidth <= 1050 ? 16 : 24, minHeight: viewportWidth <= 760 ? 56 : 60 }}>
          <button className="platform-v7__menu-button" type="button" aria-label="Abrir navegação" onClick={() => setMobileNavigationOpen((open) => !open)}><Menu size={20} strokeWidth={2} /></button>
          <div className="platform-v7__breadcrumb" style={platformV7.breadcrumb}><strong>{activePageTitle}</strong></div>
          <div className="platform-search-control">
            <label className="platform-global-search"><Search size={17} strokeWidth={2} /><input id="platform-global-search" value={globalSearch} onChange={(event) => setGlobalSearch(event.target.value)} placeholder="Buscar empresa, chamado, plano ou módulo…" /><kbd>Ctrl K</kbd>{globalSearch ? <button type="button" aria-label="Limpar busca" onClick={() => setGlobalSearch("")}><X size={15} strokeWidth={2} /></button> : null}</label>
            {globalSearch && globalSearchResults.length ? <div className="platform-search-results" role="listbox" aria-label="Resultados da busca">{globalSearchResults.map((result) => <button type="button" role="option" key={result.key} onClick={() => { setSection(result.page); setGlobalSearch(""); }}><span><strong>{result.title}</strong><small>{result.detail}</small></span><ChevronRight size={15} strokeWidth={2} /></button>)}</div> : globalSearch.trim().length >= 2 ? <div className="platform-search-results platform-search-results--empty">Nenhum resultado nos dados disponíveis.</div> : null}
          </div>
          <button className="platform-topbar-icon" type="button" aria-label="Notificações da Plataforma; recurso ainda não disponível na API" onClick={() => setSection("notifications")}><Bell size={18} strokeWidth={2} /></button>
          <button className="platform-v7__specification" type="button" onClick={() => setSpecificationOpen(true)}><FileText size={16} strokeWidth={2} /><span>Especificação</span></button>
        </header>
        <nav className="platform-v7__mobile-nav" aria-label="Navegação principal">
          {[{ key: "overview" as const, label: "Início", icon: LayoutDashboard }, { key: "requests" as const, label: "Solicitações", icon: Inbox }, { key: "companies" as const, label: "Empresas", icon: Building2 }].map(({ key, label, icon: Icon }) => <button type="button" key={key} className={section === key ? "is-active" : ""} onClick={() => setSection(key)}><Icon size={21} strokeWidth={2} /><span>{label}</span></button>)}
          <button type="button" onClick={() => setMobileNavigationOpen(true)}><Menu size={21} strokeWidth={2} /><span>Mais</span></button>
        </nav>
      <div className="platform-v7__content" style={{ ...platformV7.content, padding: viewportWidth <= 760 ? "18px 12px 92px" : viewportWidth <= 1050 ? "26px 16px 48px" : "26px 24px 48px" }}>
        {session.development ? (
          <div className="platform-demo-notice" role="status">
            Ambiente de demonstração. Os dados exibidos são fictícios e as
            alterações estão desativadas.
          </div>
        ) : null}
        {section !== "overview" ? <div className="platform-v7__page-heading">
          <div>
            <span className="platform-eyebrow">OPERAÇÃO MULTIEMPRESA</span>
            <h1>{activePageTitle}</h1>
          </div>
          <button className="platform-refresh-button"
            type="button"
            onClick={() => void loadConsole(session)}
            disabled={loading}
          >
            <Activity size={16} strokeWidth={2} />{loading ? "Atualizando…" : "Atualizar"}
          </button>
        </div> : null}
        {error ? (
          <div className="platform-error" role="alert">
            {error}
          </div>
        ) : null}
        {notice ? (
          <div className="platform-notice" role="status">
            {notice}
          </div>
        ) : null}
        {section === "overview" ? <section className="platform-sales-overview" style={platformV7.overviewSection}>
          <header className="platform-overview-heading" style={{ ...platformV7.overviewActions, alignItems: viewportWidth <= 820 ? "flex-start" : "center", flexDirection: viewportWidth <= 820 ? "column" : "row" }}>
            <div style={platformV7.overviewCopy}><h1 style={platformV7.pageTitle}>Visão geral</h1><p style={platformV7.overviewDescription}>Direção do painel: venda primeiro. Solicitação que entra, análise, proposta, fechou, empresa ativada — depois suporte e operação.</p></div>
            <button type="button" className="platform-primary" style={platformV7.primary} onClick={() => setSection("requests")}><Inbox size={16} strokeWidth={2} />Solicitações</button>
          </header>
          <section className="platform-sales-funnel" style={platformV7.whiteCard}>
            <header style={platformV7.crmHeader}><div><h2 style={platformV7.crmTitle}>Clientela: da solicitação à empresa ativada</h2><p style={platformV7.crmDescription}>O que importa primeiro é venda: acompanhar a solicitação, a análise, a proposta e a ativação da empresa.</p><p className="platform-overview-pipeline-summary">Conversão do mês: {salesActivatedThisMonth} de {salesCreatedThisMonth} ({salesConversionPercent}%) · {new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 }).format(activeSalesRevenue)} em negociação.</p></div><button type="button" className="platform-primary" style={platformV7.primary} onClick={() => setSection("requests")}><Inbox size={15} strokeWidth={2} />Abrir solicitações</button></header>
            <div className="platform-overview-stages" style={{ ...platformV7.crmStages, gridTemplateColumns: viewportWidth <= 560 ? "1fr" : viewportWidth <= 820 ? "repeat(2,minmax(0,1fr))" : "repeat(4,minmax(0,1fr))" }}>
              {[
                { label: "Solicitações novas", stage: "NEW" as const, detail: "Acompanhar entradas e responder pelo chat.", icon: Inbox },
                { label: "Em análise", stage: "ANALYSIS" as const, detail: "Combinar análise, reunião e documento-base.", icon: Search },
                { label: "Proposta enviada", stage: "PROPOSAL" as const, detail: "Plano pré-inicial e valor em negociação.", icon: FileText },
                { label: "Fechou — ativar", stage: "CLOSED_TO_ACTIVATE" as const, detail: "Ativar plano, empresa e módulos.", icon: ShieldCheck },
              ].map(({ label, stage, detail, icon: Icon }, index) => <article key={label} className="platform-overview-stage" style={platformV7.crmStage(index === 3)}>
                <Icon size={17} strokeWidth={2} style={platformV7.crmStageIcon} /><strong style={platformV7.crmStageValue}>{salesStageCounts[stage]}</strong><b style={platformV7.crmStageLabel}>{label}</b><small className="platform-overview-stage__detail">{detail}</small>{index < 3 ? <span className="platform-overview-stage__next" aria-hidden="true"><ChevronRight size={14} strokeWidth={2.5} /></span> : null}
              </article>)}
            </div>
          </section>
          <section>
            <header className="platform-overview-team-heading"><div><h2 style={platformV7.cardTitle}>Equipe hoje</h2><p style={platformV7.cardDescription}>{platformOperators.length} pessoas ativas na Plataforma.</p></div><button type="button" className="platform-secondary-button" onClick={() => setSection("team")}><Users size={15} strokeWidth={2} />Gerenciar equipe</button></header>
            <div className="platform-overview-team-grid">
              {platformOperators.map((operator) => <article className="platform-overview-person-card" key={operator.operator_id}>
                <span className="platform-overview-person-card__avatar">{operator.display_name.trim().split(/\s+/u).slice(0, 2).map((part) => part[0]).join("").toLocaleUpperCase("pt-BR") || "VP"}</span>
                <div className="platform-overview-person-card__identity"><strong>{operator.display_name}</strong><span>{operator.login_name}</span></div>
                <span className="platform-overview-person-card__status">{operator.operator_id === session.operator.id ? "Sessão ativa" : operator.last_login_at ? `Acesso ${formatDate(operator.last_login_at)}` : "Ativo"}</span>
              </article>)}
              {platformOperators.length === 0 ? <p style={platformV7.empty}>Nenhuma pessoa ativa cadastrada.</p> : null}
            </div>
          </section>
          <div className="platform-sales-kpis" style={{ ...platformV7.kpiGrid, gridTemplateColumns: viewportWidth <= 820 ? "repeat(2,minmax(0,1fr))" : "repeat(4,minmax(0,1fr))" }}>
            <article style={platformV7.kpiCard}><span style={platformV7.kpiLabel}>Novas solicitações</span><strong style={platformV7.kpiValue}>{salesStageCounts.NEW}</strong><small style={platformV7.kpiDetail}>Na fila comercial</small></article>
            <article style={platformV7.kpiCard}><span style={platformV7.kpiLabel}>Receita em negociação</span><strong style={platformV7.kpiValue}>{new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 }).format(activeSalesRevenue)}</strong><small style={platformV7.kpiDetail}>Análise, proposta e ativação</small></article>
            <article style={platformV7.kpiCard}><span style={platformV7.kpiLabel}>Receita recorrente</span><strong className="platform-overview-revenue" style={platformV7.kpiValue}><span>{new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 }).format(customerTenants.filter((tenant) => tenant.subscription_status === "ACTIVE").reduce((sum, tenant) => sum + Number(tenant.monthly_price ?? 0), 0))}</span><small>/mês</small></strong><small style={platformV7.kpiDetail}>Assinaturas ativas</small></article>
            <article style={platformV7.kpiCard}><span style={platformV7.kpiLabel}>Chamados abertos</span><strong style={platformV7.kpiValue}>{openRequests}</strong><small style={platformV7.kpiDetail}>Aguardando tratativa</small></article>
          </div>
          <div className="platform-overview-lower" style={{ ...platformV7.lowerGrid, gridTemplateColumns: viewportWidth <= 760 ? "1fr" : "repeat(2,minmax(0,1fr))" }}>
            <section className="platform-overview-health" style={platformV7.whiteCard}>
              <header style={platformV7.panelHeading}><div><span className="platform-eyebrow">OPERAÇÃO</span><h2 style={platformV7.panelTitle}>Saúde dos módulos por empresa</h2><p style={platformV7.panelDescription}>Telemetria real dos últimos 15 minutos.</p></div><button type="button" className="platform-link-button" onClick={() => setSection("modules")}>Ver módulos <ChevronRight size={15} strokeWidth={2} /></button></header>
              {moduleHealth.length ? <div style={platformV7.panelRows}>{moduleHealth.slice(0, 5).map((item) => <article key={item.module} style={platformV7.panelRow}><span className={`platform-health-dot platform-health-dot--${item.state.toLocaleLowerCase("pt-BR")}`} /><div style={platformV7.panelRowBody}><strong style={platformV7.panelRowTitle}>{moduleHealthLabel(item.module)}</strong><small style={platformV7.panelRowMeta}>{item.tenantIds.size} empresas · {item.calls.toLocaleString("pt-BR")} requisições · p95 {item.maxP95Ms.toLocaleString("pt-BR")} ms</small></div><span className={`platform-state platform-state--${item.state === "CRITICAL" ? "critical" : item.state === "WARNING" ? "warning" : item.state === "HEALTHY" ? "healthy" : "neutral"}`}>{item.state === "CRITICAL" ? "Crítico" : item.state === "WARNING" ? "Atenção" : item.state === "HEALTHY" ? "Saudável" : "Poucos dados"}</span></article>)}</div> : <p style={platformV7.empty}>Sem amostras de telemetria no período consultado.</p>}
            </section>
            <section className="platform-overview-tickets" style={platformV7.whiteCard}>
              <header style={platformV7.panelHeading}><div><span className="platform-eyebrow">SUPORTE DAS EMPRESAS</span><h2 style={platformV7.panelTitle}>Chamados recentes</h2><p style={platformV7.panelDescription}>Solicitações de suporte recebidas pela API.</p></div><button type="button" className="platform-link-button" onClick={() => setSection("support")}>Abrir chamados <ChevronRight size={15} strokeWidth={2} /></button></header>
              {requests.slice(0, 4).map((item) => <article key={item.request_id} style={platformV7.panelRow}><LifeBuoy size={17} strokeWidth={2} /><div style={platformV7.panelRowBody}><strong style={platformV7.panelRowTitle}>{item.summary}</strong><small style={platformV7.panelRowMeta}>{item.tenant_name} · {item.module} · {formatDate(item.created_at)}</small></div><span style={platformV7.statusPill}>{item.status === "OPEN" ? "Aberto" : item.status === "IN_PROGRESS" ? "Em análise" : item.status === "WAITING_CUSTOMER" ? "Aguardando" : item.status === "RESOLVED" ? "Resolvido" : "Encerrado"}</span></article>)}
              {requests.length === 0 ? <p style={platformV7.empty}>Nenhum chamado recente.</p> : null}
            </section>
          </div>
        </section> : null}
        {section === "requests" ? <section className="platform-section platform-page-workspace">
          <header><div><span className="platform-eyebrow">VENDA E EMPRESAS</span><h2>Solicitações — novos clientes</h2><p className="platform-section-intro">Registre a empresa interessada e mova a oportunidade pela análise, proposta e ativação.</p></div><div className="platform-header-actions"><button type="button" onClick={() => setSalesOpportunityEditorOpen(true)} disabled={session.development || saving}><Inbox size={16} strokeWidth={2} />Registrar solicitação</button></div></header>
          <div className="platform-workspace-panel"><header><div><h3>Clientela: da solicitação à empresa ativada</h3><p>Etapas calculadas pelas oportunidades comerciais registradas.</p></div><span className="platform-state">{salesOpportunities.length} solicitações</span></header><div className="platform-funnel-stages platform-request-funnel">{([['NEW','Solicitações novas'],['ANALYSIS','Em análise'],['PROPOSAL','Proposta enviada'],['CLOSED_TO_ACTIVATE','Fechou — ativar']] as const).map(([stage,label]) => <div key={stage}><strong>{salesStageCounts[stage]}</strong><span>{label}</span></div>)}</div></div>
          <div className="platform-workspace-kpis"><article><span>Solicitações novas</span><strong>{salesStageCounts.NEW}</strong><small>Na fila de entrada</small></article><article><span>Documento-base retornado</span><strong>0</strong><small>Este cadastro ainda não acompanha arquivos do documento-base.</small></article><article><span>Receita em negociação</span><strong>{new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 }).format(activeSalesRevenue)}</strong><small>Análise, proposta e ativação</small></article><article><span>Conversão do mês</span><strong>{salesConversionPercent}%</strong><small>{salesActivatedThisMonth} ativações de {salesCreatedThisMonth} solicitações novas</small></article></div>
          <div className="platform-sales-opportunity-list">{salesOpportunities.map((item) => <article className="platform-sales-opportunity" key={item.opportunity_id}><div className="platform-sales-opportunity__main"><span className="platform-sales-opportunity__avatar">{item.company_name.trim().slice(0,2).toLocaleUpperCase("pt-BR")}</span><div><h3>{item.company_name}</h3><p>{item.contact_name}{item.contact_email ? ` · ${item.contact_email}` : ""}{item.city ? ` · ${item.city}${item.state_code ? `, ${item.state_code}` : ""}` : ""}</p>{item.summary ? <p>{item.summary}</p> : null}<small>{item.plan_name || "Plano a definir"} · {item.user_count} usuários · {item.equipment_count} equipamentos · {new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 }).format(Number(item.monthly_revenue))}/mês</small></div></div><div className="platform-sales-opportunity__actions"><span className="platform-sales-stage-pill">{salesStageLabel(item.stage)}</span><select aria-label={`Etapa de ${item.company_name}`} value={item.stage} disabled={saving} onChange={(event) => void moveSalesOpportunity(item.opportunity_id, event.target.value as PlatformSalesStage)}>{(["NEW","ANALYSIS","PROPOSAL","CLOSED_TO_ACTIVATE","ACTIVATED","LOST"] as PlatformSalesStage[]).map((stage) => <option key={stage} value={stage}>{salesStageLabel(stage)}</option>)}</select></div></article>)}{salesOpportunities.length === 0 ? <div className="platform-workspace-empty"><Inbox size={20} strokeWidth={2} /><strong>Nenhuma solicitação comercial registrada</strong><span>Registre uma oportunidade para acompanhar as etapas e a receita prevista.</span></div> : null}</div>
        </section> : null}
        {section === "marketing" ? <section className="platform-section platform-page-workspace">
          <header><div><span className="platform-eyebrow">VENDA E RELACIONAMENTO</span><h2>Marketing e remarketing</h2><p className="platform-section-intro">Empresa que entrou em contato e voltou atrás, fez o plano e desistiu antes, sumiu sem responder, está em teste vencendo, suspensa ou cancelada — tudo monitorado aqui, com rechamada agendada, canal que ela aceita e histórico de cada toque. É assim que a venda que escapou volta.</p></div><button type="button" disabled title="A API de marketing ainda não está disponível."><Megaphone size={16} strokeWidth={2} />Registrar oportunidade</button></header>
          <div className="platform-workspace-kpis"><article><span>Oportunidades</span><strong>—</strong><small>Sem fonte de dados conectada</small></article><article><span>Retornos agendados</span><strong>—</strong><small>Sem cadência configurada</small></article><article><span>Respostas</span><strong>—</strong><small>Sem canal integrado</small></article><article><span>Consentimentos registrados</span><strong>—</strong><small>Não fornecido pela API</small></article></div>
          <div className="platform-workspace-panel"><header><div><h3>Fila de remarketing</h3><p>Próximos contatos e histórico de resposta</p></div><span className="platform-state">Aguardando integração</span></header><div className="platform-workspace-empty"><Megaphone size={20} strokeWidth={2} /><strong>Não há uma fila comercial conectada</strong><span>Campanhas, contatos e mensagens não serão simulados. A tela será alimentada após a integração com o serviço de marketing.</span></div></div>
        </section> : null}
        {section === "team" ? <section className="platform-section platform-page-workspace">
          <header><div><span className="platform-eyebrow">GOVERNANÇA DE ACESSO</span><h2>Equipe da Plataforma</h2><p className="platform-section-intro">Quem trabalha com a gente tem cadastro próprio: nome + código identificador vinculado ao Google Authenticator, e-mail temporário gerado desse código e só as empresas e funções do nível dela. O administrador geral continua sempre com a gente.</p></div><button type="button" disabled title="A API de equipe da Plataforma ainda não está disponível."><Users size={16} strokeWidth={2} />Cadastrar pessoa</button></header>
          <div className="platform-workspace-kpis"><article><span>Pessoas ativas</span><strong>—</strong><small>Consulta de equipe indisponível</small></article><article><span>Convites pendentes</span><strong>—</strong><small>Convites não são gerenciados pela API</small></article><article><span>Authenticator</span><strong>—</strong><small>Estado não informado</small></article><article><span>Sessões</span><strong>—</strong><small>Revogação indisponível</small></article></div>
          <div className="platform-workspace-panel"><header><div><h3>Pessoas e níveis</h3><p>Ações administrativas exigem serviço de identidade da Plataforma.</p></div></header><div className="platform-workspace-empty"><ShieldCheck size={20} strokeWidth={2} /><strong>Gestão de equipe não conectada</strong><span>Não serão exibidos usuários de demonstração. Criação, alteração de nível, MFA e revogação ficam bloqueados até a API existir.</span></div></div>
        </section> : null}
        {section === "notifications" ? <section className="platform-section platform-page-workspace">
          <header><div><span className="platform-eyebrow">CENTRAL DA PLATAFORMA</span><h2>Notificações</h2><p className="platform-section-intro">Alertas e tarefas destinadas à sua sessão.</p></div><button type="button" disabled title="A API de notificações da Plataforma ainda não está disponível.">Marcar todas como lidas</button></header>
          <div className="platform-workspace-toolbar"><button type="button" className="is-current" disabled>Todas</button><button type="button" disabled>Não lidas</button><button type="button" disabled>Críticas</button><select aria-label="Filtrar notificações" disabled><option>Todos os tipos</option></select></div>
          <div className="platform-workspace-panel"><div className="platform-workspace-empty"><Bell size={20} strokeWidth={2} /><strong>Central de notificações indisponível</strong><span>A API ainda não fornece notificações da Plataforma, estado de leitura ou destinos de navegação.</span></div></div>
        </section> : null}
        {section === "settings" ? <section className="platform-section platform-page-workspace">
          <header><div><span className="platform-eyebrow">PREFERÊNCIAS</span><h2>Configurações</h2><p className="platform-section-intro">Preferências deste console e integrações administrativas.</p></div></header>
          <div className="platform-workspace-columns"><article className="platform-workspace-panel"><header><div><h3>Aparência</h3><p>Tema compartilhado em todos os perfis</p></div></header><div className="platform-setting-row"><div><strong>Tema claro ativo</strong><span>Um padrão visual único com lateral azul-marinho, conteúdo claro e componentes compartilhados.</span></div><span className="platform-status-badge">Padrão do sistema</span></div></article><article className="platform-workspace-panel"><header><div><h3>Integrações e segurança</h3><p>Configurações sensíveis ficam bloqueadas sem API.</p></div></header><div className="platform-workspace-empty"><Settings size={20} strokeWidth={2} /><strong>Integrações ainda não configuradas</strong><span>O serviço de e-mail transacional e as configurações administrativas não estão conectados à API desta instalação.</span></div></article></div>
        </section> : null}
        {section === "audit" ? <section className="platform-section">
          <header><div><span className="platform-eyebrow">REGISTRO DE AÇÕES</span><h2>Auditoria da Plataforma</h2><p className="platform-section-intro">Eventos recentes registrados pelo servidor. Endereços de rede e estados sensíveis ficam ocultos.</p></div><span>{auditEvents.length} eventos</span></header>
          {auditError ? <div className="platform-error" role="alert">{auditError}</div> : null}
          {auditLoading ? <p className="platform-empty">Carregando eventos…</p> : auditEvents.length ? <div className="platform-table-wrap"><table className="platform-table"><thead><tr><th>Evento</th><th>Responsável</th><th>Empresa</th><th>Referência</th><th>Data</th></tr></thead><tbody>{auditEvents.map((event) => <tr key={event.event_id}><td><strong>{auditActionLabel(event.action)}</strong><small>{event.entity_type} · {event.action}</small></td><td>{event.operator_name ?? "Sistema"}</td><td>{event.tenant_name ?? "Plataforma"}</td><td><code>{event.entity_id ? event.entity_id.slice(0, 8) : "—"}</code></td><td>{formatDate(event.created_at)}</td></tr>)}</tbody></table></div> : <p className="platform-empty">Nenhum evento disponível para esta sessão.</p>}
        </section> : null}
        {section === "finance" ? <section className="platform-section">
          <header><div><span className="platform-eyebrow">CONTRATOS DAS EMPRESAS</span><h2>Financeiro</h2><p className="platform-section-intro">Valores de assinatura que estão cadastrados hoje; isso não representa cobrança liquidada.</p></div></header>
          <div className="platform-sales-kpis platform-finance-kpis"><article><span>Receita mensal contratada ativa</span><strong>{new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(customerTenants.filter((tenant) => tenant.subscription_status === "ACTIVE").reduce((sum, tenant) => sum + Number(tenant.monthly_price ?? 0), 0))}</strong></article><article><span>Assinaturas ativas</span><strong>{customerTenants.filter((tenant) => tenant.subscription_status === "ACTIVE").length}</strong></article><article><span>Assinaturas pendentes</span><strong>{customerTenants.filter((tenant) => tenant.subscription_status && tenant.subscription_status !== "ACTIVE").length}</strong></article></div>
          <div className="platform-table-wrap"><table className="platform-table"><thead><tr><th>Empresa</th><th>Plano</th><th>Situação</th><th>Mensalidade cadastrada</th><th>Desconto</th></tr></thead><tbody>{customerTenants.map((tenant) => <tr key={tenant.tenant_id}><td><strong>{tenant.display_name}</strong><small>{tenant.slug}</small></td><td>{tenant.plan_name ?? "Sem plano"}</td><td>{subscriptionStatusLabel(tenant.subscription_status)}</td><td>{new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(Number(tenant.monthly_price ?? 0))}</td><td>{Number(tenant.discount_percent ?? 0).toLocaleString("pt-BR")} %</td></tr>)}</tbody></table></div>
          <p className="platform-api-gap"><CreditCard size={17} strokeWidth={2} />A API não tem faturas nem checkout conectado. Não é possível gerar uma cobrança ou afirmar que os valores foram pagos.</p>
        </section> : null}
        {section === "permissions" ? <section className="platform-section">
          <header><div><span className="platform-eyebrow">LIMITES DOS PLANOS</span><h2>Permissões por plano</h2><p className="platform-section-intro">Catálogo e limites comerciais efetivamente configurados nos planos.</p></div><span>{permissionViewCatalog.length} permissões no catálogo</span></header>
          {permissionViewError ? <div className="platform-error" role="alert">{permissionViewError}</div> : null}
          {permissionViewLoading ? <p className="platform-empty">Carregando catálogo e políticas…</p> : <div className="platform-plan-grid">{plans.map((plan) => { const policy = permissionViewPolicies[plan.plan_id]; const enabled = policy?.permissoes === null ? permissionViewCatalog.length : policy?.permissoes?.length ?? 0; return <article key={plan.plan_id}><div><strong>{plan.name}</strong><span>{plan.code} · {planStatusLabel(plan.status)}</span></div><b>{enabled} de {permissionViewCatalog.length} permissões</b><p>{policy?.personalizavel ? "A empresa pode personalizar os perfis dentro deste limite." : "As permissões dos perfis não são personalizáveis neste plano."}</p><button type="button" className="platform-link-button" onClick={() => { setSection("plans"); openPlanEditor(plan); }}>Revisar plano e permissões</button></article>; })}</div>}
          {!plans.length && !permissionViewLoading ? <p className="platform-empty">Nenhum plano está disponível para consulta.</p> : null}
        </section> : null}
        {section === "updates" ? <section className="platform-section"><header><div><span className="platform-eyebrow">VERSÃO DO CONSOLE</span><h2>Atualizações 2.0.0</h2></div></header><article className="platform-update-card"><Rocket size={22} strokeWidth={2} /><div><strong>Plataforma 2.0.0 · interface em preparação</strong><p>A API atual não fornece manifesto de versões nem fluxo de publicação. Esta tela não altera versões nem inicia uma atualização.</p></div><span className="platform-state">Sem manifesto</span></article></section> : null}
        {section === "companies" ? <section className="platform-section">
          <header>
            <div>
              <span className="platform-eyebrow">CARTEIRA DE CLIENTES</span>
              <h2>Cadastro de empresas</h2>
              <p className="platform-section-intro">Cadastre empresas e gerencie o acesso inicial de cada responsável de TI.</p>
            </div>
            <div className="platform-header-actions">
              <span>{customerTenants.length} cadastradas</span>
              <button type="button" disabled={session.development || saving || !plans.some((plan) => plan.status === "ACTIVE")} onClick={() => setCompanyEditorOpen(true)}>Nova empresa</button>
            </div>
          </header>
          <div className="platform-company-list">
            {customerTenants.map((tenant) => {
              const modules = metricsByTenant.get(tenant.tenant_id) ?? [];
              const state = companyState(modules);
              const calls = modules.reduce((sum, item) => sum + item.calls, 0);
              const errors = modules.reduce((sum, item) => sum + item.serverErrors, 0);
              const subscriptionActive = tenant.subscription_status === "ACTIVE";
              return <article className="platform-company-card" key={tenant.tenant_id}>
                <header className="platform-company-card__header">
                  <div><h3>{tenant.display_name}</h3><span>{tenant.slug} · {tenantEnvironmentLabel(tenant.environment)}</span></div>
                  <span className={`platform-company-status ${tenant.tenant_status === "ACTIVE" ? "is-active" : ""}`}>Empresa {tenantStatusLabel(tenant.tenant_status).toLocaleLowerCase("pt-BR")}</span>
                </header>
                <div className="platform-company-card__details">
                  <section><span>Plano</span><strong>{tenant.plan_name ?? "Nenhum plano"}</strong><small>{subscriptionActive ? "Assinatura ativa" : subscriptionStatusLabel(tenant.subscription_status)}</small></section>
                  <section><span>Primeiro acesso</span><strong>{tenant.initial_admin_created ? "TI configurado" : "Pendente"}</strong><small>{tenant.initial_admin_created ? "Administrador da empresa" : "Crie o usuário TI para iniciar a configuração"}</small></section>
                  <section><span>Saúde do sistema</span><strong className={`platform-state-text platform-state-text--${state.tone}`}>{state.label}</strong><small>{modules.length} módulos · {calls} requisições · {errors} erros</small></section>
                  <section><span>Contrato</span><strong>{tenant.monthly_price == null ? "—" : new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(Number(tenant.monthly_price))}</strong><small>{tenant.discount_percent ?? 0}% desconto · {tenant.implementation_days ?? 0} dias de implantação</small></section>
                </div>
                <footer className="platform-company-card__actions">
                  <button type="button" disabled={session.development} onClick={() => openTenantPlan(tenant)}>{subscriptionActive ? "Gerenciar plano" : "Ativar plano"}</button>
                  <button type="button" disabled={session.development || saving || tenant.tenant_status === 'ARCHIVED'} onClick={() => setStatusTenant(tenant)}>{tenant.tenant_status === 'ACTIVE' ? 'Desativar empresa' : 'Reativar empresa'}</button>
                  {!tenant.initial_admin_created ? <button type="button" className="platform-secondary-button" disabled title="Bloqueado até o envio seguro da credencial por e-mail estar configurado.">Primeiro acesso TI indisponível</button> : null}
                  {tenant.initial_admin_created ? <button type="button" className="platform-secondary-button" disabled title="Redefinição requer token confirmado e entrega direta por e-mail, ainda não disponível nesta API.">Redefinição segura indisponível</button> : null}
                </footer>
              </article>;
            })}
            {customerTenants.length === 0 ? (
              <p className="platform-empty">Nenhuma empresa cadastrada.</p>
            ) : null}
          </div>
          <p className="platform-footnote">
            Telemetria de latência e erros HTTP dos últimos 15 minutos, mantida
            em memória no processo atual da API.
          </p>
        </section> : null}
        {section === "support" ? <section className="platform-section">
          <header>
            <div>
              <span className="platform-eyebrow">ATENDIMENTO TÉCNICO</span>
              <h2>Chamados das empresas</h2>
            </div>
            <span>{requests.length} registros recentes</span>
          </header>
          <div className="platform-support-list">
            {requests.map((item) => (
              <article className="platform-support-row" key={item.request_id}>
                <div className="platform-support-row__main">
                  <div>
                    <strong>{item.summary}</strong>
                    <span>
                      {item.tenant_name} · {item.module} · {item.topic}
                    </span>
                    <span className="platform-support-row__ownership">
                      Estado: {item.status === "OPEN" ? "Aberto" : item.status === "IN_PROGRESS" ? "Em análise" : item.status === "WAITING_CUSTOMER" ? "Aguardando empresa" : item.status === "RESOLVED" ? "Resolvido" : "Encerrado"}
                      {" · "}Equipe responsável: Plataforma
                      {" · "}SLA: não configurado
                    </span>
                  </div>
                  <p>
                    {item.technical_context ||
                      "Sem contexto técnico adicional."}
                  </p>
                  <SupportAttachments token={session.token} items={item.attachments} />
                  <form className="platform-support-reply" onSubmit={(event) => {
                    event.preventDefault();
                    const form = event.currentTarget;
                    const message = new FormData(form).get("response_note");
                    if (typeof message !== "string" || !message.trim()) return;
                    setRespondingRequestId(item.request_id);
                    void changeRequestStatus(item, item.status === "OPEN" ? "IN_PROGRESS" : item.status, item.scheduled_at, item.service_mode ?? "REMOTE", message.trim())
                      .then((saved) => { if (saved) form.reset(); })
                      .finally(() => setRespondingRequestId(null));
                  }}>
                    <label>Resposta visível para a empresa<textarea name="response_note" rows={3} defaultValue={item.response_note ?? ""} maxLength={4000} placeholder="Registre a orientação ou atualização do atendimento…" disabled={session.development || item.status === "CLOSED"} /></label>
                    {item.responded_at ? <small>Última resposta enviada · {formatDate(item.responded_at)}</small> : null}
                    <button type="submit" disabled={session.development || item.status === "CLOSED" || respondingRequestId !== null}>{respondingRequestId === item.request_id ? "Enviando…" : "Enviar resposta"}</button>
                  </form>
                  <small>
                    {formatDate(item.created_at)} · referência{" "}
                    {item.request_id_header || item.request_id.slice(0, 8)}
                  </small>
                </div>
                <select
                  aria-label={`Status do chamado ${item.summary}`}
                  value={item.status}
                  disabled={
                    session.development ||
                    loading ||
                    ["CLOSED"].includes(item.status)
                  }
                  onChange={(event) =>
                    void changeRequestStatus(
                      item,
                      event.target.value as PlatformSupportRequest["status"],
                    )
                  }
                >
                  <option value="OPEN">Aberto</option>
                  <option value="IN_PROGRESS">Em análise</option>
                  <option value="WAITING_CUSTOMER">Aguardando empresa</option>
                  <option value="RESOLVED">Resolvido</option>
                  <option value="CLOSED">Encerrado</option>
                </select>
                <div className="platform-schedule">
                  <label>Agendar<input type="datetime-local" defaultValue={item.scheduled_at ? new Date(new Date(item.scheduled_at).getTime() - new Date(item.scheduled_at).getTimezoneOffset() * 60000).toISOString().slice(0,16) : ""} disabled={session.development} onBlur={(event) => { const date = event.target.value; if (date) void changeRequestStatus(item, "IN_PROGRESS", new Date(date).toISOString(), item.service_mode ?? "REMOTE"); }} /></label>
                  <label>Atendimento<select value={item.service_mode ?? "REMOTE"} disabled={session.development} onChange={(event) => void changeRequestStatus(item, item.status, item.scheduled_at, event.target.value as "REMOTE" | "ONSITE")}><option value="REMOTE">Remoto</option><option value="ONSITE">Presencial</option></select></label>
                  {item.scheduled_at ? <small>Agendado: {formatDate(item.scheduled_at)}</small> : null}
                </div>
              </article>
            ))}
            {requests.length === 0 ? (
              <p className="platform-empty">Nenhum chamado recente.</p>
            ) : null}
          </div>
          <section className="platform-faq-section" aria-labelledby="platform-faq-title">
            <header><div><span className="platform-eyebrow">BASE DE ATENDIMENTO</span><h3 id="platform-faq-title">Perguntas frequentes</h3></div></header>
            <div className="platform-faq">
              <details><summary>Como acompanho um chamado?</summary><p>Atualize o status no próprio registro. O histórico e os anexos ficam vinculados à empresa e ao chamado.</p></details>
              <details><summary>Quem decide se o atendimento será remoto ou presencial?</summary><p>A equipe da plataforma avalia o caso e combina a forma de atendimento com a empresa.</p></details>
              <details><summary>Como habilito módulos para uma empresa?</summary><p>Em Planos e módulos, selecione a empresa, abra o contrato e ajuste os módulos habilitados.</p></details>
            </div>
          </section>
        </section> : null}
        {section === "plans" || section === "modules" ? <section className="platform-section">
          <header><div><span className="platform-eyebrow">CATÁLOGO E DINHEIRO</span><h2>{section === "plans" ? "Planos" : "Módulos e integrações"}</h2></div>{section === "plans" ? <div className="platform-header-actions"><button type="button" disabled={session.development} onClick={() => openPlanEditor(null, "COMPLETE")}>Criar plano completo</button><button type="button" className="platform-secondary-button" disabled={session.development} onClick={() => openPlanEditor(null, "CUSTOM")}>Plano personalizado</button></div> : null}</header>
          {section === "modules" ? <section className="platform-catalog-card"><header><div><span className="platform-eyebrow">CATÁLOGO COMERCIAL REAL</span><h3>Módulos disponíveis</h3></div><span>{features.length} módulos cadastrados</span></header><div className="platform-table-wrap"><table className="platform-table"><thead><tr><th>Módulo</th><th>Código</th><th>Descrição</th><th>Empresas contratantes</th></tr></thead><tbody>{features.map((feature) => <tr key={feature.code}><td><strong>{feature.name}</strong><small>{feature.module}</small></td><td><code>{feature.code}</code></td><td>{feature.description || "Sem descrição cadastrada."}</td><td>{customerTenants.filter((tenant) => tenant.feature_codes.includes(feature.code)).length}</td></tr>)}</tbody></table></div><article className="platform-integration-card"><Blocks size={19} strokeWidth={2} /><div><strong>VORQIX Agro</strong><p>Integração futura. Não há conector nem estado de sincronização registrado na API atual.</p></div><span className="platform-state">Não conectada</span></article></section> : null}
          <section className="platform-module-health" aria-labelledby="platform-module-health-title">
            <header><div><span className="platform-eyebrow">OBSERVAÇÃO TÉCNICA · ÚLTIMOS 15 MINUTOS</span><h3 id="platform-module-health-title">Saúde dos módulos</h3></div><span>{moduleHealth.length} módulos com amostras</span></header>
            <p className="platform-module-health__note"><strong>Backups armazenados:</strong> {formatBytes(backupStorage.reduce((sum, item) => sum + Number(item.bytes_total || 0), 0))} em {backupStorage.reduce((sum, item) => sum + item.backups_count, 0).toLocaleString('pt-BR')} cópias. A leitura usa o tamanho registrado dos objetos concluídos/verificados; última cópia: {formatDate(backupStorage.map((item) => item.latest_backup_at).filter((value): value is string => Boolean(value)).sort().at(-1))}.</p>
            {moduleHealth.length ? <div className="platform-table-wrap"><table className="platform-table"><thead><tr><th>Módulo</th><th>Empresas com atividade</th><th>Requisições</th><th>Maior p95</th><th>Erros</th><th>Estado</th></tr></thead><tbody>{moduleHealth.map((item) => <tr key={item.module}><td><strong>{moduleHealthLabel(item.module)}</strong><small>Média ponderada {item.weightedAverageMs.toLocaleString("pt-BR")} ms · {item.deniedRequests} acessos negados</small></td><td>{item.tenantIds.size}</td><td>{item.calls.toLocaleString("pt-BR")}</td><td>{item.maxP95Ms.toLocaleString("pt-BR")} ms</td><td>{item.serverErrors.toLocaleString("pt-BR")}</td><td><span className={`platform-state platform-state--${item.state === "CRITICAL" ? "critical" : item.state === "WARNING" ? "warning" : item.state === "HEALTHY" ? "healthy" : "neutral"}`}>{item.state === "CRITICAL" ? "Crítico" : item.state === "WARNING" ? "Atenção" : item.state === "HEALTHY" ? "Saudável" : "Poucos dados"}</span></td></tr>)}</tbody></table></div> : <p className="platform-empty">Ainda não há requisições observadas para os módulos. A telemetria aparece quando as empresas usam o sistema.</p>}
            <p className="platform-module-health__note">A telemetria é agregada por módulo a partir das requisições das empresas. O p95 exibido é o maior p95 observado entre elas.</p>
          </section>
          <div className="platform-plan-company">
            <label>Empresa<select value={selectedPlanTenantId || customerTenants[0]?.tenant_id || ""} onChange={(event) => setSelectedPlanTenantId(event.target.value)} disabled={!customerTenants.length}><option value="" disabled>Selecione uma empresa</option>{customerTenants.map((tenant) => <option key={tenant.tenant_id} value={tenant.tenant_id}>{tenant.display_name}</option>)}</select></label>
            {(() => {
              const tenant = customerTenants.find((item) => item.tenant_id === (selectedPlanTenantId || customerTenants[0]?.tenant_id));
              if (!tenant) return <p className="platform-empty">Cadastre uma empresa para consultar contratos e módulos.</p>;
              const tenantModules = metricsByTenant.get(tenant.tenant_id) ?? [];
              const state = companyState(tenantModules);
              const activeCodes = new Set(tenant.feature_codes);
              return <article className="platform-selected-contract">
                <div className="platform-selected-contract__heading"><div><span>PLANO DA EMPRESA</span><h3>{tenant.plan_name ?? "Nenhum plano ativo"}</h3></div><span className={`platform-company-status ${tenant.subscription_status === "ACTIVE" ? "is-active" : ""}`}>{tenant.subscription_status ?? "Sem assinatura"}</span></div>
                <div className="platform-selected-contract__metrics"><div><span>Saúde observada</span><strong className={`platform-state-text platform-state-text--${state.tone}`}>{state.label}</strong></div><div><span>Módulos monitorados</span><strong>{tenantModules.length}</strong></div><div><span>Requisições recentes</span><strong>{tenantModules.reduce((sum, item) => sum + item.calls, 0)}</strong></div><div><span>Erros recentes</span><strong>{tenantModules.reduce((sum, item) => sum + item.serverErrors, 0)}</strong></div></div>
                <div className="platform-selected-modules"><h4>Módulos contratados</h4>{features.length ? <ul>{features.map((feature) => { const active = activeCodes.has(feature.code); return <li key={feature.code}><span>{feature.name}</span><strong className={active ? "is-active" : "is-inactive"}>{active ? "Ativo" : "Inativo"}</strong></li>; })}</ul> : <p>Os módulos serão exibidos quando o catálogo carregar.</p>}</div>
                <footer><span>{tenant.initial_admin_created ? "Acesso TI configurado" : "Primeiro acesso TI pendente"}</span><button type="button" disabled={session.development} onClick={() => openTenantPlan(tenant)}>{tenant.subscription_id ? "Gerenciar plano e módulos" : "Ativar plano"}</button></footer>
              </article>;
            })()}
          </div>
          <div className="platform-plan-grid">{plans.map(plan => <article key={plan.plan_id}><div><strong>{plan.name}</strong><span>{plan.code} · {planStatusLabel(plan.status)}</span></div><b>{new Intl.NumberFormat("pt-BR", { style:"currency", currency:"BRL" }).format(Number(plan.monthly_price))}/mês</b><p>{plan.description || "Sem descrição."}</p><small>{plan.features.map(feature => feature.name).join(" · ") || "Sem módulos incluídos"}</small><button type="button" className="platform-link-button" disabled={session.development} onClick={() => openPlanEditor(plan)}>Editar plano</button></article>)}</div>
          {!plans.length ? <p className="platform-empty">Nenhum plano cadastrado. Use “Criar plano completo” para preparar o pacote com todos os módulos da demonstração.</p> : null}
        </section> : null}

      </div>
      {statusTenant ? <div className="platform-modal-backdrop"><section className="platform-editor" role="dialog" aria-modal="true" aria-labelledby="company-status-title"><header><h2 id="company-status-title">{statusTenant.tenant_status === 'ACTIVE' ? 'Desativar empresa' : 'Reativar empresa'}</h2></header><p><strong>{statusTenant.display_name}</strong></p>{error ? <p className="platform-error" role="alert">{error}</p> : null}<p>{statusTenant.tenant_status === 'ACTIVE' ? 'Os usuários perderão o acesso ao ambiente. Os dados e o contrato serão preservados.' : 'O acesso ao ambiente será liberado conforme as permissões e o contrato existentes.'}</p><footer><button type="button" disabled={saving} onClick={() => setStatusTenant(null)}>Cancelar</button><button type="button" className="platform-primary" disabled={saving} onClick={() => void changeTenantStatus()}>{saving ? 'Salvando…' : 'Confirmar'}</button></footer></section></div> : null}
      {editingTenant ? <div className="platform-modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) openTenantPlan(null); }}><form key={editingTenant.tenant_id} className="platform-editor" onSubmit={(event) => void saveTenant(event)}><header><div><span className="platform-eyebrow">CONTRATO DA EMPRESA</span><h2>Ativar ou alterar plano</h2></div><button type="button" onClick={() => openTenantPlan(null)}>Fechar</button></header><label>Empresa<select value={editingTenant.tenant_id} onChange={(event) => { const selected = customerTenants.find((tenant) => tenant.tenant_id === event.target.value); if (selected) openTenantPlan(selected); }} required>{customerTenants.map((tenant) => <option key={tenant.tenant_id} value={tenant.tenant_id}>{tenant.display_name}</option>)}</select></label><label>Plano<select name="plan_id" defaultValue={plans.find(plan => plan.code === editingTenant.plan_code)?.plan_id ?? plans.find(plan => plan.status === "ACTIVE")?.plan_id ?? ""} onChange={(event) => { const selected = plans.find((plan) => plan.plan_id === event.target.value); setContractFeatureCodes(selected?.features.map((feature) => feature.code) ?? []); }} required>{plans.filter(plan => plan.status === "ACTIVE").map(plan => <option key={plan.plan_id} value={plan.plan_id}>{plan.name}</option>)}</select></label><label>Status da assinatura<select name="status" defaultValue={editingTenant.subscription_status ?? "ACTIVE"}>{["TRIAL","ACTIVE","PAST_DUE","SUSPENDED","CANCELLED","EXPIRED"].map(status => <option key={status}>{status}</option>)}</select></label><div className="platform-form-grid"><label>Valor mensal (R$)<input name="monthly_price" type="number" min="0" step="0.01" defaultValue={Number(editingTenant.monthly_price ?? 0)} required /></label><label>Desconto (%)<input name="discount_percent" type="number" min="0" max="100" step="0.01" defaultValue={Number(editingTenant.discount_percent ?? 0)} required /></label><label>Implantação (dias)<input name="implementation_days" type="number" min="0" max="3650" step="1" defaultValue={editingTenant.implementation_days ?? 0} required /></label></div><fieldset><legend>Módulos habilitados</legend><div className="platform-module-grid">{features.map(feature => <label key={feature.code}><input type="checkbox" name="feature_codes" value={feature.code} checked={contractFeatureCodes.includes(feature.code)} onChange={(event) => setContractFeatureCodes((current) => event.target.checked ? [...new Set([...current, feature.code])] : current.filter((code) => code !== feature.code))} />{feature.name}</label>)}</div><small>A seleção inicial acompanha o plano. Você pode ajustar os módulos contratados antes de salvar.</small></fieldset><footer><button type="button" onClick={() => openTenantPlan(null)}>Cancelar</button><button className="platform-primary" type="submit" disabled={saving || !plans.some(plan => plan.status === "ACTIVE")}>{saving ? "Salvando…" : "Salvar contrato"}</button></footer></form></div> : null}
      {companyEditorOpen ? <div className="platform-modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setCompanyEditorOpen(false); }}><form className="platform-editor" onSubmit={(event) => void createTenant(event)}><header><div><span className="platform-eyebrow">CADASTRO</span><h2>Nova empresa</h2></div><button type="button" onClick={() => setCompanyEditorOpen(false)}>Fechar</button></header><label>Nome da empresa<input name="display_name" minLength={2} maxLength={120} value={companyName} onChange={(event) => { const next = event.target.value; setCompanyName(next); setCompanySlug(generatedTenantSlug(next)); }} required autoFocus /></label><label>Razão social<input name="legal_name" minLength={2} maxLength={160} required /></label><label>CNPJ (opcional)<input name="tax_identifier" maxLength={32} /></label><label>Identificador do ambiente<input name="slug" pattern="[a-z0-9]+(?:-[a-z0-9]+)*" minLength={3} maxLength={80} value={companySlug} onChange={(event) => setCompanySlug(event.target.value.toLowerCase())} required /><small>Endereço técnico gerado pelo nome e usado para abrir o ambiente.</small></label><p className="platform-footnote">Depois do cadastro, use as ações da empresa para ativar o plano e gerar o acesso TI.</p><footer><button type="button" onClick={() => setCompanyEditorOpen(false)}>Cancelar</button><button className="platform-primary" type="submit" disabled={saving}>{saving ? "Cadastrando…" : "Cadastrar empresa"}</button></footer></form></div> : null}
      {salesOpportunityEditorOpen ? <div className="platform-modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !saving) setSalesOpportunityEditorOpen(false); }}><form className="platform-editor platform-sales-opportunity-editor" onSubmit={(event) => void createSalesOpportunity(event)}><header><div><span className="platform-eyebrow">VENDA E EMPRESAS</span><h2>Registrar solicitação</h2></div><button type="button" disabled={saving} onClick={() => setSalesOpportunityEditorOpen(false)}>Fechar</button></header><div className="platform-form-grid"><label>Empresa<input name="company_name" minLength={2} maxLength={160} required autoFocus /></label><label>Contato<input name="contact_name" minLength={2} maxLength={120} required /></label><label>E-mail<input name="contact_email" type="email" maxLength={254} /></label><label>Cidade<input name="city" maxLength={120} /></label><label>Estado<input name="state_code" pattern="[A-Za-z]{2}" maxLength={2} /></label><label>Plano de interesse<input name="plan_name" maxLength={100} /></label><label>Receita prevista (R$/mês)<input name="monthly_revenue" type="number" min="0" max="100000000" step="0.01" defaultValue="0" required /></label><label>Usuários<input name="user_count" type="number" min="0" max="1000000" defaultValue="0" required /></label><label>Equipamentos<input name="equipment_count" type="number" min="0" max="10000000" defaultValue="0" required /></label></div><label>Resumo<textarea name="summary" maxLength={4000} rows={3} /></label><footer><button type="button" disabled={saving} onClick={() => setSalesOpportunityEditorOpen(false)}>Cancelar</button><button className="platform-primary" type="submit" disabled={saving}>{saving ? "Salvando…" : "Registrar solicitação"}</button></footer></form></div> : null}
      {planEditorOpen ? <div className="platform-modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !saving) setPlanEditorOpen(false); }}><form className="platform-editor" onSubmit={(event) => void savePlan(event)}>
        <header><div><span className="platform-eyebrow">CATÁLOGO COMERCIAL</span><h2>{editingPlan ? "Editar plano" : "Criar plano"}</h2></div><button type="button" disabled={saving} onClick={() => setPlanEditorOpen(false)}>Fechar</button></header>
        {!editingPlan ? <label>Modelo inicial<select value={planPreset} onChange={(event) => applyPlanPreset(event.target.value as PlanPreset)} disabled={saving}>{Object.entries(PLAN_PRESET_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select><small>Preenche um rascunho. Revise módulos, funções e valor antes de ativar o plano.</small></label> : null}
        <label>Nome que aparece para a empresa<input name="name" minLength={2} maxLength={100} value={planName} onChange={(event) => { const nextName = event.target.value; setPlanName(nextName); if (!planCodeTouched) setPlanCode(generatedPlanCode(nextName)); }} required /></label>
        <div className="platform-form-grid"><label>Código interno do plano<input name="code" pattern="[A-Za-z0-9_-]{2,40}" value={planCode} onChange={(event) => { setPlanCode(event.target.value.toUpperCase()); setPlanCodeTouched(true); }} required /></label><label>Valor mensal de referência (R$)<input name="monthly_price" type="number" min="0" step="0.01" value={planPrice} onChange={(event) => setPlanPrice(event.target.value)} required /><small>Defina o valor comercial. Os modelos não estabelecem preços.</small></label><label>Status do plano<select name="status" value={planStatus} onChange={(event) => setPlanStatus(event.target.value as PlatformPlan["status"])}>{["DRAFT","ACTIVE","RETIRED"].map(status => <option key={status} value={status}>{status === "DRAFT" ? "Rascunho" : status === "ACTIVE" ? "Ativo" : "Retirado"}</option>)}</select></label></div>
        <label>Descrição<textarea name="description" maxLength={1000} rows={3} value={planDescription} onChange={(event) => setPlanDescription(event.target.value)} /></label>
        <fieldset><legend>Módulos incluídos</legend><div className="platform-module-grid">{features.map((feature) => <label key={feature.code}><input type="checkbox" name="feature_codes" value={feature.code} checked={planFeatureCodes.includes(feature.code)} onChange={(event) => setPlanFeatureCodes((current) => event.target.checked ? [...new Set([...current, feature.code])] : current.filter((code) => code !== feature.code))} />{feature.name}</label>)}</div></fieldset>
        {error ? <p className="platform-plan-policy-error" role="alert">{error}</p> : null}
        <fieldset className="platform-plan-permissions"><legend>Funções disponíveis para a empresa</legend><p>Define o limite do plano. A contratação não liga permissões de usuários: o TI continua distribuindo os acessos por perfil.</p>
          <label className="platform-plan-customization"><input type="checkbox" checked={planPersonalizable} onChange={(event) => setPlanPersonalizable(event.target.checked)} />Permitir que o TI personalize as permissões dos perfis</label>
          {planPolicyLoading ? <p role="status">Carregando funções…</p> : planPolicyError ? <p className="platform-plan-policy-error" role="alert">{planPolicyError} Feche e abra o editor para tentar novamente.</p> : <>
            <label>Buscar função<input type="search" value={planPermissionSearch} onChange={(event) => setPlanPermissionSearch(event.target.value)} placeholder="Ex.: criar checklist, ler QR Code" /></label>
            {planPermissionGroups.map(({ group, items }) => <section key={group} className="platform-plan-permission-group"><h3>{group}</h3>{items.map((item) => {
              const available = !item.feature || planFeatureCodes.includes(item.feature);
              const allowed = available && (planPermissionCodes === null || planPermissionCodes.includes(item.id));
              const dependencies = item.dependencias.map((id) => permissionCatalog.find((dependency) => dependency.id === id)?.nome || id);
              return <article key={item.id} className="platform-plan-permission"><div><strong>{item.nome}</strong>{item.critico ? <small className="platform-plan-critical">Ação sensível</small> : null}<details><summary title="O que esta função afeta">?</summary><p>{item.impacto}</p>{dependencies.length ? <p>Depende de: {dependencies.join(", ")}.</p> : null}</details><small>{item.acao}{!available ? " · Módulo não incluído no plano" : ""}</small>{changedPlanPermissions.includes(item.id) ? <small role="status">Ao salvar, esta função ficará {allowed ? "disponível no plano" : "indisponível no plano"}. {item.impacto}</small> : null}</div><label className={`platform-plan-switch${allowed ? " is-on" : ""}`}><input type="checkbox" checked={allowed} disabled={!available || saving} aria-label={`${item.nome}: ${allowed ? "ON" : "OFF"}`} onChange={(event) => togglePlanPermission(item.id, event.target.checked)} /><span>{allowed ? "ON" : "OFF"}</span></label></article>})}</section>)}
            {!planPermissionGroups.length ? <p>Nenhuma função corresponde à busca.</p> : null}
          </>}
        </fieldset>
        <footer><button type="button" disabled={saving} onClick={() => setPlanEditorOpen(false)}>Cancelar</button><button className="platform-primary" type="submit" disabled={saving || planPolicyLoading || Boolean(planPolicyError)}>{saving ? "Salvando…" : "Salvar plano"}</button></footer>
      </form></div> : null}
      </div>
      {specificationOpen ? <div className="platform-modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setSpecificationOpen(false); }}><section className="platform-editor platform-specification-dialog" role="dialog" aria-modal="true" aria-labelledby="platform-specification-title">
        <header><div><span className="platform-eyebrow">FONTE DA VERDADE VISUAL</span><h2 id="platform-specification-title">Especificação da Plataforma 2.0</h2></div><button type="button" aria-label="Fechar" onClick={() => setSpecificationOpen(false)}><X size={17} strokeWidth={2} /></button></header>
        <p>Mockup funcional v7 aprovado em 19/12/2026. A especificação define os textos, medidas, tokens e fluxos do console.</p>
        <div className="platform-specification-actions">
          <button type="button" onClick={() => void copyPlatformSpecification()}><span><Copy size={16} strokeWidth={2} />Copiar especificação para o Codex</span><ChevronRight size={16} strokeWidth={2} /></button>
          <a href="/vorqix-plataforma-2.0-especificacao.md" download><span><Download size={16} strokeWidth={2} />Baixar especificação (.md)</span><ChevronRight size={16} strokeWidth={2} /></a>
          <a href="/vorqix-plataforma-2.0-guia-visual.html" download><span><Download size={16} strokeWidth={2} />Baixar guia visual (HTML p/ PDF)</span><ChevronRight size={16} strokeWidth={2} /></a>
        </div>
        <footer><button className="platform-primary" type="button" onClick={() => setSpecificationOpen(false)}>Fechar</button></footer>
      </section></div> : null}
    </main>
  );
}
