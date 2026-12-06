export interface ExecutiveDatum { label: string; value: number | null }
export type ExecutiveChartView = 'bar' | 'line' | 'pie' | 'donut' | 'table' | 'number'

export function normalizeExecutiveData(data: ExecutiveDatum[]): ExecutiveDatum[] {
  return data.map(item => ({ ...item, value: item.value !== null && Number.isFinite(item.value) && item.value >= 0 ? item.value : null }))
}

export function PcmExecutiveChart({ data, view, label, money = false }: { data: ExecutiveDatum[]; view: ExecutiveChartView; label: string; money?: boolean }) {
  const rows = normalizeExecutiveData(data)
  const format = (value: number | null) => value === null ? 'Não informado' : value.toLocaleString('pt-BR', money ? { style: 'currency', currency: 'BRL' } : { maximumFractionDigits: 1 })
  const colors = ['var(--overview-mint)', 'var(--overview-amber)', 'var(--overview-blue)', '#c9a2ec', '#ed98b0', '#71c8ce']
  const sum = rows.reduce((total, row) => total + (row.value ?? 0), 0)
  const max = Math.max(1, ...rows.map(row => row.value ?? 0))
  const table = <table><caption>{label}</caption><thead><tr><th>Referência</th><th>{money ? 'Valor conhecido' : 'Quantidade'}</th></tr></thead><tbody>{rows.map((row, index) => <tr key={index}><th>{row.label}</th><td>{format(row.value)}</td></tr>)}</tbody></table>
  if (!rows.length) return <p className="pcm-executive__chart-empty">Nenhum registro disponível.</p>
  if (view === 'table') return <div className="pcm-executive__table-wrap">{table}</div>
  if (view === 'number') return <div className="pcm-executive-chart__numbers">{rows.map((row, index) => <div key={index}><span>{row.label}</span><strong>{format(row.value)}</strong></div>)}</div>
  const legend = <ul className="pcm-executive-chart__legend">{rows.map((row, index) => <li key={index}><i style={{ background: colors[index % colors.length] }} /><span>{row.label}</span><strong>{format(row.value)}</strong></li>)}</ul>
  let offset = 0
  return <div className={`pcm-executive-chart is-${view}`}>
    {view === 'pie' || view === 'donut' ? sum > 0 ? <svg viewBox="0 0 120 120" role="img" aria-label={label}><title>{label}</title>{rows.map((row, index) => {
      const amount = (row.value ?? 0) / sum * 100
      const start = offset
      offset += amount
      return <circle key={index} cx="60" cy="60" r={view === 'pie' ? 25 : 43} fill="none" stroke={colors[index % colors.length]} strokeWidth={view === 'pie' ? 50 : 16} pathLength="100" strokeDasharray={`${amount} ${100 - amount}`} strokeDashoffset={-start} transform="rotate(-90 60 60)"><title>{`${row.label}: ${format(row.value)}`}</title></circle>
    })}</svg> : <p>Sem valores positivos para compor o gráfico. Os dados estão listados abaixo.</p>
      : view === 'line' ? <svg viewBox="0 0 480 190" role="img" aria-label={label}><title>{label}</title><line x1="25" x2="455" y1="155" y2="155" stroke="var(--overview-line)" />{rows.map((row, index) => {
        const previous = rows[index - 1]
        const x = 30 + index / Math.max(1, rows.length - 1) * 420
        const y = 150 - (row.value ?? 0) / max * 125
        return <g key={index}>{previous?.value !== null && previous && row.value !== null && <line x1={30 + (index - 1) / Math.max(1, rows.length - 1) * 420} y1={150 - previous.value / max * 125} x2={x} y2={y} stroke="var(--overview-mint)" strokeWidth="2" />}{row.value !== null && <circle cx={x} cy={y} r="4" fill="var(--overview-mint)"><title>{`${row.label}: ${format(row.value)}`}</title></circle>}</g>
      })}</svg> : <div className="pcm-executive-chart__bars">{rows.map((row, index) => <div key={index}><span>{row.label}</span><div><i style={{ width: `${(row.value ?? 0) / max * 100}%`, background: colors[index % colors.length] }} /></div><strong>{format(row.value)}</strong></div>)}</div>}
    {legend}
  </div>
}
