import { useEffect, useRef, type CSSProperties } from 'react'

export const executiveMetricLabels = ['Disponibilidade', 'OS abertas', 'OS concluídas', 'MTTR', 'MTBF', 'Custo total'] as const
export type ExecutiveMetricLabel = typeof executiveMetricLabels[number]
export type ExecutiveCardFormat = 'compact' | 'large' | 'detail' | 'gauge'
export interface ExecutiveCardAppearance {
  title?: string
  icon?: string
  value?: string
  background?: string
  format?: ExecutiveCardFormat
}
export interface ExecutiveAppearance {
  cards: Partial<Record<ExecutiveMetricLabel, ExecutiveCardAppearance>>
  chart?: string
  chartSecondary?: string
  chartTertiary?: string
  financeView?: 'chart' | 'table'
}

export const emptyExecutiveAppearance = (): ExecutiveAppearance => ({ cards: {} })
const validColor = (value: unknown): value is string => typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value)

export function readExecutiveAppearance(key: string): ExecutiveAppearance {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(key) ?? 'null')
    if (!saved || typeof saved !== 'object' || Array.isArray(saved)) return emptyExecutiveAppearance()
    const input = saved as Record<string, unknown>
    const result = emptyExecutiveAppearance()
    if (input.cards && typeof input.cards === 'object') {
      for (const label of executiveMetricLabels) {
        const raw = (input.cards as Record<string, unknown>)[label]
        if (!raw || typeof raw !== 'object') continue
        const card = raw as Record<string, unknown>
        const safe: ExecutiveCardAppearance = {}
        for (const name of ['title', 'icon', 'value', 'background'] as const) if (validColor(card[name])) safe[name] = card[name]
        if (['compact', 'large', 'detail'].includes(String(card.format)) || (label === 'Disponibilidade' && card.format === 'gauge')) safe.format = card.format as ExecutiveCardFormat
        result.cards[label] = safe
      }
    }
    for (const name of ['chart', 'chartSecondary', 'chartTertiary'] as const) if (validColor(input[name])) result[name] = input[name]
    if (input.financeView === 'chart' || input.financeView === 'table') result.financeView = input.financeView
    return result
  } catch { return emptyExecutiveAppearance() }
}

export function executiveCardStyle(card: ExecutiveCardAppearance = {}): CSSProperties {
  return {
    ...(card.title ? { '--executive-card-title': card.title } : {}),
    ...(card.icon ? { '--executive-card-icon': card.icon } : {}),
    ...(card.value ? { '--executive-card-value': card.value } : {}),
    ...(card.background ? { '--executive-card-background': card.background } : {}),
  } as CSSProperties
}

export function PcmExecutiveCustomizer({ appearance, onChange, onSave, onClose, selectedLabels = [...executiveMetricLabels], editCharts = false }: {
  appearance: ExecutiveAppearance
  selectedLabels?: ExecutiveMetricLabel[]
  editCharts?: boolean
  onChange: (value: ExecutiveAppearance) => void
  onSave: () => void
  onClose: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => { dialog.current?.showModal() }, [])
  const colorField = (label: string, color: string | undefined, fallback: string, update: (value: string | undefined) => void) => <label>{label}<span><input type="color" value={color ?? fallback} onChange={event => update(event.target.value)} /><button type="button" onClick={() => update(undefined)} disabled={!color}>Tema</button></span></label>
  return <dialog ref={dialog} className="pcm-executive-customizer" onCancel={onClose} onClose={onClose} aria-labelledby="pcm-executive-customizer-title">
    <header><div><h2 id="pcm-executive-customizer-title">{editCharts ? 'Editar painel de custos' : selectedLabels.length === 1 ? `Editar ${selectedLabels[0]}` : 'Editar cards selecionados'}</h2><p>As mudanças aparecem nesta lousa. Use Tema para restaurar uma cor.</p></div><button type="button" onClick={onClose} aria-label="Fechar personalização">×</button></header>
    <div className="pcm-executive-customizer__body">
      {selectedLabels.map(label => {
        const card = appearance.cards[label] ?? {}
        const change = (value: Partial<ExecutiveCardAppearance>) => onChange({ ...appearance, cards: { ...appearance.cards, [label]: { ...card, ...value } } })
        return <fieldset key={label}><legend>{label}</legend><label>Formato<select value={card.format ?? 'compact'} onChange={event => change({ format: event.target.value as ExecutiveCardFormat })}><option value="compact">Card pequeno</option><option value="large">Card grande</option><option value="detail">Leitura detalhada</option>{label === 'Disponibilidade' && <option value="gauge">Gráfico percentual</option>}</select></label>
          {colorField('Título', card.title, '#dcecf6', title => change({ title }))}
          {colorField('Ícone', card.icon, '#dcecf6', icon => change({ icon }))}
          {colorField('Valor', card.value, '#4bf0bd', value => change({ value }))}
          {colorField('Fundo', card.background, '#0c2937', background => change({ background }))}
        </fieldset>
      })}
      {editCharts && <fieldset><legend>Visualização e cores</legend>{colorField('Série principal', appearance.chart, '#4bf0bd', chart => onChange({ ...appearance, chart }))}{colorField('Série secundária', appearance.chartSecondary, '#ffca69', chartSecondary => onChange({ ...appearance, chartSecondary }))}{colorField('Série terciária', appearance.chartTertiary, '#79aee1', chartTertiary => onChange({ ...appearance, chartTertiary }))}<label>Formato de visualização<select value={appearance.financeView ?? 'chart'} onChange={event => onChange({ ...appearance, financeView: event.target.value as 'chart' | 'table' })}><option value="chart">Gráfico</option><option value="table">Dados técnicos</option></select></label></fieldset>}
      <p>Gráficos usam apenas dados registrados. MTTR e MTBF sem medição ficam sem valor; o tamanho do card não cria um histórico.</p>
    </div>
    <footer><button type="button" onClick={() => onChange(editCharts ? { ...appearance, chart: undefined, chartSecondary: undefined, chartTertiary: undefined, financeView: 'chart' } : { ...appearance, cards: Object.fromEntries(Object.entries(appearance.cards).filter(([label]) => !selectedLabels.includes(label as ExecutiveMetricLabel))) })}>Restaurar seleção</button><button type="button" onClick={onClose}>Cancelar</button><button type="button" onClick={onSave}>Salvar personalização</button></footer>
  </dialog>
}
