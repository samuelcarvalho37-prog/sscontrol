import { CAPABILITY_CATALOG, type CapabilityDefinition } from './capability-catalog.js';
import { INTENT_CAPABILITIES } from './capability-intent-catalog.js';
import { assignDetailedCapabilities, buildCapabilityMatrix, type CapabilityMatrixDefinition } from './capability-matrix.js';
const observationPermissions: CapabilityDefinition[] = [
  ['quality', 'Qualidade'],
  ['safety', 'Segurança'],
].map(([code, area]) => ({
  id: `maintenance.shared.observe.${code}`,
  legado: `maintenance.shared.observe.${code}`,
  nome: `Registrar acompanhamento de ${area}`,
  grupo: 'Solicitações e histórico',
  acao: 'Operação',
  impacto: `Registrar observações de ${area} na ordem, respeitando a habilitação técnica e o escopo da conta. Também exige a ação de registrar observação na ordem.`,
  critico: false,
  dependencias: ['access.post.shared.orders.id.observations'],
  feature: 'ORDENS_SERVICO',
  rota: null,
}));
const technicianImprovementRead: CapabilityDefinition = {
  id: 'access.get.maintenance.improvement_requests',
  legado: 'maintenance.improvements.read',
  nome: 'Consultar melhorias próprias e da equipe',
  grupo: 'Melhorias',
  acao: 'Consulta',
  impacto: 'Consulta melhorias próprias; PCM e gestores autorizados consultam o escopo da equipe.',
  critico: false,
  dependencias: [],
  feature: 'ORDENS_SERVICO',
  rota: 'GET /v1/maintenance/improvement-requests',
};
function featureFor(definition: CapabilityDefinition): CapabilityDefinition {
  const route = (definition.rota ?? '').replace(/^[A-Z]+\s+/u, '');
  if (/^\/v1\/cmms\/parameters(\/|$)|parameter|reading/u.test(`${route} ${definition.id}`)) return { ...definition, feature: 'PARAMETROS' };
  if (/^\/v1\/cmms\/(assets|components)(\/|$)/u.test(route)) return { ...definition, feature: 'ATIVOS' };
  if (/^\/v1\/cmms\/materials(\/|$)|material-usage/u.test(route)) return { ...definition, feature: 'MATERIAIS' };
  if (/^\/v1\/maintenance\/plans(\/|$)|maintenance\.plans/u.test(`${route} ${definition.id}`)) return { ...definition, feature: 'PLANOS' };
  return definition;
}
export const DETAILED_PERMISSION_CATALOG = [
  ...CAPABILITY_CATALOG.map((item) => item.id === technicianImprovementRead.id
    ? { ...item, legado: technicianImprovementRead.legado, nome: technicianImprovementRead.nome, impacto: technicianImprovementRead.impacto }
    : item),
  ...INTENT_CAPABILITIES,
  ...observationPermissions,
].filter((item) => item.id !== 'access.post.maintenance.checklists.save');
export const NORMALIZED_DETAILED_PERMISSION_CATALOG = DETAILED_PERMISSION_CATALOG.map(featureFor);
export const PERMISSION_CATALOG: readonly CapabilityMatrixDefinition[] = buildCapabilityMatrix();
export const CAPABILITY_MATRIX_ASSIGNMENTS = assignDetailedCapabilities(
  PERMISSION_CATALOG,
  NORMALIZED_DETAILED_PERMISSION_CATALOG,
);
export const matrixCapabilityForDetailedCode = (code: string) =>
  CAPABILITY_MATRIX_ASSIGNMENTS.find((assignment) =>
    assignment.detailed.some((definition) => definition.id === code),
  )?.capability;
export const permissionDefinition = (code: string) =>
  NORMALIZED_DETAILED_PERMISSION_CATALOG.find((item) => item.id === code) ??
  PERMISSION_CATALOG.find((item) => item.id === code);
