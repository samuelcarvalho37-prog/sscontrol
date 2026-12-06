import assert from 'node:assert/strict'
import test from 'node:test'
import { createServer } from 'vite'
import { fileURLToPath } from 'node:url'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

const vite = await createServer({ configFile: false, root: fileURLToPath(new URL('..', import.meta.url)), optimizeDeps: { noDiscovery: true }, server: { middlewareMode: true, hmr: false } })
const { readExecutiveAppearance, executiveCardStyle, PcmExecutiveCustomizer } = await vite.ssrLoadModule('/src/components/PcmExecutiveCustomizer.tsx')
test.after(() => vite.close())

test('edição de um card não apresenta controles dos outros indicadores ou do financeiro', () => {
  const html = renderToStaticMarkup(React.createElement(PcmExecutiveCustomizer, { appearance: { cards: {} }, selectedLabels: ['MTTR'], onChange() {}, onSave() {}, onClose() {} }))
  assert.match(html, /Editar MTTR/)
  assert.doesNotMatch(html, /<legend>Disponibilidade|<legend>OS abertas|Visualização e cores|Formato de visualização/)
})

test('formato financeiro pertence à edição do painel de custos', () => {
  const html = renderToStaticMarkup(React.createElement(PcmExecutiveCustomizer, { appearance: { cards: {} }, selectedLabels: [], editCharts: true, onChange() {}, onSave() {}, onClose() {} }))
  assert.match(html, /Editar painel de custos/)
  assert.match(html, /Formato de visualização/)
  assert.match(html, /Dados técnicos/)
  assert.doesNotMatch(html, /<legend>MTTR|<legend>Disponibilidade/)
})

function withStorage(value, action) {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: () => value } })
  try { action() } finally {
    if (previous) Object.defineProperty(globalThis, 'localStorage', previous)
    else delete globalThis.localStorage
  }
}

test('preferência inválida não impede abrir a lousa', () => {
  withStorage('{invalido', () => assert.deepEqual(readExecutiveAppearance('tenant-a'), { cards: {} }))
})

test('tempo sem meta não pode ser convertido em gráfico percentual pela preferência salva', () => {
  withStorage(JSON.stringify({ cards: { MTTR: { format: 'gauge' }, Disponibilidade: { format: 'gauge' } } }), () => {
    const saved = readExecutiveAppearance('tenant-a')
    assert.equal(saved.cards.MTTR.format, undefined)
    assert.equal(saved.cards.Disponibilidade.format, 'gauge')
  })
})

test('cores persistidas aceitam somente hexadecimal e mantêm a escolha de dados técnicos', () => {
  withStorage(JSON.stringify({ cards: { MTBF: { title: 'url(https://example.invalid)', value: '#123456', format: 'large' } }, chart: '#abcdef', chartSecondary: 'red', financeView: 'table' }), () => {
    const saved = readExecutiveAppearance('tenant-a')
    assert.equal(saved.cards.MTBF.title, undefined)
    assert.equal(saved.cards.MTBF.value, '#123456')
    assert.equal(saved.cards.MTBF.format, 'large')
    assert.equal(saved.chart, '#abcdef')
    assert.equal(saved.chartSecondary, undefined)
    assert.equal(saved.financeView, 'table')
    assert.deepEqual(executiveCardStyle(saved.cards.MTBF), { '--executive-card-value': '#123456' })
  })
})
