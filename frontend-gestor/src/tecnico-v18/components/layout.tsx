import { useState } from 'react';
import { Bell, CalendarCheck, ClipboardList, ChevronRight, Factory, History as HistoryIcon, Home, Lightbulb, QrCode, Settings, TriangleAlert, X } from 'lucide-react';
import type { ReactNode } from 'react';
import { useTecnico } from '../state/store';
import { LogoVorqix, formatarDataHora } from './ui';
import { ModalQr } from './modals';
import type { TipoNotificacao } from '../types';
import type { Tela as TelaNav } from '../routes';
import type { LucideIcon } from 'lucide-react';

const FILTROS_NOTIF: { chave: TipoNotificacao | 'todas'; rotulo: string }[] = [
  { chave: 'todas', rotulo: 'Todas' },
  { chave: 'passagem', rotulo: 'Passagem de turno' },
  { chave: 'os', rotulo: 'OS atrasada ou nova' },
  { chave: 'ocorrencia', rotulo: 'Ocorrência que virou OS' },
];

/** Notificações: painel maior, filtro por tipo, toque abre o destino. */
export function PainelNotificacoes({ fechar }: { fechar: () => void }) {
  const { dados, ir, marcarNotificacaoLida } = useTecnico();
  const [filtro, setFiltro] = useState<TipoNotificacao | 'todas'>('todas');
  const todas = dados?.notificacoes ?? [];
  const lista = filtro === 'todas' ? todas : todas.filter((n) => n.tipo === filtro);
  return (
    <div className="modal-fundo" onClick={fechar}>
      <div className="painel-notificacoes" role="dialog" aria-label="Notificações"
        onClick={(e) => e.stopPropagation()}>
        <header className="modal-topo">
          <h2>Notificações</h2>
          <button type="button" className="botao-x" aria-label="Fechar" onClick={fechar}><X size={20} strokeWidth={2} /></button>
        </header>
        <div className="filtros">
          {FILTROS_NOTIF.map((f) => {
            const qtd = f.chave === 'todas' ? todas.length
              : todas.filter((n) => n.tipo === f.chave).length;
            return (
              <button key={f.chave} type="button"
                className={`chip ${filtro === f.chave ? 'chip-ativo' : ''}`}
                onClick={() => setFiltro(f.chave)}>
                {f.rotulo} · {qtd}
              </button>
            );
          })}
        </div>
        {lista.map((n) => (
          <button key={n.id} type="button" className={`notificacao ${n.lida ? '' : 'nao-lida'}`}
            onClick={() => {
              marcarNotificacaoLida(n.id);
              fechar();
              if (n.destino) ir(n.destino.tela as TelaNav, n.destino.id);
            }}>
            <span><strong>{n.titulo}</strong><br />{n.detalhe}</span>
            <span className="texto-suave">{formatarDataHora(n.quando)}</span>
            <ChevronRight size={18} strokeWidth={2} aria-hidden="true" />
          </button>
        ))}
        {lista.length === 0 && <p className="vazio">Nenhuma notificação aqui.</p>}
      </div>
    </div>
  );
}

interface ItemMenu { tela: TelaNav; rotulo: string; Icon: LucideIcon; contador?: number }

export function Layout({ children }: { children: ReactNode }) {
  const { dados, nav, ir, aviso } = useTecnico();
  const [qrAberto, setQrAberto] = useState(false);
  const [notifAberto, setNotifAberto] = useState(false);
  const modulos = dados?.modulos;
  const naoLidas = (dados?.notificacoes ?? []).filter((n) => !n.lida).length;
  const naFila = (dados?.ordens ?? []).filter((o) => o.situacao !== 'concluida').length;
  const ocorrencias = dados?.ocorrencias.length ?? 0;
  const melhorias = dados?.melhorias.filter((item) => item.minha).length ?? 0;

  // Automoldável: módulo desabilitado no TI some da barra lateral.
  const menuTablet: ItemMenu[] = [
    { tela: 'inicio', rotulo: 'Início', Icon: Home },
    ...(modulos?.ordensServico ? [{ tela: 'minhas-os' as TelaNav, rotulo: 'Minhas OS', Icon: ClipboardList, contador: naFila }] : []),
    ...(modulos?.planosPreventivos
      ? [{ tela: 'planos' as TelaNav, rotulo: 'Planos preventivos', Icon: CalendarCheck }] : []),
    ...(modulos?.ocorrencias
      ? [{ tela: 'ocorrencias' as TelaNav, rotulo: 'Ocorrências', Icon: TriangleAlert, contador: ocorrencias }] : []),
    ...(modulos?.equipamentos
      ? [{ tela: 'equipamento' as TelaNav, rotulo: 'Equipamentos', Icon: Factory }] : []),
    ...(modulos?.melhorias
      ? [{ tela: 'melhorias' as TelaNav, rotulo: 'Melhorias', Icon: Lightbulb, contador: melhorias }] : []),
    ...(modulos?.ordensServico ? [{ tela: 'historico' as TelaNav, rotulo: 'Histórico', Icon: HistoryIcon }] : []),
  ];
  // Mobile: só Início, Minhas OS e Histórico.
  const menuMobile: ItemMenu[] = [
    { tela: 'inicio', rotulo: 'Início', Icon: Home },
    ...(modulos?.ordensServico ? [{ tela: 'minhas-os' as TelaNav, rotulo: 'Minhas OS', Icon: ClipboardList, contador: naFila }] : []),
    ...(modulos?.ordensServico ? [{ tela: 'historico' as TelaNav, rotulo: 'Histórico', Icon: HistoryIcon }] : []),
  ];

  const item = (m: ItemMenu, classe: string) => (
    <button key={m.tela} type="button"
      className={`${classe} ${nav.tela === m.tela || (m.tela === 'minhas-os' && nav.tela === 'ordem') ? 'ativo' : ''}`}
      onClick={() => ir(m.tela)}>
      <m.Icon size={20} strokeWidth={2} aria-hidden="true" />
      <span>{m.rotulo}</span>
      {m.contador !== undefined && <span className="contador">{m.contador}</span>}
    </button>
  );

  return (
    <div className="app">
      <aside className="barra-lateral">
        <LogoVorqix claro />
        <section className="turno-lateral" aria-label="Turno atual">
          <strong>{dados?.turno.nome || 'Turno sem programação'}</strong>
          <span>{dados?.turno.inicio && dados.turno.fim
            ? `${dados.turno.inicio}–${dados.turno.fim}`
            : 'O PCM ainda não informou o horário.'}</span>
          {dados?.perfil.setor && <span>{dados.perfil.setor}</span>}
          <span>{naFila} OS com você</span>
        </section>
        <span className="menu-secao">TRABALHO</span>
        <nav>{menuTablet.map((m) => item(m, 'menu-item'))}</nav>
        <button type="button" className="perfil-lateral" onClick={() => ir('perfil')}>
          <strong>{dados?.perfil.nome}</strong>
          <span>{dados?.perfil.cargo}</span>
        </button>
      </aside>

      <div className="conteudo">
        <header className="topo">
          <span className="topo-logo"><LogoVorqix /></span>
          <div className="topo-acoes">
            {modulos?.equipamentos && <button type="button" className="botao-icone" aria-label="Ler QR Code"
              onClick={() => setQrAberto(true)}><QrCode size={20} strokeWidth={2} /></button>}
            {modulos?.notificacoes && <button type="button" className="botao-icone" aria-label="Notificações"
              onClick={() => setNotifAberto(true)}>
              <Bell size={20} strokeWidth={2} />{naoLidas > 0 && <span className="ponto-notif" />}
            </button>}
            <button type="button" className="botao-icone" aria-label="Configurações e perfil"
              onClick={() => ir('perfil')}><Settings size={20} strokeWidth={2} /></button>
          </div>
        </header>
        <main>{children}</main>
      </div>

      <nav className="barra-mobile">{menuMobile.map((m) => item(m, 'menu-mobile-item'))}</nav>

      {qrAberto && <ModalQr fechar={() => setQrAberto(false)} />}
      {notifAberto && <PainelNotificacoes fechar={() => setNotifAberto(false)} />}
      {aviso && <div className="aviso" role="status">{aviso}</div>}
    </div>
  );
}
