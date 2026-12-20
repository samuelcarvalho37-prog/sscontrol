import { workLabels as labels, workText as text, type SharedRow as Row } from './sharedWorkModel'
import { AlertIcon, CheckIcon, ShieldIcon, WrenchIcon } from './Icons'
import './QualitySafetyOverview.css'

export type QualitySafetyArea = 'quality' | 'safety'

type Props = {
  area: QualitySafetyArea
  items: Row[]
  pendingValidationTotal?: number
  completedTotal?: number
  signaturePendingTotal?: number
  highPriorityTotal?: number
  loading: boolean
  canRequest: boolean
  onRequest: () => void
  onRefresh: () => void
  onOpen: (row: Row) => void
  canOpenDetails?: boolean
  onOpenValidations?: () => void
  onOpenSignatures?: () => void
  onOpenQr?: () => void
  onBrowseOrders?: (status?: 'ALL' | 'OPEN' | 'CLOSED') => void
}

const CLOSED = new Set(['COMPLETED', 'RESOLVED', 'CLOSED'])
const REVIEW = new Set(['IN_TECHNICAL_REVIEW', 'PENDING_VALIDATION', 'AGUARDANDO_PCM'])
const ACTIVE = new Set(['RELEASED', 'IN_PROGRESS', 'PAUSED'])

function stateOf(row: Row): string {
  return String(row.execucao_status === 'PAUSED' ? 'PAUSED' : (row.os_status ?? row.status ?? ''))
}

function metricLabel(state: string): string {
  return labels[state] ?? text(state)
}

export function QualitySafetyOverview({
  area,
  items,
  pendingValidationTotal,
  completedTotal,
  signaturePendingTotal,
  highPriorityTotal,
  loading,
  canRequest,
  onRequest,
  onRefresh,
  onOpen,
  canOpenDetails = true,
  onOpenValidations,
  onOpenSignatures,
  onOpenQr,
  onBrowseOrders,
}: Props) {
  const isQuality = area === 'quality'
  const noun = isQuality ? 'Qualidade' : 'Segurança'
  const eyebrow = isQuality ? 'GARANTIA DA QUALIDADE' : 'SEGURANÇA OPERACIONAL'
  const summary = isQuality
    ? 'Centralize inspeções, liberações e acompanhamento de processos.'
    : 'Acompanhe riscos, liberações e controles críticos da operação.'
  const validationArea = isQuality ? 'QUALITY' : 'SAFETY'
  const needsPreOsValidation = (item: Row) => {
    if (item.pre_os_request !== true || item.minha === true || CLOSED.has(stateOf(item))) return false
    const required = isQuality ? item.qualidade === true : item.seguranca === true
    if (!required) return false
    const validations = Array.isArray(item.validacoes_pre_os)
      ? item.validacoes_pre_os as Record<string, unknown>[]
      : []
    return !validations.some(validation => validation.area === validationArea)
  }
  const preOsPending = items.reduce((total, item) => {
    return total + Number(needsPreOsValidation(item))
  }, 0)
  const finalSignaturePending = signaturePendingTotal ?? items.filter(item => item.assinatura_final_pendente === true).length
  const review = pendingValidationTotal ?? preOsPending
  const active = items.filter(item => ACTIVE.has(stateOf(item))).length
  const completed = completedTotal ?? items.filter(item => CLOSED.has(stateOf(item))).length
  // Alertas operacionais não incluem itens já finalizados.
  const alerts = highPriorityTotal ?? items.filter(item => !CLOSED.has(stateOf(item)) && ['CRITICAL', 'HIGH'].includes(String(item.prioridade))).length
  const queue = items
    .filter(item => needsPreOsValidation(item) || item.assinatura_final_pendente === true || (!CLOSED.has(stateOf(item)) && REVIEW.has(stateOf(item))))
    .sort((left, right) => Number(right.assinatura_final_pendente === true || right.pre_os_request === true) - Number(left.assinatura_final_pendente === true || left.pre_os_request === true))
    .slice(0, 3)

  return (
    <section className="quality-safety-overview" aria-label={`Resumo de ${noun}`}>
      <div className={`quality-safety-overview__hero quality-safety-overview__hero--${area}`}>
        <div>
          <span>{eyebrow}</span>
          <h2>{isQuality ? 'Qualidade em campo, com decisões claras.' : 'Segurança presente antes, durante e depois da intervenção.'}</h2>
          <p>{summary}</p>
        </div>
        <div className="quality-safety-overview__hero-actions">
          {canRequest ? <button type="button" onClick={onRequest}>Solicitar OS</button> : null}
          <button type="button" className="quality-safety-overview__secondary" disabled={loading} onClick={onRefresh}>
            {loading ? 'Atualizando…' : 'Atualizar painel'}
          </button>
          {onOpenQr ? <button type="button" className="quality-safety-overview__secondary" onClick={onOpenQr}>Ler QR Code</button> : null}
        </div>
      </div>

      <div className="quality-safety-overview__metrics" aria-label="Indicadores do escopo consultado">
        <button type="button" className="quality-safety-overview__metric quality-safety-overview__metric--review" onClick={onOpenValidations ?? (() => onBrowseOrders?.('OPEN'))} aria-label="Abrir validações pendentes"><ShieldIcon className="quality-safety-overview__metric-icon" /><span>VALIDAÇÕES PENDENTES</span><strong>{review}</strong><small>solicitações pré-OS da sua área</small></button>
        <button type="button" className="quality-safety-overview__metric quality-safety-overview__metric--active" onClick={() => onBrowseOrders?.('OPEN')} aria-label="Abrir ordens em acompanhamento"><WrenchIcon className="quality-safety-overview__metric-icon" /><span>EM ACOMPANHAMENTO</span><strong>{active}</strong><small>ordens ativas</small></button>
        <button type="button" className="quality-safety-overview__metric quality-safety-overview__metric--complete" onClick={() => onBrowseOrders?.('CLOSED')} aria-label="Abrir ordens concluídas"><CheckIcon className="quality-safety-overview__metric-icon" /><span>CONCLUÍDAS</span><strong>{completed}</strong><small>na consulta atual</small></button>
        <button type="button" className="quality-safety-overview__metric quality-safety-overview__metric--alert" onClick={() => onBrowseOrders?.('OPEN')} aria-label="Abrir ordens de prioridade alta"><AlertIcon className="quality-safety-overview__metric-icon" /><span>PRIORIDADE ALTA</span><strong>{alerts}</strong><small>OS e solicitações abertas no escopo</small></button>
        <button type="button" className="quality-safety-overview__metric quality-safety-overview__metric--review" onClick={onOpenSignatures ?? (() => onBrowseOrders?.('OPEN'))} disabled={!onOpenSignatures && !onBrowseOrders} aria-label="Abrir assinaturas finais pendentes"><ShieldIcon className="quality-safety-overview__metric-icon" /><span>ASSINATURAS PENDENTES</span><strong>{finalSignaturePending}</strong><small>ordens aguardando sua área</small></button>
      </div>

      <div className="quality-safety-overview__content">
        <section className="quality-safety-overview__queue" aria-label="Fila de decisão">
          <header>
            <div><h3>Fila de decisão</h3><p>Itens visíveis no seu escopo de acesso.</p></div>
            {onOpenValidations ? <button type="button" onClick={onOpenValidations}>Abrir validações</button> : null}
          </header>
          {loading ? <p className="quality-safety-overview__empty">Atualizando informações…</p> : null}
          {!loading && !queue.length ? <p className="quality-safety-overview__empty">Nenhum item pendente neste filtro. As ordens concluídas continuam disponíveis no histórico.</p> : null}
          {!loading && queue.map((row) => {
            const state = stateOf(row)
            const stateKind = row.pre_os_request === true || REVIEW.has(state) ? 'review' : ACTIVE.has(state) ? 'active' : 'pending'
            return <button className="quality-safety-overview__item" type="button" key={row.id} disabled={!canOpenDetails} onClick={() => onOpen(row)}>
              <span
                className={`quality-safety-overview__state quality-safety-overview__state--${stateKind}`}
                title={metricLabel(state)}
                aria-hidden="true"
              >
                {stateKind === 'review' ? '!' : stateKind === 'active' ? '↻' : '•'}
              </span>
              <span><strong>{text(row.titulo)}</strong><small>{text(row.ativo_tag)} · {row.pre_os_request === true ? 'Validação pré-OS pendente' : row.assinatura_final_pendente === true ? 'Assinatura final pendente' : metricLabel(state)}</small></span>
              <span aria-hidden="true">›</span>
            </button>
          })}
        </section>
        <aside className="quality-safety-overview__guide" aria-label="Fluxo de acompanhamento">
          <span>FLUXO DE TRABALHO</span>
          <h3>{isQuality ? 'Da inspeção à liberação.' : 'Do risco à operação segura.'}</h3>
          <ol>
            <li><b>1</b><div><strong>Identifique</strong><small>Use o QR Code ou solicite uma OS com a localização correta.</small></div></li>
            <li><b>2</b><div><strong>Acompanhe</strong><small>Consulte executor, situação e evidências sem duplicar chamados.</small></div></li>
            <li><b>3</b><div><strong>Valide</strong><small>Assine somente quando a sua área for exigida na liberação.</small></div></li>
          </ol>
        </aside>
      </div>
    </section>
  )
}
