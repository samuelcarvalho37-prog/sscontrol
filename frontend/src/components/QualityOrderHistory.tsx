import { useState } from 'react'
import type { SharedRow } from './sharedWorkModel'
import { buildOrderDocument, type OrderDocument } from './orderDocumentData'
import { downloadOrderPdf, printOrder } from './qualityOrderDocument'

export function QualityOrderHistory({ row, showRecords = true }: { row: SharedRow; showRecords?: boolean }) {
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const order = buildOrderDocument(row)
  async function exportOrder(action: (document: OrderDocument) => Promise<void>) {
    setError('')
    setBusy(true)
    try { await action(order) }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Não foi possível preparar a OS.') }
    finally { setBusy(false) }
  }
  return (
    <>
      {showRecords ? order.sections.slice(1).map(section => (
        <section key={section.title} aria-label={section.title}>
          <h3>{section.title}</h3>
          {section.status ? <p><strong>{section.status}</strong></p> : null}
          {section.rows.flat().map((cell, index) => <p key={index} className="shared-work__multiline">{cell.label ? `${cell.label}: ` : ''}{cell.value}</p>)}
        </section>
      )) : null}
      <div className="shared-work__actions">
        <button type="button" disabled={busy} onClick={() => void exportOrder(downloadOrderPdf)}>Baixar PDF</button>
        <button type="button" disabled={busy} onClick={() => void exportOrder(printOrder)}>Imprimir OS</button>
      </div>
      {error ? <p role="alert">{error}</p> : null}
    </>
  )
}
