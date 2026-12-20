import { useCallback, useEffect, useRef, useState } from "react";
import { SharedRequestForm } from "./SharedRequestForm";
import {
  assessmentQuestions,
  normalizeWorkPriority,
  workDate as date,
  workLabels as labels,
  workText as text,
  type SharedApi,
  type SharedRow as Row,
} from "./sharedWorkModel";
import { QualitySafetyOverview, type QualitySafetyArea } from './QualitySafetyOverview';
import { describeOperationalFailure } from '../services/ui/operationalDiagnostic';
import { permitsAction } from '../services/auth/permissionActions';
import { ProductionOverview } from './ProductionOverview';
import { QualityOrderHistory } from './QualityOrderHistory';
import "./SharedWorkPanel.css";

type Tab = "requests" | "orders";
type Status = "ALL" | "OPEN" | "CLOSED" | "COMPLETED" | "SIGNATURES";
export function canReadSharedDetail(capabilities: readonly string[], source: Tab): boolean {
  return permitsAction(capabilities, "GET", `/v1/shared/${source}/:id`, "maintenance.shared.read");
}
export function SharedWorkPanel({
  apiUrl,
  token,
  capabilities = [],
  fixedTab,
  initialTab = "orders",
  initialStatus = "ALL",
  initialValidationQueueOnly = false,
  embedded = false,
  showProfileOverview = true,
  profile,
  focusedRequestId,
  openRequestOnMount = false,
  onRequestOpened,
  onOpenQr,
  onOpenValidations,
  onOpenSignatures,
  onRequestCancel,
}: {
  apiUrl: string;
  token: string;
  capabilities?: readonly string[];
  fixedTab?: Tab;
  initialTab?: Tab;
  initialStatus?: "ALL" | "OPEN" | "CLOSED" | "SIGNATURES";
  initialValidationQueueOnly?: boolean;
  embedded?: boolean;
  /** Mantém o resumo no início; a aba "OS" sempre abre a lista completa. */
  showProfileOverview?: boolean;
  profile?: string;
  focusedRequestId?: string;
  openRequestOnMount?: boolean;
  onRequestOpened?: () => void;
  onOpenQr?: () => void;
  onOpenOrders?: (status?: "ALL" | "OPEN" | "CLOSED") => void;
  onOpenValidations?: () => void;
  onOpenSignatures?: () => void;
  onRequestCancel?: () => void;
}) {
  const [tab, setTab] = useState<Tab>(fixedTab ?? initialTab),
    [items, setItems] = useState<Row[]>([]),
    [page, setPage] = useState(1),
    [total, setTotal] = useState(0);
  const [search, setSearch] = useState(""),
    [query, setQuery] = useState(""),
    [status, setStatus] = useState<Status>(initialStatus),
    [preValidationQueueOnly, setPreValidationQueueOnly] = useState(initialValidationQueueOnly),
    [preValidationPendingTotal, setPreValidationPendingTotal] = useState<number | undefined>(undefined),
    [highPriorityTotal, setHighPriorityTotal] = useState<number | undefined>(undefined),
    [completedTotal, setCompletedTotal] = useState(0),
    [signaturePendingTotal, setSignaturePendingTotal] = useState(0),
    [browsingCompleted, setBrowsingCompleted] = useState(false),
    [loading, setLoading] = useState(false),
    [error, setError] = useState(""),
    [notice, setNotice] = useState("");
  const [form, setForm] = useState(false),
    [initial, setInitial] = useState<Row | undefined>(),
    [detail, setDetail] = useState<{ row: Row; tab: Tab } | null>(null),
    [detailLoading, setDetailLoading] = useState(false),
    [detailError, setDetailError] = useState("");
  const [decisionError, setDecisionError] = useState("");
  const [technicalSpecialties, setTechnicalSpecialties] = useState<{ id: string; nome: string; area_nome: string }[]>([]);
  const [selectedTechnicalSpecialty, setSelectedTechnicalSpecialty] = useState("");
  const [technicalSpecialtiesLoading, setTechnicalSpecialtiesLoading] = useState(false);
  const [technicalSpecialtiesError, setTechnicalSpecialtiesError] = useState("");
  const [preValidationNote, setPreValidationNote] = useState("");
  const [finalSignatureNote, setFinalSignatureNote] = useState("");
  const [finalSignatureMeaning, setFinalSignatureMeaning] = useState("");
  const [finalSignatureForm, setFinalSignatureForm] = useState(false);
  const [finalSignatureDecision, setFinalSignatureDecision] = useState<"APPROVE" | "REJECT">("APPROVE");
  const [observing, setObserving] = useState(false),
    [area, setArea] = useState("QUALITY"),
    [note, setNote] = useState(""),
    [saving, setSaving] = useState(false),
    [revision, setRevision] = useState(0);
  const dialog = useRef<HTMLDialogElement>(null),
    heading = useRef<HTMLHeadingElement>(null),
    detailAbort = useRef<AbortController | null>(null);
  const base = apiUrl.replace(/\/+$/, "").replace(/\/v1$/, "");
  useEffect(() => {
    heading.current?.closest(".app-content")?.scrollTo({ top: 0 });
  }, []);
  useEffect(() => {
    if (!openRequestOnMount) return;
    begin();
    onRequestOpened?.();
  }, [openRequestOnMount, onRequestOpened]);
  const canRequest = permitsAction(capabilities, "POST", "/v1/shared/requests", "maintenance.shared.request"),
    canQuality = capabilities.includes("maintenance.shared.observe.quality"),
    canSafety = capabilities.includes("maintenance.shared.observe.safety"),
    canManageWorkOrders = capabilities.includes("maintenance.work-orders.manage");
  // A API só marca a pendência para o assinante elegível; o perfil pode variar por sessão moldável.
  const canReadDetail = canReadSharedDetail(capabilities, fixedTab ?? tab);
  const canDecideRequest = canManageWorkOrders && permitsAction(
    capabilities, "POST", "/v1/maintenance/work-orders/:workOrderId/release", "maintenance.work-orders.release",
  ) && permitsAction(
    capabilities, "POST", "/v1/maintenance/work-orders/:workOrderId/submit-review", "maintenance.work-orders.manage",
  );
  const qualitySafetyArea: QualitySafetyArea | null = profile === 'QUALIDADE'
    ? 'quality'
    : profile === 'SEGURANCA'
      ? 'safety'
      : null;
  const isProduction = profile === 'PRODUCAO';
  const usesProfileOverview = Boolean(showProfileOverview && !browsingCompleted && status !== 'SIGNATURES' && (qualitySafetyArea || isProduction) && tab === 'orders');
  useEffect(() => {
    if (browsingCompleted) {
      heading.current?.focus({ preventScroll: true });
      heading.current?.scrollIntoView({ block: 'start' });
    }
  }, [browsingCompleted]);
  function browseQualityOrders(filter: "ALL" | "OPEN" | "CLOSED" = "ALL") {
    setTab('orders');
    setPreValidationQueueOnly(false);
    setItems([]);
    setPage(1);
    setStatus(filter === 'CLOSED' ? 'COMPLETED' : filter);
    setBrowsingCompleted(filter === 'CLOSED');
    setTotal(filter === 'CLOSED' ? completedTotal : 0);
    setLoading(true);
  }
  function openPreValidationQueue() {
    setBrowsingCompleted(false);
    setPreValidationQueueOnly(true);
    setStatus('OPEN');
    setPage(1);
    setItems([]);
    setTotal(0);
    setTab('requests');
  }
  function openFinalSignatureQueue() {
    setBrowsingCompleted(false);
    setPreValidationQueueOnly(false);
    setStatus('SIGNATURES');
    setPage(1);
    setItems([]);
    setTotal(0);
    setTab('orders');
  }
  const api: SharedApi = useCallback(
    async <T,>(
      path: string,
      body?: unknown,
      method = body ? "POST" : "GET",
      signal?: AbortSignal,
    ): Promise<T> => {
      const response = await fetch(`${base}/v1/shared${path}`, {
        method,
        headers: {
          Authorization: `Bearer ${token}`,
          ...(body ? { "Content-Type": "application/json" } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
        signal: signal ?? AbortSignal.timeout(30000),
      });
      const result = await response.json();
      if (!response.ok || !result.ok)
        throw Error(
          result.error?.message ?? "Não foi possível concluir a operação.",
        );
      return result.data as T;
    },
    [base, token],
  );
  useEffect(() => {
    if (!canDecideRequest) return;
    const controller = new AbortController();
    setTechnicalSpecialtiesLoading(true);
    setTechnicalSpecialtiesError("");
    void fetch(`${base}/v1/maintenance/technical-specialties`, {
      headers: { Authorization: `Bearer ${token}` },
      signal: controller.signal,
    }).then(async (response) => {
      const result = await response.json();
      if (!response.ok || !result.ok) throw new Error(result.error?.message ?? "Não foi possível carregar as especialidades técnicas.");
      const specialties = Array.isArray(result.data?.especialidades) ? result.data.especialidades : [];
      setTechnicalSpecialties(specialties);
      if (specialties.length === 1) setSelectedTechnicalSpecialty(String(specialties[0].nome));
    }).catch((cause) => {
      if (!controller.signal.aborted) setTechnicalSpecialtiesError(cause instanceof Error ? cause.message : "Não foi possível carregar as especialidades técnicas.");
    }).finally(() => {
      if (!controller.signal.aborted) setTechnicalSpecialtiesLoading(false);
    });
    return () => controller.abort();
  }, [base, token, canDecideRequest]);
  const load = useCallback(
    async (signal?: AbortSignal) => {
      setLoading(true);
      try {
        const result = await api<{ itens: Row[]; total: number; total_concluidas?: number; total_assinaturas_pendentes?: number; total_prioridade_alta?: number }>(
          `/${tab}?${new URLSearchParams({
            busca: query,
            pagina: String(page),
            situacao: status,
            ...(tab === 'requests' && preValidationQueueOnly && qualitySafetyArea
              ? { validacao_pendente: qualitySafetyArea === 'quality' ? 'QUALITY' : 'SAFETY' }
              : {}),
          })}`,
          undefined,
          "GET",
          signal,
        );
        let profileRequests: Row[] = [];
        let pendingValidationTotal: number | undefined;
        if (usesProfileOverview && qualitySafetyArea) {
          const requests = await api<{
            itens: Row[];
            total: number;
            total_validacoes_qualidade_pendentes?: number;
            total_validacoes_seguranca_pendentes?: number;
          }>(
            `/requests?${new URLSearchParams({
              busca: query,
              pagina: '1',
              situacao: 'OPEN',
              validacao_pendente: qualitySafetyArea === 'quality' ? 'QUALITY' : 'SAFETY',
            })}`,
            undefined,
            'GET',
            signal,
          );
          const requestSummary = await api<{ total_prioridade_alta?: number }>(
            `/requests?${new URLSearchParams({ busca: query, pagina: '1', situacao: 'OPEN' })}`,
            undefined,
            'GET',
            signal,
          );
          pendingValidationTotal = requests.total;
          if (tab === 'orders' && status === 'ALL') {
            setHighPriorityTotal((result.total_prioridade_alta ?? 0) + (requestSummary.total_prioridade_alta ?? 0));
          }
          profileRequests = requests.itens.map((item) => ({ ...item, pre_os_request: true }));
        }
        if (!signal?.aborted) {
          setItems([...profileRequests, ...result.itens]);
          setTotal(result.total + profileRequests.length);
          setPreValidationPendingTotal(pendingValidationTotal);
          if (tab === 'orders' && status === 'ALL') setCompletedTotal(result.total_concluidas ?? 0);
          if (tab === 'orders' && status === 'ALL') setSignaturePendingTotal(result.total_assinaturas_pendentes ?? 0);
          if (tab === 'orders' && status !== 'ALL') setHighPriorityTotal(undefined);
          setError("");
        }
      } catch (cause) {
        if (!signal?.aborted) {
          const diagnostic = describeOperationalFailure(cause);
          setError(`${diagnostic.title}. ${diagnostic.message}`);
        }
      } finally {
        if (!signal?.aborted) setLoading(false);
      }
    },
    [api, tab, page, query, status, usesProfileOverview, qualitySafetyArea, preValidationQueueOnly],
  );
  useEffect(() => {
    if (form) return;
    const abort = new AbortController();
    void load(abort.signal);
    const timer = setInterval(() => {
      if (document.visibilityState === "visible" && !dialog.current?.open)
        void load(abort.signal);
    }, 30000);
    return () => {
      abort.abort();
      clearInterval(timer);
    };
  }, [load, form, revision]);
  useEffect(() => () => detailAbort.current?.abort(), []);
  function close() {
    detailAbort.current?.abort();
    dialog.current?.close();
    setDetail(null);
    setObserving(false);
    setFinalSignatureForm(false);
    setDetailError("");
  }
  const inspect = useCallback(async (row: Row, source: Tab) => {
    if (!canReadSharedDetail(capabilities, source)) {
      setDetailError("Seu perfil pode consultar a lista, mas não tem acesso aos detalhes deste item.");
      return;
    }
    detailAbort.current?.abort();
    const abort = new AbortController();
    detailAbort.current = abort;
    setDetail({ row, tab: source });
    setDetailLoading(true);
    setDetailError("");
    setDecisionError("");
    setObserving(false);
    if (!dialog.current?.open) dialog.current?.showModal();
    try {
      const result = await api<Row>(
        `/${source}/${row.id}`,
        undefined,
        "GET",
        abort.signal,
      );
      if (!abort.signal.aborted)
        setDetail({ row: { ...row, ...result }, tab: source });
    } catch (cause) {
      if (!abort.signal.aborted) {
        const diagnostic = describeOperationalFailure(cause);
        setDetailError(`${diagnostic.title}. ${diagnostic.message}`);
      }
    } finally {
      if (!abort.signal.aborted) setDetailLoading(false);
    }
  }, [api, capabilities]);
  useEffect(() => {
    if (focusedRequestId && canReadSharedDetail(capabilities, "requests")) void inspect({ id: focusedRequestId }, "requests");
  }, [focusedRequestId, inspect, capabilities]);
  function begin(row?: Row) {
    close();
    setInitial(row);
    setNotice("");
    setForm(true);
  }
  async function record() {
    if (!detail) return;
    setSaving(true);
    setDetailError("");
    try {
      await api(`/orders/${detail.row.id}/observations`, {
        area,
        observacao: note.trim(),
      });
      setNotice(
        "Acompanhamento registrado. A assinatura final permanece na fila da sua área.",
      );
      close();
      setRevision((v) => v + 1);
    } catch (cause) {
      setDetailError(
        cause instanceof Error
          ? cause.message
          : "Falha ao registrar acompanhamento.",
      );
    } finally {
      setSaving(false);
    }
  }
  async function decideFinalSignature(decision: "APPROVE" | "REJECT") {
    if (!detail || detail.tab !== "orders" || !detail.row.assinatura_final_pendente) return;
    const validation = detail.row.validacao as Record<string, unknown> | null | undefined;
    const demandId = String(detail.row.demanda_tecnica_id ?? validation?.id ?? "");
    if (!demandId) {
      setDetailError("A OS não possui uma demanda de validação vinculada.");
      return;
    }
    setSaving(true);
    setDetailError("");
    try {
      const endpoint = decision === "APPROVE"
        ? `/v1/workflow/technical-demands/${demandId}/sign`
        : `/v1/workflow/technical-demands/${demandId}/request-changes`;
      const body = decision === "APPROVE"
        ? { declaracao: finalSignatureNote.trim(), significado: finalSignatureMeaning.trim() }
        : { motivo: finalSignatureNote.trim() };
      const response = await fetch(`${base}${endpoint}`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const result = await response.json();
      if (!response.ok || !result.ok) throw Error(result.error?.message ?? "Não foi possível registrar a validação final.");
      const refreshed = await api<Row>(`/orders/${detail.row.id}`, undefined, "GET");
      setDetail({ row: { ...detail.row, ...refreshed }, tab: "orders" });
      setFinalSignatureForm(false);
      setFinalSignatureNote("");
      setFinalSignatureMeaning("");
      setNotice(decision === "APPROVE" ? "Assinatura final registrada." : "OS devolvida ao PCM com a justificativa registrada.");
      setRevision((value) => value + 1);
    } catch (cause) {
      setDetailError(cause instanceof Error ? cause.message : "Não foi possível registrar a validação final.");
    } finally {
      setSaving(false);
    }
  }
  async function submitPreOrderValidation(decision: "APPROVE" | "REJECT") {
    if (!detail || detail.tab !== "requests") return;
    const request = detail.row;
    setSaving(true);
    setDecisionError("");
    try {
      await api(`/requests/${request.id}/validation`, {
        decisao: decision,
        observacao: preValidationNote.trim(),
      });
      const refreshed = await api<Row>(`/requests/${request.id}`, undefined, "GET");
      setDetail({ row: { ...request, ...refreshed }, tab: "requests" });
      setPreValidationNote("");
      setNotice(decision === "APPROVE" ? "Validação registrada." : "Solicitação recusada e devolvida ao solicitante.");
      setRevision((value) => value + 1);
    } catch (cause) {
      setDecisionError(cause instanceof Error ? cause.message : "Não foi possível registrar a validação.");
    } finally {
      setSaving(false);
    }
  }
  async function confirmPcmDecision(decision: "RELEASE" | "VERIFY") {
    if (!detail || detail.tab !== "requests") return;
    if (!selectedTechnicalSpecialty) {
      setDecisionError("Selecione a especialidade técnica que corresponde ao serviço antes de liberar a OS.");
      return;
    }
    const request = detail.row;
    const requestedType = String(request.tipo ?? "CORRECTIVE").toUpperCase();
    const workType = ["CORRECTIVE", "PREVENTIVE", "LUBRICATION", "IMPROVEMENT"].includes(requestedType)
      ? requestedType
      : "CORRECTIVE";
    const priority = normalizeWorkPriority(request.prioridade);
    setSaving(true);
    setDecisionError("");
    try {
      const response = await fetch(`${base}/v1/maintenance/work-orders`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          decisao_pcm: decision,
          ativo_id: request.ativo_id,
          tipo_origem: "OCCURRENCE",
          entidade_origem_id: request.id,
          tipo_trabalho: workType,
          modo_execucao: "INTERNAL",
          categoria_melhoria: null,
          titulo: request.titulo,
          descricao: request.descricao,
          prioridade: priority,
          responsavel_id: null,
          programada_para: null,
          analise_tecnica: {
            parecer_pcm: "Solicitação aprovada pelo PCM para planejamento e execução.",
            justificativa_validacao: "Mantidas as validações finais indicadas pelo solicitante.",
            validacao_qualidade: request.qualidade === true,
            validacao_seguranca: request.seguranca === true,
            especialidade: selectedTechnicalSpecialty,
          },
        }),
      });
      const result = await response.json();
      if (!response.ok || !result.ok) {
        throw Error(result.error?.message ?? "Não foi possível criar a OS vinculada.");
      }
      const code = result.data?.codigo ?? result.data?.operational_code ?? "";
      if (!result.data?.liberada_em) {
        throw Error("A OS ainda não consta como liberada. Confira o estado da ordem antes de continuar.");
      }
      setNotice(
        `${code || "Ordem de serviço"}${decision === "VERIFY" ? " (verificação)" : ""} liberada para a equipe técnica.`,
      );
      close();
      setRevision((value) => value + 1);
    } catch (cause) {
      setDecisionError(
        cause instanceof Error
          ? cause.message
          : "Não foi possível liberar a OS vinculada.",
      );
    } finally {
      setSaving(false);
    }
  }
  const row = detail?.row,
    report = row?.relato as
      | { triagem?: Record<string, unknown>; foto?: string }
      | undefined;
  const observed = Array.isArray(row?.acompanhamentos)
    ? (row.acompanhamentos as Record<string, unknown>[])
    : [];
  const validation = row?.validacao && typeof row.validacao === 'object'
    ? row.validacao as Record<string, unknown>
    : {};
  const recordedSignatures = Array.isArray(row?.assinaturas)
    ? row.assinaturas as Record<string, unknown>[]
    : Array.isArray(validation.assinaturas)
      ? validation.assinaturas as Record<string, unknown>[]
      : [];
  return (
    <section
      className={`shared-work${embedded ? " shared-work--embedded" : ""}`}
      aria-label="Solicitações e acompanhamento de manutenção"
    >
      {!usesProfileOverview ? <header>
        <div>
          <h1 ref={heading} tabIndex={-1}>
            {browsingCompleted ? "OS concluídas" : embedded ? "Solicitações" : "Solicitações e manutenção"}
          </h1>
          {!embedded ? <p>Consulte os trabalhos e pedidos da sua unidade.</p> : null}
        </div>
        {fixedTab === 'orders' && qualitySafetyArea && (tab === 'requests' || status === 'SIGNATURES') ? (
          <button type="button" onClick={() => {
            setTab('orders');
            setStatus('ALL');
            setPreValidationQueueOnly(false);
            setPage(1);
            setItems([]);
            setTotal(0);
          }}>Voltar ao painel</button>
        ) : browsingCompleted ? (
          <button type="button" onClick={() => {
            setItems([]);
            setLoading(true);
            setPage(1);
            setStatus(initialStatus);
            setBrowsingCompleted(false);
          }}>Voltar ao painel</button>
        ) : canRequest && !form ? (
          <button type="button" onClick={() => begin()}>
            Nova solicitação
          </button>
        ) : null}
      </header> : null}
      {notice ? (
        <p role="status" className="shared-work__notice">
          {notice}
        </p>
      ) : null}
      {form ? (
        <SharedRequestForm
          key={initial?.id ?? "new"}
          api={api}
          initial={initial}
          onCancel={() => {
            setForm(false);
           if (profile === 'QUALIDADE' && onRequestCancel) onRequestCancel();
           else heading.current?.focus();
          }}
          onSent={(id) => {
            setForm(false);
            setInitial(undefined);
            setTab("requests");
            setStatus("ALL");
            setQuery("");
            setSearch("");
            setPage(1);
            setNotice(
              `Solicitação ${id} enviada ao PCM. Aguarde a avaliação e liberação.`,
            );
            setRevision((v) => v + 1);
            heading.current?.focus();
          }}
          onInspect={(r, t) => void inspect(r, t)}
        />
      ) : (
        <>
          {usesProfileOverview && qualitySafetyArea ? <QualitySafetyOverview
            area={qualitySafetyArea}
            items={items}
            pendingValidationTotal={preValidationPendingTotal}
          completedTotal={completedTotal}
            signaturePendingTotal={signaturePendingTotal}
            highPriorityTotal={highPriorityTotal}
            loading={loading}
            canRequest={canRequest}
            onRequest={() => begin()}
            onRefresh={() => void load()}
            onOpen={(item) => void inspect(item, item.pre_os_request === true ? 'requests' : 'orders')}
            canOpenDetails={canReadSharedDetail(capabilities, 'orders') || canReadSharedDetail(capabilities, 'requests')}
            onOpenQr={onOpenQr}
            onOpenValidations={onOpenValidations ?? openPreValidationQueue}
            onOpenSignatures={onOpenSignatures ?? openFinalSignatureQueue}
            onBrowseOrders={browseQualityOrders}
          /> : null}
          {usesProfileOverview && isProduction ? <ProductionOverview
            items={items}
            loading={loading}
            canRequest={canRequest}
            onRequest={() => begin()}
            onRefresh={() => void load()}
            onOpen={(item) => void inspect(item, 'orders')}
            canOpenDetails={canReadSharedDetail(capabilities, 'orders')}
            onOpenQr={onOpenQr}
          /> : null}
          {!usesProfileOverview && !fixedTab && !browsingCompleted ? <nav aria-label="Visões do acompanhamento">
            {(
              [
                ["orders", "Ordens de serviço"],
                ["requests", "Solicitações"],
              ] as const
            ).map(([value, label]) => (
              <button
                key={value}
                type="button"
                aria-pressed={tab === value}
                onClick={() => {
                  setTab(value);
                  setPreValidationQueueOnly(false);
                  setPage(1);
                  setItems([]);
                  setStatus(value === 'orders' ? 'ALL' : 'OPEN');
                  // Evita exibir por alguns instantes o total da aba anterior.
                  setTotal(0);
                }}
              >
                {label}
              </button>
            ))}
          </nav> : null}
          {!usesProfileOverview ? <form
            className="shared-work__search"
            onSubmit={(event) => {
              event.preventDefault();
              setQuery(search);
              setPage(1);
            }}
          >
            <label>
              Buscar título, código ou equipamento
              <input
                maxLength={160}
                value={search}
                onChange={(event) => setSearch(event.target.value)}
              />
            </label>
            {!browsingCompleted ? <label>
              Situação
              <select
                value={status}
                onChange={(event) => {
                  setStatus(event.target.value as Status);
                  setPage(1);
                }}
              >
                <option value="ALL">Todas, incluindo concluídas</option>
                <option value="OPEN">Em aberto</option>
                <option value="CLOSED">Concluídas ou encerradas</option>
                {tab === 'orders' && qualitySafetyArea ? <option value="SIGNATURES">Assinaturas pendentes</option> : null}
              </select>
            </label> : null}
            <button>Buscar</button>
            <button
              type="button"
              disabled={loading}
              onClick={() => void load()}
            >
              Atualizar
            </button>
          </form> : null}
          {error ? (
            <p role="alert" className="shared-work__error">
              {error}
            </p>
          ) : null}
          {!usesProfileOverview && loading ? <p role="status">Consultando…</p> : null}
          {!usesProfileOverview && !loading && !items.length ? (
            <p>Nenhum registro neste filtro ou no seu escopo autorizado.</p>
          ) : null}
          {!usesProfileOverview ? <div className="shared-work__list">
            {items.map((item) => (
              <button
                key={item.id}
                type="button"
                className="shared-work__row"
                onClick={() => void inspect(item, tab)}
                disabled={!canReadDetail}
                aria-label={`Abrir ${item.codigo ?? "solicitação"}: ${item.titulo}`}
              >
                <span>
                  <strong>{text(item.titulo)}</strong>
                  {item.codigo ? <small>{text(item.codigo)}</small> : null}
                </span>
                <span className="shared-work__status">
                  {item.devolvida
                    ? "Devolvida para correção"
                    : (labels[
                        String(
                          item.execucao_status === "PAUSED"
                            ? "PAUSED"
                            : (item.os_status ?? item.status),
                        )
                      ] ?? text(item.status))}
                </span>
                <span aria-hidden="true">›</span>
              </button>
            ))}
          </div> : null}
          {!usesProfileOverview ? <footer>
            <button
              type="button"
              disabled={loading || page <= 1}
              onClick={() => setPage((v) => v - 1)}
            >
              Anterior
            </button>
            <span>
              Página {page} · {total} registros
            </span>
            <button
              type="button"
              disabled={loading || page * 30 >= total}
              onClick={() => setPage((v) => v + 1)}
            >
              Próxima
            </button>
          </footer> : null}
        </>
      )}
      <dialog
        ref={dialog}
        className="shared-work__dialog"
        aria-labelledby="shared-detail-title"
        onCancel={(event) => {
          event.preventDefault();
          if (!saving) close();
        }}
        onClick={(event) => {
          if (event.target === dialog.current && !saving) close();
        }}
      >
        <div className="shared-work__dialog-content">
          <header>
            <div>
              <small>
                {detail?.tab === "orders"
                  ? text(row?.codigo)
                  : "Solicitação ao PCM"}
              </small>
              <h2 id="shared-detail-title">{text(row?.titulo)}</h2>
            </div>
            <button type="button" disabled={saving} onClick={close}>
              Fechar
            </button>
          </header>
          {detailLoading ? <p role="status">Carregando detalhes…</p> : null}
          {detailError ? (
            <p role="alert" className="shared-work__error">
              {detailError}
            </p>
          ) : null}
          {row && !detailLoading && !detailError ? (
            <>
              <p>
                <strong>
                  {row.devolvida
                    ? "Devolvida para correção"
                    : (labels[String(row.os_status ?? row.status)] ??
                      text(row.status))}
                </strong>
              </p>
              <dl>
                {[
                  [
                    "Equipamento",
                    `${text(row.ativo_tag)} · ${text(row.ativo_nome)}`,
                  ],
                  ["Planta", row.planta],
                  ["Setor", row.setor],
                  ["Linha", row.linha],
                  ["Solicitante", row.solicitante],
                  ["PCM", row.pcm],
                  ["Tipo", labels[String(row.tipo ?? row.tipo_trabalho)]],
                  ["Prioridade", labels[String(row.prioridade)]],
                  ["Responsável designado", row.responsavel],
                  ["Executor", row.executor],
                  ["Criada", date(row.criada_em)],
                  ["Programada", date(row.programada_para)],
                  ["Liberada", date(row.liberada_em)],
                  ["Início real", date(row.iniciada_em)],
                  ["Conclusão técnica", date(row.conclusao_tecnica_em)],
                  ["Encerrada", date(row.encerrada_em)],
                ]
                  .filter(([, value]) => value && value !== "—")
                  .map(([label, value]) => (
                    <div key={String(label)}>
                      <dt>{text(label)}</dt>
                      <dd>{text(value)}</dd>
                    </div>
                  ))}
              </dl>
              <h3>Descrição</h3>
              <p className="shared-work__multiline">{text(row.descricao)}</p>
              {row.parecer ? (
                <p>
                  <strong>Parecer do PCM:</strong> {text(row.parecer)}
                </p>
              ) : null}
              {report?.triagem ? (
                <>
                  <h3>Avaliação do solicitante</h3>
                  <p>{text(report.triagem.situacao_atual)}</p>
                  <ul>
                    {assessmentQuestions.map(([key, label]) => (
                      <li key={key}>
                        {label}{" "}
                        <strong>
                          {report.triagem?.[key] === true
                            ? "Sim"
                            : report.triagem?.[key] === false
                              ? "Não"
                              : "Não informado"}
                        </strong>
                      </li>
                    ))}
                  </ul>
                </>
              ) : null}
              {report?.foto && /^data:image\/jpeg;base64,/.test(report.foto) ? (
                <img
                  className="shared-work__photo"
                  src={report.foto}
                  alt="Foto anexada pelo solicitante"
                />
              ) : null}
              {detail?.tab === "requests" ? (
                <>
                  <p>
                    Validação indicada:{" "}
                    {[
                      row.qualidade ? "Qualidade" : "",
                      row.seguranca ? "Segurança" : "",
                    ]
                      .filter(Boolean)
                      .join(" + ") || "Não indicada"}
                  </p>
                  {Array.isArray(row.validacoes_pre_os) && row.validacoes_pre_os.length ? (
                    <section className="shared-work__pre-validations" aria-label="Decisões pré-OS">
                      <h3>Validações antes da OS</h3>
                      {(row.validacoes_pre_os as Record<string, unknown>[]).map((validation) => (
                        <p key={`${String(validation.area)}-${String(validation.decidida_em)}`}>
                          <strong>{validation.area === "QUALITY" ? "Qualidade" : "Segurança"}: {validation.decisao === "APPROVED" ? "Validada" : "Recusada"}</strong>
                          {" · "}{text(validation.nome)} · {date(validation.decidida_em)}
                          {validation.observacao ? <><br />{text(validation.observacao)}</> : null}
                        </p>
                      ))}
                    </section>
                  ) : null}
                  <p>Pedido: {row.id}</p>
                  {row.os_codigo ? <p>OS vinculada: <strong>{text(row.os_codigo)}</strong> · {labels[String(row.os_status)] ?? text(row.os_status)}</p> : null}
                  {decisionError ? <p role="alert" className="shared-work__error">{decisionError}</p> : null}
                  {detail?.tab === "requests" && !row.minha && !row.os_codigo && row.devolvida !== true &&
                    !["CANCELLED", "CLOSED", "RESOLVED", "CHANGES_REQUESTED"].includes(String(row.status)) &&
                    ((qualitySafetyArea === "quality" && row.qualidade === true) ||
                      (qualitySafetyArea === "safety" && row.seguranca === true)) ? (() => {
                        const areaCode = qualitySafetyArea === "quality" ? "QUALITY" : "SAFETY";
                        const validation = (Array.isArray(row.validacoes_pre_os) ? row.validacoes_pre_os as Record<string, unknown>[] : [])
                          .find((item) => item.area === areaCode);
                        return validation ? null : (
                          <section className="shared-work__pre-validation-action" aria-label={`Validação pré-OS de ${areaCode === "QUALITY" ? "Qualidade" : "Segurança"}`}>
                            <label>
                              Parecer da área
                              <textarea value={preValidationNote} maxLength={4000} minLength={3} required
                                onChange={(event) => setPreValidationNote(event.target.value)}
                                placeholder="Registre a análise que fundamenta sua decisão." />
                            </label>
                            <div className="shared-work__decision">
                              <button className="shared-work__approve" type="button" disabled={saving || preValidationNote.trim().length < 3}
                                onClick={() => void submitPreOrderValidation("APPROVE")}>Validar solicitação</button>
                              <button type="button" disabled={saving || preValidationNote.trim().length < 3}
                                onClick={() => void submitPreOrderValidation("REJECT")}>Recusar solicitação</button>
                            </div>
                          </section>
                        );
                      })() : null}
                  {canDecideRequest &&
                  (!row.os_codigo || ["DRAFT", "APPROVED"].includes(String(row.os_status))) &&
                  row.devolvida !== true &&
                  !["CANCELLED", "CLOSED"].includes(String(row.status)) ? (
                    <>
                      <label className="shared-work__specialty">
                        Especialidade técnica da execução
                        <select value={selectedTechnicalSpecialty} onChange={(event) => setSelectedTechnicalSpecialty(event.target.value)} disabled={saving || technicalSpecialtiesLoading} required>
                          <option value="">{technicalSpecialtiesLoading ? "Carregando especialidades…" : "Selecione a especialidade adequada"}</option>
                          {technicalSpecialties.map((specialty) => <option key={specialty.id} value={specialty.nome}>{specialty.area_nome} · {specialty.nome}</option>)}
                        </select>
                        <small>A OS será direcionada a técnicos com esta especialidade e escopo no setor do ativo.</small>
                        {technicalSpecialtiesError ? <span role="alert">{technicalSpecialtiesError}</span> : null}
                      </label>
                      <div className="shared-work__decision" role="group" aria-label="Decisão do PCM">
                        <button
                          className="shared-work__approve"
                          type="button"
                          disabled={saving || technicalSpecialtiesLoading || !selectedTechnicalSpecialty}
                          onClick={() => void confirmPcmDecision("RELEASE")}
                        >
                          {saving ? "Confirmando decisão…" : row.os_codigo ? "Liberar OS vinculada" : "Criar e liberar OS"}
                        </button>
                        {!row.os_codigo ? (
                          <button type="button" disabled={saving || technicalSpecialtiesLoading || !selectedTechnicalSpecialty} onClick={() => void confirmPcmDecision("VERIFY")}>
                            Reavaliar
                          </button>
                        ) : null}
                      </div>
                    </>
                  ) : null}
                  {row.devolvida === true &&
                  row.minha === true &&
                  canRequest &&
                  !detailError ? (
                    <button type="button" onClick={() => begin(row)}>
                      Corrigir meu pedido
                    </button>
                  ) : null}
                </>
              ) : qualitySafetyArea === 'quality' && row.status === 'COMPLETED' ? (
                <QualityOrderHistory row={row} />
              ) : (
                <>
                  <h3>Acompanhamento das áreas</h3>
                  {["QUALITY", "SAFETY"].map((value) => (
                    <p key={value}>
                      {labels[value]}:{" "}
                      {observed.some((ob) => ob.area === value)
                        ? "acompanhamento registrado"
                        : "sem acompanhamento registrado"}
                    </p>
                  ))}
                  <h3>Roteiro e plano da OS</h3>
                  <p>Roteiro: {text(row.checklist_nome ?? row.roteiro_nome ?? row.checklist_codigo ?? (Array.isArray(row.checklist_itens) && row.checklist_itens.length ? "Roteiro congelado" : "Sem roteiro vinculado"))}{Array.isArray(row.checklist_itens) && row.checklist_itens.length ? ` · ${row.checklist_itens.length} etapa(s) congelada(s)` : ""}</p>
                  <p>Plano: {text(row.plano_nome ?? row.plano_codigo ?? "OS sem plano associado")}</p>
                  {observed.map((ob, i) => (
                    <p key={i}>
                      <strong>
                        {labels[String(ob.area)]} · {text(ob.nome)}
                      </strong>{" "}
                      · {date(ob.data)}
                      <br />
                      {text(ob.observacao)}
                    </p>
                  ))}
                  <h3>Validações finais</h3>
                  <p>
                    {Number(row.assinaturas_exigidas ?? validation.assinaturas_exigidas ?? 0) > 0
                      ? `${text(row.assinaturas_realizadas ?? validation.assinaturas_realizadas)} de ${text(row.assinaturas_exigidas ?? validation.assinaturas_exigidas)} assinaturas · ${text(row.politica_assinatura ?? validation.politica_assinatura)}`
                      : "Sem validação final exigida para esta OS."}
                  </p>
                  {recordedSignatures.length
                    ? recordedSignatures.map(
                        (signature: Record<string, unknown>, i: number) => (
                          <p key={i}>
                            {text(signature.nome ?? signature.usuario)} · {text(signature.perfil ?? signature.area)} ·{" "}
                            {date(signature.data ?? signature.assinada_em)}
                            <br />
                            {text(signature.significado)}
                          </p>
                        ),
                      )
                    : null}
                  {Array.isArray(row.auditoria) && row.auditoria.length ? <section className="shared-work__audit shared-work__pre-validations" aria-label="Auditoria da ordem de serviço">
                    <h3>Auditoria da OS</h3>
                    {(row.auditoria as Record<string, unknown>[]).map((event, index) => <p key={index}>
                      <strong>{text(event.acao)}</strong>
                      {' · '}{text(event.usuario)} · {text(event.perfil)} · {date(event.ocorreu_em)}
                    </p>)}
                  </section> : null}
                  {row.assinatura_final_pendente === true ? (
                    <section className="shared-work__final-signature" aria-label="Validação final da ordem de serviço">
                      <h3>Validação final da sua área</h3>
                      <p>A execução foi concluída. Assine a OS para encerrar ou devolva ao PCM com uma justificativa.</p>
                      {!finalSignatureForm ? <div className="shared-work__actions">
                        <button type="button" disabled={saving} onClick={() => { setFinalSignatureDecision("APPROVE"); setFinalSignatureForm(true); setFinalSignatureNote(""); setFinalSignatureMeaning("Validação final da execução da ordem de serviço."); }}>Assinar OS</button>
                        <button type="button" disabled={saving} onClick={() => { setFinalSignatureDecision("REJECT"); setFinalSignatureForm(true); setFinalSignatureNote(""); setFinalSignatureMeaning(""); }}>Recusar e devolver ao PCM</button>
                      </div> : <form className="shared-work__form" onSubmit={(event) => { event.preventDefault(); void decideFinalSignature(finalSignatureDecision); }}>
                        <label>
                          {finalSignatureDecision === "APPROVE" ? "Declaração da validação" : "Motivo da devolução"}
                          <textarea required minLength={10} maxLength={4000} value={finalSignatureNote} disabled={saving} onChange={(event) => setFinalSignatureNote(event.target.value)} />
                        </label>
                        {finalSignatureDecision === "APPROVE" ? <label>Significado da assinatura<input required minLength={3} maxLength={240} value={finalSignatureMeaning} disabled={saving} onChange={(event) => setFinalSignatureMeaning(event.target.value)} /></label> : null}
                        <div className="shared-work__actions">
                          <button type="submit" disabled={saving || finalSignatureNote.trim().length < 10 || (finalSignatureDecision === "APPROVE" && finalSignatureMeaning.trim().length < 3)}>{saving ? "Registrando…" : finalSignatureDecision === "APPROVE" ? "Confirmar assinatura" : "Confirmar devolução"}</button>
                          <button type="button" disabled={saving} onClick={() => { setFinalSignatureForm(false); setFinalSignatureNote(""); setFinalSignatureMeaning(""); }}>Cancelar</button>
                        </div>
                      </form>}
                    </section>
                  ) : null}
                  <h3>Histórico de execução</h3>
                  {Array.isArray(row.execucoes) && row.execucoes.length ? (
                    row.execucoes.map(
                      (execution: Record<string, unknown>, i: number) => (
                        <p key={i}>
                          <strong>
                            {text(execution.executor)} ·{" "}
                            {labels[String(execution.status)] ??
                              text(execution.status)}
                          </strong>
                          <br />
                          {date(execution.inicio)} até{" "}
                          {date(execution.conclusao)}
                          <br />
                          {Array.isArray(execution.tecnicos_auxiliares) && execution.tecnicos_auxiliares.length > 0 ? <>
                            Colaboradores: {execution.tecnicos_auxiliares.map((person: Record<string, unknown>) => text(person.nome)).join(', ')}
                            <br />
                          </> : null}
                          {text(execution.resultado)}
                        </p>
                      ),
                    )
                  ) : (
                    <p>Nenhuma execução registrada.</p>
                  )}
                  {(canQuality || canSafety) &&
                  Boolean(row.liberada_em) &&
                  row.status !== "CANCELLED" &&
                  !observing ? (
                    <button
                      type="button"
                      onClick={() => {
                        setObserving(true);
                        setArea(canQuality ? "QUALITY" : "SAFETY");
                        setNote("");
                      }}
                    >
                      Registrar acompanhamento
                    </button>
                  ) : null}
                  {observing ? (
                    <form
                      className="shared-work__form"
                      onSubmit={(event) => {
                        event.preventDefault();
                        void record();
                      }}
                    >
                      <h3>Registrar acompanhamento</h3>
                      <label>
                        Área
                        <select
                          value={area}
                          disabled={saving}
                          onChange={(event) => setArea(event.target.value)}
                        >
                          {canQuality ? (
                            <option value="QUALITY">Qualidade</option>
                          ) : null}
                          {canSafety ? (
                            <option value="SAFETY">Segurança</option>
                          ) : null}
                        </select>
                      </label>
                      <label>
                        Observação
                        <textarea
                          autoFocus
                          required
                          minLength={3}
                          maxLength={4000}
                          value={note}
                          disabled={saving}
                          onChange={(event) => setNote(event.target.value)}
                        />
                      </label>
                      <p>
                        Este registro documenta o acompanhamento neste horário.
                        Não substitui a assinatura final.
                      </p>
                      <button disabled={saving || note.trim().length < 3}>
                        {saving ? "Registrando…" : "Registrar"}
                      </button>
                    </form>
                  ) : null}
                </>
              )}
            </>
          ) : null}
        </div>
      </dialog>
    </section>
  );
}
