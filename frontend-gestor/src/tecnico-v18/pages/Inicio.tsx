import { useEffect, useMemo, useState } from 'react';
import { ArrowLeftRight, Check, ChevronRight, TriangleAlert } from 'lucide-react';
import { useTecnico } from '../state/store';
import { CartaoOS, Vazio } from '../components/ui';
import { ModalAtrasadas, ModalOcorrencia, ModalPassagem } from '../components/modals';
import { ROTULO_TIPO } from '../types';
import type { TipoOS } from '../types';

const TIPOS: TipoOS[] = ['emergencial', 'corretiva-planejada', 'preventiva', 'preditiva'];

function chaveDataLocal(data: Date): string {
  const ano = data.getFullYear();
  const mes = String(data.getMonth() + 1).padStart(2, '0');
  const dia = String(data.getDate()).padStart(2, '0');
  return `${ano}-${mes}-${dia}`;
}

function minutosDoTurno(valor: string): number | null {
  const data = new Date(valor);
  if (valor.includes('T') && !Number.isNaN(data.getTime())) return data.getHours() * 60 + data.getMinutes();
  const hora = valor.match(/(?:^|\D)(\d{1,2}):(\d{2})(?:\D|$)/u);
  return hora ? Number(hora[1]) * 60 + Number(hora[2]) : null;
}

function progressoDoTurno(inicio: string, fim: string, agora: Date): number | null {
  const inicioMin = minutosDoTurno(inicio);
  const fimMin = minutosDoTurno(fim);
  if (inicioMin === null || fimMin === null || inicioMin === fimMin) return null;
  const duracao = (fimMin - inicioMin + 1440) % 1440;
  const decorrido = (agora.getHours() * 60 + agora.getMinutes() - inicioMin + 1440) % 1440;
  return Math.max(0, Math.min(100, Math.round(decorrido / duracao * 100)));
}

export function Inicio() {
  const { dados, ir } = useTecnico();
  const [tipo, setTipo] = useState<TipoOS | 'todas'>('todas');
  const [modal, setModal] = useState<'atrasadas' | 'passagem' | 'ocorrencia' | null>(null);
  const [momento, setMomento] = useState(() => new Date());
  useEffect(() => {
    const timer = window.setInterval(() => setMomento(new Date()), 15_000);
    return () => window.clearInterval(timer);
  }, []);

  const ordens = dados?.ordens ?? [];
  const hoje = ordens.filter((o) => ['na-fila', 'em-execucao', 'pausada'].includes(o.situacao));
  const filtradas = tipo === 'todas' ? hoje : hoje.filter((o) => o.tipo === tipo);
  // Emergencial/corretiva imediata: sem horário, por prioridade. Programadas: hora do PCM.
  const agora = filtradas.filter((o) => o.tipo === 'emergencial' || !o.horario);
  const programadas = filtradas.filter((o) => o.tipo !== 'emergencial' && o.horario)
    .sort((a, b) => (a.horario ?? '').localeCompare(b.horario ?? ''));
  const dataHoje = chaveDataLocal(momento);
  const executadas = ordens.filter((o) => {
    if (o.situacao !== 'concluida' || !o.concluidaEm) return false;
    const concluida = new Date(o.concluidaEm);
    return !Number.isNaN(concluida.getTime()) && chaveDataLocal(concluida) === dataHoje;
  });
  const atrasadas = hoje.filter((o) => o.atrasadaMin);
  const proxima = [...agora, ...programadas][0];

  const criticos = useMemo(() => {
    const codigos = new Set(hoje.map((o) => o.ativoCodigo));
    return (dados?.equipamentos ?? []).filter((e) => codigos.has(e.codigo));
  }, [dados, hoje]);

  if (!dados) return null;
  const { turno } = dados;
  const turnoConfigurado = Boolean(turno.inicio && turno.fim);
  const pctTurno = turnoConfigurado ? progressoDoTurno(turno.inicio, turno.fim, momento) : null;
  const horaAtual = momento.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  const dataResumo = momento.toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'short' });
  const resumoTipos = TIPOS.map((item) => `${hoje.filter((os) => os.tipo === item).length} ${ROTULO_TIPO[item].toLocaleLowerCase('pt-BR')}`).join(' · ');
  const equipamentosCriticos = criticos.filter((e) => e.criticidade === 'A');
  const equipamentosNaoCriticos = criticos.filter((e) => e.criticidade !== 'A');

  return (
    <section className="pagina">
      <header className="inicio-cabecalho">
        <div>
          <h1>Início</h1>
          <p className="subtitulo">{dataResumo} · {resumoTipos} a fazer hoje</p>
        </div>
        <span className="estado-sincronizado"><Check size={18} strokeWidth={2} aria-hidden="true" />Sincronizado</span>
      </header>

      {/* Avisos em uma linha, no topo. Toque abre. */}
      <div className="avisos-linha" aria-label="Avisos do turno">
        {dados.passagem && (
          <button type="button" className="aviso-linha" onClick={() => setModal('passagem')}>
            <span><ArrowLeftRight size={18} strokeWidth={2} aria-hidden="true" />Passagem de turno registrada para você</span><ChevronRight size={18} strokeWidth={2} aria-hidden="true" />
          </button>
        )}
        {atrasadas.length > 0 && (
          <button type="button" className="aviso-linha aviso-linha-vermelho"
            onClick={() => setModal('atrasadas')}>
            <span><TriangleAlert size={18} strokeWidth={2} aria-hidden="true" />{atrasadas.length} OS atrasada{atrasadas.length > 1 ? 's' : ''}</span><ChevronRight size={18} strokeWidth={2} aria-hidden="true" />
          </button>
        )}
        {!dados.passagem && atrasadas.length === 0 && (
          <p className="aviso-linha aviso-linha-vazio">Nenhum aviso disponível.</p>
        )}
      </div>

      <div className="cartao">
        <p className="rotulo-secao">Plano de hoje{turno.nome ? ` · ${turno.nome}` : ''}</p>
        <h2>O que você tem para fazer hoje</h2>
        <div className="filtro-tipos">
          <button type="button" className={`tipo-card tipo-todas ${tipo === 'todas' ? 'ativo' : ''}`}
            onClick={() => setTipo('todas')}>
            <span>Todas</span><strong>{hoje.length}</strong><small>a fazer hoje</small>
          </button>
          {TIPOS.map((t) => (
            <button key={t} type="button" className={`tipo-card ${tipo === t ? 'ativo' : ''}`}
              onClick={() => setTipo(t)}>
              <span><i className={`ponto ponto-${t}`} />{ROTULO_TIPO[t]}</span>
              <strong>{hoje.filter((o) => o.tipo === t).length}</strong>
              <small>a fazer hoje</small>
            </button>
          ))}
        </div>

        {turnoConfigurado ? (
          <>
            <div className="turno-linha">
              <span>{turno.nome || `Turno · ${turno.inicio}`}</span>
              <span>agora {horaAtual}</span>
              <span>fim {turno.fim}</span>
            </div>
            {pctTurno !== null ? <div className="turno-barra"><span style={{ width: `${pctTurno}%` }} /></div> : null}
          </>
        ) : (
          <div className="turno-sem-programacao">
            <p className="turno-relogio">Agora {horaAtual}</p>
            <Vazio texto="O PCM ainda não informou o horário do seu turno." />
          </div>
        )}

        <h3 className="grupo-titulo grupo-titulo-contagem"><span><span className="selo-agora">AGORA</span> · Execução imediata</span><span className="contagem-grupo">{agora.length} OS</span></h3>
        {agora.length > 0
          ? agora.map((os) => <CartaoOS key={os.id} os={os} />)
          : <Vazio texto="Nenhuma ordem imediata na fila." />}

        <h3 className="grupo-titulo grupo-titulo-contagem"><span>Programadas no turno</span><span className="contagem-grupo">{programadas.length} OS</span></h3>
        {programadas.length > 0
          ? programadas.map((os) => <CartaoOS key={os.id} os={os} />)
          : <Vazio texto="Nenhuma ordem programada no turno." />}
        <h3 className="grupo-titulo">Já executado hoje</h3>
        {executadas.length > 0
          ? executadas.map((os) => (
            <p key={os.id} className="executada"><Check size={18} strokeWidth={2} aria-hidden="true" /> <s>{os.numero} · {os.titulo}</s></p>
          ))
          : <Vazio texto="Nenhuma ordem concluída hoje." />}
      </div>

      {dados.modulos.planosPreventivos && (
        <div className="cartao">
          <h2>Planos preventivos de hoje</h2>
          {dados.planosHoje.length > 0
            ? <p className="subtitulo">{dados.planosHoje.length} OS programada{dados.planosHoje.length === 1 ? '' : 's'} disponível{dados.planosHoje.length === 1 ? '' : 'is'}.</p>
            : <Vazio texto="Nenhuma OS de plano está programada para você hoje." />}
          <button type="button" className="botao botao-secundario" onClick={() => ir('planos')}>
            Ver planos de hoje
          </button>
        </div>
      )}

      <div className="cartao">
        <h2>Equipamentos de hoje</h2>
        <h3 className="grupo-titulo">Críticos de hoje</h3>
        {equipamentosCriticos.length === 0
          ? <Vazio texto="Nenhum equipamento crítico vinculado às suas ordens de hoje." />
          : equipamentosCriticos.map((e) => (
          <button key={e.codigo} type="button" className="linha-lista"
            onClick={() => ir('equipamento', e.codigo)}>
            <span><strong>{e.codigo}</strong> · {e.nome}</span>
            <span className="texto-suave">{e.estado} · {hoje.filter((o) => o.ativoCodigo === e.codigo).length} OS hoje</span>
          </button>
        ))}
        <h3 className="grupo-titulo">Não críticos de hoje (B e C)</h3>
        {equipamentosNaoCriticos.length === 0
          ? <Vazio texto="Nenhum equipamento não crítico vinculado às suas ordens de hoje." />
          : equipamentosNaoCriticos.map((e) => (
          <button key={e.codigo} type="button" className="linha-lista"
            onClick={() => ir('equipamento', e.codigo)}>
            <span><strong>{e.codigo}</strong> · {e.nome}</span>
            <span className="texto-suave">{e.estado}</span>
          </button>
        ))}
      </div>

      <div className="cartao">
        <h2>Próximo da fila</h2>
        {proxima ? <CartaoOS os={proxima} /> : <Vazio texto="A fila não tem uma próxima ordem disponível." />}
      </div>

      {dados.modulos.registrarOcorrencia && (
        <button type="button" className="botao botao-primario botao-largo"
          onClick={() => setModal('ocorrencia')}>
          Registrar ocorrência
        </button>
      )}

      {modal === 'atrasadas' && <ModalAtrasadas fechar={() => setModal(null)} />}
      {modal === 'passagem' && <ModalPassagem fechar={() => setModal(null)} />}
      {modal === 'ocorrencia' && <ModalOcorrencia fechar={() => setModal(null)} />}
    </section>
  );
}
