export type StopMode = 'NO_STOP' | 'STOPPED' | 'EXECUTOR_DECISION'

export interface OperatorAction {
  id: string
  titulo: string
  descricao: string
  prioridade: string
  status: string
  ativo_id: string
  ativo_tag: string
  ativo_nome: string
  linha_id?: string
  linha_tag?: string
  linha_nome?: string
  setor_id?: string
  setor_tag?: string
  setor_nome?: string
  componente_id: string | null
  componente_tag: string | null
  componente_nome: string | null
  tipo: string
  origem: string
  modo_parada: StopMode | null
  liberada_em: string
  programada_para: string | null
  ordem_id: string
  ordem_codigo: string
  ordem_codigo_legado?: string
  modo_execucao?: 'INTERNAL' | 'EXTERNAL' | 'MIXED'
  duracao_estimada_minutos: number | null
  checklist_nome: string
  execucao_id: string | null
  execucao_status: string | null
  operador_id?: string | null
  responsavel_id?: string | null
  concluida_em?: string | null
  papel_na_equipe?: 'LIDER' | 'APOIO' | 'PRINCIPAL' | 'COLABORADOR' | null
  participacao_status?: 'PRIMARY' | 'INVITED' | 'ACCEPTED' | 'DECLINED'
  total_itens: number
}

export interface ExecutionParticipant {
  id: string
  user_id: string
  nome: string
  matricula: string | null
  papel: 'PRIMARY' | 'COLLABORATOR'
  status: 'PRIMARY' | 'INVITED' | 'ACCEPTED' | 'DECLINED' | 'REMOVED'
  worked_seconds: number
  session_status: 'WORKING' | 'INVITED' | 'STOPPED'
  sou_destinatario?: boolean
}

export interface PartShortage {
  id: string
  work_order_id: string
  work_order_code?: string
  execution_status?: string
  action_id: string
  execution_id: string
  reported_by: string
  reported_by_name?: string
  codigo_peca: string | null
  descricao: string
  quantidade: number
  unidade: string
  observacao: string | null
  impeditiva: boolean
  evidence_id: string | null
  evidence_name: string | null
  evidence_url: string | null
  status: 'OPEN' | 'RESOLVED' | 'CANCELLED'
  resolution_note: string | null
  resolved_by: string | null
  resolved_by_name: string | null
  resolved_at: string | null
  created_at?: string
  registrado_por?: string
  registrado_em?: string
  resolvido_por?: string | null
  resolvido_em?: string | null
  justificativa?: string | null
}

export interface ExecutionShiftHandoff {
  id: string
  participante_id: string
  user_id: string
  tecnico: string
  condicao_equipamento: string
  trabalho_pendente: string
  proximo_passo: string
  registrado_em: string
}

export interface ExecutionItem {
  id: string
  sequencia: number
  titulo: string
  instrucao: string | null
  tipo_resposta: string
  categoria: string | null
  obrigatorio: boolean
  evidencia_obrigatoria: boolean
  minimo_evidencias: number
  bloqueia_conclusao: boolean
  status?: string
  resposta_texto?: string | null
  resposta_numero?: number | null
  resposta_booleano?: boolean | null
  resposta_opcao?: string | null
  observacao?: string | null
  conforme?: boolean | null
  mensagem_validacao?: string | null
  quantidade_evidencias?: number
  evidencias?: Array<{
    id: string
    tipo: string
    nome_arquivo: string | null
    url: string | null
    observacao: string | null
  }>
  minimo?: number | null
  maximo?: number | null
  unidade?: string | null
  opcoes?: string[] | null
  [key: string]: unknown
}

export interface Execution {
  id: string
  status: string
  operador_id: string
  operador_nome: string
  assumida_em: string | null
  iniciada_em: string | null
  concluida_em: string | null
  duracao_segundos: number | null
  pausada_em?: string | null
  segundos_pausados?: number
  calendar_duration_seconds?: number
  effective_work_seconds?: number
  global_paused_seconds?: number
  participants?: ExecutionParticipant[]
  part_shortages?: PartShortage[]
  shift_handoffs?: ExecutionShiftHandoff[]
  resultado: string | null
  observacao: string | null
  modo_parada: StopMode | null
  tecnicos_auxiliares?: Array<{ id: string; nome: string }>
  materiais?: Array<{
    id: string
    material_id: string
    sku: string
    nome: string
    nome_facil: string | null
    quantidade: number
    unidade: string
    valor_unitario: number | null
    custo_total: number | null
    observacao: string | null
    registrado_em: string
  }>
  custo_materiais_total?: number
  materiais_sem_preco?: number
  itens: ExecutionItem[]
}

export interface ConsumableMaterial {
  id: string
  sku: string
  nome: string
  nome_facil: string | null
  unidade: string
  valor_unitario: number | null
  estoque_atual: number
  estoque_minimo: number
  situacao_estoque: 'AVAILABLE' | 'LOW'
}

export interface ExecutionCompletionBlocker {
  item_id: string
  titulo: string
  sequencia: number
  tipo: 'RESPOSTA_OBRIGATORIA' | 'EVIDENCIA_OBRIGATORIA' | 'MEDICAO_OBRIGATORIA' | 'ITEM_NAO_CONFORME_BLOQUEANTE'
  mensagem: string
}

export interface ExecutionValidation {
  execucao_id: string
  pode_concluir: boolean
  total: number
  respondidos: number
  respostas_pendentes: number
  evidencias_pendentes: number
  nao_conformes_bloqueantes: number
  pendencias: ExecutionCompletionBlocker[]
}

export interface OperatorActionDetail extends OperatorAction {
  analise_tecnica: Record<string, unknown> | null
  gerada_em: string
  iniciada_em: string | null
  finalizada_em: string | null
  ordem_status: string
  ordem_criada_em: string
  checklist_itens: ExecutionItem[]
  papel_na_equipe?: 'PRINCIPAL' | 'COLABORADOR' | null
}

export interface TechnicalCompletionInput {
  relatorio_tecnico?: {
    diagnostico_tecnico: string
    acao_realizada: string
    pecas_materiais: string
    medicoes: string
    desfecho?: { tipo: 'NO_INTERVENTION'; justificativa: string }
  }
  resultado: string
  observacao: string | null
  modo_parada: StopMode
  tecnicos_auxiliares_ids?: string[]
}

export interface EligibleSupportTechnician {
  id: string
  nome: string
  matricula: string | null
}

export type ImprovementCategory = 'MODIFICATION' | 'MANUFACTURE' | 'INSTALLATION' | 'ADEQUACY' | 'OTHER'
