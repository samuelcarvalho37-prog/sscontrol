import type { ReactNode } from 'react';
import { Check, ChevronRight, Clock3, X } from 'lucide-react';
import { ROTULO_SITUACAO, ROTULO_TIPO } from '../types';
import type { OrdemServico, TipoOS } from '../types';
import { useTecnico } from '../state/store';

export function LogoVorqix({ claro = false }: { claro?: boolean }) {
  // Logo do sistema: VORQIX. Sem "V" solto, sem "Works".
  return (
    <span className={`logo ${claro ? 'logo-claro' : ''}`} aria-label="VORQIX">
      <span className="logo-marca">V</span>
      <span className="logo-nome">ORQIX</span>
    </span>
  );
}

export function SeloTipo({ tipo }: { tipo: TipoOS }) {
  return <span className={`selo selo-${tipo}`}><i />{ROTULO_TIPO[tipo]}</span>;
}

export function CodigoAtivo({ codigo }: { codigo: string }) {
  const { ir } = useTecnico();
  return (
    <button type="button" className="codigo-ativo" title="Abrir equipamento"
      onClick={(e) => { e.stopPropagation(); ir('equipamento', codigo); }}>
      {codigo}
    </button>
  );
}

export function CartaoOS({ os, acao, variante }: { os: OrdemServico; acao?: ReactNode; variante?: 'fila' }) {
  const { ir } = useTecnico();
  if (variante === 'fila') {
    const origemOcorrencia = os.origem.match(/OCR[-\s]?\d+/iu)?.[0]?.replace(/\s+/gu, '-') ?? '';
    const dataConclusao = os.concluidaEm ? new Date(os.concluidaEm) : null;
    const horaConcluida = dataConclusao && !Number.isNaN(dataConclusao.getTime())
      ? dataConclusao.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : '';
    const horario = os.horario ? `Hoje · ${os.horario}`
      : horaConcluida ? `Hoje · ${horaConcluida}`
        : os.tipo === 'emergencial' && os.situacao !== 'concluida' ? 'Agora' : '';
    const situacaoCartao = os.situacao === 'na-fila' ? 'Liberada'
      : os.situacao === 'em-ajuste' ? 'Ajuste solicitado' : ROTULO_SITUACAO[os.situacao];
    return (
      <article className="cartao-os cartao-os-fila" data-tipo={os.tipo} data-situacao={os.situacao}
        onClick={() => ir('ordem', os.numero)}>
        <div className="cartao-os-fila-conteudo">
          <div className="cartao-os-fila-identidade">
            <span>{os.numero}</span>
            {origemOcorrencia && <span>· {origemOcorrencia}</span>}
          </div>
          <h3>{os.titulo}</h3>
          <p className="cartao-os-ativo">
            {os.ativoCodigo} · {os.ativoNome} · criticidade {os.criticidade} · {os.setor}
          </p>
        </div>
        <div className="cartao-os-fila-estado">
          <SeloTipo tipo={os.tipo} />
          <span className={`selo selo-situacao selo-situacao-${os.situacao}`}>
            <i />{situacaoCartao}
          </span>
          {horario && <span className="cartao-os-horario"><Clock3 size={14} aria-hidden="true" />{horario}</span>}
          <ChevronRight className="cartao-os-seta" size={20} strokeWidth={2} aria-hidden="true" />
        </div>
      </article>
    );
  }
  return (
    <article className="cartao-os" onClick={() => ir('ordem', os.numero)}>
      <div className="cartao-os-topo">
        <span className="cartao-os-quando">
          {os.atrasadaMin ? `Atrasada há ${formatarAtraso(os.atrasadaMin)} · `
            : os.tipo === 'emergencial' ? 'Agora · execução imediata · '
            : os.horario ? `Hoje · ${os.horario} · ` : ''}
          {os.numero}
        </span>
        <SeloTipo tipo={os.tipo} />
      </div>
      <h3>{os.titulo}</h3>
      <p className="cartao-os-ativo">
        <CodigoAtivo codigo={os.ativoCodigo} /> · {os.ativoNome} · criticidade {os.criticidade} · {os.setor}
      </p>
      {acao}
    </article>
  );
}

export function formatarAtraso(min: number): string {
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  const m = min % 60;
  return m ? `${h} h ${m} min` : `${h} h`;
}

export function formatarDataHora(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleString('pt-BR', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
}

export function Vazio({ texto }: { texto: string }) {
  return <p className="vazio">{texto}</p>;
}

export function CabecalhoPagina({ titulo, subtitulo }: { titulo: string; subtitulo?: string }) {
  return (
    <header className="v18-cabecalho-pagina">
      <div><h1>{titulo}</h1>{subtitulo && <p className="subtitulo">{subtitulo}</p>}</div>
      <span className="estado-sincronizado"><Check size={15} aria-hidden="true" /> Sincronizado</span>
    </header>
  );
}

export function Modal({ titulo, fechar, children }: {
  titulo: string; fechar: () => void; children: ReactNode;
}) {
  return (
    <div className="modal-fundo" onClick={fechar}>
      <div className="modal" role="dialog" aria-label={titulo} onClick={(e) => e.stopPropagation()}>
        <header className="modal-topo">
          <h2>{titulo}</h2>
          <button type="button" className="botao-x" aria-label="Fechar" onClick={fechar}><X size={20} strokeWidth={2} /></button>
        </header>
        {children}
      </div>
    </div>
  );
}
