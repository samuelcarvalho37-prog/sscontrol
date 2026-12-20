import { useMemo, useRef, useState, type ReactNode } from 'react'
import type {
  PcmCanvasCategory,
  PcmCanvasMode,
  PcmCanvasPalette,
  PcmCanvasSegmentFilter,
  PcmCanvasSegments,
  PcmCanvasWidget,
} from './PcmDashboardCanvas'
import './PcmFixedDashboard.css'

const palette: PcmCanvasPalette = [
  'var(--vqx-chart-1)',
  'var(--vqx-chart-2)',
  'var(--vqx-chart-3)',
  'var(--vqx-chart-4)',
]

type Props = {
  categories: PcmCanvasCategory[]
  widgets: PcmCanvasWidget[]
  segmentFilters?: PcmCanvasSegmentFilter[]
  helpContent?: ReactNode
  toolbarContent?: ReactNode
  onOpenHistory?: () => void
  onPrintCanvas?: (board: HTMLElement, filters: string[]) => void
}

export function PcmFixedDashboard({
  categories,
  widgets,
  segmentFilters = [],
  helpContent,
  toolbarContent,
  onOpenHistory,
  onPrintCanvas,
}: Props) {
  const boardRef = useRef<HTMLElement>(null)
  const [segments, setSegments] = useState<PcmCanvasSegments>({})
  const orderedCategories = useMemo(() => categories.filter(category =>
    widgets.some(widget => widget.categoryId === category.id),
  ), [categories, widgets])
  const uncategorized = useMemo(() => widgets.filter(widget =>
    !categories.some(category => category.id === widget.categoryId),
  ), [categories, widgets])
  const activeFilters = Object.entries(segments).filter(([, value]) => value)
    .map(([id, value]) => `${segmentFilters.find(filter => filter.id === id)?.label ?? id}: ${value}`)

  function renderWidget(widget: PcmCanvasWidget) {
    const mode: PcmCanvasMode = widget.defaultMode
    return (
      <article className="pcm-fixed-dashboard__card" key={widget.id}>
        <header>
          <h3>{widget.title}</h3>
          {widget.note ? <p>{widget.note}</p> : null}
        </header>
        <div className="pcm-fixed-dashboard__content">
          {widget.render(mode, palette, segments, 'default')}
        </div>
      </article>
    )
  }

  return (
    <section className="pcm-fixed-dashboard" aria-label="Indicadores e relatórios do PCM">
      <header className="pcm-fixed-dashboard__toolbar">
        <div className="pcm-fixed-dashboard__filters" aria-label="Filtrar indicadores">
          {segmentFilters.map(filter => (
            <label key={filter.id}>
              <span>{filter.label}</span>
              <select
                value={segments[filter.id] ?? ''}
                onChange={event => setSegments(current => ({ ...current, [filter.id]: event.target.value }))}
              >
                <option value="">Todos</option>
                {filter.options.map(option => <option key={option} value={option}>{option}</option>)}
              </select>
            </label>
          ))}
          {segmentFilters.length && activeFilters.length ? (
            <button type="button" className="pcm-fixed-dashboard__clear" onClick={() => setSegments({})}>
              Limpar filtros
            </button>
          ) : null}
        </div>
        <div className="pcm-fixed-dashboard__actions">
          {toolbarContent}
          {onOpenHistory ? <button type="button" onClick={onOpenHistory}>Histórico</button> : null}
          {onPrintCanvas ? <button type="button" onClick={() => {
            if (boardRef.current) onPrintCanvas(boardRef.current, activeFilters)
          }}>Imprimir</button> : null}
        </div>
      </header>
      {helpContent ? <details className="pcm-fixed-dashboard__help"><summary>Como ler os indicadores</summary><div>{helpContent}</div></details> : null}
      <div className="pcm-fixed-dashboard__board" ref={boardRef}>
        {orderedCategories.map(category => {
          const categoryWidgets = widgets.filter(widget => widget.categoryId === category.id)
          return (
            <section className="pcm-fixed-dashboard__section" key={category.id} aria-labelledby={`pcm-fixed-${category.id}`}>
              <h2 id={`pcm-fixed-${category.id}`}>{category.label}</h2>
              <div className="pcm-fixed-dashboard__grid">{categoryWidgets.map(renderWidget)}</div>
            </section>
          )
        })}
        {uncategorized.length ? <section className="pcm-fixed-dashboard__section" aria-label="Outros indicadores">
          <div className="pcm-fixed-dashboard__grid">{uncategorized.map(renderWidget)}</div>
        </section> : null}
        {!widgets.length ? <p className="pcm-fixed-dashboard__empty">Nenhum indicador disponível para este perfil.</p> : null}
      </div>
    </section>
  )
}
