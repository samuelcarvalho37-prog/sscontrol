import { useState } from 'react';
import { useTecnico } from '../state/store';
import { CabecalhoPagina, Vazio, formatarDataHora } from '../components/ui';
import { ModalDocumento } from '../components/modals';
import { ROTULO_TIPO } from '../types';
import type { OrdemServico, TipoOS } from '../types';

// Histórico: quem procura, procura aqui. Ver documentação só aqui, filtro por data.
type Periodo = 'todas' | 'hoje' | 'ontem' | '7dias';
type Aba = 'concluidas' | 'melhorias' | 'atividades';

export function Historico() {
  const { dados } = useTecnico();
  const [busca, setBusca] = useState('');
  const [periodo, setPeriodo] = useState<Periodo>('todas');
  const [data, setData] = useState('');
  const [tipo, setTipo] = useState<TipoOS | 'todos'>('todos');
  const [aba, setAba] = useState<Aba>('concluidas');
  const [documento, setDocumento] = useState<OrdemServico | null>(null);
  const hoje = new Date();
  const dataHoje = hoje.toLocaleDateString('en-CA');
  const ontemDate = new Date(hoje); ontemDate.setDate(hoje.getDate() - 1);
  const dataOntem = ontemDate.toLocaleDateString('en-CA');

  const concluidas = (dados?.ordens ?? []).filter((o) => o.situacao === 'concluida'
    || o.situacao === 'em-revisao');
  const termo = busca.trim().toLowerCase();
  const noPeriodo = (iso?: string) => {
    if (!iso) return false;
    if (data) return iso.startsWith(data);
    if (periodo === 'hoje') return iso.startsWith(dataHoje);
    if (periodo === 'ontem') return iso.startsWith(dataOntem);
    if (periodo === '7dias') { const limite = new Date(hoje); limite.setDate(hoje.getDate() - 7); return new Date(iso) >= limite; }
    return true;
  };
  const lista = concluidas.filter((os) =>
    (tipo === 'todos' || os.tipo === tipo) && noPeriodo(os.concluidaEm)
    && (!termo || [os.numero, os.titulo, os.ativoCodigo]
      .some((c) => c.toLowerCase().includes(termo))));

  return (
    <section className="pagina">
      <CabecalhoPagina titulo="Histórico" subtitulo={`${concluidas.length} concluídas · passagens, melhorias e atividades`} />
      <div className="resumo-historico">
        <span><strong>{concluidas.length}</strong>Concluídas</span>
        <span><strong>{dados?.melhorias.length ?? 0}</strong>Melhorias</span>
        <span><strong>{dados?.ocorrencias.length ?? 0}</strong>Atividades</span>
      </div>
      <input className="busca" value={busca} onChange={(e) => setBusca(e.target.value)}
        placeholder="Buscar no histórico" />

      <div className="filtros">
        {([['todas', 'Todas as datas'], ['hoje', 'Hoje'], ['ontem', 'Ontem'], ['7dias', 'Últimos 7 dias']] as [Periodo, string][])
          .map(([chave, rotulo]) => (
            <button key={chave} type="button"
              className={`chip ${periodo === chave && !data ? 'chip-ativo' : ''}`}
              onClick={() => { setPeriodo(chave); setData(''); }}>
              {rotulo}
            </button>
          ))}
        <input type="date" aria-label="Data específica" value={data}
          onChange={(e) => setData(e.target.value)} />
        {data && (
          <button type="button" className="chip" onClick={() => setData('')}>Limpar data</button>
        )}
      </div>

      <div className="abas">
        {([['concluidas', 'Concluídas'], ['melhorias', 'Melhorias'], ['atividades', 'Atividades']] as [Aba, string][])
          .map(([chave, rotulo]) => (
            <button key={chave} type="button" className={aba === chave ? 'ativo' : ''}
              onClick={() => setAba(chave)}>{rotulo} <b>{chave === 'concluidas' ? concluidas.length : chave === 'melhorias' ? (dados?.melhorias.length ?? 0) : (dados?.ocorrencias.length ?? 0)}</b></button>
          ))}
      </div>

      {aba === 'concluidas' && (
        <>
          <div className="filtros">
            <button type="button" className={`chip ${tipo === 'todos' ? 'chip-ativo' : ''}`}
              onClick={() => setTipo('todos')}>Todos os tipos</button>
            {(Object.keys(ROTULO_TIPO) as TipoOS[]).map((t) => (
              <button key={t} type="button" className={`chip ${tipo === t ? 'chip-ativo' : ''}`}
                onClick={() => setTipo(t)}>
                <i className={`ponto ponto-${t}`} />{ROTULO_TIPO[t]}
              </button>
            ))}
          </div>
          {lista.map((os) => (
            <article key={os.id} className="cartao-os cartao-historico">
              <div className="cartao-os-topo"><span className="texto-suave">{os.numero} · documentação</span><span className="selo selo-concluida"><i />Concluída</span></div>
              <h3>{os.titulo}</h3>
              <p className="cartao-os-ativo">
                {os.ativoCodigo} · {os.ativoNome} · {os.setor}
                {os.concluidaEm && ` · ${formatarDataHora(os.concluidaEm)}`}
              </p>
              <p className="texto-suave">{os.assinatura.registradas.length ? `Assinatura completa · ${os.assinatura.registradas.map((assinatura) => `${assinatura.nome} · ${assinatura.perfil}`).join(' · ')}` : 'Sem assinatura registrada nesta OS.'}</p>
              <span className="documento-selo">Documento da ordem de serviço</span>
              <div className="acoes-linha historico-acoes"><button type="button" className="botao botao-primario" onClick={() => setDocumento(os)}>Ver documentação</button><a className="botao botao-secundario" href={`mailto:?subject=${encodeURIComponent(`Documentação ${os.numero} · ${os.titulo}`)}&body=${encodeURIComponent(`${os.numero}\n${os.titulo}\n${os.ativoCodigo} · ${os.ativoNome}`)}`}>Enviar por e-mail</a></div>
            </article>
          ))}
          {lista.length === 0 && <Vazio texto="Nada encontrado neste período." />}
        </>
      )}

      {aba === 'melhorias' && (
        <>
          {(dados?.melhorias ?? []).map((m) => (
            <article key={m.id} className="cartao-os">
              <p className="texto-suave">{m.ativoCodigo} · melhoria · documentação</p>
              <h3>{m.oQueMelhorou}</h3>
              <p>{m.comoFicou}</p>
              <p className="texto-suave">{m.autor} · {formatarDataHora(m.quando)}</p>
            </article>
          ))}
        </>
      )}

      {aba === 'atividades' && (
        <>
          {(dados?.ocorrencias ?? []).map((oc) => (
            <article key={oc.id} className="cartao-os">
              <p className="texto-suave">{oc.numero} · ocorrência</p>
              <h3>{oc.titulo}</h3>
              <p className="texto-suave">
                {oc.situacao === 'em-triagem' ? 'Em triagem do PCM' : `Virou ${oc.osNumero}`}
                {' · '}{formatarDataHora(oc.quando)}
              </p>
            </article>
          ))}
        </>
      )}

      {documento && <ModalDocumento os={documento} fechar={() => setDocumento(null)} />}
    </section>
  );
}
