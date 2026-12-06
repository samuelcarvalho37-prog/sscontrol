export type OrderDocument = {
  code: string
  title: string
  sections: { title: string; lines: string[] }[]
}

const winAnsiExtras = '€\u0000‚ƒ„…†‡ˆ‰Š‹Œ\u0000Ž\u0000\u0000‘’“”•–—˜™š›œ\u0000žŸ'
const pdfText = (value: string) => Array.from(value.normalize('NFC'), char => {
  const code = char.charCodeAt(0)
  const extra = winAnsiExtras.indexOf(char)
  return (code >= 32 && code <= 255 ? code : extra >= 0 ? 128 + extra : 63).toString(16).padStart(2, '0')
}).join('')

function pdfBytes(order: OrderDocument): Uint8Array<ArrayBuffer> {
  const width = 595
  const height = 842
  const margin = 46
  const context = document.createElement('canvas').getContext('2d')
  if (!context) throw new Error('Não foi possível preparar a impressão em PDF.')
  const pages: string[] = []
  let lines: string[] = []
  let y = height - margin
  function pageBreak() {
    pages.push(lines.join('\n'))
    lines = []
    y = height - margin
  }
  function paragraph(value: string, size: number, bold = false) {
    context!.font = `${bold ? 'bold' : 'normal'} ${size}px Arial`
    const maxWidth = width - 2 * margin - 8
    const leading = size + 5
    for (const part of value.split(/\r?\n/)) {
      let line = ''
      const writeLine = () => {
        if (y < margin + leading) pageBreak()
        lines.push(`BT /${bold ? 'F2' : 'F1'} ${size} Tf ${margin} ${y} Td <${pdfText(line.trimEnd())}> Tj ET`)
        y -= leading
        line = ''
      }
      const tokens = part.match(/\S+\s*/g) ?? []
      for (const token of tokens) {
        if (line && context!.measureText((line + token).trimEnd()).width > maxWidth) writeLine()
        for (const char of token) {
          if (context!.measureText((line + char).trimEnd()).width > maxWidth) writeLine()
          line += char
        }
      }
      writeLine()
    }
  }
  paragraph(order.code, 12, true)
  paragraph(order.title, 20, true)
  for (const section of order.sections) {
    if (y < margin + 57) pageBreak()
    y -= 12
    paragraph(section.title, 13, true)
    for (const line of section.lines) paragraph(line, 11)
  }
  pageBreak()

  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    `<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((_, index) => `${5 + index * 2} 0 R`).join(' ')}] >>`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>',
  ]
  pages.forEach((stream, index) => {
    const content = `${stream}\nBT /F1 9 Tf ${margin} 28 Td <${pdfText(`${order.code} · ${index + 1}/${pages.length}`)}> Tj ET`
    objects.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${width} ${height}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${6 + index * 2} 0 R >>`,
      `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
    )
  })
  let pdf = '%PDF-1.4\n'
  const offsets = objects.map((object, index) => {
    const offset = pdf.length
    pdf += `${index + 1} 0 obj\n${object}\nendobj\n`
    return offset
  })
  const xref = pdf.length
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`
  pdf += offsets.map(offset => `${String(offset).padStart(10, '0')} 00000 n \n`).join('')
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`
  return new TextEncoder().encode(pdf)
}

export function downloadOrderPdf(order: OrderDocument) {
  const url = URL.createObjectURL(new Blob([pdfBytes(order)], { type: 'application/pdf' }))
  const link = document.createElement('a')
  link.href = url
  link.download = `${order.code.replace(/[^A-Za-z0-9_-]/g, '_')}.pdf`
  link.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000)
}

export function printOrder(order: OrderDocument) {
  const preview = window.open('', '_blank', 'width=960,height=800')
  if (!preview) throw new Error('Permita a abertura da janela de impressão e tente novamente.')
  preview.opener = null
  const printDocument = preview.document
  printDocument.documentElement.lang = 'pt-BR'
  printDocument.title = order.code
  const style = printDocument.createElement('style')
  style.textContent = `
    @page { size: A4; margin: 16mm; }
    body { font: 11pt/1.45 Arial, sans-serif; color: #162d3a; margin: 0; }
    @media screen { body { max-width: 178mm; margin: 16mm auto; padding: 0 12px; } }
    h1 { font-size: 20pt; margin: 4px 0 16px; }
    h2 { font-size: 13pt; border-bottom: 1px solid #bbc6cc; margin: 16px 0 6px; }
    h1, h2 { break-after: avoid-page; overflow-wrap: anywhere; }
    p { margin: 3px 0; white-space: pre-wrap; overflow-wrap: anywhere; orphans: 2; widows: 2; }
  `
  printDocument.head.append(style)
  function append(parent: HTMLElement, tag: string, text: string) {
    const element = printDocument.createElement(tag)
    element.textContent = text
    parent.append(element)
  }
  append(printDocument.body, 'strong', order.code)
  append(printDocument.body, 'h1', order.title)
  for (const section of order.sections) {
    append(printDocument.body, 'h2', section.title)
    for (const line of section.lines) append(printDocument.body, 'p', line)
  }
  preview.focus()
  preview.requestAnimationFrame(() => preview.print())
}
