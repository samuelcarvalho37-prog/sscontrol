import { Check, Eye, Mail } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useTecnico } from '../state/store';
import { CartaoOS, Vazio, formatarDataHora } from '../components/ui';
import { ModalOcorrencia } from '../components/modals';
import { ROTULO_TIPO } from '../types';
import type { SituacaoOS, TipoOS } from '../types';

type FiltroFila = 'todas' | 'fila' | 'execucao' | 'revisao';

const SITUACOES: { chave: FiltroFila; rotulo: string }[] = [
  { chave: 'todas', rotulo: 'Todas' },
  { chave: 'fila', rotulo: 'Na fila' },
  { chave: 'execucao', rotulo: 'Execução' },
  { chave: 'revisao', rotulo: 'Revisão' },
];

function pertenceAoFiltro(situacao: SituacaoOS, filtro: FiltroFila): boolean {
  if (filtro === 'todas') return true;
  if (filtro === 'fila') return situacao === 'na-fila';
  if (filtro === 'execucao') return ['em-execucao', 'pausada', 'em-ajuste'].includes(situacao);
  return situacao === 'em-revisao';
}

export function MinhasOS() {
  const { dados, ir, nav } = useTecnico();
  const [aba, setAba] = useState<'os' | 'ocorrencias'>(nav.tela === 'ocorrencias' ? 'ocorrencias' : 'os');
  const [busca, setBusca] = useState('');
  const [situacao, setSituacao] = useState<FiltroFila>('todas');
  const [tipo, setTipo] = useState<TipoOS | 'todos'>('todos');
  const [novaOcorrencia, setNovaOcorrencia] = useState(false);
  const [filtroOcorrencia, setFiltroOcorrencia] = useState<'todas' | 'triagem' | 'os'>('todas');

  useEffect(() => {
    setAba(nav.tela === 'ocorrencias' ? 'ocorrencias' : 'os');
  }, [nav.tela]);

  const ordens = dados?.ordens ?? [];
  const termo = busca.trim().toLowerCase();
  // Busca encontra OS, ocorrência que virou OS (OCR), equipamento e título.
  const lista = ordens.filter((os) => {
    if (!pertenceAoFiltro(os.situacao, situacao)) return false;
    if (tipo !== 'todos' && os.tipo !== tipo) return false;
    if (!termo) return true;
    return [os.numero, os.titulo, os.ativoCodigo, os.ativoNome, os.origem]
      .some((campo) => campo.toLowerCase().includes(termo));
  });

  const ocorrencias = dados?.ocorrencias ?? [];
  const emTriagem = ocorrencias.filter((o) => o.situacao === 'em-triagem').length;
  const virouOS = ocorrencias.filter((o) => o.situacao === 'virou-os').length;
  const ocorrenciasVisiveis = ocorrencias.filter((o) => filtroOcorrencia === 'todas'
    || (filtroOcorrencia === 'triagem' && o.situacao === 'em-triagem')
    || (filtroOcorrencia === 'os' && o.situacao === 'virou-os'));
  const mostraOcorrencias = dados?.modulos.ocorrencias ?? false;

  return (
    <section className="pagina pagina-minhas-os">
      <header className="inicio-cabecalho minhas-os-cabecalho">
        <div>
          <h1>{aba === 'os' ? 'Minhas OS' : 'Ocorrências'}</h1>
          <p className="subtitulo">
            {ordens.filter((o) => o.situacao === 'na-fila').length} na fila ·{' '}
            {ordens.filter((o) => o.situacao === 'em-execucao' || o.situacao === 'pausada' || o.situacao === 'em-ajuste').length} em execução ·{' '}
            {ordens.filter((o) => o.situacao === 'em-revisao').length} em revisão
          </p>
        </div>
        <span className="estado-sincronizado"><Check size={18} strokeWidth={2} aria-hidden="true" />Sincronizado</span>
      </header>

      <div className="abas abas-minhas-os">
        <button type="button" className={aba === 'os' ? 'ativo' : ''} onClick={() => setAba('os')}>
          Ordens de serviço
        </button>
        {mostraOcorrencias && (
          <button type="button" className={aba === 'ocorrencias' ? 'ativo' : ''}
            onClick={() => setAba('ocorrencias')}>
            Ocorrências <span className="abas-contagem">{ocorrencias.length}</span>
          </button>
        )}
      </div>

      {aba === 'os' ? (
        <>
          <div className="busca-linha">
            <input className="busca" value={busca} onChange={(e) => setBusca(e.target.value)}
              placeholder="Buscar OS ou OCR" />
            <select aria-label="Tipo" value={tipo}
              onChange={(e) => setTipo(e.target.value as TipoOS | 'todos')}>
              <option value="todos">Tipo: todos ({ordens.length})</option>
              {(Object.keys(ROTULO_TIPO) as TipoOS[]).map((t) => (
                <option key={t} value={t}>Tipo: {ROTULO_TIPO[t].toLocaleLowerCase('pt-BR')} ({ordens.filter((os) => os.tipo === t).length})</option>
              ))}
            </select>
          </div>
          <div className="filtros filtros-minhas-os" role="group" aria-label="Filtrar ordens por situação">
            {SITUACOES.map((s) => (
              <button key={s.chave} type="button"
                className={`chip ${situacao === s.chave ? 'chip-ativo' : ''}`}
                onClick={() => setSituacao(s.chave)}>
                <span>{s.rotulo}</span>
                <span className="filtros-contagem">{ordens.filter((o) => pertenceAoFiltro(o.situacao, s.chave)).length}</span>
              </button>
            ))}
          </div>

          {lista.map((os) => (
            <CartaoOS key={os.id} os={os} variante="fila" />
          ))}
          {lista.length === 0 && <Vazio texto="Nenhuma OS encontrada." />}
        </>
      ) : (
        <>
          <div className="abas filtros-ocorrencias" role="group" aria-label="Filtrar ocorrências">
            {([['todas', `Todas · ${ocorrencias.length}`], ['triagem', `Em triagem · ${emTriagem}`], ['os', `Viraram OS · ${virouOS}`]] as const).map(([key, label]) => (
              <button key={key} type="button" className={filtroOcorrencia === key ? 'ativo' : ''} onClick={() => setFiltroOcorrencia(key)}>{label}</button>
            ))}
          </div>
          {ocorrenciasVisiveis.map((oc) => (
            <article key={oc.id} className="cartao-os cartao-ocorrencia">
              <div className="cartao-os-topo">
                <strong>{oc.numero}</strong><span className="texto-suave">{formatarDataHora(oc.quando)}</span>
                <span className={`selo ${oc.situacao === 'virou-os' ? 'selo-concluida' : 'selo-preditiva'}`}>{oc.situacao === 'em-triagem'
                  ? 'Em triagem do PCM' : `Virou ${oc.osNumero}`}</span>
              </div>
              <h3>{oc.titulo}</h3>
              <p className="cartao-os-ativo">
                {oc.ativoCodigo} · {oc.ativoNome}
              </p>
              <p>{oc.descricao}</p>
              {oc.situacao === 'virou-os' && oc.osNumero && (
                <button type="button" className="botao botao-secundario"
                  onClick={() => ir('ordem', oc.osNumero)}>
                  Acompanhar {oc.osNumero}
                </button>
              )}
              <div className="acoes-linha">
                <a className="botao botao-secundario" href={`mailto:?subject=${encodeURIComponent(`Ocorrência ${oc.numero} · ${oc.titulo}`)}&body=${encodeURIComponent(`${oc.numero}\n${oc.titulo}\n${oc.ativoCodigo} · ${oc.ativoNome}\n${oc.descricao}`)}`}><Mail size={16} aria-hidden="true" /> Enviar por e-mail</a>
                <button type="button" className="botao botao-primario" disabled={oc.situacao !== 'virou-os' || !oc.osNumero}
                  onClick={() => oc.osNumero && ir('ordem', oc.osNumero)}><Eye size={16} aria-hidden="true" /> Acompanhar</button>
              </div>
            </article>
          ))}
          {ocorrenciasVisiveis.length === 0 && <Vazio texto="Nenhuma ocorrência nesta situação." />}
          {dados?.modulos.registrarOcorrencia && (
            <button type="button" className="botao botao-primario botao-largo"
              onClick={() => setNovaOcorrencia(true)}>
              Registrar ocorrência
            </button>
          )}
        </>
      )}

      {novaOcorrencia && <ModalOcorrencia fechar={() => setNovaOcorrencia(false)} />}
    </section>
  );
}
