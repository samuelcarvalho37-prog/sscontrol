import { useEffect, useState } from 'react'
import { permitsAction } from '../../../frontend/src/services/auth/permissionActions'

export interface AdditionalModule { id: 'scan' | 'parameter' | 'review' | 'shared' | 'indicators'; label: string; group: string; description: string }
export function additionalPcmModules(capabilities: readonly string[] = [], trackingAvailable = false): AdditionalModule[] {
  const result: AdditionalModule[] = []
  if (permitsAction(capabilities, 'GET', '/v1/cmms/qr-context/:code', 'cmms.assets.read')) result.push({ id: 'scan', label: 'Leitor de QR Code', group: 'Equipamentos', description: 'Identifique um equipamento pela câmera ou pelo código.' })
  if (permitsAction(capabilities, 'POST', '/v1/cmms/parameters', 'cmms.parameters.manage')) result.push({ id: 'parameter', label: 'Parâmetros dos equipamentos', group: 'Manutenção', description: 'Cadastre parâmetros e limites de medição.' })
  if (permitsAction(capabilities, 'POST', '/v1/maintenance/checklists/:checklistId/review', 'maintenance.checklists.review')) result.push({ id: 'review', label: 'Revisão de checklists', group: 'Manutenção', description: 'Consulte o roteiro e registre a decisão de revisão.' })
  if (!trackingAvailable && permitsAction(capabilities, 'GET', '/v1/shared/requests', 'maintenance.shared.read')) result.push({ id: 'shared', label: 'Solicitações e histórico', group: 'Acompanhamento', description: 'Consulte solicitações e seu histórico de atendimento.' })
  const analysisReads = [
    ['/v1/analytics/technical-summary', 'analytics.technical.read'],
    ['/v1/maintenance/actions', 'maintenance.executions.read'],
    ['/v1/maintenance/stops', 'maintenance.stops.read'],
    ['/v1/maintenance/occurrences', 'maintenance.occurrences.read'],
    ['/v1/cmms/assets', 'cmms.assets.read'],
    ['/v1/cmms/components', 'cmms.assets.read'],
    ['/v1/cmms/qr-context/:code', 'cmms.assets.read'],
  ] as const
  if (analysisReads.every(([path, legacy]) => permitsAction(capabilities, 'GET', path, legacy))) result.push({ id: 'indicators', label: 'Análises técnicas', group: 'Indicadores', description: 'Consulte o histórico técnico e as análises da manutenção.' })
  return result
}
export function moduleChanges(previous: readonly string[], current: readonly string[]): string[] { return current.filter(id => !previous.includes(id)) }
export function reconcileModuleUpdates(raw: unknown, current: readonly string[]): { known: string[]; pending: string[] } {
  const known = [...new Set(current)]
  if (!raw || typeof raw !== 'object' || !('known' in raw) || !Array.isArray(raw.known) || !('pending' in raw) || !Array.isArray(raw.pending)) return { known, pending: [] }
  const previous = raw.known.filter((id: unknown): id is string => typeof id === 'string')
  return { known, pending: [...new Set([...raw.pending.filter((id: unknown): id is string => typeof id === 'string'), ...moduleChanges(previous, known)])].filter(id => known.includes(id)) }
}
export function useModuleUpdates(storageKey: string, modules: readonly AdditionalModule[], enabled: boolean) {
  const [state, setState] = useState<{ key: string; pending: string[] }>({ key: storageKey, pending: [] })
  const ids = modules.map(item => item.id).join(',')
  useEffect(() => {
    if (!enabled) { setState({ key: storageKey, pending: [] }); return }
    const current = ids ? ids.split(',') : []
    let next: string[] = []
    try {
      const raw: unknown = JSON.parse(localStorage.getItem(storageKey) ?? 'null')
      next = reconcileModuleUpdates(raw, current).pending
      localStorage.setItem(storageKey, JSON.stringify({ known: current, pending: next }))
    } catch { /* O menu continua disponível sem persistência local. */ }
    setState({ key: storageKey, pending: next })
  }, [storageKey, ids, enabled])
  const acknowledge = () => {
    setState({ key: storageKey, pending: [] })
    try { localStorage.setItem(storageKey, JSON.stringify({ known: ids ? ids.split(',') : [], pending: [] })) } catch { /* A leitura vale nesta sessão. */ }
  }
  return { updates: modules.filter(item => state.key === storageKey && state.pending.includes(item.id)), acknowledge }
}
