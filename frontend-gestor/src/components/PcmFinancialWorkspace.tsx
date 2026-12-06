import { useEffect, useState } from 'react'
import { callApi } from '../services/api/client'
import { getGestorToken } from '../services/api/config'
import { isGestorAuthenticationError } from '../services/api/gestor'
import { PcmManagementPanel, type ManagementReport } from './PcmManagementPanel'

export function PcmFinancialWorkspace({ onSessionExpired, onOpenOrder, onOpenSettings, mode = 'reports' }: { onOpenSettings?: () => void; mode?: 'reports' | 'settings'; onSessionExpired: () => void; onOpenOrder: (id: string) => void }) {
  const [days, setDays] = useState('30')
  const [report, setReport] = useState<ManagementReport | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  useEffect(() => {
    const controller = new AbortController()
    setLoading(true); setError(''); setReport(null)
    const end = new Date()
    void callApi<{ relatorios?: { gestao?: ManagementReport } }>('cmms.pcm_dashboard', { token: getGestorToken(), inicio_em: new Date(end.getTime() - Number(days) * 86400000).toISOString(), fim_em: end.toISOString() }, controller.signal)
      .then(response => { if (!controller.signal.aborted) setReport(response.data?.relatorios?.gestao ?? null) })
      .catch(cause => { if (controller.signal.aborted) return; if (isGestorAuthenticationError(cause)) onSessionExpired(); else setError(cause instanceof Error ? cause.message : 'Não foi possível consultar a gestão de custos.') })
      .finally(() => { if (!controller.signal.aborted) setLoading(false) })
    return () => controller.abort()
  }, [days, onSessionExpired])
  return <section className="pcm-financial-workspace"><label hidden={mode === 'settings'}>Período dos lançamentos<select value={days} onChange={event => setDays(event.target.value)}><option value="7">Últimos 7 dias</option><option value="30">Últimos 30 dias</option><option value="90">Últimos 90 dias</option><option value="365">Últimos 12 meses</option></select></label>{loading ? <p role="status">Consultando custos e metas…</p> : error ? <p role="alert">{error}</p> : report ? <PcmManagementPanel onOpenSettings={onOpenSettings} mode={mode} report={report} onOpenOrder={onOpenOrder} /> : <p>O relatório de gestão não está disponível para este período.</p>}</section>
}
