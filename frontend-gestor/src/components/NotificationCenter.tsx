import { useCallback, useEffect, useMemo, useState } from "react";
import { workLabels } from "../../../frontend/src/components/sharedWorkModel";
import {
  createGestorStopTreatment,
  getGestorNotifications,
  getGestorOverview,
  isGestorAuthenticationError,
  markGestorNotificationRead,
} from "../services/api/gestor";
import type { GestorNotification, GestorOverview } from "../types/gestor";
import {
  filterNotificationsForProfile,
  isNotificationActionableForProfile,
  isOperationalOccurrenceNotification,
} from "./notificationPolicy";
import { useAutoRefresh } from "../hooks/useAutoRefresh";
import { usesNodeApi } from "../services/api/config";
import { ApiRequestError } from "../services/api/client";
import { getAdminMonitoring } from "../services/api/governance";
import type { AdminMonitoringState } from "../types/governance";
import {
  AlertIcon,
  BellIcon,
  CheckIcon,
  ChevronRightIcon,
  SearchIcon,
} from "./Icons";

type NotificationAudience = "manager" | "admin";
type NotificationScope = "unread" | "today" | "critical" | "all";
type NotificationCategory = "all" | "technical" | "operation" | "system";
const NOTIFICATION_ACCESS_MESSAGE = 'A consulta de avisos está desativada neste perfil. Solicite ao TI a permissão “Consultar avisos”, na categoria Avisos.';

interface NotificationCenterProps {
  moduleUpdates?: readonly { id: string; label: string; area?: string }[];
  onOpenModule?: (id: string) => void;
  onOpenModules?: () => void;
  pcmWorkspace?: boolean;
  open: boolean;
  canRead?: boolean;
  audience?: NotificationAudience;
  profile?: string;
  onClose: () => void;
  onOpenNotification: (
    notification: GestorNotification,
  ) => void | Promise<void>;
  onUnreadChange: (count: number) => void;
  onSessionExpired: () => void;
}

interface NotificationMetadata {
  category: Exclude<NotificationCategory, "all">;
  typeLabel: string;
  actionLabel: string;
  entityLabel: string;
  actionable: boolean;
}

function upper(value: unknown): string {
  return String(value ?? "")
    .trim()
    .toLocaleUpperCase("pt-BR");
}

function formatDate(value?: string): string {
  if (!value) return "Agora";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat("pt-BR", {
    dateStyle: "short",
    timeStyle: "short",
  }).format(date);
}

function relativeTime(value?: string): string {
  if (!value) return "agora";
  const time = new Date(value).getTime();
  if (!Number.isFinite(time)) return formatDate(value);
  const elapsedMinutes = Math.max(0, Math.floor((Date.now() - time) / 60_000));
  if (elapsedMinutes < 1) return "agora";
  if (elapsedMinutes < 60) return `há ${elapsedMinutes} min`;
  const hours = Math.floor(elapsedMinutes / 60);
  if (hours < 24) return `há ${hours} h`;
  const days = Math.floor(hours / 24);
  return `há ${days} dia${days === 1 ? "" : "s"}`;
}

function isToday(value?: string): boolean {
  if (!value) return true;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return false;
  const today = new Date();
  return (
    date.getFullYear() === today.getFullYear() &&
    date.getMonth() === today.getMonth() &&
    date.getDate() === today.getDate()
  );
}

function isUnread(notification: GestorNotification): boolean {
  return upper(notification.status) === "NAO_LIDA";
}

function isUnreadForProfile(notification: GestorNotification, profile: string): boolean {
  return isUnread(notification) && isNotificationActionableForProfile(notification, profile);
}

const priorityAliases: Record<string, string> = {
  INFORMATIVA: "INFO",
  BAIXA: "LOW",
  MEDIA: "MEDIUM",
  ALTA: "HIGH",
  CRITICA: "CRITICAL",
};

function priorityCode(value?: string): string {
  const code = upper(value).normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  return priorityAliases[code] ?? code;
}

function priorityLabel(value?: string): string {
  const code = priorityCode(value);
  if (code === "INFO") return "Informativa";
  return ["LOW", "MEDIUM", "HIGH", "CRITICAL"].includes(code) ? workLabels[code] : "";
}

function isCritical(notification: GestorNotification): boolean {
  return ["CRITICAL", "HIGH"].includes(priorityCode(notification.prioridade));
}

function notificationReference(notification: GestorNotification): string {
  const orderCode = notification.ordem_servico_codigo?.trim();
  if (orderCode) return orderCode;
  if (upper(notification.tipo) === "WORK_ORDER_AVAILABLE") {
    return notification.mensagem?.match(/\bOS-\d+\b/i)?.[0] ?? "";
  }
  const id = notification.entidade_id?.trim() ?? "";
  return /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(id) ? "" : id;
}

function metadataOf(notification: GestorNotification, profile = ""): NotificationMetadata {
  const type = upper(notification.tipo);
  const entity = upper(notification.entidade_tipo);
  const actionable = isNotificationActionableForProfile(notification, profile);
  const actionLabel = (fallback: string) => {
    if (!actionable) return "Histórico · sem ação";
    if (type === "POST_INTERVENTION_VALIDATION_REQUESTED" || entity === "DEMANDAS_TECNICAS") {
      return "Analisar validação";
    }
    return fallback;
  };

  if (type === "PARADA_TECNICA" || entity === "PARADAS_EQUIPAMENTO") {
    return {
      category: "operation",
      typeLabel: "Parada técnica",
      actionLabel: actionLabel("Tratar parada"),
      entityLabel: "Equipamento indisponível",
      actionable,
    };
  }

  if (type === "SOLICITACAO_CHECKLIST") {
    return {
      category: "technical",
      typeLabel: "Checklist solicitado",
      actionLabel: actionLabel("Compor checklist"),
      entityLabel: "Solicitação do Gestor",
      actionable,
    };
  }

  if (type === "SOLICITACAO_INTERVENCAO") {
    return {
      category: "technical",
      typeLabel: "Inspeção solicitada",
      actionLabel: actionLabel("Planejar intervenção"),
      entityLabel: "Leitura técnica",
      actionable,
    };
  }

  if (type === "ANALISE_TECNICA" || entity === "ANALISES_TECNICAS") {
    return {
      category: "technical",
      typeLabel: "Análise técnica",
      actionLabel: actionLabel(
        upper(profile) === "TECNICO" && notification.ordem_servico_id
          ? "Abrir OS para continuar"
          : "Abrir análise",
      ),
      entityLabel: "Ocorrência analisada",
      actionable,
    };
  }

  if (
    type === "DECISAO_TECNICA" ||
    type === "DEMANDA_TECNICA" ||
    type === "DEMANDA_ENCAMINHADA" ||
    entity === "DEMANDAS_TECNICAS"
  ) {
    return {
      category: "technical",
      typeLabel:
        type === "DEMANDA_ENCAMINHADA" ? "Encaminhamento" : "Decisão técnica",
      actionLabel: actionLabel(type === "DEMANDA_ENCAMINHADA" ? "Abrir encaminhamento" : "Abrir solicitação"),
      entityLabel: "Fluxo técnico",
      actionable,
    };
  }

  if (
    type === "WORK_ORDER_AVAILABLE" ||
    ["OS_ACOES", "ORDENS_SERVICO", "ORDEM_SERVICO", "WORK_ORDER_ACTION", "WORK_ORDER", "MAINTENANCE_WORK_ORDER"].includes(entity)
  ) {
    return {
      category: "operation",
      typeLabel: type === "WORK_ORDER_AVAILABLE" ? "Ordem disponível" : "Ordem de serviço",
      actionLabel: actionLabel("Abrir OS"),
      entityLabel: "Execução",
      actionable,
    };
  }

  if (
    type.includes("OCORRENCIA") ||
    isOperationalOccurrenceNotification(notification)
  ) {
    return {
      category: "operation",
      typeLabel:
        entity === "OCORRENCIAS_OPERACIONAIS" ? "Ocorrência" : "Operação",
      actionLabel: isOperationalOccurrenceNotification(notification) ? actionLabel("Analisar ocorrência") : actionLabel("Abrir operação"),
      entityLabel:
        entity === "OCORRENCIAS_OPERACIONAIS" ? "Chão de fábrica" : "Execução",
      actionable,
    };
  }

  if (entity === "CHECKLIST_MODELO") {
    return {
      category: "technical",
      typeLabel: "Checklist para validar",
      actionLabel: actionLabel("Validar checklist"),
      entityLabel: "Filtro técnico",
      actionable,
    };
  }

  if (entity === "ATIVOS" || entity === "PLANOS_MANUTENCAO") {
    return {
      category: "operation",
      typeLabel:
        entity === "ATIVOS" ? "Ativo monitorado" : "Modelo operacional",
      actionLabel: actionLabel(entity === "ATIVOS" ? "Acompanhar ativo" : "Abrir modelo"),
      entityLabel: entity === "ATIVOS" ? "Ativo" : "Planejamento",
      actionable,
    };
  }

  return {
    category: "system",
    typeLabel: "Aviso do sistema",
    actionLabel: actionLabel("Ver contexto"),
    entityLabel: "Governança",
    actionable,
  };
}

function operationalNotifications(
  overview: GestorOverview,
  existing: GestorNotification[],
): GestorNotification[] {
  const existingEntities = new Set(
    existing.map((item) => `${upper(item.entidade_tipo)}:${item.entidade_id}`),
  );
  const treatmentByStop = new Map(
    overview.occurrenceHistory
      .filter((item) => item.parada_id)
      .map((item) => [String(item.parada_id), item]),
  );
  const generated: GestorNotification[] = [];

  for (const occurrence of overview.occurrences) {
    const entityKey = `OCORRENCIAS_OPERACIONAIS:${occurrence.id}`;
    if (existingEntities.has(entityKey)) continue;
    generated.push({
      id: `virtual-occurrence-${occurrence.id}`,
      tipo: "OCORRENCIA_CRITICA",
      titulo: occurrence.titulo || "Ocorrência exige análise técnica",
      mensagem:
        occurrence.descricao ||
        "Abra o registro e defina o tratamento necessário.",
      entidade_tipo: "OCORRENCIAS_OPERACIONAIS",
      entidade_id: occurrence.id,
      prioridade: occurrence.severidade || "ALTA",
      status: "NAO_LIDA",
      criado_em: occurrence.criado_em,
    });
  }

  for (const stop of overview.openStops) {
    const treatment = treatmentByStop.get(stop.id);
    const entityType = treatment
      ? "OCORRENCIAS_OPERACIONAIS"
      : "PARADAS_EQUIPAMENTO";
    const entityId = treatment?.id || stop.id;
    const entityKey = `${entityType}:${entityId}`;
    if (existingEntities.has(entityKey)) continue;
    generated.push({
      id: `virtual-stop-${stop.id}`,
      tipo: "PARADA_TECNICA",
      titulo: treatment
        ? `Continuar tratamento · ${stop.ativo_id}`
        : `Tratar parada · ${stop.ativo_id}`,
      mensagem:
        stop.motivo_parada ||
        "Equipamento indisponível aguardando análise técnica.",
      entidade_tipo: entityType,
      entidade_id: entityId,
      prioridade: "CRITICA",
      status: "NAO_LIDA",
      criado_em: stop.iniciada_em,
    });
  }

  return generated;
}

export function NotificationCenter({
  moduleUpdates = [],
  onOpenModule,
  onOpenModules,
  pcmWorkspace = false,
  open,
  canRead = true,
  audience = "manager",
  profile = "",
  onClose,
  onOpenNotification,
  onUnreadChange,
  onSessionExpired,
}: NotificationCenterProps) {
  const [notifications, setNotifications] = useState<GestorNotification[]>([]);
  const [scope, setScope] = useState<NotificationScope>("unread");
  const [category, setCategory] = useState<NotificationCategory>("all");
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(canRead);
  const [markingAll, setMarkingAll] = useState(false);
  const [openingId, setOpeningId] = useState("");
  const [error, setError] = useState("");
  const [systemState, setSystemState] = useState<AdminMonitoringState | null>(null);
  const [systemError, setSystemError] = useState("");
  const visibleError = canRead ? error : moduleUpdates.length ? '' : NOTIFICATION_ACCESS_MESSAGE;

  const load = useCallback(
    async (signal?: AbortSignal, background = false) => {
      if (!canRead) {
        setNotifications([]);
        setLoading(false);
        setError(NOTIFICATION_ACCESS_MESSAGE);
        return;
      }
      if (!background) setLoading(true);
      setError("");

      try {
        const data = await getGestorNotifications(signal);
        if (usesNodeApi()) {
          setNotifications(data);
        } else {
          const overview = await getGestorOverview(signal);
          setNotifications([
            ...operationalNotifications(overview, data),
            ...data,
          ].filter((item) => !(
            profile && !isNotificationActionableForProfile(item, profile) && item.id.startsWith("virtual-")
          )));
        }
      } catch (cause) {
        if (signal?.aborted) return;
        if (isGestorAuthenticationError(cause)) {
          onSessionExpired();
          return;
        }
        setError(
          cause instanceof ApiRequestError && ['AUTH_CAPABILITY_REQUIRED', 'CAPABILITY_REQUIRED'].includes(cause.code)
            ? NOTIFICATION_ACCESS_MESSAGE
            : cause instanceof Error
            ? cause.message
            : "Não foi possível carregar as notificações.",
        );
      } finally {
        if (!signal?.aborted) {
          setLoading(false);
        }
      }
    },
    [canRead, onSessionExpired, profile],
  );

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load, open]);

  useEffect(() => {
    if (!open || audience !== "admin") return;
    const controller = new AbortController();
    void getAdminMonitoring(controller.signal)
      .then((state) => {
        setSystemState(state);
        setSystemError("");
      })
      .catch((cause) => {
        if (controller.signal.aborted) return;
        if (isGestorAuthenticationError(cause)) {
          onSessionExpired();
          return;
        }
        setSystemError(cause instanceof Error ? cause.message : "Monitoramento indisponível.");
      });
    return () => controller.abort();
  }, [audience, onSessionExpired, open]);

  useAutoRefresh(async () => {
    if (!open || audience !== "admin") return;
    try {
      setSystemState(await getAdminMonitoring());
      setSystemError("");
    } catch (cause) {
      if (isGestorAuthenticationError(cause)) {
        onSessionExpired();
        return;
      }
      setSystemError(cause instanceof Error ? cause.message : "Monitoramento indisponível.");
    }
  }, { enabled: open && audience === "admin", intervalMs: 20_000 });

  useAutoRefresh(() => load(undefined, true), {
    enabled: canRead,
    intervalMs: 12_000,
  });

  const profileNotifications = useMemo(
    () => filterNotificationsForProfile(notifications, profile),
    [notifications, profile],
  );

  const summary = useMemo(
    () => ({
      unread: profileNotifications.filter((item) => isUnreadForProfile(item, profile)).length,
      critical: profileNotifications.filter(
        (item) => isUnreadForProfile(item, profile) && isCritical(item),
      ).length,
      today: profileNotifications.filter((item) => isToday(item.criado_em)).length,
    }),
    [profileNotifications, profile],
  );

  useEffect(() => {
    onUnreadChange(summary.unread);
  }, [onUnreadChange, summary.unread]);

  const visible = useMemo(() => {
    const normalizedQuery = query.trim().toLocaleLowerCase("pt-BR");

    return profileNotifications.filter((item) => {
      const metadata = metadataOf(item, profile);
      if (scope === "unread" && !isUnreadForProfile(item, profile)) return false;
      if (scope === "today" && !isToday(item.criado_em)) return false;
      if (scope === "critical" && !isCritical(item)) return false;
      if (category !== "all" && metadata.category !== category) return false;
      if (!normalizedQuery) return true;

      return [
        item.titulo,
        item.mensagem,
        item.tipo,
        item.entidade_tipo,
        metadata.typeLabel,
        metadata.entityLabel,
        notificationReference(item),
        priorityLabel(item.prioridade),
      ].some((value) =>
        String(value ?? "")
          .toLocaleLowerCase("pt-BR")
          .includes(normalizedQuery),
      );
    });
  }, [category, profile, profileNotifications, query, scope]);

  const grouped = useMemo(
    () => ({
      today: visible.filter((item) => isToday(item.criado_em)),
      previous: visible.filter((item) => !isToday(item.criado_em)),
    }),
    [visible],
  );

  function updateNotificationAsRead(notificationId: string) {
    setNotifications((current) =>
      current.map((item) =>
        item.id === notificationId
          ? { ...item, status: "LIDA", lida_em: new Date().toISOString() }
          : item,
      ),
    );
  }

  async function openNotification(notification: GestorNotification) {
    if (openingId || !isNotificationActionableForProfile(notification, profile)) return;
    setOpeningId(notification.id);
    setError("");
    try {
      let destination = notification;
      if (upper(notification.entidade_tipo) === "PARADAS_EQUIPAMENTO") {
        const treatment = await createGestorStopTreatment(
          String(notification.entidade_id ?? ""),
        );
        destination = {
          ...notification,
          entidade_tipo: "OCORRENCIAS_OPERACIONAIS",
          entidade_id: treatment.occurrence.id,
        };
      }
      if (isUnreadForProfile(notification, profile)) {
        await markGestorNotificationRead(destination);
        updateNotificationAsRead(notification.id);
      }
      await onOpenNotification(destination);
      onClose();
    } catch (cause) {
      if (isGestorAuthenticationError(cause)) {
        onSessionExpired();
        return;
      }
      setError(
        cause instanceof Error
          ? cause.message
          : "Não foi possível abrir o contexto desta notificação.",
      );
    } finally {
      setOpeningId("");
    }
  }

  async function markAllAsRead() {
    const pending = notifications.filter((item) => isUnreadForProfile(item, profile));
    if (!pending.length || markingAll) return;

    setMarkingAll(true);
    setError("");
    try {
      for (const notification of pending) {
        await markGestorNotificationRead(notification);
      }
      const readAt = new Date().toISOString();
      setNotifications((current) =>
        current.map((item) =>
          isUnreadForProfile(item, profile) ? { ...item, status: "LIDA", lida_em: readAt } : item,
        ),
      );
      setScope("all");
    } catch (cause) {
      if (isGestorAuthenticationError(cause)) {
        onSessionExpired();
        return;
      }
      setError(
        cause instanceof Error
          ? cause.message
          : "Não foi possível concluir a leitura dos alertas.",
      );
      await load(undefined, true);
    } finally {
      setMarkingAll(false);
    }
  }

  const isPcm = pcmWorkspace || profile.toUpperCase() === "PCM";

  useEffect(() => {
    if (!open || !isPcm) return;
    const closeOnEscape = (event: KeyboardEvent) => { if (event.key === "Escape") onClose(); };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [open, isPcm, onClose]);

  if (!open) return null;

  const audienceDescription =
    audience === "admin"
      ? "Diagnóstico do sistema, alterações registradas e notificações operacionais."
      : "Prioridades técnicas e ocorrências do seu escopo.";

  return (
    <div
      className="manager-notification-overlay"
      role="presentation"
      onMouseDown={onClose}
    >
      <aside
        className={`manager-notification-center manager-notification-center--${audience}${isPcm ? " pcm-notices" : ""}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby="manager-notification-title"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <header className="manager-notification-header">
          <div>
            {!isPcm ? <span className="eyebrow">{audience === "admin" ? "CENTRAL DE ALERTAS" : "ALERTAS E DECISÕES"}</span> : null}
            <h2 id="manager-notification-title">{isPcm ? "Avisos" : audience === "admin" ? "Alertas e atividade do sistema" : "Central operacional"}</h2>
            {!isPcm ? <p>{audienceDescription}</p> : null}
          </div>
          {!isPcm ? <div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Fechar notificações"
            >
              ×
            </button>
          </div> : null}
        </header>

        {moduleUpdates.length > 0 && <section className="pcm-module-updates" aria-label="Novos módulos habilitados"><h3>Novos acessos disponíveis</h3><p>Novas funções estão disponíveis no seu perfil. Confira os módulos habilitados.</p><ul>{moduleUpdates.map(item => <li key={item.id}>{onOpenModule ? <button type="button" onClick={() => onOpenModule(item.id)}>Abrir {item.label}</button> : item.label}{item.area && <small>{({ maintenance: "Manutenção", tracking: "Acompanhamento", management: "Gestão", settings: "Configurações", additional: "Módulos adicionais" } as Record<string,string>)[item.area]}</small>}</li>)}</ul>{!onOpenModule && <button type="button" onClick={onOpenModules}>Conferir módulos adicionais</button>}</section>}
        {["PCM", "GESTOR"].includes(profile.toUpperCase()) ? <div id="pcm-operational-alerts-slot" /> : null}

        {!isPcm ? <section
          className="manager-notification-summary"
          aria-label="Resumo dos alertas"
        >
          <button
            type="button"
            className={scope === "unread" ? "is-active" : ""}
            aria-pressed={scope === "unread"}
            onClick={() => setScope("unread")}
          >
            <span>Não lidas</span>
            <strong>{summary.unread}</strong>
          </button>
          <button
            type="button"
            className={scope === "today" ? "is-active" : ""}
            aria-pressed={scope === "today"}
            onClick={() => setScope("today")}
          >
            <span>Hoje</span>
            <strong>{summary.today}</strong>
          </button>
          <button
            type="button"
            className={`${scope === "critical" ? "is-active " : ""}${summary.critical > 0 ? "is-critical" : ""}`}
            aria-pressed={scope === "critical"}
            onClick={() => setScope("critical")}
          >
            <span>Críticas</span>
            <strong>{summary.critical}</strong>
          </button>
          <button
            type="button"
            className={scope === "all" ? "is-active" : ""}
            aria-pressed={scope === "all"}
            onClick={() => setScope("all")}
          >
            <span>Todas</span>
            <strong>{profileNotifications.length}</strong>
          </button>
        </section> : null}

        {audience === "admin" ? (
          <section className="manager-system-alerts" aria-label="Integridade e última alteração registrada">
            <header><strong>Integridade do sistema</strong><span className={systemState && !systemState.diagnostico.total_issues ? "is-ok" : "is-warning"}>{systemError ? "Indisponível" : systemState ? systemState.diagnostico.total_issues ? `${systemState.diagnostico.total_issues} ocorrência(s)` : "Operacional" : "Verificando"}</span></header>
            {systemError ? <p role="status">{systemError}</p> : null}
            {systemState?.diagnostico.issues.slice(0, 4).map((issue, index) => (
              <article className="is-issue" key={`${String(issue.code ?? "issue")}-${String(issue.entity_id ?? index)}`}>
                <strong>Ocorrência de integridade</strong>
                <span>{String(issue.message ?? issue.entity ?? "Registro com inconsistência")}</span>
                <small>{String(issue.entity ?? "")}</small>
              </article>
            ))}
            {systemState?.auditoria.ultimo_evento ? (
              <article>
                <strong>Última alteração registrada</strong>
                <span>{workLabels[systemState.auditoria.ultimo_evento.acao] ?? systemState.auditoria.ultimo_evento.acao.replaceAll("_", " ")} · {workLabels[systemState.auditoria.ultimo_evento.entidade] ?? systemState.auditoria.ultimo_evento.entidade}</span>
                <small>{workLabels[systemState.auditoria.ultimo_evento.perfil] ?? systemState.auditoria.ultimo_evento.perfil} · {formatDate(systemState.auditoria.ultimo_evento.criado_em)}</small>
              </article>
            ) : null}
            <p className="manager-system-alerts__scope">A trilha mostra alterações gravadas pela auditoria; não representa todos os acessos ou mudanças externas.</p>
          </section>
        ) : null}

        {audience === "admin" ? <h3 className="manager-notification-feed-title">Notificações operacionais</h3> : null}

        <section
          className="manager-notification-tools"
          aria-label="Filtros da central"
        >
          <label>
            <SearchIcon />
            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Buscar por ativo, ocorrência ou decisão"
              aria-label="Buscar notificações"
            />
          </label>
          <div>
            {isPcm ? <select aria-label="Exibir avisos" value={scope} onChange={event => setScope(event.target.value as NotificationScope)}>
              <option value="unread">Não lidos ({summary.unread})</option>
              <option value="all">Todos ({profileNotifications.length})</option>
              <option value="critical">Críticos ({summary.critical})</option>
              <option value="today">Hoje ({summary.today})</option>
            </select> : null}
            <select
              value={category}
              onChange={(event) =>
                setCategory(event.target.value as NotificationCategory)
              }
              aria-label="Filtrar notificações por contexto"
            >
              <option value="all">Todos os contextos</option>
              <option value="technical">Técnico</option>
              <option value="operation">Operação</option>
              <option value="system">Sistema</option>
            </select>
          </div>
        </section>

        {visibleError ? (
          <div className="feedback feedback--error" role="alert">
            {visibleError}
          </div>
        ) : null}

        <div className="manager-notification-scroll">
          {loading ? (
            <p className="panel-state">Sincronizando alertas…</p>
          ) : null}

          {!loading && !visibleError && !moduleUpdates.length && visible.length === 0 ? (
            <div className="manager-notification-empty">
              <CheckIcon />
              <strong>
                {profileNotifications.length
                  ? "Nenhum alerta neste filtro"
                  : ["PCM", "GESTOR"].includes(profile.toUpperCase()) ? "Sem mensagens pendentes" : "Central em dia"}
              </strong>
              <span>
                {profileNotifications.length
                  ? "Ajuste a busca ou consulte todas as notificações."
                  : isPcm ? "" : ["GESTOR"].includes(profile.toUpperCase()) ? "Consulte os avisos da lousa acima. Novas ocorrências, análises e decisões aparecerão aqui." : "Novas ocorrências, análises e decisões aparecerão aqui."}
              </span>
              {profileNotifications.length ? (
                <button
                  type="button"
                  onClick={() => {
                    setQuery("");
                    setCategory("all");
                    setScope("all");
                  }}
                >
                  Limpar filtros
                </button>
              ) : null}
            </div>
          ) : null}

          {grouped.today.length > 0 ? (
            <NotificationGroup
              title="Hoje"
              items={grouped.today}
              onOpen={(item) => void openNotification(item)}
              openingId={openingId}
              profile={profile}
            />
          ) : null}
          {grouped.previous.length > 0 ? (
            <NotificationGroup
              title="Anteriores"
              items={grouped.previous}
              onOpen={(item) => void openNotification(item)}
              openingId={openingId}
              profile={profile}
            />
          ) : null}
        </div>

        <footer className="manager-notification-footer">
          <span>
            <i
              className={summary.unread ? "has-pending" : ""}
              aria-hidden="true"
            />
            {visibleError
              ? 'Não foi possível confirmar os avisos'
              : loading
                ? 'Consultando avisos…'
                : summary.unread
              ? `${summary.unread} ${summary.unread === 1 ? "pendência requer" : "pendências requerem"} atenção`
              : "Nenhuma pendência de leitura"}
          </span>
          <button
            type="button"
            disabled={!canRead || Boolean(visibleError) || loading || !summary.unread || markingAll}
            onClick={() => void markAllAsRead()}
          >
            <CheckIcon />
            {markingAll ? "Confirmando…" : "Marcar mensagens como lidas"}
          </button>
        </footer>
      </aside>
    </div>
  );
}

function NotificationGroup({
  title,
  items,
  onOpen,
  openingId,
  profile,
}: {
  title: string;
  items: GestorNotification[];
  onOpen: (notification: GestorNotification) => void;
  openingId: string;
  profile: string;
}) {
  return (
    <section className="manager-notification-group">
      <header>
        <strong>{title}</strong>
        <span>{items.length}</span>
      </header>
      <div>
        {items.map((item) => {
          const unread = isUnreadForProfile(item, profile);
          const critical = isCritical(item);
          const metadata = metadataOf(item, profile);
          const reference = notificationReference(item);
          const priority = priorityLabel(item.prioridade);
          const message = upper(item.tipo) === "WORK_ORDER_AVAILABLE"
            ? item.mensagem?.replace(/^A OS (?=OS-\d+\b)/i, "A ordem ")
            : item.mensagem;

          return (
            <button
              className={`${unread ? "is-unread" : ""}${critical ? " is-critical" : ""}`}
              type="button"
              key={item.id}
              disabled={openingId === item.id || !metadata.actionable}
              onClick={() => onOpen(item)}
            >
              <span className={critical ? "is-critical" : ""}>
                {critical ? <AlertIcon /> : <BellIcon />}
              </span>
              <span className="manager-notification-card__content">
                <small>
                  <b>{metadata.typeLabel}</b>
                  <i aria-hidden="true">·</i>
                  {relativeTime(item.criado_em)}
                </small>
                <strong>{item.titulo}</strong>
                <p>
                  {message ||
                    "Abra para consultar o contexto relacionado."}
                </p>
                <span>
                  <em>{metadata.entityLabel}</em>
                  {reference ? <em>{reference}</em> : null}
                  {priority ? (
                    <em className={critical ? "is-critical" : ""}>
                      {priority}
                    </em>
                  ) : null}
                </span>
              </span>
              <span className="manager-notification-card__action">
                <small>
                  {openingId === item.id ? "Abrindo…" : metadata.actionLabel}
                </small>
                <ChevronRightIcon />
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}
