import type { OrderDocument } from './orderDocumentData'
import { layoutOrder, pageHeight, pageWidth } from './orderDocumentLayout'

const winAnsiExtras = '€\u0000‚ƒ„…†‡ˆ‰Š‹Œ\u0000Ž\u0000\u0000‘’“”•–—˜™š›œ\u0000žŸ'
const pdfText = (value: string) => Array.from(value.normalize('NFC'), char => {
  const code = char.charCodeAt(0)
  const extra = winAnsiExtras.indexOf(char)
  return (code >= 32 && code <= 126 || code >= 160 && code <= 255 ? code : extra >= 0 ? 128 + extra : 63)
    .toString(16).padStart(2, '0')
}).join('')
const number = (value: number) => Number(value.toFixed(2))
const pdfColor = (color: string) => (color.slice(1).match(/../g) ?? []).map(channel =>
  (parseInt(channel, 16) / 255).toFixed(4)).join(' ')

type Logo = { url: string; width: number; height: number }
type Pages = ReturnType<typeof layoutOrder>

async function prepareLogo(url: string): Promise<Logo | undefined> {
  if (!url) return
  const image = new Image()
  image.src = url
  try { await image.decode() } catch { return }
  const source = document.createElement('canvas')
  const rasterScale = Math.min(1, 640 / Math.max(image.naturalWidth, image.naturalHeight))
  source.width = Math.max(1, Math.round(image.naturalWidth * rasterScale))
  source.height = Math.max(1, Math.round(image.naturalHeight * rasterScale))
  const raster = source.getContext('2d')
  if (!raster) return
  raster.drawImage(image, 0, 0, source.width, source.height)
  const { data } = raster.getImageData(0, 0, source.width, source.height)
  let left = source.width
  let right = -1
  let top = source.height
  let bottom = -1
  for (let y = 0; y < source.height; y++) {
    for (let x = 0; x < source.width; x++) {
      if (!data[(y * source.width + x) * 4 + 3]) continue
      left = Math.min(left, x)
      right = Math.max(right, x)
      top = Math.min(top, y)
      bottom = Math.max(bottom, y)
    }
  }
  if (right < left) return
  const width = right - left + 1
  const height = bottom - top + 1
  const canvas = document.createElement('canvas')
  const scale = Math.min(1, 480 / width, 180 / height)
  canvas.width = Math.max(1, Math.round(width * scale))
  canvas.height = Math.max(1, Math.round(height * scale))
  const context = canvas.getContext('2d')
  if (!context) return
  context.fillStyle = '#ffffff'
  context.fillRect(0, 0, canvas.width, canvas.height)
  context.drawImage(source, left, top, width, height, 0, 0, canvas.width, canvas.height)
  return { url: canvas.toDataURL('image/jpeg', 0.95), width: canvas.width, height: canvas.height }
}

async function prepare(order: OrderDocument) {
  const context = document.createElement('canvas').getContext('2d')
  if (!context) throw new Error('Não foi possível preparar o documento da OS.')
  const logo = await prepareLogo(order.company.logo)
  const pages = layoutOrder(order, (value, size, bold) => {
    context.font = `${bold ? 'bold' : 'normal'} ${size}px Arial`
    return context.measureText(value).width
  }, logo)
  return { pages, logo }
}

export function encodeOrderPdf(pages: Pages, logo?: Logo): Uint8Array<ArrayBuffer> {
  const firstPage = logo ? 6 : 5
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    `<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((_, index) => `${firstPage + index * 2} 0 R`).join(' ')}] >>`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>',
  ]
  if (logo) {
    const hex = Array.from(atob(logo.url.split(',')[1]), char => char.charCodeAt(0).toString(16).padStart(2, '0')).join('') + '>'
    objects.push(`<< /Type /XObject /Subtype /Image /Width ${logo.width} /Height ${logo.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter [/ASCIIHexDecode /DCTDecode] /Length ${hex.length} >>\nstream\n${hex}\nendstream`)
  }
  pages.forEach((page, index) => {
    const content = page.map(draw => {
      if (draw.kind === 'text') return `${pdfColor(draw.color)} rg BT /${draw.bold ? 'F2' : 'F1'} ${draw.size} Tf ${number(draw.x)} ${number(pageHeight - draw.y)} Td <${pdfText(draw.value)}> Tj ET`
      const bottom = number(pageHeight - draw.y - draw.h)
      if (draw.kind === 'image') return `q ${number(draw.w)} 0 0 ${number(draw.h)} ${number(draw.x)} ${bottom} cm /Logo Do Q`
      const box = `${number(draw.x)} ${bottom} ${number(draw.w)} ${number(draw.h)} re`
      return draw.stroke ? `${pdfColor(draw.fill)} rg ${pdfColor(draw.stroke)} RG .65 w ${box} B` : `${pdfColor(draw.fill)} rg ${box} f`
    }).join('\n')
    objects.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageWidth} ${pageHeight}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> ${logo ? '/XObject << /Logo 5 0 R >>' : ''} >> /Contents ${firstPage + index * 2 + 1} 0 R >>`,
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

export async function downloadOrderPdf(order: OrderDocument) {
  const { pages, logo } = await prepare(order)
  const url = URL.createObjectURL(new Blob([encodeOrderPdf(pages, logo)], { type: 'application/pdf' }))
  const link = document.createElement('a')
  link.href = url
  link.download = `${order.code.replace(/[^A-Za-z0-9_-]/g, '_')}.pdf`
  link.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000)
}

const svgNamespace = 'http://www.w3.org/2000/svg'

export function appendOrderPreview(doc: Document, pages: Pages, logo?: Logo) {
  doc.documentElement.lang = 'pt-BR'
  const style = doc.createElement('style')
  style.textContent = `
    @page { size: A4; margin: 0; }
    html, body { margin: 0; background: #fff; }
    svg { display: block; width: 210mm; height: 297mm; background: #fff; break-inside: avoid; }
    svg + svg { break-before: page; }
    * { print-color-adjust: exact; -webkit-print-color-adjust: exact; }
    @media screen {
      body { background: #e7ebed; }
      svg { max-width: 100%; height: auto; margin: 16px auto; }
    }
  `
  doc.head.append(style)
  for (const page of pages) {
    const svg = doc.createElementNS(svgNamespace, 'svg')
    svg.setAttribute('viewBox', `0 0 ${pageWidth} ${pageHeight}`)
    for (const draw of page) {
      const node = doc.createElementNS(svgNamespace, draw.kind)
      node.setAttribute('x', String(draw.x))
      node.setAttribute('y', String(draw.y))
      if (draw.kind === 'text') {
        node.setAttribute('font-family', 'Arial, Helvetica, sans-serif')
        node.setAttribute('font-size', String(draw.size))
        node.setAttribute('font-weight', draw.bold ? '700' : '400')
        node.setAttribute('fill', draw.color)
        node.textContent = draw.value
      } else {
        node.setAttribute('width', String(draw.w))
        node.setAttribute('height', String(draw.h))
        if (draw.kind === 'image' && logo) node.setAttribute('href', logo.url)
        if (draw.kind === 'rect') {
          node.setAttribute('fill', draw.fill)
          if (draw.stroke) {
            node.setAttribute('stroke', draw.stroke)
            node.setAttribute('stroke-width', '0.65')
          }
        }
      }
      svg.append(node)
    }
    doc.body.append(svg)
  }
}

export async function printOrder(order: OrderDocument) {
  const preview = window.open('', '_blank', 'width=960,height=800')
  if (!preview) throw new Error('Permita a abertura da janela de impressão e tente novamente.')
  preview.opener = null
  try {
    const { pages, logo } = await prepare(order)
    if (preview.closed) return
    preview.document.title = order.code
    appendOrderPreview(preview.document, pages, logo)
    if (logo) {
      const image = preview.document.createElement('img')
      image.src = logo.url
      await image.decode()
    }
    preview.focus()
    preview.requestAnimationFrame(() => preview.print())
  } catch (cause) {
    preview.close()
    throw cause
  }
}
