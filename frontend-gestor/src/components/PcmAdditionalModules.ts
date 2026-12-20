import { useEffect, useState } from 'react'
import { pcmModuleCatalog, type PcmModule } from './PcmModuleCatalog'
export type AdditionalModule = PcmModule
export function additionalPcmModules(capabilities: readonly string[] = [], trackingAvailable = false): AdditionalModule[] {
  return pcmModuleCatalog(capabilities).filter(item => item.area === 'additional' && !(trackingAvailable && item.id === 'shared'))
}
export function moduleChanges(previous: readonly string[], current: readonly string[]): string[] { return current.filter(id => !previous.includes(id)) }
export function reconcileModuleUpdates(raw: unknown, current: readonly string[]): { known: string[]; pending: string[] } {
  const known = [...new Set(current)]
  if (!raw || typeof raw !== 'object' || !('known' in raw) || !Array.isArray(raw.known) || !('pending' in raw) || !Array.isArray(raw.pending)) return { known, pending: [] }
  const previous = raw.known.filter((id: unknown): id is string => typeof id === 'string')
  return { known, pending: [...new Set([...raw.pending.filter((id: unknown): id is string => typeof id === 'string'), ...moduleChanges(previous, known)])].filter(id => known.includes(id)) }
}
export function useModuleUpdates<T extends { id: string; label: string }>(storageKey: string, modules: readonly T[], enabled: boolean) {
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
  const acknowledge = (readIds?: readonly string[]) => {
    const remaining = readIds ? state.pending.filter(id => !readIds.includes(id)) : []
    setState({ key: storageKey, pending: remaining })
    try { localStorage.setItem(storageKey, JSON.stringify({ known: ids ? ids.split(',') : [], pending: remaining })) } catch { /* A leitura vale nesta sessão. */ }
  }
  return { updates: modules.filter(item => state.key === storageKey && state.pending.includes(item.id)), acknowledge }
}
