import assert from 'node:assert/strict'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'

const vite = await createServer({
  configFile: false,
  root: fileURLToPath(new URL('../../frontend', import.meta.url)),
  optimizeDeps: { noDiscovery: true },
  server: { middlewareMode: true, hmr: false },
})
test.after(() => vite.close())
const { buildOrderDocument } = await vite.ssrLoadModule('/src/components/orderDocumentData.ts')
const { layoutOrder } = await vite.ssrLoadModule('/src/components/orderDocumentLayout.ts')
const { appendOrderPreview, encodeOrderPdf } = await vite.ssrLoadModule('/src/components/qualityOrderDocument.ts')

const measure = (value, size) => Array.from(value).length * size * 0.55
const row = {
  id: 'fixture',
  codigo: 'OS-98765432',
  titulo: 'Inspeção de homologação',
  linha: 'Linha 01',
  ativo_tag: 'QA-EQ01',
  ativo_nome: 'Equipamento de teste',
  status: 'RELEASED',
  identidade_documento: { nome: 'Empresa piloto' },
}
const signed = { area: 'QUALIDADE', nome: 'Conta de teste', significado: 'Aprovação registrada', data: '2026-12-16T09:30:00Z' }
const validationOf = order => order.sections.find(section => section.title === 'Validação da Qualidade')

test('ordens abertas, pendentes, assinadas e sem exigência têm estados distintos', () => {
  assert.equal(buildOrderDocument(row).status, 'Liberada para execução')
  const pending = buildOrderDocument({
    ...row, status: 'IN_TECHNICAL_REVIEW', validacao_qualidade_exigida: true, descricao: 'Descrição própria da ordem',
    assinaturas: [{ ...signed, area: 'SAFETY' }],
  })
  assert.equal(validationOf(pending).status, 'Pendente')
  assert.ok(pending.sections[0].rows.flat().some(cell => cell.value === 'Descrição própria da ordem'))
  const concluded = buildOrderDocument({ ...row, status: 'COMPLETED', validacao_qualidade_exigida: true, assinaturas: [signed] })
  assert.equal(validationOf(concluded).status, 'Assinada')
  assert.equal(validationOf(concluded).rows[0][1].value, 'Conta de teste')
  assert.equal(validationOf(buildOrderDocument({ ...row, validacao_qualidade_exigida: false })).status, 'Não exigida')
})

test('a identidade vem da própria ordem, com fallback neutro e sem imagens externas', () => {
  const company = buildOrderDocument({ ...row, identidade_documento: {
    nome: 'Outra empresa', logo_data_url: 'https://example.com/logo.png', cor: 'red',
  } }).company
  assert.deepEqual(company, { name: 'Outra empresa', logo: '', color: undefined })
  const local = buildOrderDocument({ ...row, identidade_documento: {
    nome: 'Empresa com marca', logo_data_url: 'data:image/png;base64,AAAA', cor: '#8c1726',
  } }).company
  assert.equal(local.logo, 'data:image/png;base64,AAAA')
  assert.equal(local.color, '#8c1726')
  const order = { ...buildOrderDocument(row), company: local }
  const brandedPage = layoutOrder(order, measure, { width: 150, height: 60 })[0]
  assert.ok(brandedPage.some(draw => draw.kind === 'image'))
  assert.ok(brandedPage.some(draw => draw.kind === 'rect' && draw.fill === local.color))
  assert.ok(layoutOrder(order, measure)[0].every(draw => draw.kind !== 'image' && draw.fill !== local.color))
})

test('a logo enviada só entra como fallback para o tenant Tozzi confirmado pela API', () => {
  const branding = { nome: 'Tozzi Alimentos', slug: 'tozzi-alimentos' }
  const tozzi = buildOrderDocument({ ...row, identidade_documento: branding }).company
  assert.match(tozzi.logo, /^data:image\/png;base64,/)
  assert.equal(tozzi.color, '#b51624')
  const configured = 'data:image/png;base64,AAAA'
  assert.equal(buildOrderDocument({ ...row, identidade_documento: { ...branding, logo_data_url: configured } }).company.logo, configured)
  assert.equal(buildOrderDocument({ ...row, identidade_documento: { ...branding, slug: 'outra-empresa' } }).company.logo, '')
  assert.equal(buildOrderDocument({ ...row, planta: 'Tozzi Alimentos', identidade_documento: null }).company.logo, '')
})

test('PDF e prévia usam as mesmas páginas, preservam relatos longos e não incluem menus', async () => {
  const report = Array.from({ length: 150 }, (_, i) => `Parágrafo ${i + 1} · manutenção e verificação.`).join('\n')
  const order = buildOrderDocument({
    ...row, validacao_qualidade_exigida: false,
    ocorrencia_original: { descricao: report },
    execucoes: [{ resultado: 'Verificação executada', checklist: [{ titulo: 'Leitura inicial', resposta: 0, unidade: 'bar' }] }],
  })
  const pages = layoutOrder(order, measure)
  assert.ok(pages.length > 2)
  assert.equal(pages.flat().filter(draw => draw.kind === 'text' && /^Parágrafo \d/.test(draw.value)).length, 150)
  assert.ok(pages.flat().some(draw => draw.kind === 'text' && draw.value === '0 bar'))
  pages.forEach((page, index) => {
    assert.ok(page.some(draw => draw.kind === 'text' && draw.value.includes(`${index + 1}/${pages.length}`)))
    assert.ok(page.every(draw => draw.y <= 815))
  })
  const node = () => ({ children: [], setAttribute() {}, append(child) { this.children.push(child) } })
  const doc = { head: node(), body: node(), documentElement: {}, createElement: node, createElementNS: node }
  appendOrderPreview(doc, pages)
  assert.equal(doc.body.children.length, pages.length)
  assert.deepEqual(doc.body.children.map(svg => svg.children.map(child => child.textContent).filter(Boolean)),
    pages.map(page => page.flatMap(draw => draw.kind === 'text' && draw.value ? [draw.value] : [])))
  const bytes = encodeOrderPdf(pages)
  const pdf = new TextDecoder().decode(bytes)
  assert.ok(pdf.includes(`/Type /Pages /Count ${pages.length}`))
  assert.match(pdf, /\/MediaBox \[0 0 595.28 841.89\]/)
  if (process.env.VORQIX_PDF_SAMPLE_DIR) await writeFile(join(process.env.VORQIX_PDF_SAMPLE_DIR, 'os-relato-longo.pdf'), bytes)
})
