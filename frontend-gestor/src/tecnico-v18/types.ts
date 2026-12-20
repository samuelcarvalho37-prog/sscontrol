// VORQIX · Técnico — tipos do domínio (mockup v18 aprovado 10/10)

export type TipoOS = 'emergencial' | 'corretiva-planejada' | 'preventiva' | 'preditiva';
export type TipoPlano = Exclude<TipoOS, 'emergencial'>; // emergencial é OS imediata, nunca plano

export type SituacaoOS =
  | 'na-fila'
  | 'em-execucao'
  | 'pausada'
  | 'em-revisao'
  | 'em-ajuste'
  | 'concluida';

export interface AssinaturaRegistrada {
  nome: string;
  perfil: 'Qualidade' | 'Segurança';
  quando: string; // ISO
}

export interface AssinaturaOS {
  qualidade: boolean; // exigida?
  seguranca: boolean; // exigida?
  registradas: AssinaturaRegistrada[];
  exigidas?: number;
  realizadas?: number;
  pendentes?: number;
}

export type MomentoEvidencia = 'entrada' | 'durante' | 'apos';

export interface Evidencia {
  id: string;
  momento: MomentoEvidencia;
  rotulo: string; // nome fixo: "Foto na entrada · como encontrou" etc.
  quando: string; // ISO, carimbado pelo sistema
  url?: string;
}

export interface MaterialUsado {
  materialId: string;
  codigo: string;
  nome: string;
  quantidade: number;
  unidade: string;
}

export interface OrdemServico {
  id: string;
  numero: string; // OS-00000007
  titulo: string;
  tipo: TipoOS;
  situacao: SituacaoOS;
  ativoCodigo: string;
  ativoNome: string;
  setor: string;
  criticidade: 'A' | 'B' | 'C';
  prioridade: 'critica' | 'alta' | 'media' | 'baixa';
  /** Hora programada pelo PCM. Emergencial/corretiva imediata: sem horário. */
  horario?: string; // "10:30"
  atrasadaMin?: number;
  pcmSugeriu: string;
  precisaFazer: string;
  triagem?: Partial<Triagem>;
  responsavel: string;
  equipe: string[];
  origem: string; // ocorrência OCR-00030, plano, PCM...
  prazo?: string;
  especialidade: string;
  assinatura: AssinaturaOS;
  /** Guia "Como fazer este serviço": opcional, somente leitura, some se o TI desabilitar. */
  guia?: string[];
  evidencias: Evidencia[];
  materiaisUsados: MaterialUsado[];
  parecer?: string;
  resultado?: string;
  pausaMotivo?: string;
  faltaPeca?: { peca: string; previsao: string };
  iniciadaEm?: string; // ISO
  tempoRegistradoMin?: number;
  concluidaEm?: string;
  ajustePedido?: string;
}

export interface Ocorrencia {
  id: string;
  numero: string; // OCR-00030
  titulo: string;
  ativoCodigo: string;
  ativoNome: string;
  situacao: 'em-triagem' | 'virou-os' | 'encerrada';
  prioridade: 'critica' | 'alta' | 'media' | 'baixa';
  quando: string;
  osNumero?: string;
  osHorario?: string;
  descricao: string;
}

export interface PlanoPreventivo {
  id: string;
  titulo: string;
  tipo: TipoPlano;
  ativoCodigo: string;
  ativoNome: string;
  horario: string; // programado para hoje, para esta pessoa
  osNumero?: string;
}

export interface Parametro {
  id: string;
  nome: string;
  valor: string;
  unidade: string;
  faixa: string;
  tendencia: 'subindo' | 'estavel' | 'descendo';
  foraDaFaixa: boolean;
}

export interface DocumentoEquipamento {
  id: string;
  nome: string;
  tipo: string;
  arquivoUrl?: string;
}

export interface Equipamento {
  codigo: string;
  nome: string;
  setor: string;
  criticidade: 'A' | 'B' | 'C';
  estado: string;
  horimetro?: number;
  parametros: Parametro[];
  documentos: DocumentoEquipamento[];
  historico: { quando: string; texto: string }[];
}

export interface Material {
  id: string;
  codigo: string;
  nome: string;
  estoque: number;
  unidade: string;
  local: string; // almoxarifado
}

export interface Melhoria {
  id: string;
  ativoCodigo: string;
  ativoNome: string;
  oQueMelhorou: string;
  comoFicou: string;
  ganho?: string;
  fotoUrl?: string;
  ganho?: string;
  fotoUrl?: string;
  autor: string;
  quando: string;
  minha: boolean;
}

export type TipoNotificacao = 'passagem' | 'os' | 'ocorrencia' | 'geral';

export interface Notificacao {
  id: string;
  tipo: TipoNotificacao;
  titulo: string;
  detalhe: string;
  quando: string;
  lida: boolean;
  destino?: { tela: string; id?: string };
}

export interface PassagemTurno {
  id: string;
  deQuem: string;
  turnoDe: string;
  osNumero: string;
  feito: string;
  falta: string;
}

export interface PerfilTecnico {
  nome: string;
  cargo: string;
  matricula: string;
  especialidade: string;
  setor: string;
  turno: string; // programado pelo PCM
  escala: string;
  escopoAtivo: string[];
}

/** Módulos automoldáveis: desabilitado no TI = some da tela, simples. */
export interface Modulos {
  ordensServico: boolean;
  ocorrencias: boolean;
  registrarOcorrencia: boolean;
  equipamentos: boolean;
  notificacoes: boolean;
  guiaComoFazer: boolean;
  parametros: boolean;
  registrarLeitura: boolean;
  planosPreventivos: boolean;
  documentosEquipamento: boolean;
  melhorias: boolean;
  registrarMelhoria: boolean;
}

export interface Triagem {
  equipamentoParado: boolean;
  risco: boolean;
  paraProducao: boolean;
  afetaQualidadeSeguranca: boolean;
}

export const ROTULO_TIPO: Record<TipoOS, string> = {
  emergencial: 'Emergencial',
  'corretiva-planejada': 'Corretiva planejada',
  preventiva: 'Preventiva',
  preditiva: 'Preditiva',
};

export const ROTULO_SITUACAO: Record<SituacaoOS, string> = {
  'na-fila': 'Na fila',
  'em-execucao': 'Em execução',
  pausada: 'Pausada',
  'em-revisao': 'Em revisão',
  'em-ajuste': 'Em ajuste',
  concluida: 'Concluída',
};

/** Assinatura direta: só o perfil que precisa assinar, nunca quem falta. */
export function textoAssinatura(os: OrdemServico): string {
  const { qualidade, seguranca, registradas } = os.assinatura;
  if (!qualidade && !seguranca) return 'Esta OS não precisa de assinatura';
  const temQ = registradas.some((a) => a.perfil === 'Qualidade');
  const temS = registradas.some((a) => a.perfil === 'Segurança');
  const faltaQ = qualidade && !temQ;
  const faltaS = seguranca && !temS;
  if (!faltaQ && !faltaS) return 'Assinatura completa · documento assinado';
  if (faltaQ && faltaS) return 'Precisa de assinatura da Qualidade e da Segurança';
  if (faltaQ) return 'Precisa de assinatura só da Qualidade';
  return 'Precisa de assinatura só da Segurança';
}

export function assinaturaCompleta(os: OrdemServico): boolean {
  const { qualidade, seguranca, registradas } = os.assinatura;
  const temQ = registradas.some((a) => a.perfil === 'Qualidade');
  const temS = registradas.some((a) => a.perfil === 'Segurança');
  return (!qualidade || temQ) && (!seguranca || temS);
}
