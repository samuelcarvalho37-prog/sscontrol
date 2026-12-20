import "./PcmPlanning.css";
import "./PcmTrackingWorkspace.css";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { ArrowLeft, Plus, RefreshCw } from "lucide-react";
import {
  getPcmTracking,
  getAdminIntervention,
  saveAdminIntervention,
  sendAdminInterventionForValidation,
} from "../services/api/interventions";
import {
  releaseMaintenanceWorkOrder,
  requestWorkOrderUpdate,
  listWorkOrderSpecialties,
} from "../services/api/maintenanceAssignments";
import { listAdminEntity } from "../services/api/catalog";
import { promoteWorkOrderToPlan } from "../services/api/maintenanceAssignments";
import { listAdminChecklistModels } from "../services/api/checklists";
import type { AdminChecklistPlan } from "../types/checklists";
import { getGestorActionDetail } from "../services/api/gestor";
import type { AdminIntervention } from "../types/interventions";
import type { AdminEntityRecord } from "../types/catalog";
import type { GestorActionDetail } from "../types/gestor";
import type { WorkOrderSpecialty } from "../services/api/maintenanceAssignments";
import type { GestorOccurrence } from "../types/gestor";
import { PcmOccurrences } from "./PcmOccurrences";
import { isTrackingLate, type TrackingFilter } from "./pcmTrackingModel";
import { operationalLabel } from "../../../frontend/src/components/operationalLabels";

function priorityToken(value: unknown): "LOW" | "MEDIUM" | "HIGH" | "CRITICAL" {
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

function priorityChoice(value: unknown): "BAIXA" | "MEDIA" | "ALTA" | "CRITICA" {
  const token = priorityToken(value);
  return token === "CRITICAL" ? "CRITICA" : token === "HIGH" ? "ALTA" : token === "LOW" ? "BAIXA" : "MEDIA";
}

const FILTERS: { id: TrackingFilter; label: string }[] = [
  { id: "all", label: "Todas" },
  { id: "running", label: "Em execução" },
  { id: "blocked", label: "Paradas / bloqueadas" },
  { id: "late", label: "Programação vencida" },
  { id: "queued", label: "A executar" },
  { id: "completed", label: "Concluídas" },
];
const STATUS_LABELS: Record<string, string> = {
  IN_PROGRESS: "Em execução",
  EM_EXECUCAO: "Em execução",
  PAUSED: "Pausada",
  BLOCKED: "Bloqueada",
  BLOQUEADA: "Bloqueada",
  RELEASED: "Liberada",
  LIBERADA: "Liberada",
  COMPLETED: "Concluída",
  CONCLUIDA: "Concluída",
  OPEN: "Assumida",
  DRAFT: "Rascunho",
  RASCUNHO: "Rascunho",
  AGUARDANDO_LIBERACAO: "Pronta para envio",
  APPROVED: "Pronta para envio",
  AGUARDANDO_VALIDACAO: "Em revisão",
  IN_TECHNICAL_REVIEW: "Em revisão",
  AGUARDANDO_PECA: "Aguardando peça",
  CHANGES_REQUESTED: "Correção solicitada",
  CANCELLED: "Cancelada",
  CANCELADA: "Cancelada",
};
const label = (value: unknown) =>
  operationalLabel(value) || STATUS_LABELS[String(value ?? "")] ||
  String(value ?? "")
    .replaceAll("_", " ")
    .toLocaleLowerCase("pt-BR");
const date = (value?: string) =>
  value && Number.isFinite(Date.parse(value))
    ? new Date(value).toLocaleString("pt-BR")
    : "Sem programação";

export function PcmTrackingWorkspace({
  onSessionExpired,
  canReadOrders = true,
  canReadOccurrences = true,
  canRequestShared = false,
  initialChecklistId,
  initialOrderId,
  canManage = true,
  requestsContent,
  initialView = "orders",
  initialFilter = "all",
}: {
  onSessionExpired: () => void;
  initialChecklistId?: string;
  initialOrderId?: string;
  canManage?: boolean;
  requestsContent?: ReactNode;
  canReadOrders?: boolean;
  canReadOccurrences?: boolean;
  canRequestShared?: boolean;
  initialView?: "orders" | "occurrences" | "requests";
  initialFilter?: TrackingFilter;
}) {
  const [orders, setOrders] = useState<AdminIntervention[]>([]);
  const [filter, setFilter] = useState<TrackingFilter>(initialFilter);
  const [search, setSearch] = useState("");
  const [sector, setSector] = useState("");
  const [page, setPage] = useState(0);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [sectors, setSectors] = useState<{ id: string; nome: string }[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [selected, setSelected] = useState<AdminIntervention | null>(null);
  const [detail, setDetail] = useState<GestorActionDetail | null>(null);
  const [creating, setCreating] = useState(false);
  const [view, setView] = useState<"orders" | "occurrences" | "requests">(() => initialView === 'requests' && requestsContent ? 'requests' : initialView === 'occurrences' && canReadOccurrences ? 'occurrences' : canReadOrders ? 'orders' : canReadOccurrences ? 'occurrences' : 'requests');
  useEffect(() => {
    if (view === 'orders' && !canReadOrders || view === 'occurrences' && !canReadOccurrences || view === 'requests' && !requestsContent) {
      setView(canReadOrders ? 'orders' : canReadOccurrences ? 'occurrences' : 'requests')
      setSelected(null)
      setError('')
    }
  }, [view, canReadOrders, canReadOccurrences, Boolean(requestsContent)])
  const [qualityValidation, setQualityValidation] = useState(false);
  const [safetyValidation, setSafetyValidation] = useState(false);
  const [validationReason, setValidationReason] = useState('');
  const [origin, setOrigin] = useState<GestorOccurrence | null>(null);
  const [plans, setPlans] = useState<AdminEntityRecord[]>([]);
  const [assets, setAssets] = useState<AdminEntityRecord[]>([]);
  const [specialties, setSpecialties] = useState<WorkOrderSpecialty[]>([]);
  const [checklists, setChecklists] = useState<AdminChecklistPlan[]>([]);
  const [planId, setPlanId] = useState("");
  const [assetId, setAssetId] = useState("");
  const [workType, setWorkType] = useState("CORRETIVA");
  const [workSpecialty, setWorkSpecialty] = useState("");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [priority, setPriority] = useState("MEDIA");
  const [scheduled, setScheduled] = useState("");
  const [busy, setBusy] = useState(false);
  const [followup, setFollowup] = useState("");
  const [promotingPlan, setPromotingPlan] = useState(false);
  const [planCode, setPlanCode] = useState("");
  const [planName, setPlanName] = useState("");
  const [planRecurrence, setPlanRecurrence] = useState("30");
  const generation = useRef(0);
  const initialSource = useRef(initialChecklistId);
  useEffect(() => {
    if (initialSource.current) {
      const id = initialSource.current;
      initialSource.current = "";
      void beginCreate(null, id);
    }
  }, []);
  const [now, setNow] = useState(Date.now());
  const fail = useCallback(
    (cause: unknown) => {
      if (
        cause instanceof Error &&
        "code" in cause &&
        [
          "AUTH_UNAUTHORIZED",
          "GESTOR_SESSION_MISSING",
          "TOKEN_EXPIRED",
          "AUTH_TOKEN_EXPIRED",
        ].includes(String(cause.code))
      )
        onSessionExpired();
      setError(
        cause instanceof Error
          ? cause.message
          : "Não foi possível consultar o acompanhamento.",
      );
    },
    [onSessionExpired],
  );
  const load = useCallback(
    async (signal?: AbortSignal) => {
      if (!canReadOrders || view !== 'orders') { setLoading(false); return }
      setLoading(true);
      try {
        const result = await getPcmTracking(
          filter,
          search,
          sector,
          page,
          signal,
        );
        if (!signal?.aborted) {
          setOrders(result.itens);
          setCounts(result.contadores);
          setSectors(result.setores);
          setSelected((current) => {
            const refreshed =
              current && result.itens.find((item) => item.id === current.id);
            return refreshed ? { ...current, ...refreshed } : current;
          });
          setError("");
          setNow(Date.now());
        }
      } catch (cause) {
        if (!signal?.aborted) fail(cause);
      } finally {
        if (!signal?.aborted) setLoading(false);
      }
    },
    [fail, filter, search, sector, page, canReadOrders, view],
  );
  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    const timer = window.setInterval(() => {
      if (!document.hidden) void load(controller.signal);
    }, 30000);
    return () => {
      controller.abort();
      window.clearInterval(timer);
      generation.current++;
    };
  }, [load]);
  async function open(order: AdminIntervention) {
    const request = ++generation.current;
    setSelected(order);
    setDetail(null);
    setError("");
    setFollowup("");
    setLoading(true);
    try {
      const [record, execution] = await Promise.all([
        getAdminIntervention(order.id),
        order.acao_id
          ? getGestorActionDetail(order.acao_id)
          : Promise.resolve(null),
      ]);
      if (request === generation.current) {
        setSelected({ ...order, ...record });
        setDetail(execution);
      }
    } catch (cause) {
      if (request === generation.current) fail(cause);
    } finally {
      if (request === generation.current) setLoading(false);
    }
  }
  useEffect(() => {
    if (!initialOrderId || !canReadOrders) return;
    let cancelled = false;
    void getAdminIntervention(initialOrderId).then(record => { if (!cancelled) void open(record) }).catch(cause => { if (!cancelled) fail(cause) });
    return () => { cancelled = true; generation.current += 1 };
  }, [initialOrderId, fail, canReadOrders]);
  async function beginCreate(
    occurrence: GestorOccurrence | null = null,
    checklistId?: string,
  ) {
    setView("orders");
    setOrigin(occurrence);
    setQualityValidation(occurrence?.qualidade_solicitada === true);
    setSafetyValidation(occurrence?.seguranca_solicitada === true);
    setValidationReason('');
    setCreating(true);
    setSelected(null);
    setError("");
    setNotice("");
    setBusy(true);
    setTitle(occurrence?.titulo || "");
    setDescription(occurrence?.descricao || "");
    setPlanId("");
    setAssetId(occurrence?.ativo_id || "");
    setWorkType("CORRETIVA");
    setWorkSpecialty("");
    setScheduled("");
    setPriority(priorityChoice(occurrence?.severidade ?? occurrence?.criticidade ?? occurrence?.prioridade));
    try {
      const [catalog, models, assetCatalog, specialtyCatalog] = await Promise.all([
        listAdminEntity("planos"),
        listAdminChecklistModels(),
        listAdminEntity("ativos"),
        listWorkOrderSpecialties(),
      ]);
      setSpecialties(specialtyCatalog);
      const activeAssets = assetCatalog.rows.filter((asset) => ["ACTIVE", "ATIVO"].includes(String(asset.status_ciclo_vida || asset.lifecycle_status || "").toUpperCase()));
      const occurrenceAsset = occurrence?.ativo_id
        ? activeAssets.find((asset) => String(asset.id) === occurrence.ativo_id) ?? {
            id: occurrence.ativo_id,
            tag: occurrence.ativo_tag || occurrence.ativo_id,
            nome: occurrence.ativo_nome || "Equipamento da solicitação",
            status_ciclo_vida: "ACTIVE",
          }
        : null;
      setAssets(occurrenceAsset && !activeAssets.some((asset) => String(asset.id) === String(occurrenceAsset.id))
        ? [occurrenceAsset, ...activeAssets]
        : activeAssets);
      setPlans(
        catalog.rows.filter(
          (plan) =>
            String(plan.versao_status).toUpperCase() === "PUBLISHED" &&
            plan.is_synthetic !== true &&
            ["ACTIVE", "ATIVO"].includes(String(plan.status).toUpperCase()) &&
            Boolean(plan.versao_id) &&
          (!occurrence?.ativo_id || String(plan.ativo_id) === occurrence.ativo_id),
        ),
      );
      setChecklists(
        models.filter(
          (model) =>
            model.operacional &&
            model.versao_id &&
            Number(model.itens_count) > 0 &&
            (!occurrence?.ativo_id || model.ativo_id === occurrence.ativo_id),
        ),
      );
      if (checklistId) {
        const model = models.find(
          (item) => item.id === checklistId && item.operacional,
        );
        if (model?.versao_id) {
          setPlanId(`checklist:${String(model.versao_id)}`);
          setAssetId(model.ativo_id);
          setTitle(model.nome);
          setDescription(`Executar o checklist ${model.nome}.`);
        }
      }
    } catch (cause) {
      fail(cause);
    } finally {
      setBusy(false);
    }
  }
  async function dispatch(order: AdminIntervention) {
    let current = order;
    if (["RASCUNHO", "DRAFT"].includes(current.status)) {
      const analysis = current.analise_tecnica && typeof current.analise_tecnica === "object" ? current.analise_tecnica : {};
      const quality = analysis.validacao_qualidade === true;
      const safety = analysis.validacao_seguranca === true;
      await sendAdminInterventionForValidation({
        intervencao_id: current.id,
        politica_assinatura: quality && safety ? "QUALIDADE_E_SEGURANCA" : quality ? "QUALIDADE" : safety ? "SEGURANCA" : "QUALIDADE_OU_SEGURANCA",
        comentario:
          "Encaminhamento operacional do PCM com validações conforme análise da solicitação.",
        exige_segregacao: "NAO",
      });
      current = await getAdminIntervention(current.id);
    }
    if (["AGUARDANDO_LIBERACAO", "APPROVED"].includes(current.status))
      await releaseMaintenanceWorkOrder(current.id);
    current = await getAdminIntervention(current.id);
    if (
      !["LIBERADA", "RELEASED", "EM_EXECUCAO", "IN_PROGRESS"].includes(
        current.status,
      )
    )
      throw new Error(
        "A OS foi salva, mas ainda não está liberada. Confira a revisão ou a pendência informada antes de reenviar.",
      );
    return current;
  }
  async function promoteSelectedWorkOrder(event: React.FormEvent) {
    event.preventDefault();
    if (!selected?.ativo_id || !planCode.trim() || !planName.trim()) {
      setError("Informe o código, o nome do plano e confirme o ativo da OS.");
      return;
    }
    const recurrenceDays = Number(planRecurrence);
    if (!Number.isInteger(recurrenceDays) || recurrenceDays < 1 || recurrenceDays > 36_500) {
      setError("A periodicidade deve estar entre 1 e 36.500 dias.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      await promoteWorkOrderToPlan(selected.id, {
        codigo: planCode.trim().toUpperCase(),
        nome: planName.trim(),
        ativo_id: selected.ativo_id,
        componente_id: selected.componente_id ?? null,
        tipo: "PREVENTIVE",
        checklist_versao_id: null,
        criticidade: priorityToken(selected.prioridade),
        recorrencia_dias: recurrenceDays,
        duracao_estimada_minutos: null,
        exige_loto: false,
        exige_evidencia: false,
        maximo_sessoes: 1,
        modo_parada: "EXECUTOR_DECISION",
        analise_tecnica: selected.analise_tecnica ?? {},
        area_tecnica_id: null,
      });
      setPromotingPlan(false);
      setNotice("OS encerrada promovida a plano de manutenção. Repetir a promoção não cria outro plano.");
    } catch (cause) {
      fail(cause);
    } finally {
      setBusy(false);
    }
  }
  async function create(event: React.FormEvent) {
    event.preventDefault();
    const checklist = planId.startsWith("checklist:")
      ? checklists.find((item) => String(item.versao_id) === planId.slice(10))
      : undefined;
    const plan = plans.find((item) => String(item.versao_id) === planId);
    const selectedAssetId = String(origin?.ativo_id || assetId || checklist?.ativo_id || plan?.ativo_id || "");
    if (workType === "PREVENTIVA" && !plan) {
      setError("Uma OS preventiva precisa ser gerada por um plano de manutenção.");
      return;
    }
    if (plan && !scheduled) {
      setError("Informe o vencimento da OS programada a partir do plano.");
      return;
    }
    if (!selectedAssetId || title.trim().length < 3 || description.trim().length < 3) {
      setError(
        "Selecione o ativo e preencha título e descrição com pelo menos três caracteres.",
      );
      return;
    }
    if (!workSpecialty.trim()) {
      setError("Selecione a especialidade necessária para encaminhar a OS a um técnico elegível.");
      return;
    }
    setBusy(true);
    setError("");
    let saved: AdminIntervention | null = null;
    try {
      saved = await saveAdminIntervention({
        origem: plan ? "PROGRAMACAO" : origin ? "OCCURRENCE" : "PCM",
        entidade_origem_id: origin?.id,
        ativo_id: selectedAssetId,
        ...(checklist
          ? { checklist_versao_id: String(checklist.versao_id) }
          : plan ? { plano_versao_id: planId } : {}),
        tipo: workType,
        titulo: title.trim(),
        descricao: description.trim(),
        prioridade: priority,
        planejada_para: scheduled
          ? new Date(scheduled).toISOString()
          : undefined,
        modo_parada_manutencao: String(
          plan?.modo_parada_manutencao ||
            plan?.modo_parada ||
            "EXECUTOR_DECISION",
        ),
        exige_liberacao_pos_intervencao: qualityValidation || safetyValidation,
        analise_tecnica: { validacao_qualidade: qualityValidation, validacao_seguranca: safetyValidation, justificativa_validacao: validationReason, especialidade: workSpecialty },
      });
      setCreating(false);
      setNotice(
        `OS ${saved.codigo} criada em rascunho. Revise e aprove antes de programar ou liberar para execução.`,
      );
      await load();
    } catch (cause) {
      if (saved) {
        setCreating(false);
        setSelected(await getAdminIntervention(saved.id).catch(() => saved));
        setNotice(
          `OS ${saved.codigo} foi salva. Confira o erro de encaminhamento antes de tentar novamente; não é necessário criar outra OS.`,
        );
        await load();
      }
      fail(cause);
    } finally {
      setBusy(false);
    }
  }
  const visible = orders;
  const originAssetOption: AdminEntityRecord | null = origin?.ativo_id
    ? {
        id: origin.ativo_id,
        tag: origin.ativo_tag || origin.ativo_id,
        nome: origin.ativo_nome || 'Equipamento da solicitação',
        status_ciclo_vida: 'ACTIVE',
      }
    : null;
  const assetOptions = originAssetOption && !assets.some(asset => String(asset.id) === String(originAssetOption.id))
    ? [originAssetOption, ...assets]
    : assets;
  return (
    <main
      className="content pcm-maintenance-workspace pcm-tracking"
      aria-label="Acompanhamento da manutenção"
    >
      <header className="pcm-planning-heading">
        <h1>Acompanhamento</h1>
        <div className="pcm-tracking-actions">
          <button
            type="button"
            title="Atualizar acompanhamento"
            onClick={() => void load()}
            disabled={loading || busy}
            aria-label="Atualizar acompanhamento"
          >
            <RefreshCw size={16} />
          </button>
          <button
            type="button"
            onClick={() => void beginCreate()}
            disabled={busy}
            hidden={!canManage}
          >
            <Plus size={16} />
            Criar OS
          </button>
          {!canManage && canRequestShared && requestsContent ? <button type="button" onClick={() => { setView("requests"); setCreating(false); setSelected(null); }}>
            <Plus size={16} />
            Solicitar OS
          </button> : null}

        </div>
      </header>
      <div className="pcm-planning-page">
        <nav className="pcm-tracking-tabs" aria-label="Visão do acompanhamento">
          <button
            type="button"
            hidden={!canReadOrders}
            aria-pressed={view === "orders"}
            disabled={busy}
            onClick={() => {
              setView("orders");
              setCreating(false);
              setSelected(null);
            }}
          >
            Ordens de serviço
          </button>
          <button
            type="button"
            hidden={!canReadOccurrences}
            aria-pressed={view === "occurrences"}
            disabled={busy}
            onClick={() => {
              generation.current++;
              setView("occurrences");
              setCreating(false);
              setSelected(null);
            }}
          >
            Ocorrências
          </button>
          {requestsContent ? <button type="button" aria-pressed={view === "requests"} onClick={() => { setView("requests"); setCreating(false); setSelected(null); }}>Solicitações</button> : null}
        </nav>
        {error ? <p role="alert">{error}</p> : null}
        {notice ? <p role="status">{notice}</p> : null}
        {view === "requests" ? requestsContent : view === "occurrences" ? (
          <PcmOccurrences
            canManage={canManage}
            onCreateOrder={(occurrence) => void beginCreate(occurrence)}
          />
        ) : creating ? (
          <form
            className="pcm-tracking-form"
            onSubmit={(event) => void create(event)}
          >
            <h2>Nova ordem de serviço</h2>
            <label>
              Ativo
              <select value={origin?.ativo_id || assetId} onChange={(event) => setAssetId(event.target.value)} disabled={busy || Boolean(origin?.ativo_id)} required>
                <option value="">Selecione o ativo</option>
                {assetOptions.map((asset) => <option key={asset.id} value={asset.id}>{String(asset.tag || asset.id)} · {String(asset.nome || asset.name || "")}</option>)}
              </select>
            </label>
            <label>
              Tipo de trabalho
              <select value={workType} onChange={(event) => setWorkType(event.target.value)} disabled={busy}>
                <option value="CORRETIVA">Corretiva</option><option value="PREVENTIVA">Preventiva</option><option value="MELHORIA">Melhoria</option>
              </select>
            </label>
            <label className="wide">
              Plano ou roteiro (opcional)
              <select
                value={planId}
                onChange={(event) => setPlanId(event.target.value)}
                disabled={busy}
              >
                <option value="">Sem plano ou checklist</option>
                <optgroup label="Checklists prontos para execução">
                  {checklists.map((model) => (
                    <option
                      key={model.id}
                      value={`checklist:${String(model.versao_id)}`}
                    >
                      {model.nome} · {model.ativo_tag || model.ativo_nome}
                    </option>
                  ))}
                </optgroup>
                {plans.map((plan) => (
                  <option
                    key={String(plan.versao_id)}
                    value={String(plan.versao_id)}
                  >
                    {String(plan.nome)} ·{" "}
                    {String(plan.ativo_tag || plan.ativo_nome || "")}
                  </option>
                ))}
              </select>
            </label>
            <label className="wide">
              Especialidade técnica necessária
              <select value={workSpecialty} onChange={(event) => setWorkSpecialty(event.target.value)} disabled={busy || specialties.length === 0} required>
                <option value="">Selecione a especialidade</option>
                {specialties.map((specialty) => <option key={specialty.id} value={specialty.nome}>{specialty.area_nome} · {specialty.nome}</option>)}
              </select>
              {!busy && !specialties.length ? <small role="status">Não há cargos técnicos ativos no catálogo. Cadastre uma especialidade em TI antes de liberar execução interna.</small> : <small>A especialidade é conferida com os cargos e as especialidades dos técnicos atribuídos no TI.</small>}
            </label>
            {!busy && !assets.length ? (
              <p>
                Cadastre um ativo antes de criar uma ordem de serviço.
              </p>
            ) : null}
            <label>
              Título
              <input
                required
                minLength={3}
                value={title}
                onChange={(event) => setTitle(event.target.value)}
                disabled={busy}
              />
            </label>
            <label className="wide">
              Trabalho a executar
              <textarea
                required
                minLength={3}
                value={description}
                onChange={(event) => setDescription(event.target.value)}
                disabled={busy}
              />
            </label>              <fieldset className="wide"><legend>Validação após a conclusão técnica</legend>
                <label><input type="checkbox" checked={qualityValidation} onChange={event => setQualityValidation(event.target.checked)} /> Qualidade</label>
                <label><input type="checkbox" checked={safetyValidation} onChange={event => setSafetyValidation(event.target.checked)} /> Segurança</label>
                <p>Acompanhamento não bloqueia o início. As áreas selecionadas assinam após a conclusão técnica.</p>
                <label>Justificativa se alterar a indicação do solicitante<textarea value={validationReason} onChange={event => setValidationReason(event.target.value)} maxLength={4000} /></label>
              </fieldset>
            <label>
              Prioridade
              <select
                value={priority}
                onChange={(event) => setPriority(event.target.value)}
                disabled={busy}
              >
                {["BAIXA", "MEDIA", "ALTA", "CRITICA"].map((value) => (
                  <option key={value}>{value}</option>
                ))}
              </select>
            </label>
            <label>
              Programada para
              <input
                type="datetime-local"
                value={scheduled}
                onChange={(event) => setScheduled(event.target.value)}
                disabled={busy}
              />
            </label>
            <p className="wide">A OS corretiva pode ser criada sem plano ou checklist. Se escolher um roteiro publicado, a versão será congelada quando a OS for liberada.</p>
            <footer className="wide">
              <button
                type="button"
                disabled={busy}
                onClick={() => setCreating(false)}
              >
                Cancelar
              </button>
              <button
                disabled={busy || !assetOptions.length || !String(origin?.ativo_id || assetId).trim()}
                type="submit"
              >
                {busy ? "Processando…" : "Criar OS em rascunho"}
              </button>
            </footer>
          </form>
        ) : selected ? (
          <section>
            <button
              type="button"
              onClick={() => {
                generation.current++;
                setSelected(null);
                setDetail(null);
              }}
            >
              <ArrowLeft size={15} />
              Ordens
            </button>
            <h2>
              {selected.codigo} · {selected.titulo}
            </h2>
            <dl className="pcm-tracking-summary">
              {Object.entries({
                Status: label(selected.status),
                Ativo: [selected.ativo_tag, selected.ativo_nome]
                  .filter(Boolean)
                  .join(" · "),
                Localização: [selected.setor_nome, selected.linha_nome]
                  .filter(Boolean)
                  .join(" / "),
                Responsável:
                  selected.responsavel_nome || "Equipe de manutenção",
                Executor: selected.executor_nome || "Ainda não assumida",
                "Motivo da parada":
                  [label(selected.motivo_pausa), selected.detalhe_pausa]
                    .filter(Boolean)
                    .join(" · ") || "Sem pausa registrada",
                Programação: date(selected.planejada_para),
                  Checklist: selected.checklist_nome || selected.plano_nome || (Number(selected.checklist_itens?.length ?? selected.plano_itens_count ?? 0) > 0
                    ? `Roteiro congelado · ${Number(selected.checklist_itens?.length ?? selected.plano_itens_count)} etapas`
                    : "Sem roteiro vinculado"),
              }).map(([name, value]) => (
                <div key={name}>
                  <dt>{name}</dt>
                  <dd>{value}</dd>
                </div>
              ))}
            </dl>
            <p>{selected.descricao}</p>
            {canManage && ["CONCLUIDA", "COMPLETED"].includes(selected.status) ? (
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  setPlanCode(`PL-${selected.codigo}`.toUpperCase().replace(/[^A-Z0-9-]/g, "-").slice(0, 80));
                  setPlanName(`${selected.titulo} · Plano recorrente`);
                  setPlanRecurrence("30");
                  setPromotingPlan(true);
                  setError("");
                }}
              >
                Promover OS encerrada a plano
              </button>
            ) : null}
            {promotingPlan ? (
              <form className="pcm-tracking-form" onSubmit={(event) => void promoteSelectedWorkOrder(event)}>
                <h3>Novo plano a partir de {selected.codigo}</h3>
                <p>O plano mantém a OS de origem. Roteiro é opcional e só é congelado em cada OS quando liberada.</p>
                <label>Código<input required minLength={2} maxLength={80} value={planCode} onChange={(event) => setPlanCode(event.target.value)} disabled={busy} /></label>
                <label>Nome<input required minLength={3} maxLength={160} value={planName} onChange={(event) => setPlanName(event.target.value)} disabled={busy} /></label>
                <label>Periodicidade (dias)<input required type="number" min={1} max={36500} step={1} value={planRecurrence} onChange={(event) => setPlanRecurrence(event.target.value)} disabled={busy} /></label>
                <footer className="wide">
                  <button type="button" onClick={() => setPromotingPlan(false)} disabled={busy}>Cancelar</button>
                  <button type="submit" disabled={busy}>{busy ? "Salvando…" : "Criar plano"}</button>
                </footer>
              </form>
            ) : null}
            {canManage &&
            ["RASCUNHO", "DRAFT", "AGUARDANDO_LIBERACAO", "APPROVED"].includes(
              selected.status,
            ) ? (
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  setBusy(true);
                  setError("");
                  void dispatch(selected)
                    .then((record) => {
                      setSelected(record);
                      setNotice("OS disponibilizada para execução.");
                      return load();
                    })
                    .catch(fail)
                    .finally(() => setBusy(false));
                }}
              >
                Enviar para execução
              </button>
            ) : null}
            {canManage &&
            selected.acao_id &&
            !["CONCLUIDA", "COMPLETED", "CANCELADA", "CANCELLED"].includes(
              selected.status,
            ) ? (
              <p>O técnico elegível assume esta OS no próprio perfil. O executor e os auxiliares ficam registrados no histórico da intervenção.</p>
            ) : null}
            {canManage &&
            !["CONCLUIDA", "COMPLETED", "CANCELADA", "CANCELLED"].includes(
              selected.status,
            ) ? (
              <form
                className="pcm-tracking-followup"
                onSubmit={(event) => {
                  event.preventDefault();
                  setBusy(true);
                  setError("");
                  void requestWorkOrderUpdate(selected.id, followup)
                    .then(() => {
                      setNotice(
                        "Solicitação enviada ao responsável e ao técnico que assumiu a OS.",
                      );
                      setFollowup("");
                    })
                    .catch(fail)
                    .finally(() => setBusy(false));
                }}
              >
                <label>
                  Solicitar atualização ou justificativa de atraso
                  <textarea
                    minLength={10}
                    maxLength={4000}
                    required
                    value={followup}
                    onChange={(event) => setFollowup(event.target.value)}
                    disabled={busy}
                  />
                </label>
                <button type="submit" disabled={busy}>
                  Enviar solicitação
                </button>
              </form>
            ) : null}
            {loading ? <p role="status">Carregando execução…</p> : null}
            {detail ? (
              <>
                <h3>Execução e checklist</h3>
                {detail.execucoes.map((execution, index) => {
                  const startedAt = execution.iniciada_em ?? execution.iniciou_em;
                  const outcome = execution.relatorio_tecnico?.desfecho;
                  return <div key={execution.id || index}>
                  <p>
                    {String(
                      execution.operador_nome ||
                        execution.usuario_nome ||
                        "Técnico registrado",
                    )}{" "}
                    · {label(execution.status)} ·{" "}
                    {startedAt && Number.isFinite(Date.parse(startedAt))
                      ? date(startedAt)
                      : "Início não registrado"}
                    {!outcome && execution.observacao
                      ? ` · ${String(execution.observacao)}`
                      : ""}
                  </p>
                  {outcome?.tipo === "NO_INTERVENTION" ? (
                    <p><strong>Sem intervenção</strong> · Justificativa: {outcome.justificativa}</p>
                  ) : null}
                  </div>;
                })}
                <ul className="pcm-tracking-checklist">
                  {detail.checklist.map((item, index) => (
                    <li key={item.id || index}>
                      <strong>
                        {item.titulo ||
                          item.descricao ||
                          item.pergunta ||
                          `Etapa ${index + 1}`}
                      </strong>
                      <span>
                        {label(
                          item.resposta ||
                            item.valor ||
                            item.resultado ||
                            item.status ||
                            "Pendente",
                        )}
                      </span>
                    </li>
                  ))}
                </ul>
              </>
            ) : null}
          </section>
        ) : (
          <>
            <div className="pcm-tracking-kpis">
              {FILTERS.map((item) => (
                <button
                  type="button"
                  key={item.id}
                  aria-pressed={filter === item.id}
                  onClick={() => {
                    setPage(0);
                    setFilter(item.id);
                  }}
                >
                  <span>{item.label}</span>
                  <strong>{counts[item.id] ?? 0}</strong>
                </button>
              ))}
            </div>
            <div className="pcm-tracking-filters">
              <label>
                Buscar OS, ativo ou responsável
                <input
                  type="search"
                  value={search}
                  onChange={(event) => {
                    setPage(0);
                    setSearch(event.target.value);
                  }}
                />
              </label>
              <label>
                Setor
                <select
                  value={sector}
                  onChange={(event) => {
                    setPage(0);
                    setSector(event.target.value);
                  }}
                >
                  <option value="">Todos os setores</option>
                  {sectors.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.nome}
                    </option>
                  ))}
                </select>
              </label>
              <small>
                {loading
                  ? "Atualizando…"
                  : `${counts[filter] ?? 0} ordens`}
              </small>
            </div>
            <div className="pcm-tracking-list-heading" aria-hidden="true"><span>Ordem e localização</span><span>Situação e responsável</span><span>Programação</span></div>
            <div className="pcm-tracking-orders">
              {visible.map((order) => (
                <button
                  type="button"
                  className="pcm-tracking-order"
                  key={order.id}
                  onClick={() => void open(order)}
                >
                  <div>
                    <strong>
                      {order.codigo} · {order.titulo}
                    </strong>
                    <span>
                      {[order.ativo_tag, order.ativo_nome]
                        .filter(Boolean)
                        .join(" · ")}
                    </span>
                    <small>
                      {[order.setor_nome, order.linha_nome]
                        .filter(Boolean)
                        .join(" / ")}
                    </small>
                  </div>
                  <div>
                    <span className="pcm-tracking-order-status">{label(order.status)}</span>
                    <small>
                      {order.executor_nome ||
                        order.responsavel_nome ||
                        "Equipe de manutenção"}
                    </small>
                    {order.motivo_pausa ? (
                      <small>
                        {label(order.motivo_pausa)}
                        {order.detalhe_pausa ? " · " + order.detalhe_pausa : ""}
                      </small>
                    ) : null}
                  </div>
                  <div>
                    <span>{date(order.planejada_para)}</span>
                    {isTrackingLate(order, now) ? (
                      <small>Programação vencida</small>
                    ) : null}
                  </div>
                </button>
              ))}
            </div>
            {!loading && !visible.length ? (
              <div className="pcm-tracking-empty" role="status">
                <strong>{(counts[filter] ?? 0) === 0 ? "Fila sem ordens no momento" : "Nenhuma ordem nesta página"}</strong>
                <p>{(counts[filter] ?? 0) === 0
                  ? "Quando uma ordem for criada ou encaminhada para acompanhamento, ela aparecerá aqui. Ajuste os filtros para consultar outra situação."
                  : "Ajuste os filtros ou avance para consultar outras ordens."}</p>
              </div>
            ) : null}
            <div className="pcm-tracking-pagination">
              <span>Página {page + 1}</span>
              <button
                type="button"
                disabled={loading || page === 0}
                onClick={() => setPage((current) => current - 1)}
              >
                Anterior
              </button>
              <button
                type="button"
                disabled={loading || (page + 1) * 50 >= (counts[filter] ?? 0)}
                onClick={() => setPage((current) => current + 1)}
              >
                Próxima
              </button>
            </div>

          </>
        )}
      </div>
    </main>
  );
}
