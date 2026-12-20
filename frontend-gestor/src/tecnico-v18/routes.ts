// Rotas do perfil Técnico dentro da frente Gestão (5184).
export const ROTAS_TECNICO = {
  inicio: '/tecnico',
  minhasOs: '/tecnico/minhas-os',
  ordem: '/tecnico/minhas-os/:numero',
  ocorrencias: '/tecnico/ocorrencias',
  planos: '/tecnico/planos-preventivos',
  equipamentos: '/tecnico/equipamentos',
  equipamento: '/tecnico/equipamentos/:codigo',
  melhorias: '/tecnico/melhorias',
  melhoriasEquipamento: '/tecnico/equipamentos/:codigo/melhorias',
  historico: '/tecnico/historico',
  notificacoes: '/tecnico/notificacoes',
  perfil: '/tecnico/perfil',
} as const;

export type Tela =
  | 'inicio'
  | 'minhas-os'
  | 'ordem'
  | 'ocorrencias'
  | 'planos'
  | 'equipamento'
  | 'melhorias'
  | 'historico'
  | 'perfil';

export interface Navegacao {
  tela: Tela;
  id?: string; // numero da OS ou codigo do equipamento
}

export function rotaTecnicoPara(navegacao: Navegacao): string {
  const id = navegacao.id ? encodeURIComponent(navegacao.id) : '';
  switch (navegacao.tela) {
    case 'inicio': return ROTAS_TECNICO.inicio;
    case 'minhas-os': return ROTAS_TECNICO.minhasOs;
    case 'ordem': return `${ROTAS_TECNICO.minhasOs}/${id}`;
    case 'ocorrencias': return ROTAS_TECNICO.ocorrencias;
    case 'planos': return ROTAS_TECNICO.planos;
    case 'equipamento': return navegacao.id ? `/tecnico/equipamentos/${id}` : ROTAS_TECNICO.equipamentos;
    case 'melhorias': return navegacao.id ? `/tecnico/equipamentos/${id}/melhorias` : ROTAS_TECNICO.melhorias;
    case 'historico': return ROTAS_TECNICO.historico;
    case 'perfil': return ROTAS_TECNICO.perfil;
  }
}

export function navegacaoTecnicoDaRota(pathname: string): Navegacao {
  const path = pathname.replace(/\/+$/u, '') || '/tecnico';
  if (path === ROTAS_TECNICO.inicio || path === '/tecnico') return { tela: 'inicio' };
  if (path === ROTAS_TECNICO.minhasOs) return { tela: 'minhas-os' };
  const order = path.match(/^\/tecnico\/minhas-os\/([^/]+)$/u);
  if (order) return { tela: 'ordem', id: decodeURIComponent(order[1]) };
  if (path === ROTAS_TECNICO.ocorrencias) return { tela: 'ocorrencias' };
  if (path === ROTAS_TECNICO.planos) return { tela: 'planos' };
  if (path === ROTAS_TECNICO.equipamentos) return { tela: 'equipamento' };
  if (path === ROTAS_TECNICO.melhorias) return { tela: 'melhorias' };
  const improvements = path.match(/^\/tecnico\/equipamentos\/([^/]+)\/melhorias$/u);
  if (improvements) return { tela: 'melhorias', id: decodeURIComponent(improvements[1]) };
  const equipment = path.match(/^\/tecnico\/equipamentos\/([^/]+)$/u);
  if (equipment) return { tela: 'equipamento', id: decodeURIComponent(equipment[1]) };
  if (path === ROTAS_TECNICO.historico) return { tela: 'historico' };
  if (path === ROTAS_TECNICO.perfil) return { tela: 'perfil' };
  return { tela: 'inicio' };
}
