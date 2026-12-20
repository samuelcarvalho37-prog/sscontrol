import { useState } from 'react';
import { ArrowLeft, ChevronRight, FileText, Package, Search } from 'lucide-react';
import { apiTecnico } from '../api/tecnico';
import { useTecnico } from '../state/store';
import { CabecalhoPagina, Modal, Vazio, formatarDataHora } from '../components/ui';
import { ModalOcorrencia } from '../components/modals';
import type { Parametro } from '../types';

// Equipamento abre de dentro da OS (toque no código) ou pelo QR.
// Registrar ocorrência e Ver melhorias. Nenhuma melhoria listada direto aqui.
export function Equipamento({ codigo }: { codigo: string }) {
  const { dados, ir, voltar, registrarLeitura } = useTecnico();
  const [ocorrencia, setOcorrencia] = useState(false);
  const [leitura, setLeitura] = useState<Parametro | null>(null);
  const [valor, setValor] = useState('');
  const [busca, setBusca] = useState('');
  const [filtro, setFiltro] = useState<'todos' | 'parados' | 'criticos' | 'nao-criticos' | 'plano-hoje'>('todos');
  const equipamento = dados?.equipamentos.find((e) => e.codigo === codigo);
  if (!dados) return null;
  if (!codigo) {
    const termo = busca.trim().toLocaleLowerCase('pt-BR');
    const abertasPorAtivo = (tag: string) => dados.ordens.filter((os) => os.ativoCodigo === tag && os.situacao !== 'concluida').length;
    const planoHoje = new Set(dados.planosHoje.map((plano) => plano.ativoCodigo));
    const equipamentos = dados.equipamentos.filter((item) => {
      const correspondeBusca = [item.codigo, item.nome, item.setor].some((valorBusca) => valorBusca.toLocaleLowerCase('pt-BR').includes(termo));
      const parada = item.estado === 'Parada';
      const critico = item.criticidade === 'A';
      const correspondeFiltro = filtro === 'todos' || (filtro === 'parados' && parada)
        || (filtro === 'criticos' && critico) || (filtro === 'nao-criticos' && !critico)
        || (filtro === 'plano-hoje' && planoHoje.has(item.codigo));
      return correspondeBusca && correspondeFiltro;
    });
    return (
      <section className="pagina">
        <CabecalhoPagina titulo="Equipamentos" subtitulo={`${dados.equipamentos.filter((item) => item.estado === 'Parada').length} parados · ${dados.equipamentos.length} no seu escopo`} />
        <label className="busca-com-icone">
          <Search size={18} strokeWidth={2} aria-hidden="true" />
          <input className="busca" value={busca} onChange={(event) => setBusca(event.target.value)}
            placeholder="Buscar equipamento ou código" />
        </label>
        <div className="v18-filtros" role="group" aria-label="Filtrar equipamentos">
          {([
            ['todos', `Todos · ${dados.equipamentos.length}`],
            ['parados', `Parados · ${dados.equipamentos.filter((item) => item.estado === 'Parada').length}`],
            ['criticos', `Críticos (A) · ${dados.equipamentos.filter((item) => item.criticidade === 'A').length}`],
            ['nao-criticos', `Não críticos (B/C) · ${dados.equipamentos.filter((item) => item.criticidade !== 'A').length}`],
            ['plano-hoje', `Plano hoje · ${planoHoje.size}`],
          ] as const).map(([key, label]) => <button key={key} type="button" className={filtro === key ? 'ativo' : ''} onClick={() => setFiltro(key)}>{label}</button>)}
        </div>
        {equipamentos.map((item) => (
          <button key={item.codigo} type="button" className="linha-lista"
            onClick={() => ir('equipamento', item.codigo)}>
            <i className={`equipamento-faixa ${item.estado === 'Parada' ? 'parada' : ''}`} />
            <span className="equipamento-lista-corpo">
              <span className="texto-suave">{item.codigo} · {item.criticidade === 'A' ? 'equipamento crítico' : `criticidade ${item.criticidade}`} · horímetro {item.horimetro === undefined ? '—' : `${item.horimetro.toLocaleString('pt-BR')} h`}</span>
              <strong>{item.nome}</strong>
              <span className="texto-suave">{item.setor}{planoHoje.has(item.codigo) ? ' · preventiva hoje' : ''} · {abertasPorAtivo(item.codigo)} OS aberta(s)</span>
            </span>
            <span className="equipamento-selos"><span className={`selo ${item.criticidade === 'A' ? 'selo-emergencial' : 'selo-corretiva-planejada'}`}>{item.criticidade === 'A' ? 'Crítico A' : `Crit. ${item.criticidade}`}</span><span className={`selo ${item.estado === 'Parada' ? 'selo-emergencial' : 'selo-concluida'}`}>{item.estado}</span><ChevronRight size={19} aria-hidden="true" /></span>
          </button>
        ))}
        {equipamentos.length === 0 && <Vazio texto="Nenhum equipamento corresponde à busca no seu escopo." />}
      </section>
    );
  }
  if (!equipamento) return <section className="pagina"><Vazio texto="Equipamento não encontrado." /></section>;
  const melhorias = dados.melhorias.filter((m) => m.ativoCodigo === codigo);

  return (
    <section className="pagina">
      <button type="button" className="botao-voltar" onClick={voltar}><ArrowLeft size={18} strokeWidth={2} aria-hidden="true" /> Voltar</button>
      <h1>{equipamento.codigo}</h1>
      <p className="subtitulo">
        {equipamento.nome} · {equipamento.setor} · criticidade {equipamento.criticidade}
      </p>
      <div className="cartao equipamento-detalhe-estado">
        <div><span className={`selo ${equipamento.estado === 'Parada' ? 'selo-emergencial' : 'selo-concluida'}`}>{equipamento.estado}</span><p className="texto-suave">{equipamento.nome} · {equipamento.setor} · criticidade {equipamento.criticidade}</p></div>
        <div className="acoes-linha">
          {dados.modulos.registrarOcorrencia && (
            <button type="button" className="botao botao-primario" onClick={() => setOcorrencia(true)}>
              Registrar ocorrência
            </button>
          )}
          {dados.modulos.melhorias && (
            <button type="button" className="botao botao-secundario"
              onClick={() => ir('melhorias', codigo)}>
              Ver melhorias{melhorias.length ? ` (${melhorias.length})` : ''}
            </button>
          )}
        </div>
      </div>

      {dados.modulos.parametros && equipamento.parametros.length > 0 && (
        <div className="cartao">
          <h2>Parâmetros</h2>
          {equipamento.parametros.map((p) => (
            dados.modulos.registrarLeitura ? <button key={p.id} type="button"
              className={`parametro ${p.foraDaFaixa ? 'fora-da-faixa' : ''}`}
              onClick={() => { setLeitura(p); setValor(p.valor === 'Sem leitura' ? '' : p.valor); }}>
              <span>
                <strong>{p.nome}</strong><br />
                <span className="texto-suave">faixa {p.faixa} {p.unidade} · {p.tendencia}</span>
              </span>
              <span className="parametro-valor">
                {p.valor} {p.unidade}
                {p.foraDaFaixa && <span className="selo selo-emergencial">fora da faixa</span>}
              </span>
            </button> : <div key={p.id} className={`parametro ${p.foraDaFaixa ? 'fora-da-faixa' : ''}`}>
              <span><strong>{p.nome}</strong><br /><span className="texto-suave">faixa {p.faixa} {p.unidade} · {p.tendencia}</span></span>
              <span className="parametro-valor">{p.valor} {p.unidade}</span>
            </div>
          ))}
        </div>
      )}

      {dados.modulos.documentosEquipamento && (
        <div className="cartao">
          <h2>Documentos</h2>
          {equipamento.documentos.length === 0
            ? <Vazio texto="Nenhum documento foi postado." />
            : equipamento.documentos.map((d) => (
              <div key={d.id} className="linha-lista">
                <span className="linha-com-icone"><FileText size={18} strokeWidth={2} aria-hidden="true" />{d.nome}</span>
                <button type="button" className="link-botao" onClick={() => void apiTecnico.abrirDocumento(d)}>{d.tipo} · Visualizar</button>
              </div>
            ))}
        </div>
      )}

      <div className="cartao">
        <h2>Histórico do equipamento</h2>
        {equipamento.historico.length === 0
          ? <Vazio texto="Sem registros." />
          : equipamento.historico.map((h) => (
            <p key={`${h.quando}-${h.texto}`} className="linha-lista">
              <span>{h.texto}</span>
              <span className="texto-suave">{formatarDataHora(h.quando)}</span>
            </p>
          ))}
      </div>

      {ocorrencia && (
        <ModalOcorrencia ativoInicial={codigo} fechar={() => setOcorrencia(false)} />
      )}
      {leitura && (
        <Modal titulo={leitura.nome} fechar={() => setLeitura(null)}>
          <p>Faixa esperada: {leitura.faixa} {leitura.unidade}. Tendência: {leitura.tendencia}.</p>
          <label className="campo"><span>Nova leitura ({leitura.unidade})</span>
            <input value={valor} onChange={(e) => setValor(e.target.value)} inputMode="decimal" />
          </label>
          <button type="button" className="botao botao-primario" disabled={!valor.trim()}
            onClick={async () => {
              await registrarLeitura(codigo, leitura.id, valor.trim());
              setLeitura(null);
            }}>
            Registrar leitura
          </button>
          {leitura.foraDaFaixa && (
            <button type="button" className="botao botao-secundario"
              onClick={() => { setLeitura(null); setOcorrencia(true); }}>
              Pedir manutenção
            </button>
          )}
        </Modal>
      )}
    </section>
  );
}

// Melhorias dentro do ativo: minhas e da equipe. Conta para o técnico, não é OS.
export function Melhorias({ codigo }: { codigo: string }) {
  const { dados, voltar, registrarMelhoria } = useTecnico();
  const [aba, setAba] = useState<'minhas' | 'equipe'>('minhas');
  const [registrando, setRegistrando] = useState(false);
  const [oQue, setOQue] = useState('');
  const [como, setComo] = useState('');
  const [ganho, setGanho] = useState('');
  const [foto, setFoto] = useState<File | undefined>();
  const [ativoSelecionado, setAtivoSelecionado] = useState(codigo);
  if (!dados) return null;
  const doEquipamento = codigo ? dados.melhorias.filter((m) => m.ativoCodigo === codigo) : dados.melhorias;
  const lista = aba === 'minhas' ? doEquipamento.filter((m) => m.minha) : doEquipamento;
  const minhas = doEquipamento.filter((m) => m.minha).length;
  const equipamentosComMelhoria = new Set(doEquipamento.map((m) => m.ativoCodigo)).size;

  return (
    <section className="pagina">
      <button type="button" className="botao-voltar" onClick={voltar}><ArrowLeft size={18} strokeWidth={2} aria-hidden="true" /> Voltar</button>
      <CabecalhoPagina titulo="Melhorias" subtitulo={codigo ? `Neste equipamento · ${codigo}` : `${doEquipamento.length} melhoria(s) registradas · não são OS`} />
      {!codigo && <div className="resumo-historico resumo-melhorias"><span><strong>{minhas}</strong>Melhorias suas</span><span><strong>{equipamentosComMelhoria}</strong>Equipamentos</span><span><strong>{doEquipamento.length}</strong>Da equipe</span></div>}
      {dados.modulos.registrarMelhoria && <button type="button" className="botao botao-primario botao-largo" onClick={() => setRegistrando(true)}>＋ Registrar melhoria que eu fiz</button>}
      <div className="abas">
        <button type="button" className={aba === 'minhas' ? 'ativo' : ''}
          onClick={() => setAba('minhas')}>
          Minhas · {doEquipamento.filter((m) => m.minha).length}
        </button>
        <button type="button" className={aba === 'equipe' ? 'ativo' : ''}
          onClick={() => setAba('equipe')}>
          Da equipe · {doEquipamento.length}
        </button>
      </div>
      {lista.map((m) => (
        <article key={m.id} className="cartao-os">
          <p className="texto-suave">{m.ativoCodigo} · {m.ativoNome}</p><h3>{m.oQueMelhorou}</h3>
          <p>{m.comoFicou}</p>
          {m.ganho && <p className="melhoria-ganho"><strong>Ganho</strong> · {m.ganho}</p>}
          {m.fotoUrl && <button type="button" className="link-botao" onClick={() => void apiTecnico.abrirFotoMelhoria(m.fotoUrl!)}>Visualizar foto</button>}
          <p className="texto-suave">
            {m.autor} · {formatarDataHora(m.quando)}
          </p>
          <a className="botao botao-secundario melhoria-email" href={`mailto:?subject=${encodeURIComponent(`Melhoria · ${m.ativoCodigo}`)}&body=${encodeURIComponent(`${m.ativoCodigo} · ${m.ativoNome}\n${m.oQueMelhorou}\n${m.comoFicou}`)}`}>Enviar por e-mail</a>
        </article>
      ))}
      {lista.length === 0 && <Vazio texto="Nenhuma melhoria registrada aqui." />}
      {registrando && dados.modulos.registrarMelhoria && (
        <Modal titulo="Registrar melhoria" fechar={() => setRegistrando(false)}>
          {!codigo && <label className="campo"><span>Equipamento</span><select value={ativoSelecionado} onChange={(event) => setAtivoSelecionado(event.target.value)}><option value="">Selecione um equipamento</option>{dados.equipamentos.map((equipamento) => <option key={equipamento.codigo} value={equipamento.codigo}>{equipamento.codigo} · {equipamento.nome}</option>)}</select></label>}
          <label className="campo"><span>O que você melhorou</span>
            <textarea rows={2} value={oQue} onChange={(e) => setOQue(e.target.value)} /></label>
          <label className="campo"><span>Como ficou</span>
            <textarea rows={2} value={como} onChange={(e) => setComo(e.target.value)} /></label>
          <label className="campo"><span>Ganho obtido</span>
            <textarea rows={2} value={ganho} onChange={(e) => setGanho(e.target.value)} /></label>
          <label className="campo"><span>Foto (opcional)</span><input type="file" accept="image/*" onChange={(event) => setFoto(event.target.files?.[0])} /></label>
          <button type="button" className="botao botao-primario"
            disabled={!ativoSelecionado && !codigo || !oQue.trim() || !como.trim()}
            onClick={async () => {
              await registrarMelhoria(codigo || ativoSelecionado, oQue.trim(), como.trim(), ganho.trim() || undefined, foto);
              setRegistrando(false);
            }}>
            Registrar
          </button>
        </Modal>
      )}
    </section>
  );
}
