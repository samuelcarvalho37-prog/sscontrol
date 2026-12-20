export { ROTAS_TECNICO, rotaTecnicoPara, navegacaoTecnicoDaRota } from './tecnico-v18/routes';

export function isTecnicoRoute(pathname: string): boolean {
  return pathname === '/tecnico' || pathname.startsWith('/tecnico/');
}
