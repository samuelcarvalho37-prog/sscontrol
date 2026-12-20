import { permitsAction } from '../../../frontend/src/services/auth/permissionActions'
export type PcmModuleArea = 'maintenance' | 'tracking' | 'management' | 'settings' | 'additional'
export type PcmModuleId = 'assets' | 'technical-structure' | 'checklists' | 'plans' | 'materials' | 'review' | 'parameter' | 'orders' | 'occurrences' | 'shared' | 'costs' | 'indicators' | 'financial-settings' | 'scan'
export interface PcmModule { id: PcmModuleId; label: string; area: PcmModuleArea; group: string; description: string }
export function pcmModuleCatalog(capabilities: readonly string[] = []): PcmModule[] {
  const allow = (method: string, path: string, legacy: string) => permitsAction(capabilities, method, path, legacy)
  const canOpenMaintenance = capabilities.includes('workspace.maintenance.open')
  const canOpenTracking = capabilities.includes('workspace.tracking.open')
  const modules: PcmModule[] = []
  const add = (allowed: boolean, id: PcmModuleId, label: string, area: PcmModuleArea, group: string, description: string) => {
    const routeAvailable = area === 'maintenance' || id === 'costs'
      ? canOpenMaintenance
      : area === 'tracking'
        ? canOpenTracking
        : true
    if (allowed && routeAvailable) modules.push({ id, label, area, group, description })
  }
  add(allow('GET','/v1/cmms/assets','cmms.assets.read') || allow('GET','/v1/cmms/components','cmms.assets.read'), 'assets','Ativos e componentes','maintenance','Cadastros','Consulte equipamentos e componentes.')
  add(allow('GET','/v1/admin/technical-areas','cmms.structure.read') || allow('GET','/v1/admin/technical-roles','cmms.structure.read'), 'technical-structure','Áreas e cargos','maintenance','Cadastros','Organize áreas técnicas e cargos.')
  add(allow('GET','/v1/maintenance/checklists','maintenance.checklists.read'), 'checklists','Checklists','maintenance','Preparação','Consulte os roteiros de manutenção.')
  add(allow('GET','/v1/maintenance/plans','maintenance.plans.read'), 'plans','Planos de manutenção','maintenance','Preparação','Consulte os planos e sua programação.')
  add(allow('GET','/v1/cmms/materials','cmms.materials.read'), 'materials','Materiais','maintenance','Recursos','Consulte materiais e estoque.')
  add(allow('POST','/v1/maintenance/checklists/:checklistId/review','maintenance.checklists.review'), 'review','Revisão de checklists','maintenance','Preparação','Registre a decisão de revisão dos roteiros.')
  add(allow('GET','/v1/cmms/qr-context/:code','cmms.assets.read'), 'scan','Leitor de QR Code','additional','Equipamentos','Identifique um equipamento pela câmera ou pelo código.')
  add(allow('POST','/v1/cmms/parameters','cmms.parameters.manage'), 'parameter','Parâmetros dos equipamentos','additional','Manutenção','Cadastre parâmetros e limites de medição.')
  add(allow('GET','/v1/pcm/tracking','maintenance.work-orders.read'), 'orders','Ordens de serviço','tracking','Operação','Acompanhe as ordens e sua execução.')
  add(allow('GET','/v1/maintenance/occurrences','maintenance.occurrences.read'), 'occurrences','Ocorrências','tracking','Operação','Consulte os registros do chão de fábrica.')
  add(allow('GET','/v1/shared/requests','maintenance.shared.read'), 'shared','Solicitações',canOpenTracking ? 'tracking' : 'additional','Solicitações','Consulte solicitações e seu histórico.')
  const analytics = allow('GET','/v1/analytics/technical-summary','analytics.technical.read')
  add(analytics, 'costs','Custos e metas','management','Resultados','Consulte custos, metas e registros por ordem de serviço.')
  add(analytics, 'financial-settings','Configurações da manutenção','settings','Manutenção','Orçamento mensal e custo-hora. A edição exige autorização financeira.')
  const analysisReads = [
    ['/v1/analytics/technical-summary','analytics.technical.read'], ['/v1/maintenance/actions','maintenance.executions.read'],
    ['/v1/maintenance/stops','maintenance.stops.read'], ['/v1/maintenance/occurrences','maintenance.occurrences.read'],
    ['/v1/cmms/assets','cmms.assets.read'], ['/v1/cmms/components','cmms.assets.read'],
  ] as const
  add(analysisReads.every(([path,legacy]) => allow('GET',path,legacy)), 'indicators','Análises técnicas','additional','Indicadores','Consulte o histórico e as análises técnicas completas.')
  return modules
}
