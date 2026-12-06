import { hasAction } from '../services/auth/permissionActions';
import { useEffect, useRef, useState } from "react";
import { callApi } from "../services/api/client";
import { getGestorToken } from "../services/api/config";
import "./pcm-management.css";

type Amount = number | string;
export interface ManagementReport {
  mes_atual: string;
  orcamentos_externos?: { mes: string; valor: Amount }[];
  custos_equipamentos?: {
    tag: string;
    nome: string;
    total: Amount;
    pendencias: number;
  }[];
  pendencias?: { prioridade: string; abertas: number; atrasadas: number }[];
  assinaturas_pendentes?: {
    id: string;
    codigo: string;
    titulo: string;
    asset_tag: string;
    line_name: string;
  }[];
  paradas?: {
    line_id: string;
    line_name: string;
    asset_tag: string;
    asset_name: string;
    paradas: number;
    segundos: Amount;
  }[];
  planejamento?: {
    horas_planejadas: Amount;
    horas_totais: Amount;
    sem_prazo: number;
  };
  metas: {
    periodo: string;
    previstas: number;
    vencimento_ate_hoje: number;
    no_prazo: number;
    com_atraso: number;
    vencidas_abertas: number;
    futuras: number;
    cumprimento_percentual: number | null;
  }[];
  custos_linhas: {
    line_id: string;
    line_name: string;
    sector_name: string;
    materiais: Amount;
    mao_obra_interna: Amount;
    externos: Amount;
    total: Amount;
    pendencias: number;
  }[];
  lancamentos: {
    work_order_id: string;
    operational_code: string;
    title: string;
    line_id: string;
    line_name: string;
    asset_tag: string;
    asset_name: string;
    category: string;
    provider: string | null;
    event_at: string;
    amount: Amount | null;
  }[];
  externos_mensais: {
    mes: string;
    mao_obra: Amount;
    pecas: Amount;
    outros: Amount;
    nao_classificado: Amount;
    pendencias: number;
  }[];
  corretivas_recorrentes: {
    asset_id: string;
    asset_tag: string;
    asset_name: string;
    line_name: string;
    corretivas: number;
  }[];
  corretivas_linhas: {
    line_id: string;
    line_name: string;
    sector_name: string;
    corretivas: number;
    equipamentos: number;
  }[];
  esperas: { motivo: string; ocorrencias: number; segundos: Amount }[];
}
const money = (v: Amount | null | undefined) =>
  v == null
    ? "Valor pendente"
    : Number(v).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const category: Record<string, string> = {
  MATERIAL: "Peças do estoque",
  INTERNAL_LABOR: "Mão de obra interna",
  EXTERNAL_LABOR: "Mão de obra externa",
  EXTERNAL_PARTS: "Peças do prestador",
  EXTERNAL_OTHER: "Outros externos",
  EXTERNAL_UNCLASSIFIED: "Externo não classificado",
};
type Rate = {
  id: string;
  nome: string;
  custo_hora: Amount;
  vigente_desde: string;
};
export function PcmManagementPanel({
  report,
  onOpenOrder,
  onOpenSettings,
  mode = "reports",
}: {
  onOpenSettings?: () => void;
  mode?: "reports" | "settings";
  report: ManagementReport;
  onOpenOrder: (id: string) => void;
}) {
  const [budgetMonth, setBudgetMonth] = useState(report.mes_atual),
    [budgetInput, setBudgetInput] = useState(""),
    [budgetSaved, setBudgetSaved] = useState<Amount | null>(
      report.orcamentos_externos?.find((b) => b.mes === report.mes_atual)
        ?.valor ?? null,
    );
  const saveBudget = async () => {
    if (!canBudget) return;
    setBusy(true);
    setNotice("");
    try {
      await callApi("external-budget.save", {
        token: getGestorToken(),
        mes: budgetMonth,
        valor: Number(budgetInput),
      });
      if (budgetMonth === report.mes_atual) setBudgetSaved(Number(budgetInput));
      setBudgetInput("");
      setNotice("Orçamento registrado com histórico de alteração.");
    } catch (e) {
      setNotice(
        e instanceof Error
          ? e.message
          : "Não foi possível registrar o orçamento.",
      );
    } finally {
      setBusy(false);
    }
  };
  const canBudget = hasAction('PATCH', '/v1/maintenance/material-usage/:materialUsageId/cost', 'maintenance.work-orders.manage');
  const canReadRates = hasAction('PATCH', '/v1/maintenance/material-usage/:materialUsageId/cost', 'maintenance.work-orders.manage');
  const canSaveRates = hasAction('PATCH', '/v1/maintenance/material-usage/:materialUsageId/cost', 'maintenance.work-orders.manage');
  const [activeSection, setActiveSection] = useState(mode === 'settings' ? 9 : 0);
  const ledgerRef = useRef<HTMLElement>(null);
  const [year, month] = report.mes_atual.split("-").map(Number);
  const prevKey = new Date(Date.UTC(year, month - 2, 1))
    .toISOString()
    .slice(0, 7);
  const previous = report.externos_mensais.find((m) => m.mes === prevKey);
  const current = report.externos_mensais.find(
    (m) => m.mes === report.mes_atual,
  );
  const annual = report.externos_mensais
    .filter((m) => m.mes.startsWith(report.mes_atual.slice(0, 4)))
    .reduce((sum, m) => sum + Number(m.mao_obra), 0);
  const [line, setLine] = useState(""),
    [rates, setRates] = useState<Rate[]>([]),
    [people, setPeople] = useState<{ id: string; nome: string }[]>([]);
  const [user, setUser] = useState(""),
    [amount, setAmount] = useState(""),
    [date, setDate] = useState(""),
    [notice, setNotice] = useState(""),
    [busy, setBusy] = useState(false);
  useEffect(() => {
    if (line) setActiveSection(4);
    if (line)
      ledgerRef.current?.scrollIntoView({
        block: "start",
        behavior: "instant",
      });
  }, [line]);
  useEffect(() => {
    setBudgetMonth(report.mes_atual);
  }, [report.mes_atual]);
  useEffect(() => {
    setBudgetSaved(
      report.orcamentos_externos?.find((b) => b.mes === report.mes_atual)
        ?.valor ?? null,
    );
  }, [report.mes_atual, report.orcamentos_externos]);
  const load = async () => {
    setBusy(true);
    setNotice("");
    try {
      const r = await callApi<{
        taxas: Rate[];
        pessoas: { id: string; nome: string }[];
      }>("labor-rates.list", { token: getGestorToken() });
      setRates(r.data?.taxas ?? []);
      setPeople(r.data?.pessoas ?? []);
    } catch (e) {
      setNotice(
        e instanceof Error ? e.message : "Não foi possível consultar custos.",
      );
    } finally {
      setBusy(false);
    }
  };
  useEffect(() => { if (mode === 'settings' && !canBudget && canReadRates) void load() }, [mode, canBudget, canReadRates]);
  const save = async () => {
    if (!canSaveRates) return;
    setBusy(true);
    setNotice("");
    try {
      await callApi("labor-rates.create", {
        token: getGestorToken(),
        usuario_id: user,
        custo_hora: Number(amount),
        vigente_desde: date ? new Date(date).toISOString() : null,
      });
      setAmount("");
      setDate("");
      await load();
      setNotice(
        "Nova vigência registrada. Períodos de trabalho já iniciados mantêm o custo anterior.",
      );
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "Não foi possível salvar.");
    } finally {
      setBusy(false);
    }
  };
  const sections = [
        { id: 0, label: 'Custos por linha', allowed: true },
        { id: 1, label: 'Mão de obra externa', allowed: true },
        { id: 2, label: 'Corretivas recorrentes', allowed: true },
        { id: 3, label: 'Motivos de espera', allowed: true },
        { id: 4, label: 'Lançamentos por OS', allowed: true },
        { id: 5, label: 'Equipamentos por custo', allowed: true },
        { id: 6, label: 'Paradas', allowed: true },
        { id: 7, label: 'Pendências e assinaturas', allowed: true },
        { id: 8, label: 'Horas de execução', allowed: true },
        { id: 9, label: 'Orçamento de terceiros', allowed: true },
        { id: 10, label: 'Custo-hora da equipe', allowed: true },
      ].filter(item => item.allowed && (mode === 'settings' ? item.id >= 9 : item.id < 9));
  return (
    <section
      className="pcm-management"
      aria-label="Custos e metas de manutenção"
    >
      <header>
        <span className="pcm-section-kicker">GESTÃO DA MANUTENÇÃO</span>
        <h2>{mode === 'settings' ? 'Configurações da manutenção' : 'Gestão da manutenção'}</h2>
        <p>
          {mode === 'settings' ? 'Defina o orçamento mensal e os valores de custo-hora. As alterações são registradas somente ao salvar.' : 'Custos e corretivas seguem o período dos indicadores. Metas usam mês e ano atuais, no horário de Brasília.'}
        </p>
        {mode === "reports" && onOpenSettings && <button type="button" className="pcm-management__settings-link" onClick={onOpenSettings}>Configurações da manutenção</button>}
      </header>
      {mode === 'settings' ? <nav className="pcm-management__navigation" aria-label="Configurações da manutenção">{sections.map(item => <button key={item.id} type="button" aria-pressed={activeSection === item.id} onClick={() => { setActiveSection(item.id); if (item.id === 10 && canReadRates && !people.length && !busy) void load() }}>{item.label}</button>)}</nav> : <div className="pcm-management__analysis"><label>Análise de manutenção<select value={activeSection} onChange={event => setActiveSection(Number(event.target.value))}>{sections.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}</select></label><p>Selecione uma análise para consultar os registros e entender a origem dos resultados do período.</p></div>}

      <div className="pcm-management__goals" hidden={mode === "settings"}>
        <article>
          <h3>Mão de obra externa · mês atual</h3>
          <strong>{money(current?.mao_obra ?? 0)}</strong>
          <p>
            {budgetSaved == null
              ? "Orçamento mensal não cadastrado"
              : "Orçamento mensal: " +
                money(budgetSaved) +
                " · Saldo: " +
                money(Number(budgetSaved) - Number(current?.mao_obra ?? 0))}
          </p>
          {budgetSaved != null &&
          Number(current?.mao_obra ?? 0) > Number(budgetSaved) ? (
            <p role="status">Mão de obra externa acima do orçamento.</p>
          ) : null}
          <p>Acumulado anual: {money(annual)}</p>
          <p>
            Mês anterior: {money(previous?.mao_obra ?? 0)} · Diferença:{" "}
            {money(
              Number(current?.mao_obra ?? 0) - Number(previous?.mao_obra ?? 0),
            )}
          </p>
          <p>
            Não classificado no mês: {money(current?.nao_classificado ?? 0)} ·{" "}
            {current?.pendencias ?? 0} preço(s) pendente(s)
          </p>
        </article>
        {[...report.metas]
          .sort((a, b) => b.periodo.localeCompare(a.periodo))
          .map((g) => (
            <article key={g.periodo}>
              <h3>
                {g.periodo === "MES" ? "Meta mensal" : "Meta anual acumulada"}
              </h3>
              <strong>
                {g.cumprimento_percentual == null
                  ? "Sem vencimentos"
                  : `${Number(g.cumprimento_percentual).toLocaleString("pt-BR")}% no prazo`}
              </strong>
              <progress
                max={100}
                value={g.cumprimento_percentual ?? 0}
                aria-label={`Cumprimento ${g.periodo}`}
              />
              <p>
                {g.previstas} previstas · {g.vencimento_ate_hoje} com vencimento
                até hoje
              </p>
              <p>
                {g.no_prazo} concluídas no prazo · {g.com_atraso} com atraso ·{" "}
                {g.vencidas_abertas} vencidas abertas · {g.futuras} futuras
              </p>
            </article>
          ))}
      </div>
      <section className="pcm-management__section" hidden={activeSection !== 0}>
        <h3>Custos por linha de produção ou sistema</h3><p>Agrupamento dos equipamentos conforme a estrutura cadastrada da fábrica.</p>
        <p>
          Valores conhecidos por data do consumo, serviço ou término do período
          individual de trabalho. Custos sem preço não são considerados zero.
        </p>
        <div className="pcm-management__table">
          <table>
            <thead>
              <tr>
                <th>Linha / sistema</th>
                <th>Peças</th>
                <th>Equipe interna</th>
                <th>Terceiros</th>
                <th>Total conhecido</th>
                <th>Pendências</th>
              </tr>
            </thead>
            <tbody>
              {report.custos_linhas.map((c) => (
                <tr key={c.line_id}>
                  <td>
                    <button onClick={() => setLine(c.line_id)}>
                      {c.line_name}
                    </button>
                    <small>{c.sector_name}</small>
                  </td>
                  <td>{money(c.materiais)}</td>
                  <td>{money(c.mao_obra_interna)}</td>
                  <td>{money(c.externos)}</td>
                  <td>{money(c.total)}</td>
                  <td>{c.pendencias || "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {!report.custos_linhas.length ? (
            <p>Sem lançamentos no período.</p>
          ) : null}
        </div>
      </section>
      <section className="pcm-management__section" hidden={activeSection !== 1}>
        <h3>Mão de obra externa — evolução mensal</h3>
        <p>
          Competência pela data do serviço; se ausente, data do registro. Não
          representa pagamentos. Faturas antigas ou mistas sem discriminação
          ficam separadas.
        </p>
        <div className="pcm-management__table">
          <table>
            <thead>
              <tr>
                <th>Mês</th>
                <th>Mão de obra</th>
                <th>Peças</th>
                <th>Outros</th>
                <th>Não classificado</th>
                <th>Pendências</th>
              </tr>
            </thead>
            <tbody>
              {report.externos_mensais.map((m) => (
                <tr key={m.mes}>
                  <td>{m.mes}</td>
                  <td>{money(m.mao_obra)}</td>
                  <td>{money(m.pecas)}</td>
                  <td>{money(m.outros)}</td>
                  <td>{money(m.nao_classificado)}</td>
                  <td>{m.pendencias}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {!report.externos_mensais.length ? (
            <p>Sem serviços externos registrados no ano.</p>
          ) : null}
        </div>
      </section>
      <section className="pcm-management__section" hidden={activeSection !== 2}>
        <h3>Avisos de corretivas recorrentes</h3>
        <p>
          Duas ou mais corretivas no período. A repetição não confirma a mesma
          causa.
        </p>
        {report.corretivas_linhas.map((r) => (
          <p key={r.line_id}>
            <strong>{r.line_name}</strong>: {r.corretivas} corretivas em{" "}
            {r.equipamentos} equipamento(s).
          </p>
        ))}
        {report.corretivas_recorrentes.map((r) => (
          <p key={r.asset_id}>
            <strong>
              {r.asset_tag} · {r.asset_name}
            </strong>{" "}
            — {r.line_name}: {r.corretivas} corretivas.
          </p>
        ))}
        {!report.corretivas_linhas.length ? (
          <p>Sem recorrência no período.</p>
        ) : null}
      </section>
      <section className="pcm-management__section" hidden={activeSection !== 3}>
        <h3>Tempo em espera por motivo</h3>
        {report.esperas.map((p) => (
          <p key={p.motivo}>
            {p.motivo.replaceAll("_", " ")} · {p.ocorrencias} pausa(s) ·{" "}
            {(Number(p.segundos) / 3600).toFixed(1)} h
          </p>
        ))}
        {!report.esperas.length ? (
          <p>Sem pausas registradas no período.</p>
        ) : null}
      </section>
      <section className="pcm-management__section" hidden={activeSection !== 4} ref={ledgerRef}>
        <h3>Lançamentos por ordem de serviço</h3><p>Materiais, serviços e horas registrados em cada OS. Abra uma ordem para consultar a origem do custo.</p>
        <label>
          Linha de produção ou sistema
          <select value={line} onChange={(e) => setLine(e.target.value)}>
            <option value="">Todas as linhas e sistemas</option>
            {report.custos_linhas.map((c) => (
              <option key={c.line_id} value={c.line_id}>
                {c.line_name}
              </option>
            ))}
          </select>
        </label>
        <p>Até 500 lançamentos mais recentes do período.</p>
        <ul>
          {report.lancamentos
            .filter((e) => !line || e.line_id === line)
            .map((e, i) => (
              <li key={`${e.work_order_id}:${i}`}>
                <button onClick={() => onOpenOrder(e.work_order_id)}>
                  {e.operational_code} · {e.title}
                </button>
                <small>
                  {e.line_name} · {e.asset_tag} ·{" "}
                  {category[e.category] ?? e.category}
                  {e.provider ? ` · ${e.provider}` : ""} ·{" "}
                  {new Date(e.event_at).toLocaleDateString("pt-BR")}
                </small>
                <strong>{money(e.amount)}</strong>
              </li>
            ))}
        </ul>
      </section>
      <section className="pcm-management__section" hidden={activeSection !== 5}>
        <h3>Equipamentos com maior custo conhecido</h3>
        <p>
          Até 20 equipamentos, considerando todos os lançamentos do período.
        </p>
        <ol>
          {(report.custos_equipamentos ?? []).map((r) => (
            <li key={r.tag}>
              <strong>
                {r.tag} · {r.nome}
              </strong>
              <small>
                {money(r.total)} · {r.pendencias} preço(s) pendente(s)
              </small>
            </li>
          ))}
        </ol>
      </section>
      <section className="pcm-management__section" hidden={activeSection !== 6}>
        <h3>Paradas por equipamento e linha</h3>
        <p>
          Horas de parada de cada equipamento dentro do período. Paradas
          simultâneas de equipamentos não equivalem ao tempo de parada da linha.
        </p>
        <ul>
          {(report.paradas ?? []).map((p) => (
            <li key={p.asset_tag}>
              <strong>
                {p.line_name} · {p.asset_tag} · {p.asset_name}
              </strong>
              <small>
                {p.paradas} parada(s) ·{" "}
                {(Number(p.segundos) / 3600).toLocaleString("pt-BR", {
                  maximumFractionDigits: 1,
                })}{" "}
                h
              </small>
            </li>
          ))}
        </ul>
      </section>
      <section className="pcm-management__section" hidden={activeSection !== 7}>
        <h3>Pendências por criticidade e assinaturas finais</h3>
        {(report.pendencias ?? []).map((p) => (
          <p key={p.prioridade}>
            {(
              {
                CRITICAL: "Crítica",
                HIGH: "Alta",
                MEDIUM: "Média",
                LOW: "Baixa",
              } as Record<string, string>
            )[p.prioridade] ?? p.prioridade}
            : {p.abertas} abertas · {p.atrasadas} atrasadas
          </p>
        ))}
        <h3>Aguardando assinatura final</h3>
        <ul>
          {(report.assinaturas_pendentes ?? []).map((p) => (
            <li key={p.id}>
              <button onClick={() => onOpenOrder(p.id)}>
                {p.codigo} · {p.titulo}
              </button>
              <small>
                {p.asset_tag} · {p.line_name}
              </small>
            </li>
          ))}
        </ul>
        {!report.assinaturas_pendentes?.length ? (
          <p>Sem assinaturas finais pendentes.</p>
        ) : null}
      </section>
      <section className="pcm-management__section" hidden={activeSection !== 8}>
        <h3>Horas preventivas e demais serviços</h3>
        <p>
          {Number(report.planejamento?.horas_planejadas ?? 0).toLocaleString(
            "pt-BR",
            { maximumFractionDigits: 1 },
          )}{" "}
          h preventivas de{" "}
          {Number(report.planejamento?.horas_totais ?? 0).toLocaleString(
            "pt-BR",
            { maximumFractionDigits: 1 },
          )}{" "}
          h de execução concluída. São horas de execução; a mão de obra
          individual é apurada pelos intervalos de cada participante.
        </p>
        <p>
          Corretiva não significa necessariamente emergência. Este indicador não
          classifica automaticamente uma corretiva como não planejada.
        </p>
      </section>
      <section className="pcm-management__section" hidden={mode !== "settings" || activeSection !== 9}>
        <h3>Definir orçamento mensal de mão de obra externa</h3>{!canBudget && <p className="pcm-settings-permission" role="status">Edição bloqueada neste perfil. Solicite ao TI a permissão “Editar custo de material consumido”, na categoria Materiais, para salvar orçamento e custo-hora.</p>}
        <p>
          Compare o orçamento com a mão de obra externa classificada. Custos
          pendentes e faturas não discriminadas podem aumentar o gasto após
          complementação.
        </p>
        <div className="pcm-management__form">
          <label>
            Mês
            <input
              type="month"
              disabled={!canBudget || busy}
              value={budgetMonth}
              onChange={(e) => setBudgetMonth(e.target.value)}
            />
          </label>
          <label>
            Orçamento (R$)
            <input
              type="number"
              min="0"
              step="0.01"
              disabled={!canBudget || busy}
              value={budgetInput}
              onChange={(e) => setBudgetInput(e.target.value)}
            />
          </label>
          <button
            onClick={() => void saveBudget()}
            disabled={
              busy ||
              !canBudget ||
              !budgetMonth ||
              budgetInput === "" ||
              !Number.isFinite(Number(budgetInput)) ||
              Number(budgetInput) < 0
            }
          >
            Salvar orçamento mensal
          </button>
        </div>
        <p role="status">{notice}</p>
      </section>
      <section className="pcm-management__section" hidden={mode !== "settings" || activeSection !== 10}>
        <h3>Custo por hora da equipe — vigências</h3>{!canReadRates && <p className="pcm-settings-permission" role="status">Consulta e edição de vigências bloqueadas neste perfil. Solicite ao TI a permissão “Editar custo de material consumido”, na categoria Materiais. Nenhuma taxa foi consultada.</p>}
        <p>
          Informe o custo-hora aprovado pelo financeiro, sem cadastrar salário.
          Novos valores valem para períodos de trabalho iniciados após a
          vigência; históricos sem valor permanecem pendentes.
        </p>
        <div className="pcm-management__form">
          <label>
            Profissional
            <select disabled={!canReadRates || busy} value={user} onChange={(e) => setUser(e.target.value)}>
              <option value="">Selecione</option>
              {(canReadRates ? people : []).map((p) => (
                <option key={p.id} value={p.id}>
                  {p.nome}
                </option>
              ))}
            </select>
          </label>
          <label>
            Custo por hora (R$)
            <input
              type="number"
              min="0"
              max="1000000"
              step="0.0001"
              disabled={!canSaveRates || busy}
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
            />
          </label>
          <label>
            Vigência (vazio = agora)
            <input
              type="datetime-local"
              disabled={!canSaveRates || busy}
              value={date}
              onChange={(e) => setDate(e.target.value)}
            />
          </label>
          <button
            disabled={
              busy ||
              !canSaveRates ||
              !user ||
              amount === "" ||
              !Number.isFinite(Number(amount)) ||
              Number(amount) < 0
            }
            onClick={() => void save()}
          >
            {busy ? "Aguarde…" : "Registrar nova vigência"}
          </button>
        </div>
        <p role="status">{notice}</p>
        <ul>
          {(canReadRates ? rates : []).map((r) => (
            <li key={r.id}>
              {r.nome} · {money(r.custo_hora)}/h · desde{" "}
              {new Date(r.vigente_desde).toLocaleString("pt-BR")}
            </li>
          ))}
        </ul>
      </section>
    </section>
  );
}
