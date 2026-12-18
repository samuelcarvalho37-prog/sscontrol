import type { OrderDocument, OrderSection } from './orderDocumentData'

export const pageWidth = 595.28
export const pageHeight = 841.89
export const ink = '#22292d'
const muted = '#515b61'
const rule = '#dcdfe0'
const margin = 43
const contentWidth = pageWidth - 2 * margin
const bodyEnd = 786

type Text = { kind: 'text'; x: number; y: number; value: string; size: number; color: string; bold: boolean }
type Rect = { kind: 'rect'; x: number; y: number; w: number; h: number; fill: string; stroke?: string }
type Image = { kind: 'image'; x: number; y: number; w: number; h: number }
type Drawing = Text | Rect | Image
type Measure = (value: string, size: number, bold: boolean) => number

export function layoutOrder(order: OrderDocument, measure: Measure, logo?: { width: number; height: number }) {
  const accent = (logo && order.company.color) || '#45565e'
  const pages: Drawing[][] = []
  let page: Drawing[] = []
  let y = 0
  function text(value: string, x: number, baseline: number, size: number, bold = false, color = ink): Text {
    return { kind: 'text', value, x, y: baseline, size, bold, color }
  }
  function wrap(value: string, size: number, bold: boolean, width: number) {
    return value.split(/\r\n|\n|\r/).flatMap(paragraph => {
      const lines: string[] = []
      let line = ''
      for (const word of paragraph.match(/\S+/g) ?? []) {
        const next = line ? line + ' ' + word : word
        if (measure(next, size, bold) <= width) {
          line = next
          continue
        }
        if (line) lines.push(line)
        line = ''
        for (const char of word) {
          if (line && measure(line + char, size, bold) > width) {
            lines.push(line)
            line = ''
          }
          line += char
        }
      }
      return [...lines, line]
    })
  }
  function startPage() {
    const first = pages.length === 0
    page = []
    pages.push(page)
    const logoScale = logo ? Math.min(105 / logo.width, 43 / logo.height) : 0
    const logoWidth = logo ? logo.width * logoScale : 0
    if (logo) page.push({ kind: 'image', x: margin, y: 38, w: logoWidth, h: logo.height * logoScale })
    const brandX = margin + (logo ? logoWidth + 16 : 0)
    const names = wrap(order.company.name.toLocaleUpperCase('pt-BR'), 13, true, pageWidth - margin - brandX - 68)
    names.forEach((name, index) => page.push(text(name, brandX, 56 + index * 15, 13, true)))
    const headerEnd = Math.max(89, 67 + names.length * 15)
    page.push(text('Manutenção industrial', brandX, 58 + names.length * 15, 9, false, muted))
    page.push(text('VORQIX', pageWidth - margin - 43, 56, 10, true, muted))
    page.push({ kind: 'rect', x: margin, y: headerEnd, w: contentWidth, h: 2, fill: accent })
    y = headerEnd + 20
    if (!first) {
      page.push(text(order.code, margin, y, 12, true))
      y += 15
    }
  }
  function heading(section: OrderSection, index: number, continuation: boolean) {
    page.push(text(String(index + 1).padStart(2, '0'), margin + 14, y + 16, 10, true, accent))
    page.push(text(section.title + (continuation ? ' (continuação)' : ''), margin + 40, y + 16, 13, true))
    if (section.status) {
      const badge = section.status.toLocaleUpperCase('pt-BR')
      page.push(text(badge, pageWidth - margin - 14 - measure(badge, 9, true), y + 16, 9, true, muted))
    }
    page.push({ kind: 'rect', x: margin + 14, y: y + 25, w: contentWidth - 28, h: 0.65, fill: rule })
    y += 33
  }
  function sectionFrame(section: OrderSection, index: number, continuation = false) {
    const frame: Rect = { kind: 'rect', x: margin, y, w: contentWidth, h: 0, fill: section.status ? '#f5f7f7' : '#ffffff', stroke: rule }
    page.push(frame)
    heading(section, index, continuation)
    return frame
  }
  startPage()
  page.push(text('ORDEM DE SERVIÇO', margin, y, 10, true, accent))
  y += 31
  page.push(text(order.code, margin, y, 31, true))
  const status = order.status.toLocaleUpperCase('pt-BR')
  const statusWidth = measure(status, 9.5, true) + 22
  page.push({ kind: 'rect', x: pageWidth - margin - statusWidth, y: y - 23, w: statusWidth, h: 22,
    fill: order.completed ? '#e7f2ea' : '#edf1f3' })
  page.push(text(status, pageWidth - margin - statusWidth + 11, y - 9, 9.5, true, order.completed ? '#235a39' : ink))
  y += 8
  for (const line of wrap(order.title, 14, false, contentWidth - 4)) {
    if (y + 18 > bodyEnd) startPage()
    y += 17
    page.push(text(line, margin, y, 14))
  }
  y += 18
  order.sections.forEach((section, index) => {
    if (y + 70 > bodyEnd) startPage()
    let frame = sectionFrame(section, index)
    for (const row of section.rows) {
      const columnWidth = (contentWidth - 28) / row.length
      const columns = row.map(cell => [
        ...(cell.label ? wrap(cell.label, 8.5, true, columnWidth - 12).map(value => ({ value, label: true })) : []),
        ...wrap(cell.value, 10.5, false, columnWidth - 12).map(value => ({ value, label: false })),
      ])
      const lineCount = Math.max(...columns.map(column => column.length))
      for (let lineIndex = 0; lineIndex < lineCount; lineIndex++) {
        if (y + 27 > bodyEnd) {
          frame.h = y - frame.y + 5
          startPage()
          frame = sectionFrame(section, index, true)
        }
        columns.forEach((column, columnIndex) => {
          const line = column[lineIndex]
          if (line) page.push(text(line.value, margin + 14 + columnIndex * columnWidth, y + 10,
            line.label ? 8.5 : 10.5, line.label, line.label ? muted : ink))
        })
        y += 13
      }
      y += 6
    }
    frame.h = y - frame.y + 6
    y += 18
  })
  pages.forEach((drawing, index) => {
    const footer = `${order.code}  ·  ${index + 1}/${pages.length}`
    drawing.push({ kind: 'rect', x: margin, y: 800, w: contentWidth, h: 0.7, fill: rule })
    drawing.push(text('Ordem de serviço exportada do VORQIX', margin, 815, 8, false, muted))
    drawing.push(text(footer, pageWidth - margin - measure(footer, 8, true), 815, 8, true, muted))
  })
  return pages
}
