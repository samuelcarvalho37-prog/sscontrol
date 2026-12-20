import { useState } from 'react';
import { useTecnico } from '../state/store';
import { CabecalhoPagina, CodigoAtivo, Vazio } from '../components/ui';
import { ROTULO_TIPO } from '../types';
import type { TipoPlano } from '../types';

// Plano preventivo: só os programados para hoje, para esta pessoa.
// Preventiva, preditiva e corretiva planejada. Emergencial não é plano.
const TIPOS: TipoPlano[] = ['preventiva', 'preditiva', 'corretiva-planejada'];

export function Planos() {
  const { dados, ir, abrirOSDoPlano } = useTecnico();
  const [tipo, setTipo] = useState<TipoPlano | 'todos'>('todos');
  const planos = (dados?.planosHoje ?? []).filter((p) => tipo === 'todos' || p.tipo === tipo);

  return (
    <section className="pagina">
      <CabecalhoPagina titulo="Planos preventivos" subtitulo={`${planos.length} programado${planos.length === 1 ? '' : 's'} para você hoje`} />
      <div className="filtros">
        <button type="button" className={`chip ${tipo === 'todos' ? 'chip-ativo' : ''}`}
          onClick={() => setTipo('todos')}>Todos de hoje <b>{(dados?.planosHoje ?? []).length}</b></button>
        {TIPOS.map((t) => (
          <button key={t} type="button" className={`chip ${tipo === t ? 'chip-ativo' : ''}`}
            onClick={() => setTipo(t)}>
            <i className={`ponto ponto-${t}`} />{ROTULO_TIPO[t]} <b>{(dados?.planosHoje ?? []).filter((plano) => plano.tipo === t).length}</b>
          </button>
        ))}
      </div>
      {planos.map((plano) => (
        <article key={plano.id} className="cartao-os cartao-plano">
          <div className="cartao-os-topo">
            <span>Hoje · {plano.horario}</span>
            <span className={`selo selo-${plano.tipo}`}><i />{ROTULO_TIPO[plano.tipo]}</span>
          </div>
          <h3>{plano.titulo}</h3>
          <p className="cartao-os-ativo">
            <CodigoAtivo codigo={plano.ativoCodigo} /> · {plano.ativoNome}
          </p>
          <button type="button" className="botao botao-primario"
            onClick={async () => {
              const numero = await abrirOSDoPlano(plano.id);
              if (numero) ir('ordem', numero);
            }}>
            Abrir OS
          </button>
        </article>
      ))}
      {planos.length === 0 && <Vazio texto="Nenhum plano programado para hoje." />}
    </section>
  );
}
