import { useCallback, useEffect, useRef, useState } from "react";
import { SharedRequestForm } from "./SharedRequestForm";
import {
  assessmentQuestions,
  workDate as date,
  workLabels as labels,
  workText as text,
  type SharedApi,
  type SharedRow as Row,
} from "./sharedWorkModel";
import { ordersForQualityMetric, QualitySafetyOverview, type QualityOrderMetric, type QualitySafetyArea } from './QualitySafetyOverview';
import { describeOperationalFailure } from '../services/ui/operationalDiagnostic';
import { permitsAction } from '../services/auth/permissionActions';
import { ProductionOverview } from './ProductionOverview';
import { QualityOrderHistory } from './QualityOrderHistory';
import "./SharedWorkPanel.css";

type Tab = "requests" | "orders";
type Status = "ALL" | "OPEN" | "CLOSED" | "COMPLETED";
export function SharedWorkPanel({
  apiUrl,
  token,
  capabilities = [],
  fixedTab,
  initialStatus = "ALL",
  embedded = false,
  showProfileOverview = true,
  profile,
  focusedRequestId,
  onOpenQr,
  onOpenOrders,
  onOpenValidations,
}: {
  apiUrl: string;
  token: string;
  capabilities?: readonly string[];
  fixedTab?: Tab;
  initialStatus?: "ALL" | "OPEN" | "CLOSED";
  embedded?: boolean;
  /** Mantém o resumo no início; a aba "OS" sempre abre a lista completa. */
  showProfileOverview?: boolean;
  profile?: string;
  focusedRequestId?: string;
  onOpenQr?: () => void;
  onOpenOrders?: (status?: "ALL" | "OPEN" | "CLOSED") => void;
  onOpenValidations?: () => void;
}) {
  const [tab, setTab] = useState<Tab>(fixedTab ?? "orders"),
    [items, setItems] = useState<Row[]>([]),
    [page, setPage] = useState(1),
    [total, setTotal] = useState(0);
  const [search, setSearch] = useState(""),
    [query, setQuery] = useState(""),
    [status, setStatus] = useState<Status>(initialStatus),
    [completedTotal, setCompletedTotal] = useState(0),
    [browsingCompleted, setBrowsingCompleted] = useState(false),
    [qualityMetric, setQualityMetric] = useState<QualityOrderMetric | null>(null),
    [loading, setLoading] = useState(false),
    [error, setError] = useState(""),
    [notice, setNotice] = useState("");
  const [form, setForm] = useState(false),
    [initial, setInitial] = useState<Row | undefined>(),
    [detail, setDetail] = useState<{ row: Row; tab: Tab } | null>(null),
    [detailLoading, setDetailLoading] = useState(false),
    [detailError, setDetailError] = useState("");
  const [decisionError, setDecisionError] = useState("");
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
  const canRequest = capabilities.includes("maintenance.shared.request"),
    canQuality = capabilities.includes("maintenance.shared.observe.quality"),
    canSafety = capabilities.includes("maintenance.shared.observe.safety"),
    canManageWorkOrders = capabilities.includes("maintenance.work-orders.manage");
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
  const browsingQualityOrders = browsingCompleted || Boolean(qualityMetric);
  const visibleItems = qualityMetric ? ordersForQualityMetric(items, qualityMetric) : items;
  const usesProfileOverview = Boolean(showProfileOverview && !browsingQualityOrders && (qualitySafetyArea || isProduction) && tab === 'orders');
  useEffect(() => {
    if (browsingQualityOrders) {
      heading.current?.focus({ preventScroll: true });
      heading.current?.scrollIntoView({ block: 'start' });
    }
  }, [browsingQualityOrders]);
  function browseQualityOrders(filter: "ALL" | "OPEN" | "CLOSED" = "ALL") {
    if (filter !== 'CLOSED') {
      onOpenOrders?.(filter);
      return;
    }
    setItems([]);
    setTotal(completedTotal);
    setLoading(true);
    setPage(1);
    setStatus('COMPLETED');
    setBrowsingCompleted(true);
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
  const load = useCallback(
    async (signal?: AbortSignal) => {
      setLoading(true);
      try {
        const result = await api<{ itens: Row[]; total: number; total_concluidas?: number }>(
          `/${tab}?${new URLSearchParams({ busca: query, pagina: String(page), situacao: status })}`,
          undefined,
          "GET",
          signal,
        );
        if (!signal?.aborted) {
          setItems(result.itens);
          setTotal(result.total);
          if (tab === 'orders' && status === 'ALL') setCompletedTotal(result.total_concluidas ?? 0);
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
    [api, tab, page, query, status],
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
    setDetailError("");
  }
  const inspect = useCallback(async (row: Row, source: Tab) => {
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
  }, [api]);
  useEffect(() => {
    if (focusedRequestId) void inspect({ id: focusedRequestId }, "requests");
  }, [focusedRequestId, inspect]);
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
  async function confirmPcmDecision(decision: "RELEASE" | "VERIFY") {
    if (!detail || detail.tab !== "requests") return;
    const request = detail.row;
    const requestedType = String(request.tipo ?? "CORRECTIVE").toUpperCase();
    const workType = ["CORRECTIVE", "PREVENTIVE", "LUBRICATION", "IMPROVEMENT"].includes(requestedType)
      ? requestedType
      : "CORRECTIVE";
    const requestedPriority = String(request.prioridade ?? "MEDIUM").toUpperCase();
    const priority = ["LOW", "MEDIUM", "HIGH", "CRITICAL"].includes(requestedPriority)
      ? requestedPriority
      : "MEDIUM";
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
      | { triagem?: Record<string, unknown>; foto?: string; programada_para?: string | null }
      | undefined;
  const observed = Array.isArray(row?.acompanhamentos)
    ? (row.acompanhamentos as Record<string, unknown>[])
    : [];
  return (
    <section
      className={`shared-work${embedded ? " shared-work--embedded" : ""}`}
      aria-label="Solicitações e acompanhamento de manutenção"
    >
      {!usesProfileOverview ? <header>
        <div>
          <h1 ref={heading} tabIndex={-1}>
            {browsingCompleted ? "OS concluídas" : qualityMetric === 'active' ? "OS em acompanhamento" : qualityMetric === 'highPriority' ? "OS de prioridade alta" : embedded ? "Solicitações" : "Solicitações e manutenção"}
          </h1>
          {!embedded ? <p>Consulte os trabalhos e pedidos da sua unidade.</p> : null}
        </div>
        {browsingQualityOrders ? (
          <button type="button" onClick={() => {
            if (browsingCompleted) {
              setItems([]);
              setLoading(true);
              setPage(1);
              setStatus(initialStatus);
              setBrowsingCompleted(false);
            }
            setQualityMetric(null);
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
            heading.current?.focus();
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
            completedTotal={qualitySafetyArea === 'quality' ? completedTotal : undefined}
            loading={loading}
            canRequest={canRequest}
            onRequest={() => begin()}
            onRefresh={() => void load()}
            onOpen={(item) => void inspect(item, 'orders')}
            onOpenQr={onOpenQr}
            onOpenValidations={onOpenValidations}
            onBrowseOrders={qualitySafetyArea === 'quality' ? browseQualityOrders : onOpenOrders}
            onBrowseMetric={qualitySafetyArea === 'quality' ? setQualityMetric : undefined}
          /> : null}
          {usesProfileOverview && isProduction ? <ProductionOverview
            items={items}
            loading={loading}
            canRequest={canRequest}
            onRequest={() => begin()}
            onRefresh={() => void load()}
            onOpen={(item) => void inspect(item, 'orders')}
            onOpenQr={onOpenQr}
          /> : null}
          {!usesProfileOverview && !fixedTab && !browsingQualityOrders ? <nav aria-label="Visões do acompanhamento">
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
                  setPage(1);
                  setItems([]);
                  // Evita exibir por alguns instantes o total da aba anterior.
                  setTotal(0);
                }}
              >
                {label}
              </button>
            ))}
          </nav> : null}
          {!usesProfileOverview && !qualityMetric ? <form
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
                  setStatus(event.target.value as "ALL" | "OPEN" | "CLOSED");
                  setPage(1);
                }}
              >
                <option value="ALL">Todas, incluindo concluídas</option>
                <option value="OPEN">Em aberto</option>
                <option value="CLOSED">Concluídas ou encerradas</option>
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
          {!usesProfileOverview && !loading && !visibleItems.length ? (
            <p>Nenhum registro neste filtro ou no seu escopo autorizado.</p>
          ) : null}
          {!usesProfileOverview ? <div className="shared-work__list">
            {visibleItems.map((item) => (
              <button
                key={item.id}
                type="button"
                className="shared-work__row"
                onClick={() => void inspect(item, tab)}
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
          {!usesProfileOverview && !qualityMetric ? <footer>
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
                  ["Programação solicitada", date(report?.programada_para)],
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
                  <p>Pedido: {row.id}</p>
                  {row.os_codigo ? <p>OS vinculada: <strong>{text(row.os_codigo)}</strong> · {labels[String(row.os_status)] ?? text(row.os_status)}</p> : null}
                  {decisionError ? <p role="alert" className="shared-work__error">{decisionError}</p> : null}
                  {canDecideRequest &&
                  (!row.os_codigo || ["DRAFT", "APPROVED"].includes(String(row.os_status))) &&
                  row.devolvida !== true &&
                  !["CANCELLED", "CLOSED"].includes(String(row.status)) ? (
                    <div className="shared-work__decision" role="group" aria-label="Decisão do PCM">
                      <button
                        className="shared-work__approve"
                        type="button"
                        disabled={saving}
                        onClick={() => void confirmPcmDecision("RELEASE")}
                      >
                        {saving ? "Confirmando decisão…" : row.os_codigo ? "Liberar OS vinculada" : "Criar e liberar OS"}
                      </button>
                      {!row.os_codigo ? (
                        <button type="button" disabled={saving} onClick={() => void confirmPcmDecision("VERIFY")}>
                          Reavaliar
                        </button>
                      ) : null}
                    </div>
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
                    {row.assinaturas_exigidas
                      ? `${text(row.assinaturas_realizadas)} de ${text(row.assinaturas_exigidas)} assinaturas · ${text(row.politica_assinatura).replaceAll("_", " ")}`
                      : "Sem validação final exigida para esta OS."}
                  </p>
                  {Array.isArray(row.assinaturas)
                    ? row.assinaturas.map(
                        (signature: Record<string, unknown>, i: number) => (
                          <p key={i}>
                            {text(signature.nome)} · {text(signature.perfil)} ·{" "}
                            {date(signature.data)}
                            <br />
                            {text(signature.significado)}
                          </p>
                        ),
                      )
                    : null}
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
                  {qualitySafetyArea === 'quality' ? <QualityOrderHistory row={row} showRecords={false} /> : null}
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
