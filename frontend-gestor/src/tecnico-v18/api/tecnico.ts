import { ApiRequestError, requisitar, requisitarRota } from './client';
import { readGestorSession } from '../../services/auth/session';
import { getApiUrl, getDevelopmentTenantSlug, getGestorToken } from '../../services/api/config';
import type {
  Equipamento, Material, Melhoria, Modulos, Notificacao, Ocorrencia,
  OrdemServico, PassagemTurno, PerfilTecnico, PlanoPreventivo, Triagem,
} from '../types';

export interface PainelTecnico {
  perfil: PerfilTecnico;
  modulos: Modulos;
  ordens: OrdemServico[];
  ocorrencias: Ocorrencia[];
  planosHoje: PlanoPreventivo[];
  equipamentos: Equipamento[];
  materiais: Material[];
  melhorias: Melhoria[];
  notificacoes: Notificacao[];
  passagem?: PassagemTurno;
  turno: { nome: string; inicio: string; fim: string; agora: string };
  resumoDia?: { agora: number; programadas: number; executadas: number };
}

type Registro = Record<string, unknown>;
type AcaoApi = Registro & {
  id: string; titulo?: string; descricao?: string; prioridade?: string; status?: string;
  ativo_id?: string; ativo_tag?: string; ativo_nome?: string; setor_nome?: string;
  tipo?: string; origem?: string; modo_parada?: string | null; liberada_em?: string;
  programada_para?: string | null; ordem_id?: string; ordem_codigo?: string;
  ordem_codigo_legado?: string; checklist_nome?: string; execucao_id?: string | null;
  execucao_status?: string | null; operador_id?: string | null; responsavel_id?: string | null;
  total_itens?: number;
};

type DetalheAcaoApi = {
  acao: AcaoApi;
  execucao?: Registro | null;
  checklist_itens?: Registro[];
  checklist?: Registro | null;
  tecnicos_elegiveis?: Registro[];
  participantes?: Registro[];
};

let acoesAtuais: AcaoApi[] = [];
let planosAtuais: PlanoPreventivo[] = [];
let ativosAtuais: Registro[] = [];
let detalhesAtuais = new Map<string, DetalheAcaoApi>();

const arr = (value: unknown): Registro[] => Array.isArray(value) ? value.filter(item => item && typeof item === 'object') as Registro[] : [];
const obj = (value: unknown): Registro => value && typeof value === 'object' ? value as Registro : {};
const str = (value: unknown, fallback = ''): string => typeof value === 'string' ? value : fallback;
const num = (value: unknown, fallback = 0): number => Number.isFinite(Number(value)) ? Number(value) : fallback;
const upper = (value: unknown): string => str(value).trim().toUpperCase();
const labelFor = (value: unknown, fallback = ''): string => str(value, fallback).trim() || fallback;

function prioridade(value: unknown): OrdemServico['prioridade'] {
  const v = upper(value);
  if (['CRITICAL', 'CRITICA', 'CRÍTICA', 'URGENT', 'EMERGENCY'].includes(v)) return 'critica';
  if (['HIGH', 'ALTA'].includes(v)) return 'alta';
  if (['LOW', 'BAIXA'].includes(v)) return 'baixa';
  return 'media';
}

function tipoOs(value: unknown): OrdemServico['tipo'] {
  const v = upper(value);
  if (v.includes('EMERGENCY') || v.includes('EMERGENC')) return 'emergencial';
  if (v.includes('PREDICT')) return 'preditiva';
  if (v.includes('PREVENT')) return 'preventiva';
  return 'corretiva-planejada';
}

function situacaoOs(action: AcaoApi): OrdemServico['situacao'] {
  const v = upper(action.execucao_status ?? action.status);
  if (v.includes('PAUS')) return 'pausada';
  if (v.includes('EXECUT') || v.includes('IN_PROGRESS')) return 'em-execucao';
  if (v.includes('REVIEW') || v.includes('REVISA')) return 'em-revisao';
  if (v.includes('ADJUST') || v.includes('AJUST')) return 'em-ajuste';
  if (v.includes('COMPLETE') || v.includes('CONCLU') || v.includes('CLOSED')) return 'concluida';
  return 'na-fila';
}

function mapAction(action: AcaoApi, detail?: DetalheAcaoApi): OrdemServico {
  const execution = obj(detail?.execucao);
  const analysis = obj(action.analise_tecnica_os ?? action.analise_tecnica);
  const triage = obj(analysis.triagem ?? analysis.triagem_solicitacao ?? action.triagem);
  const signatureRows = arr(execution.assinaturas ?? action.assinaturas);
  const checklistItems = arr(detail?.checklist_itens ?? obj(detail?.checklist).itens ?? execution.itens);
  const materials = arr(execution.materiais);
  const evidences = arr(execution.evidencias);
  const sector = labelFor(action.setor_nome ?? action.linha_nome, 'Setor não informado');
  const evidence = evidences.map(item => ({
    id: str(item.id),
    momento: (upper(item.momento) === 'ENTRADA' ? 'entrada' : upper(item.momento) === 'APOS' || upper(item.momento) === 'AFTER' ? 'apos' : 'durante') as 'entrada' | 'durante' | 'apos',
    rotulo: labelFor(item.nome_arquivo ?? item.rotulo, 'Evidência registrada'),
    quando: str(item.criado_em ?? item.registrado_em),
    url: typeof item.url === 'string' ? item.url : undefined,
  }));
  const registered = signatureRows.map(item => ({
    nome: labelFor(item.assinante_nome ?? item.nome, 'Assinante'),
    perfil: (upper(item.area ?? item.perfil).includes('SEGUR') ? 'Segurança' : 'Qualidade') as 'Qualidade' | 'Segurança',
    quando: str(item.assinado_em ?? item.registrado_em ?? item.criado_em),
  }));
  const dataConclusao = str(execution.concluida_em ?? action.concluida_em);
  return {
    id: str(action.ordem_id, action.id),
    numero: str(action.ordem_codigo ?? action.ordem_codigo_legado, action.id),
    titulo: labelFor(action.titulo, 'Ordem de serviço'),
    tipo: tipoOs(action.tipo),
    situacao: situacaoOs(action),
    ativoCodigo: labelFor(action.ativo_tag, 'TAG não informada'),
    ativoNome: labelFor(action.ativo_nome, 'Equipamento'),
    setor: sector,
    criticidade: ['CRITICAL', 'CRITICA', 'CRÍTICA'].includes(upper(action.prioridade)) ? 'A' : 'B',
    prioridade: prioridade(action.prioridade),
    horario: action.programada_para ? new Date(String(action.programada_para)).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : undefined,
    pcmSugeriu: labelFor(analysis.sugestao_pcm ?? analysis.recomendacao_pcm ?? action.sugestao_pcm, labelFor(action.descricao, labelFor(action.origem, 'Ordem liberada pelo PCM'))),
    precisaFazer: labelFor(analysis.acao_recomendada ?? analysis.plano_execucao ?? action.descricao, labelFor(action.titulo, 'Executar a ordem de serviço.')),
    triagem: {
      equipamentoParado: Boolean(triage.equipamento_parado),
      risco: Boolean(triage.risco_parada ?? triage.risco_seguranca),
      paraProducao: Boolean(triage.impacto_producao),
      afetaQualidadeSeguranca: Boolean(triage.impacto_qualidade ?? triage.risco_seguranca),
    },
    responsavel: action.operador_id || action.responsavel_id ? 'Técnico designado' : 'Disponível para assumir',
    equipe: arr(detail?.participantes).map(item => labelFor(item.nome)).filter(Boolean),
    origem: labelFor(action.origem, 'PCM'),
    prazo: action.programada_para ? String(action.programada_para) : undefined,
    especialidade: labelFor(action.especialidade, 'Especialidade não informada'),
    assinatura: {
      qualidade: Boolean(action.assinatura_qualidade_exigida ?? action.exige_assinatura_qualidade),
      seguranca: Boolean(action.assinatura_seguranca_exigida ?? action.exige_assinatura_seguranca),
      registradas: registered,
      exigidas: num(action.assinaturas_exigidas),
      realizadas: num(action.assinaturas_realizadas, registered.length),
      pendentes: Math.max(0, num(action.assinaturas_exigidas) - num(action.assinaturas_realizadas, registered.length)),
    },
    guia: checklistItems.map(item => labelFor(item.instrucao ?? item.titulo)).filter(Boolean),
    evidencias: evidence,
    materiaisUsados: materials.map(item => ({
      materialId: str(item.material_id ?? item.id), codigo: labelFor(item.sku ?? item.codigo),
      nome: labelFor(item.nome_facil ?? item.nome, 'Material'), quantidade: num(item.quantidade),
      unidade: labelFor(item.unidade, 'un.'),
    })),
    parecer: typeof execution.observacao === 'string' ? execution.observacao : undefined,
    resultado: typeof execution.resultado === 'string' ? execution.resultado : undefined,
    pausaMotivo: typeof execution.motivo_pausa === 'string' ? execution.motivo_pausa : undefined,
    iniciadaEm: str(execution.iniciada_em ?? action.liberada_em) || undefined,
    concluidaEm: dataConclusao || undefined,
  };
}

function mapOccurrence(row: Registro): Ocorrencia {
  const status = upper(row.status);
  const numero = str(row.codigo ?? row.numero ?? row.id);
  return {
    id: str(row.id), numero, titulo: labelFor(row.titulo, 'Ocorrência'),
    ativoCodigo: labelFor(row.ativo_tag ?? row.ativo_codigo, 'TAG não informada'),
    ativoNome: labelFor(row.ativo_nome, 'Equipamento'),
    situacao: status.includes('WORK_ORDER') || row.ordem_id ? 'virou-os' : status.includes('CLOSED') || status.includes('ENCERR') ? 'encerrada' : 'em-triagem',
    prioridade: prioridade(row.severidade ?? row.prioridade),
    quando: str(row.criada_em ?? row.ocorrida_em ?? row.criado_em),
    osNumero: typeof row.ordem_codigo === 'string' ? row.ordem_codigo : undefined,
    osHorario: typeof row.programada_para === 'string' ? row.programada_para : undefined,
    descricao: labelFor(row.descricao, labelFor(row.titulo, '')),
  };
}

function mapAsset(row: Registro): Equipamento {
  const rawStatus = upper(row.status_operacional ?? row.status);
  const status = rawStatus.includes('STOP') || rawStatus.includes('PARAD') ? 'Parada'
    : rawStatus.includes('OPERAT') || rawStatus.includes('ACTIVE') || rawStatus === 'ATIVO' ? 'Operando'
      : rawStatus.includes('MAINTENANCE') || rawStatus.includes('MANUTEN') ? 'Em manutenção'
        : labelFor(row.status_operacional ?? row.status, 'Estado não informado');
  return {
    codigo: labelFor(row.tag ?? row.codigo, 'TAG não informada'),
    nome: labelFor(row.nome ?? row.nome_facil, 'Equipamento'),
    setor: labelFor(row.setor_nome ?? row.linha_nome, 'Setor não informado'),
    criticidade: upper(row.criticidade) === 'A' ? 'A' : upper(row.criticidade) === 'C' ? 'C' : 'B',
    estado: status,
    horimetro: Number.isFinite(Number(row.horimetro_atual)) ? num(row.horimetro_atual) : undefined,
    parametros: arr(row.parametros).map(item => {
      const current = item.ultimo_valor_numerico ?? item.ultimo_valor_texto ?? item.ultimo_valor_booleano ?? item.valor;
      const previous = item.leitura_anterior_numerica;
      const currentNumber = Number(current);
      const previousNumber = Number(previous);
      const min = item.alerta_minimo ?? item.critico_minimo;
      const max = item.alerta_maximo ?? item.critico_maximo;
      const below = min !== null && min !== undefined && Number.isFinite(currentNumber) && currentNumber < Number(min);
      const above = max !== null && max !== undefined && Number.isFinite(currentNumber) && currentNumber > Number(max);
      const tendencia = Number.isFinite(currentNumber) && Number.isFinite(previousNumber)
        ? currentNumber > previousNumber ? 'subindo' : currentNumber < previousNumber ? 'descendo' : 'estavel'
        : 'estavel';
      return {
          // O endpoint de leitura por ativo resolve o parâmetro por código ou nome, não pelo UUID.
          id: str(item.codigo ?? item.code ?? item.nome ?? item.parametro, item.id), nome: labelFor(item.nome ?? item.parametro), valor: current === null || current === undefined ? 'Sem leitura' : String(current),
        unidade: labelFor(item.unidade), faixa: `${min ?? '—'}–${max ?? '—'}`, tendencia,
        foraDaFaixa: below || above,
      };
    }),
    documentos: arr(row.documentos).map(item => ({ id: str(item.id), nome: labelFor(item.titulo ?? item.nome), tipo: labelFor(item.tipo, 'Documento'), arquivoUrl: typeof item.arquivo_url === 'string' ? item.arquivo_url : undefined })),
    historico: arr(row.historico_recente).map(item => ({ quando: str(item.quando ?? item.criado_em), texto: labelFor(item.texto ?? item.descricao) })),
  };
}

function mapMaterial(row: Registro): Material {
  return {
    id: str(row.id), codigo: labelFor(row.sku ?? row.codigo), nome: labelFor(row.nome_facil ?? row.nome),
    estoque: num(row.estoque_atual ?? row.estoque), unidade: labelFor(row.unidade, 'un.'),
    local: labelFor(row.localizacao ?? row.local, 'Almoxarifado'),
  };
}

function mapNotification(row: Registro): Notificacao {
  const type = upper(row.tipo ?? row.categoria);
  return {
    id: str(row.id), tipo: type.includes('OCCURREN') ? 'ocorrencia' : type.includes('HANDOFF') || type.includes('PASSAGEM') ? 'passagem' : type.includes('WORK_ORDER') || type.includes('OS') ? 'os' : 'geral',
    titulo: labelFor(row.titulo, 'Atualização de manutenção'),
    detalhe: labelFor(row.detalhe ?? row.mensagem), quando: str(row.criado_em ?? row.criada_em),
    lida: Boolean(row.lida ?? row.read),
    destino: row.referencia_id ? { tela: type.includes('OCCURREN') ? 'ocorrencias' : 'ordem', id: str(row.referencia_id) } : undefined,
  };
}

function actionFor(numero: string): AcaoApi {
  const action = acoesAtuais.find(item => item.ordem_codigo === numero || item.ordem_codigo_legado === numero || item.ordem_id === numero || item.id === numero);
  if (!action) throw new ApiRequestError(`A OS ${numero} não está na fila carregada do Técnico. Atualize a tela antes de continuar.`, 'TECHNICIAN_ORDER_NOT_IN_QUEUE', { numero });
  return action;
}

async function detailFor(numero: string): Promise<DetalheAcaoApi> {
  const action = actionFor(numero);
  const cached = detalhesAtuais.get(action.id);
  if (cached) return cached;
  const detail = await requisitar<DetalheAcaoApi>('operator-actions.get', { acao_id: action.id });
  detalhesAtuais.set(action.id, detail);
  return detail;
}

async function assetByCode(code: string): Promise<Registro> {
  const cached = ativosAtuais.find(item => upper(item.tag ?? item.codigo) === upper(code));
  if (cached?.id) return cached;
  const response = await requisitar<Registro>('gestor.dossie_ativo', { qr_payload: code });
  const asset = obj(response.ativo ?? response.equipamento);
  if (!asset.id) throw new ApiRequestError(`O equipamento ${code} não foi localizado no escopo autorizado.`, 'ASSET_NOT_FOUND_IN_SCOPE', { code });
  return asset;
}

async function abrirArquivoPrivado(path: string): Promise<void> {
  const token = getGestorToken();
  if (!token) throw new ApiRequestError('Sessão do Técnico não encontrada. Entre novamente pela Gestão.', 'GESTOR_SESSION_MISSING');
  const target = window.open('about:blank', '_blank');
  if (!target) throw new ApiRequestError('Permita a abertura de nova guia para visualizar o arquivo.', 'PRIVATE_FILE_POPUP_BLOCKED');
  target.opener = null;
  try {
    const headers = new Headers({ Authorization: `Bearer ${token}` });
    const tenant = getDevelopmentTenantSlug();
    if (tenant) headers.set('X-VORQIX-DEV-TENANT', tenant);
    const response = await fetch(`${getApiUrl().replace(/\/+$/u, '')}${path}`, { headers });
    if (!response.ok) throw new ApiRequestError('A API não permitiu abrir este arquivo no escopo atual.', 'PRIVATE_FILE_FORBIDDEN');
    const url = URL.createObjectURL(await response.blob());
    target.location.replace(url);
    window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
  } catch (cause) {
    target.close();
    throw cause;
  }
}

async function tecnicoId(nomeOuId: string, action: AcaoApi): Promise<string> {
  if (/^[0-9a-f]{8}-[0-9a-f-]{27,}$/i.test(nomeOuId)) return nomeOuId;
  const detail = await detailFor(action.ordem_codigo ?? action.id);
  const match = arr(detail.tecnicos_elegiveis).find(item => str(item.nome).trim().toLocaleLowerCase('pt-BR') === nomeOuId.trim().toLocaleLowerCase('pt-BR'));
  if (!match?.id) throw new ApiRequestError(`O técnico "${nomeOuId}" não consta entre os elegíveis para esta OS.`, 'TECHNICIAN_NOT_ELIGIBLE', { nomeOuId, ordem: action.ordem_codigo });
  return String(match.id);
}

export const apiTecnico = {
  async painel(): Promise<PainelTecnico> {
    const session = readGestorSession();
    if (!session) throw new ApiRequestError('Sessão do Técnico não encontrada. Entre novamente pela Gestão.', 'GESTOR_SESSION_MISSING');
    const capabilities = session.user.capacidades ?? [];
    const has = (...names: string[]) => names.some(name => capabilities.includes(name));
    const modulos: Modulos = {
      ordensServico: has('maintenance.executions.perform'),
        ocorrencias: has('maintenance.occurrences.read', 'maintenance.occurrences.report'),
      registrarOcorrencia: has('maintenance.occurrences.report'),
      equipamentos: has('cmms.assets.read'),
      notificacoes: has('workflow.notifications.read'),
      guiaComoFazer: has('maintenance.checklists.read'),
      parametros: has('cmms.parameters.read'),
      registrarLeitura: has('cmms.readings.create'),
      planosPreventivos: has('maintenance.plans.read'),
      documentosEquipamento: has('maintenance.asset-documents.read'),
      melhorias: has('maintenance.improvements.read'),
      registrarMelhoria: has('maintenance.executions.perform'),
    };

    const actionsResponse = modulos.ordensServico
      ? await requisitar<{ itens?: AcaoApi[] }>('operator-actions.list', { limite: 100, historico: false })
      : { itens: [] };
    acoesAtuais = arr(actionsResponse.itens) as AcaoApi[];
    const historyResponse = has('maintenance.executions.perform')
      ? await requisitar<{ itens?: AcaoApi[] }>('operator-actions.list', { limite: 100, historico: true })
      : { itens: [] };
    const historical = arr(historyResponse.itens) as AcaoApi[];

    const [assetsResponse, materialsResponse, occurrencesResponse, notificationsResponse] = await Promise.all([
      has('cmms.assets.read') ? requisitar<{ rows?: Registro[] }>('admin.listar', { entidade: 'ativos', limite: 100 }) : Promise.resolve({ rows: [] }),
      has('cmms.materials.read') ? requisitar<{ rows?: Registro[] }>('admin.listar', { entidade: 'materiais', limite: 100 }) : Promise.resolve({ rows: [] }),
      has('maintenance.occurrences.read')
        ? requisitarRota<{ ocorrencias?: Registro[] }>('GET', '/v1/maintenance/occurrences?limite=100')
        : Promise.resolve({ ocorrencias: [] }),
      has('workflow.notifications.read') ? requisitar<{ notificacoes?: Registro[] }>('gestor.notificacoes.listar', { limite: 100 }) : Promise.resolve({ notificacoes: [] }),
    ]);

    ativosAtuais = arr(assetsResponse.rows);
    if (modulos.parametros) {
      await Promise.all(ativosAtuais.map(async (asset) => {
        if (!asset.id) return;
        try {
          const response = await requisitarRota<{ parametros?: Registro[] }>(
            'GET', `/v1/cmms/assets/${encodeURIComponent(String(asset.id))}`,
          );
          asset.parametros = arr(response.parametros);
        } catch {
          asset.parametros = [];
        }
      }));
    }
    if (modulos.documentosEquipamento) {
      await Promise.all(ativosAtuais.map(async (asset) => {
        if (!asset.id) return;
        try {
          const response = await requisitarRota<{ documentos?: Registro[] }>(
            'GET', `/v1/maintenance/asset-documents?ativo_id=${encodeURIComponent(String(asset.id))}`,
          );
          asset.documentos = arr(response.documentos);
        } catch {
          asset.documentos = [];
        }
      }));
    }
    detalhesAtuais = new Map();
    const detailResults = await Promise.all(acoesAtuais.slice(0, 25).map(async action => {
      try {
        const detail = await requisitar<DetalheAcaoApi>('operator-actions.get', { acao_id: action.id });
        detalhesAtuais.set(action.id, detail);
        return detail;
      } catch {
        return undefined;
      }
    }));
    const actionDetails = detailResults.filter((item): item is DetalheAcaoApi => Boolean(item));
    const activeOrders = acoesAtuais.map(action => mapAction(action, detalhesAtuais.get(action.id)));
    const allOrders = [...activeOrders, ...historical.map(item => mapAction(item, detalhesAtuais.get(item.id)))];
    // Exibe somente OS programadas para hoje e já atribuídas/liberadas na fila do técnico.
    planosAtuais = modulos.planosPreventivos ? acoesAtuais.flatMap(action => {
      const scheduled = action.programada_para ? new Date(action.programada_para) : null;
      if (!scheduled || Number.isNaN(scheduled.getTime())) return [];
      const today = new Date();
      if (scheduled.getFullYear() !== today.getFullYear()
        || scheduled.getMonth() !== today.getMonth()
        || scheduled.getDate() !== today.getDate()) return [];
      const tipo = tipoOs(action.tipo);
      if (tipo === 'emergencial') return [];
      return [{
        id: action.id,
        titulo: labelFor(action.titulo, 'Ordem programada'),
        tipo: tipo as PlanoPreventivo['tipo'],
        ativoCodigo: labelFor(action.ativo_tag, 'TAG não informada'),
        ativoNome: labelFor(action.ativo_nome, 'Equipamento'),
        horario: scheduled.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }),
        osNumero: labelFor(action.ordem_codigo ?? action.ordem_codigo_legado, action.id),
      }];
    }) : [];
    const improvementsResponse = modulos.melhorias
      ? await requisitar<{ solicitacoes?: Registro[] }>('improvement-requests.list')
      : { solicitacoes: [] };
    const user = session.user;
    const sectors = [...new Set(acoesAtuais.map(action => labelFor(action.setor_nome)).filter(Boolean))];
    const expertise = [...new Set([
      labelFor(user.especialidade_tecnica),
      ...acoesAtuais.map(action => labelFor(action.especialidade)),
    ].filter(Boolean))];
    const profile: PerfilTecnico = {
      nome: user.nome,
      cargo: labelFor(user.primaryRoleCode, 'Técnico'),
      matricula: user.matricula,
      especialidade: expertise.join(', ') || 'Especialidade conforme atribuição do PCM',
      setor: sectors.join(', ') || 'Setor conforme atribuição do PCM',
      turno: 'Programação do PCM', escala: 'Conforme programação do PCM',
      escopoAtivo: [...sectors, ...expertise],
    };
    const now = new Date();
    const nowTime = now.getTime();
    const todayKey = now.toLocaleDateString('en-CA');
    const isToday = (value: unknown) => {
      if (typeof value !== 'string' || !value) return false;
      const date = new Date(value);
      return !Number.isNaN(date.getTime()) && date.toLocaleDateString('en-CA') === todayKey;
    };
    const summaryNow = activeOrders.filter(order => order.tipo === 'emergencial' || !order.prazo || new Date(order.prazo).getTime() <= nowTime).length;
    const summaryScheduled = activeOrders.filter(order => order.tipo !== 'emergencial' && Boolean(order.prazo)
      && isToday(order.prazo) && new Date(String(order.prazo)).getTime() > nowTime).length;
    const summaryDone = historical.filter(action => isToday(action.concluida_em)).length;
    return {
      perfil: profile, modulos, ordens: allOrders,
      ocorrencias: arr(occurrencesResponse.ocorrencias).map(mapOccurrence),
      planosHoje: planosAtuais,
      equipamentos: ativosAtuais.map(mapAsset),
      materiais: arr(materialsResponse.rows).map(mapMaterial),
      melhorias: arr(improvementsResponse.solicitacoes).map((item) => ({
        id: str(item.id), ativoCodigo: labelFor(item.ativo_tag, 'TAG não informada'),
        ativoNome: labelFor(item.ativo_nome, 'Equipamento'),
        oQueMelhorou: labelFor(item.sugestao), comoFicou: labelFor(item.motivo),
        ganho: labelFor(item.ganho), fotoUrl: typeof item.evidencia_url === 'string' ? item.evidencia_url : undefined,
        autor: labelFor(item.solicitante_nome, 'Técnico'), quando: str(item.criada_em), minha: str(item.solicitante_id) === user.id,
      })),
      notificacoes: arr(notificationsResponse.notificacoes).map(mapNotification),
      passagem: actionDetails.flatMap(detail => arr(obj(detail.execucao).shift_handoffs)).map(item => ({
        id: str(item.id), deQuem: labelFor(item.operador_nome, 'Técnico'), turnoDe: labelFor(item.turno, 'Turno anterior'),
        osNumero: labelFor(item.ordem_codigo), feito: labelFor(item.condicao_equipamento), falta: labelFor(item.trabalho_pendente),
      }))[0],
      turno: { nome: '', inicio: '', fim: '', agora: now.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) },
      resumoDia: { agora: summaryNow, programadas: summaryScheduled, executadas: summaryDone },
    };
  },

  async iniciarOS(numero: string, preparacao: string[], fotoEntrada?: File): Promise<void> {
    const action = actionFor(numero);
    await requisitar('operator-actions.start', { acao_id: action.id, modo_parada: 'EXECUTOR_DECISION' });
    if (fotoEntrada) throw new ApiRequestError('A evidência de entrada requer vínculo com uma etapa ativa do roteiro.', 'EVIDENCE_CHECKLIST_ITEM_REQUIRED');
    void preparacao;
  },

  async pausarOS(numero: string, motivo: string): Promise<void> {
    const action = actionFor(numero);
    const detail = await detailFor(numero);
    if (!action.execucao_id) throw new ApiRequestError('A OS ainda não tem execução ativa para pausar.', 'EXECUTION_NOT_STARTED');
    await requisitar('maintenance.executions.pause', {
      execucao_id: action.execucao_id,
      motivo_codigo: upper(motivo).includes('PEÇA') || upper(motivo).includes('PECA') ? 'AGUARDANDO_PECA' : 'OUTRO',
      motivo_detalhe: motivo,
    });
    detalhesAtuais.set(action.id, { ...detail, acao: { ...action, execucao_status: 'PAUSED' } });
  },

  async retomarOS(numero: string, motivo: string): Promise<void> {
    const action = actionFor(numero);
    if (!action.execucao_id) throw new ApiRequestError('A OS não tem uma execução pausada para retomar.', 'EXECUTION_NOT_FOUND');
    await requisitar('maintenance.executions.resume', { execucao_id: action.execucao_id });
    void motivo;
  },

  async finalizarOS(numero: string, parecer: string, resultado: string): Promise<void> {
    const action = actionFor(numero);
    await requisitar('operator-actions.complete', {
      acao_id: action.id,
      resultado,
      observacao: parecer,
      modo_parada: action.modo_parada ?? 'EXECUTOR_DECISION',
      relatorio_tecnico: {
        diagnostico_tecnico: parecer,
        acao_realizada: parecer,
        pecas_materiais: 'Materiais usados constam no registro da execução.',
        medicoes: 'Não se aplica ao parecer informado.',
      },
    });
  },

  async registrarEvidencia(numero: string, momento: 'entrada' | 'durante' | 'apos', foto?: File): Promise<void> {
    const detail = await detailFor(numero);
    const items = arr(detail.checklist_itens ?? obj(detail.checklist).itens ?? obj(detail.execucao).itens);
    const item = items.find(candidate => !candidate.status || !['RESPONDIDO', 'ANSWERED'].includes(upper(candidate.status)));
    if (!item?.id) throw new ApiRequestError('A execução não tem uma etapa disponível para vincular esta evidência.', 'EVIDENCE_CHECKLIST_ITEM_REQUIRED', { momento });
    if (!foto) throw new ApiRequestError('Selecione uma foto para registrar evidência na OS.', 'EVIDENCE_FILE_REQUIRED');
    const form = new FormData();
    form.append('arquivo', foto);
    form.append('momento', momento);
    await requisitarRota('POST', `/v1/maintenance/executions/${encodeURIComponent(String(detail.acao.execucao_id))}/items/${encodeURIComponent(String(item.id))}/evidence-file`, form);
  },

  async usarMaterial(numero: string, materialId: string, quantidade: number): Promise<void> {
    const action = actionFor(numero);
    await requisitar('operator-actions.materials.consume', { acao_id: action.id, material_id: materialId, quantidade, observacao: null });
  },

  async registrarFaltaPeca(numero: string, peca: string, previsao: string): Promise<void> {
    const action = actionFor(numero);
    if (!action.execucao_id) throw new ApiRequestError('Inicie a execução antes de registrar falta de peça.', 'EXECUTION_NOT_STARTED');
    const form = new FormData();
    form.append('codigo_peca', ''); form.append('descricao', peca); form.append('quantidade', '1');
    form.append('unidade', 'un.'); form.append('observacao', `Previsão de chegada: ${previsao}`); form.append('impeditiva', 'true');
    await requisitar('execution.part-shortages.create', { execucao_id: action.execucao_id, form_data: form });
    await requisitar('maintenance.executions.pause', { execucao_id: action.execucao_id, motivo_codigo: 'AGUARDANDO_PECA', motivo_detalhe: peca });
  },

  async registrarEntradaPeca(numero: string, motivoRetomada: string): Promise<void> {
    const action = actionFor(numero);
    if (!action.execucao_id || !action.ordem_id) throw new ApiRequestError('A pendência de material não está vinculada a uma execução ativa.', 'PART_SHORTAGE_CONTEXT_MISSING');
    const response = await requisitar<{ pendencias?: Registro[]; pendencias_peca?: Registro[] }>('execution.part-shortages.list', { execucao_id: action.execucao_id });
    const shortage = arr(response.pendencias ?? response.pendencias_peca).find(item => !['RESOLVED', 'CANCELLED', 'ENCERRADA'].includes(upper(item.status)));
    if (!shortage?.id) throw new ApiRequestError('Não há pendência de peça aberta para esta OS.', 'PART_SHORTAGE_NOT_FOUND');
    await requisitar('work-orders.part-shortages.resolve', { ordem_id: action.ordem_id, pendencia_id: shortage.id, justificativa: motivoRetomada });
    await requisitar('maintenance.executions.resume', { execucao_id: action.execucao_id });
  },

  async chamarEquipe(numero: string, pessoa: string): Promise<void> {
    const action = actionFor(numero);
    const userId = await tecnicoId(pessoa, action);
    await requisitar('operator-actions.collaborators.invite', { acao_id: action.id, usuario_id: userId });
  },

  async repassarOS(numero: string, pessoa: string, motivo: string, detalhe: string): Promise<void> {
    const action = actionFor(numero);
    const userId = await tecnicoId(pessoa, action);
    await requisitar('operator-actions.transfer', { acao_id: action.id, usuario_id: userId, justificativa: `${motivo}: ${detalhe}`.slice(0, 500) });
  },

  async fimDeTurno(numero: string, feito: string, falta: string): Promise<void> {
    const action = actionFor(numero);
    if (!action.execucao_id) throw new ApiRequestError('Inicie a execução antes de registrar a passagem de turno.', 'EXECUTION_NOT_STARTED');
    await requisitar('execution.shift-handoffs.create', {
      execucao_id: action.execucao_id,
      condicao_equipamento: feito || 'Condição não informada',
      trabalho_pendente: falta || 'Nenhum trabalho pendente informado',
      proximo_passo: falta || 'Retomar a programação da OS com o PCM.',
      ha_trabalho_pendente: Boolean(falta.trim()),
    });
  },

  async reagendarOS(numero: string, quando: string, motivo: string): Promise<void> {
    const action = actionFor(numero);
    await requisitar('maintenance.work-orders.followup', { ordem_id: action.ordem_id, motivo: `Solicitação de reagendamento para ${quando}: ${motivo}`.slice(0, 500) });
  },

  async registrarOcorrencia(dados: { ativoCodigo: string; especialidade: string; descricao: string; triagem: Triagem }): Promise<Ocorrencia> {
    const asset = await assetByCode(dados.ativoCodigo);
    const severity = dados.triagem.equipamentoParado || dados.triagem.risco ? 'CRITICAL' : dados.triagem.paraProducao || dados.triagem.afetaQualidadeSeguranca ? 'HIGH' : 'MEDIUM';
    const response = await requisitarRota<Registro>('POST', '/v1/maintenance/occurrences', {
      ativo_id: asset.id, componente_id: null, tipo: 'FALHA_OPERACIONAL',
      titulo: dados.descricao.slice(0, 240), descricao: dados.descricao,
      severidade: severity, equipamento_parado: dados.triagem.equipamentoParado,
      tipo_parada: dados.triagem.equipamentoParado ? 'NAO_PROGRAMADA' : null,
      motivo_parada: dados.triagem.equipamentoParado ? dados.descricao : null,
      triagem: {
        situacao_atual: dados.descricao, equipamento_parado: dados.triagem.equipamentoParado,
        risco_parada: dados.triagem.risco, risco_seguranca: dados.triagem.afetaQualidadeSeguranca,
        impacto_producao: dados.triagem.paraProducao, impacto_qualidade: dados.triagem.afetaQualidadeSeguranca,
        existe_redundancia: false,
      },
    });
    const occurrence = mapOccurrence(obj(response.ocorrencia ?? response));
    return occurrence;
  },

  async abrirOSDoPlano(planoId: string): Promise<OrdemServico> {
    const plan = planosAtuais.find(item => item.id === planoId);
    const orderNumber = plan?.osNumero;
    const order = orderNumber ? acoesAtuais.find(item => item.ordem_codigo === orderNumber || item.ordem_codigo_legado === orderNumber) : undefined;
    if (!order) throw new ApiRequestError('Este plano ainda não tem uma OS programada e liberada para sua fila. O Técnico não cria OS a partir do plano.', 'PLAN_HAS_NO_RELEASED_WORK_ORDER', { planoId });
    return mapAction(order, detalhesAtuais.get(order.id));
  },

  async registrarMelhoria(dados: { ativoCodigo: string; oQueMelhorou: string; comoFicou: string; ganho?: string; foto?: File }): Promise<Melhoria> {
    const asset = await assetByCode(dados.ativoCodigo);
    const response = dados.foto
      ? await requisitarRota<Registro>('POST', '/v1/maintenance/improvement-requests/with-evidence', (() => {
        const form = new FormData();
        form.append('ativo_id', String(asset.id)); form.append('categoria', 'OTHER');
        form.append('sugestao', dados.oQueMelhorou); form.append('motivo', dados.comoFicou);
        if (dados.ganho) form.append('ganho', dados.ganho);
        form.append('arquivo', dados.foto!);
        return form;
      })())
      : await requisitar<Registro>('improvement-requests.create', {
        ativo_id: asset.id, categoria: 'OTHER', sugestao: dados.oQueMelhorou, motivo: dados.comoFicou, ganho: dados.ganho,
      });
    const row = obj(response.solicitacao ?? response);
    const user = readGestorSession()?.user;
    return {
      id: str(row.id), ativoCodigo: dados.ativoCodigo, ativoNome: labelFor(asset.nome),
      oQueMelhorou: dados.oQueMelhorou, comoFicou: dados.comoFicou,
      ganho: str(row.ganho), fotoUrl: typeof row.evidencia_url === 'string' ? row.evidencia_url : undefined,
      autor: user?.nome ?? 'Técnico', quando: str(row.criado_em ?? row.registrado_em), minha: true,
    };
  },

  async registrarLeitura(ativoCodigo: string, parametroId: string, valor: string): Promise<void> {
    const asset = await assetByCode(ativoCodigo);
    const numericValue = Number(valor);
    if (!Number.isFinite(numericValue)) throw new ApiRequestError('Informe um valor numérico para a leitura.', 'PARAMETER_READING_INVALID_VALUE');
    await requisitarRota('POST', `/v1/cmms/assets/${encodeURIComponent(String(asset.id))}/readings`, {
      componente_id: null, parametro: parametroId, valor: numericValue, unidade: '', origem: 'MANUAL',
      chave_idempotencia: `tecnico-${crypto.randomUUID()}`,
    });
  },

  async abrirDocumento(documento: { id: string; arquivoUrl?: string }): Promise<void> {
    if (!documento.arquivoUrl) throw new ApiRequestError('O arquivo não foi disponibilizado para este documento.', 'ASSET_DOCUMENT_FILE_URL_MISSING');
    await abrirArquivoPrivado(documento.arquivoUrl);
  },

  async abrirFotoMelhoria(url: string): Promise<void> { await abrirArquivoPrivado(url); },

  async enviarDocumentoEmail(referencia: string, email: string): Promise<void> {
    void referencia; void email;
    throw new ApiRequestError('A API atual não oferece envio de documento por e-mail para o perfil Técnico.', 'TECHNICIAN_DOCUMENT_EMAIL_UNAVAILABLE');
  },

  marcarNotificacaoLida(id: string): void {
    void requisitar('gestor.notificacoes.marcar_lida', { notificacao_id: id }).catch(() => undefined);
  },

  async salvarPreferencias(prefs: { fotoSoWifi: boolean; sincronizacao: boolean }): Promise<void> {
    const userId = readGestorSession()?.user.id;
    if (!userId) throw new ApiRequestError('Sessão do Técnico não encontrada.', 'GESTOR_SESSION_MISSING');
    try {
      localStorage.setItem(`vorqix.tecnico.preferences:${userId}`, JSON.stringify(prefs));
    } catch {
      throw new ApiRequestError('O navegador não permitiu salvar as preferências locais.', 'TECHNICIAN_PREFERENCES_STORAGE_UNAVAILABLE');
    }
  },
};
