import type { CapabilityDefinition } from './capability-catalog.js';

export type CapabilityMatrixLevel = 'ver' | 'operar' | 'gerenciar' | 'sensivel';

export interface CapabilityMatrixDefinition extends CapabilityDefinition {
  readonly recurso: string;
  readonly nivel: CapabilityMatrixLevel;
  readonly capacidade: boolean;
}

const levels: ReadonlyArray<{
  id: CapabilityMatrixLevel;
  name: string;
  action: string;
}> = [
  { id: 'ver', name: 'Consultar', action: 'Ver' },
  { id: 'operar', name: 'Operar', action: 'Operar' },
  { id: 'gerenciar', name: 'Gerenciar', action: 'Gerenciar' },
  { id: 'sensivel', name: 'Acessar dados e ações sensíveis', action: 'Sensível' },
];

const resources = [
  { id: 'pessoas_acesso', name: 'Pessoas e acesso', feature: 'CADASTROS', groups: ['Pessoas e acesso', 'Permissões', 'Equipes técnicas'] },
  { id: 'estrutura', name: 'Estrutura', feature: 'CADASTROS', groups: ['Estrutura'] },
  { id: 'ativos_componentes', name: 'Ativos e componentes', feature: 'ATIVOS', groups: ['Ativos e componentes', 'Identificação'] },
  { id: 'materiais_estoque', name: 'Materiais e estoque', feature: 'MATERIAIS', groups: ['Materiais'] },
  { id: 'parametros', name: 'Parâmetros', feature: 'PARAMETROS', groups: ['Parâmetros e leituras'] },
  { id: 'documentos', name: 'Documentos', feature: 'DOCUMENTOS', groups: ['Documentos'] },
  { id: 'paradas_alertas', name: 'Paradas e alertas', feature: 'ORDENS_SERVICO', groups: ['Paradas', 'Avisos'] },
  { id: 'solicitacoes_os', name: 'Solicitações de OS', feature: 'ORDENS_SERVICO', groups: ['Solicitações e histórico', 'Ocorrências'] },
  { id: 'ordens_servico', name: 'Ordens de serviço', feature: 'ORDENS_SERVICO', groups: ['Ordens de serviço', 'Melhorias'] },
  { id: 'execucao_checklist', name: 'Execução e checklist', feature: 'ORDENS_SERVICO', groups: ['Execução técnica'] },
  { id: 'planos_manutencao', name: 'Planos de manutenção', feature: 'PLANOS', groups: ['Planos de manutenção'] },
  { id: 'checklists_roteiros', name: 'Checklists e roteiros', feature: 'CHECKLISTS', groups: ['Checklists'] },
  { id: 'indicadores_custos', name: 'Indicadores e custos', feature: 'INDICADORES', groups: ['Indicadores'] },
  { id: 'auditoria_integridade', name: 'Auditoria e integridade', feature: 'CADASTROS', groups: ['Auditoria', 'Integridade', 'Cópias e restauração'] },
  { id: 'configuracao_ti', name: 'Configuração do TI', feature: 'MOTOR_LIMITADO', groups: ['Configurações', 'Áreas do sistema', 'Acompanhamento'] },
  { id: 'suporte_plataforma', name: 'Suporte da Plataforma', feature: 'SUPORTE', groups: ['Empresa'] },
] as const;

const resourceByGroup = new Map<string, (typeof resources)[number]>(
  resources.flatMap((resource) => resource.groups.map((group) => [group, resource] as const)),
);

function normalized(value: string): string {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/gu, '').toLocaleLowerCase('pt-BR');
}

function resolveResource(definition: CapabilityDefinition) {
  const source = normalized(`${definition.rota ?? ''} ${definition.grupo} ${definition.nome} ${definition.id.replace(/^access\./u, '')}`);
  const routeGroups: ReadonlyArray<[RegExp, (typeof resources)[number]['id']]> = [
    [/platform\.|\/v1\/platform\//u, 'suporte_plataforma'],
    [/audit|integrity|backup|restore|copia|auditoria|integridade/u, 'auditoria_integridade'],
    [/configuration|configur|setting|configuracao/u, 'configuracao_ti'],
    [/\/v1\/admin\/(users|permissions|roles)|user|identity|pessoas|permiss/u, 'pessoas_acesso'],
    [/plant|sector|line|estrutura/u, 'estrutura'],
    [/parameter|reading|leitura/u, 'parametros'],
    [/component|asset|qr-context|ativo/u, 'ativos_componentes'],
    [/cost|custo|labor.rates|external.labor|valor.hora/u, 'indicadores_custos'],
    [/material|stock|estoque/u, 'materiais_estoque'],
    [/document/u, 'documentos'],
    [/import|export/u, 'documentos'],
    [/notification|notific|aviso|stop|parada|alert/u, 'paradas_alertas'],
    [/improvement|melhoria/u, 'ordens_servico'],
    [/shared|request|solicitacao|occurrence/u, 'solicitacoes_os'],
    [/maintenance\.plans|\/plans\b|plano/u, 'planos_manutencao'],
    [/checklist/u, 'checklists_roteiros'],
    [/execution|session|operator.action|technical.demand|execucao/u, 'execucao_checklist'],
    [/work.order|work_order|ordem|improvement|melhoria/u, 'ordens_servico'],
    [/analytics|indicator|relatorio|dashboard/u, 'indicadores_custos'],
    [/team|technical|area|role|equipe/u, 'pessoas_acesso'],
    [/empresa|company/u, 'suporte_plataforma'],
    [/paradas.alertas/u, 'paradas_alertas'],
    [/check/u, 'checklists_roteiros'],
  ];
  const id = routeGroups.find(([pattern]) => pattern.test(source))?.[1]
    ?? resourceByGroup.get(definition.grupo)?.id
    ?? 'pessoas_acesso';
  const resource = resources.find((item) => item.id === id);
  if (!resource) throw new Error(`Recurso da matriz ausente para ${definition.id}.`);
  return resource;
}

function resolveLevel(definition: CapabilityDefinition): CapabilityMatrixLevel {
  const source = normalized(`${definition.id} ${definition.rota ?? ''} ${definition.nome} ${definition.acao}`);
  if (/reset.password|redefinir.senha|senha|sign|assin|cost|custo|valor.hora|approve|aprova|release|liberacao|segregat|segregacao|disable.person|desativar.pessoa|revoke.session|encerrar.sessao|signature/u.test(source)) return 'sensivel';
  const action = normalized(definition.acao);
  if (/consulta|leitura|visualizacao|exportacao/u.test(action)) return 'ver';
  if (/assinatura|aprovacao|validacao|liberacao|redefinicao/u.test(action)) return 'sensivel';
  if (/edicao|arquivamento|restauracao|exclusao|publicacao|revisao|ordenacao|configuracao|situacao|atribuicao|importacao/u.test(action)) return 'gerenciar';
  if (/operacao|execucao|cadastro|registro|resposta/u.test(action)) return 'operar';
  if (definition.critico) return 'sensivel';
  const method = definition.rota?.split(' ', 1)[0]?.toUpperCase();
  if (method === 'GET') return 'ver';
  if (
    /\/(plants|sectors|lines|assets|components|materials|technical-areas|technical-roles|checklists|plans|backups)(\/|$)/u.test(definition.rota ?? '') ||
    /cadastro|estrutura|catalog|archive|restore|delete|move|reorder|publish|edit/u.test(source)
  ) return 'gerenciar';
  return 'operar';
}

function capabilityLevels(definition: CapabilityDefinition): readonly CapabilityMatrixLevel[] {
  return [resolveLevel(definition)];
}

export function buildCapabilityMatrix(): readonly CapabilityMatrixDefinition[] {
  const exclusions = new Set<string>(CAPABILITY_MATRIX_EXCLUSIONS.map(({ id }) => id));
  return resources.flatMap((resource) => levels.map((level) => ({
    id: `cap.${resource.id}.${level.id}`,
    nome: `${level.name} · ${resource.name}`,
    grupo: resource.name,
    acao: level.action,
    impacto: `${level.name} dados e operações de ${resource.name.toLocaleLowerCase('pt-BR')}. O servidor aplica esta capacidade às rotas correspondentes.`,
    critico: level.id === 'sensivel',
    dependencias: [],
    feature: resource.feature,
    legado: '',
    rota: null,
    recurso: resource.id,
    nivel: level.id,
    capacidade: true,
  })).filter((capability) => !exclusions.has(capability.id)));
}

export const CAPABILITY_MATRIX_EXCLUSIONS = [
  { id: 'cap.indicadores_custos.operar', reason: 'Indicadores e custos são leituras derivadas; registrar ou operar fatos é feito no recurso de origem (OS, materiais, paradas e parâmetros).' },
  { id: 'cap.indicadores_custos.gerenciar', reason: 'Metas e políticas editáveis pertencem à configuração do TI; relatórios não são gerenciados como registros próprios.' },
  { id: 'cap.estrutura.sensivel', reason: 'A estrutura da empresa não possui ação de aprovação/assinatura sensível; mudanças administrativas já são cobertas por gerenciar.' },
  { id: 'cap.ativos_componentes.sensivel', reason: 'Ativos e componentes não possuem ação de aprovação/assinatura sensível; estado e arquivamento são geridos no próprio recurso.' },
  { id: 'cap.parametros.sensivel', reason: 'Parâmetros não possuem ação de assinatura ou custo sensível; publicação de limites permanece em gerenciar.' },
  { id: 'cap.paradas_alertas.sensivel', reason: 'Paradas e alertas não possuem aprovação sensível independente; transição/arquivamento é gerenciar.' },
  { id: 'cap.solicitacoes_os.sensivel', reason: 'A validação final pertence à capacidade sensível de ordens_servico; triagem de solicitação ainda não possui endpoint próprio neste fluxo.' },
  { id: 'cap.checklists_roteiros.sensivel', reason: 'Roteiros e checklists têm revisão/publicação em gerenciar; não existe assinatura sensível separada no recurso.' },
  { id: 'cap.auditoria_integridade.sensivel', reason: 'A restauração é operação de gerenciar; leitura de auditoria é ver. O recurso não tem outra ação sensível independente.' },
] as const;

export interface CapabilityMatrixAssignment {
  readonly capability: CapabilityMatrixDefinition;
  readonly detailed: readonly CapabilityDefinition[];
}

export function assignDetailedCapabilities(
  matrix: readonly CapabilityMatrixDefinition[],
  detailed: readonly CapabilityDefinition[],
): readonly CapabilityMatrixAssignment[] {
  const assignments = matrix.map((capability) => ({
    capability,
    detailed: detailed.filter((definition) =>
      resolveResource(definition).id === capability.recurso &&
      capabilityLevels(definition).includes(capability.nivel),
    ),
  }));
  const mapped = new Set(assignments.flatMap((assignment) => assignment.detailed.map((item) => item.id)));
  const unmapped = detailed.filter((item) => !mapped.has(item.id));
  if (unmapped.length) {
    throw new Error(`Capacidades sem destino na matriz: ${unmapped.map((item) => item.id).join(', ')}.`);
  }
  return assignments;
}

export const CAPABILITY_MATRIX_RESOURCES = resources;
export const CAPABILITY_MATRIX_LEVELS = levels;
