import { useLayoutEffect, useRef } from 'react';
import { createRoot } from 'react-dom/client';
import { ProvedorTecnico, useTecnico } from './state/store';
import { Layout } from './components/layout';
import { Inicio } from './pages/Inicio';
import { MinhasOS } from './pages/MinhasOS';
import { OrdemDetalhe } from './pages/OrdemDetalhe';
import { Planos } from './pages/Planos';
import { Equipamento, Melhorias } from './pages/Equipamento';
import { Historico } from './pages/Historico';
import { Perfil } from './pages/Perfil';
import { aoExpirarSessaoTecnico } from './api/client';
import tecnicoStyles from './styles.css?inline';

function Telas() {
  const { dados, carregando, erro, nav } = useTecnico();
  if (carregando) return <p className="vazio">Carregando seu turno…</p>;
  if (erro || !dados) {
    return (
      <section className="pagina">
        <h1>Não foi possível carregar</h1>
        <p>{erro ?? 'Sem dados do painel.'}</p>
        <p className="texto-suave">Confira a conexão e tente de novo.</p>
      </section>
    );
  }
  switch (nav.tela) {
    case 'inicio': return <Inicio />;
    case 'minhas-os': return dados.modulos.ordensServico ? <MinhasOS /> : <Inicio />;
    case 'ocorrencias': return dados.modulos.ocorrencias ? <MinhasOS /> : <Inicio />;
    case 'ordem': return dados.modulos.ordensServico ? <OrdemDetalhe numero={nav.id ?? ''} /> : <Inicio />;
    case 'planos': return dados?.modulos.planosPreventivos ? <Planos /> : <Inicio />;
    case 'equipamento': return dados.modulos.equipamentos ? <Equipamento codigo={nav.id ?? ''} /> : <Inicio />;
    case 'melhorias': return dados.modulos.melhorias ? <Melhorias codigo={nav.id ?? ''} /> : <Inicio />;
    case 'historico': return dados.modulos.ordensServico ? <Historico /> : <Inicio />;
    case 'perfil': return <Perfil />;
    default: return <Inicio />;
  }
}

/** Perfil Técnico completo, montável na frente Gestão (5184). */
export function TecnicoApp({ onSessionExpired }: { onSessionExpired?: () => void }) {
  const hostRef = useRef<HTMLDivElement>(null);
  const onSessionExpiredRef = useRef(onSessionExpired);
  onSessionExpiredRef.current = onSessionExpired;

  useLayoutEffect(() => {
    const host = hostRef.current;
    if (!host) return undefined;

    const shadow = host.shadowRoot ?? host.attachShadow({ mode: 'open' });
    const style = document.createElement('style');
    style.textContent = tecnicoStyles;
    const mount = document.createElement('div');
    mount.className = 'tecnico-v18';
    shadow.replaceChildren(style, mount);

    const root = createRoot(mount);
    aoExpirarSessaoTecnico(() => onSessionExpiredRef.current?.());
    root.render(
      <ProvedorTecnico>
        <Layout>
          <Telas />
        </Layout>
      </ProvedorTecnico>,
    );

    return () => {
      root.unmount();
      shadow.replaceChildren();
      aoExpirarSessaoTecnico(undefined);
    };
  }, []);

  return <div ref={hostRef} className="tecnico-v18-host" />;
}

export default TecnicoApp;
