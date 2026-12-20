import { useEffect, useId, useRef, useState } from 'react'
import { workLabels as labels, workText as text, type SharedRow as Row } from './sharedWorkModel'
import { plural } from '../services/ui/plural'
import { AlertIcon, HomeIcon, QrIcon, WrenchIcon } from './Icons'
import './ProductionOverview.css'

type Props = {
  items: Row[]
  loading: boolean
  canRequest: boolean
  onRequest: () => void
  onRefresh: () => void
  onOpen: (row: Row) => void
  canOpenDetails?: boolean
  onOpenQr?: () => void
}

const CLOSED = new Set(['COMPLETED', 'RESOLVED', 'CLOSED', 'CANCELLED'])
const ACTIVE = new Set(['RELEASED', 'IN_PROGRESS', 'PAUSED'])
const PENDING_RETURN = new Set(['IN_TECHNICAL_REVIEW', 'PENDING_VALIDATION'])

function stateOf(row: Row): string {
  return String(row.execucao_status === 'PAUSED' ? 'PAUSED' : (row.os_status ?? row.status ?? ''))
}

function priorityClass(row: Row) {
  const priority = String(row.prioridade ?? '').toUpperCase()
  return priority === 'CRITICAL' ? 'critical' : priority === 'HIGH' ? 'high' : priority === 'MEDIUM' ? 'medium' : 'normal'
}

type Selection = { kind: 'lines'; line?: string } | { kind: 'running' | 'open' | 'return' }

export function ProductionOverview({ items, loading, canRequest, onRequest, onRefresh, onOpen, onOpenQr, canOpenDetails = true }: Props) {
  const [selection, setSelection] = useState<Selection | null>(null)
  const resultsHeading = useRef<HTMLHeadingElement>(null)
  const resultsTitleId = useId()
  useEffect(() => {
    if (!selection) return
    const heading = resultsHeading.current
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    heading?.focus({ preventScroll: true })
    heading?.scrollIntoView({ block: 'start', behavior: reduceMotion ? 'instant' : 'smooth' })
  }, [selection])

  const openItems = items.filter(item => !CLOSED.has(stateOf(item)))
  const running = openItems.filter(item => stateOf(item) === 'IN_PROGRESS')
  const active = openItems.filter(item => ACTIVE.has(stateOf(item)))
  const pendingReturn = openItems.filter(item => PENDING_RETURN.has(stateOf(item)))
  const alerts = openItems.filter(item => ['CRITICAL', 'HIGH'].includes(String(item.prioridade ?? '').toUpperCase()))
  const lines = new Map<string, { name: string; sector: string; plant: string; orders: Row[] }>()
  for (const item of openItems) {
    const name = String(item.linha_nome ?? item.linha ?? '').trim()
    if (!name) continue
    const sector = String(item.setor_nome ?? item.setor ?? '').trim()
    const plant = String(item.planta_nome ?? item.planta ?? '').trim()
    const key = JSON.stringify([plant, sector, name])
    const line = lines.get(key)
    if (line) line.orders.push(item)
    else lines.set(key, { name, sector, plant, orders: [item] })
  }
  const selectedLine = selection?.kind === 'lines' && selection.line ? lines.get(selection.line) : undefined
  const orderResults = {
    running: { title: 'OS em execução', orders: running },
    open: { title: 'Solicitações e OS abertas', orders: openItems },
    return: { title: 'Aguardando retorno', orders: pendingReturn },
  }
  const selectedResult = selection && selection.kind !== 'lines' ? orderResults[selection.kind] : undefined
  const selectedOrders = selectedResult?.orders ?? selectedLine?.orders
  const resultsTitle = selectedResult?.title ?? selectedLine?.name ?? 'Linhas em acompanhamento'
  const attention = [...alerts, ...active.filter(item => !alerts.includes(item))].slice(0, 3)
  const requests = openItems.slice(0, 3)

  return <section className="production-overview" aria-label="Painel da produção">
    <header className="production-overview__hero">
      <div><span>OPERAÇÃO INDUSTRIAL</span><h2>Painel da Produção</h2><p>Turno, linhas e acompanhamento da manutenção.</p></div>
      <div className="production-overview__hero-actions">
        {canRequest ? <button type="button" className="production-overview__primary" onClick={onRequest}>Registrar ocorrência</button> : null}
        <button type="button" disabled={loading} onClick={onRefresh}>{loading ? 'Atualizando…' : 'Atualizar'}</button>
        {onOpenQr ? <button type="button" onClick={onOpenQr}>Ler QR Code</button> : null}
      </div>
    </header>

    <div className="production-overview__metrics" aria-label="Resumo operacional">
      <button type="button" className="production-overview__metric" onClick={() => setSelection({ kind: 'lines', line: lines.size === 1 ? lines.keys().next().value : undefined })} aria-label="Abrir OS das linhas em acompanhamento"><span className="production-overview__metric-label"><HomeIcon />LINHAS EM ACOMPANHAMENTO</span><strong>{lines.size}</strong><small>com OS visível no período</small></button>
      <button type="button" className="production-overview__metric production-overview__metric--warning" onClick={() => setSelection({ kind: 'running' })} aria-label="Abrir OS em execução"><span className="production-overview__metric-label"><WrenchIcon />OS EM EXECUÇÃO</span><strong>{running.length}</strong><small>intervenções em curso</small></button>
      <button type="button" className="production-overview__metric" onClick={() => setSelection({ kind: 'open' })} aria-label="Abrir solicitações e OS abertas"><span className="production-overview__metric-label"><QrIcon />SOLICITAÇÕES / OS ABERTAS</span><strong>{openItems.length}</strong><small>no seu escopo</small></button>
      <button type="button" className="production-overview__metric production-overview__metric--attention" onClick={() => setSelection({ kind: 'return' })} aria-label="Abrir OS aguardando retorno"><span className="production-overview__metric-label"><AlertIcon />AGUARDANDO RETORNO</span><strong>{pendingReturn.length}</strong><small>em validação técnica</small></button>
    </div>

    {selection && <section className="production-overview__card" aria-labelledby={resultsTitleId}>
      <header>
        <div>
          <h3 id={resultsTitleId} ref={resultsHeading} className="production-overview__results-heading" tabIndex={-1}>{resultsTitle}</h3>
          {selectedLine && <p>{[selectedLine.sector || 'Setor não informado', selectedLine.plant].filter(Boolean).join(' · ')}</p>}
        </div>
        <button type="button" onClick={() => setSelection(selectedLine && lines.size > 1 ? { kind: 'lines' } : null)}>
          {selectedLine && lines.size > 1 ? 'Voltar às linhas' : 'Fechar consulta'}
        </button>
      </header>
      {selectedOrders ? (
        selectedOrders.length === 0 ? <p>Nenhum registro nesta consulta.</p> : selectedOrders.map(row => (
          <button type="button" key={row.id} className="production-overview__row" disabled={!canOpenDetails} onClick={() => onOpen(row)}>
            <span><strong>{text(row.titulo)}</strong><small>{text(row.codigo ?? row.os_codigo)} · {text(row.ativo_nome ?? row.ativo)}</small></span>
            <em>{labels[stateOf(row)] ?? text(stateOf(row))}</em><b aria-hidden="true">›</b>
          </button>
        ))
      ) : (
        lines.size === 0 ? <p>Nenhuma linha em acompanhamento.</p> : Array.from(lines, ([key, line]) => (
          <button type="button" key={key} className="production-overview__row" onClick={() => setSelection({ kind: 'lines', line: key })}>
            <span><strong>{line.name}</strong><small>{[line.sector || 'Setor não informado', line.plant].filter(Boolean).join(' · ')}</small></span>
            <b aria-hidden="true">›</b>
          </button>
        ))
      )}
    </section>}

    <div className="production-overview__grid">
      <section className="production-overview__card production-overview__attention"><header><div><h3>Atenções do turno</h3><p>Prioridades da operação e manutenção.</p></div><span>{alerts.length} {plural(alerts.length, 'prioridade', 'prioridades')}</span></header>{loading ? <p className="production-overview__empty">Atualizando informações…</p> : !attention.length ? <p className="production-overview__empty">Nenhuma prioridade operacional visível agora.</p> : attention.map(row => <button type="button" key={row.id} className="production-overview__row" disabled={!canOpenDetails} onClick={() => onOpen(row)}><i className={`production-overview__priority production-overview__priority--${priorityClass(row)}`} /><span><strong>{text(row.linha_nome ?? row.linha ?? row.ativo_nome ?? row.ativo)}</strong><small>{text(row.titulo)}</small></span><em>{labels[stateOf(row)] ?? text(stateOf(row))}</em><b aria-hidden="true">›</b></button>)}</section>
      <section className="production-overview__card production-overview__active"><header><div><h3>Manutenções em andamento</h3><p>Veja a intervenção sem duplicar solicitações.</p></div><span>{active.length} {plural(active.length, 'manutenção ativa', 'manutenções ativas')}</span></header>{loading ? <p className="production-overview__empty">Atualizando informações…</p> : !active.length ? <p className="production-overview__empty">Nenhuma manutenção em execução no seu escopo.</p> : active.slice(0, 3).map(row => <button type="button" key={row.id} className="production-overview__row" disabled={!canOpenDetails} onClick={() => onOpen(row)}><i className="production-overview__priority production-overview__priority--medium" /><span><strong>{text(row.ativo_nome ?? row.ativo)}</strong><small>{text(row.executor_nome ?? row.tecnico_nome ?? 'Técnico em definição')} · {text(row.linha_nome ?? row.linha)}</small></span><em>{labels[stateOf(row)] ?? text(stateOf(row))}</em><b aria-hidden="true">›</b></button>)}</section>
      <section className="production-overview__card production-overview__requests"><header><div><h3>Minhas solicitações e OS</h3><p>Acompanhe antes de abrir um novo chamado.</p></div><span>{requests.length} {plural(requests.length, 'item visível', 'itens visíveis')}</span></header>{loading ? <p className="production-overview__empty">Atualizando informações…</p> : !requests.length ? <p className="production-overview__empty">Ainda não há solicitações ou OS abertas no seu escopo.</p> : requests.map(row => <button type="button" key={row.id} className="production-overview__row" disabled={!canOpenDetails} onClick={() => onOpen(row)}><span><strong>{text(row.titulo)}</strong><small>{text(row.codigo ?? row.os_codigo)} · {text(row.ativo_nome ?? row.ativo)}</small></span><em>{labels[stateOf(row)] ?? text(stateOf(row))}</em><b aria-hidden="true">›</b></button>)}</section>
      <section className="production-overview__card production-overview__return"><header><div><h3>Retorno à operação</h3><p>Itens que exigem acompanhamento ou confirmação.</p></div><span>{pendingReturn.length} {plural(pendingReturn.length, 'pendência', 'pendências')}</span></header>{loading ? <p className="production-overview__empty">Atualizando informações…</p> : !pendingReturn.length ? <p className="production-overview__empty">Nenhum retorno aguardando validação neste momento.</p> : pendingReturn.slice(0, 3).map(row => <button type="button" key={row.id} className="production-overview__row" disabled={!canOpenDetails} onClick={() => onOpen(row)}><span><strong>{text(row.ativo_nome ?? row.ativo)}</strong><small>{text(row.titulo)}</small></span><em>Ver detalhes</em><b aria-hidden="true">›</b></button>)}</section>
    </div>
  </section>
}
