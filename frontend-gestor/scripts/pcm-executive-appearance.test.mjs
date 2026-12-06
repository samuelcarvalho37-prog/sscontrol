import assert from 'node:assert/strict'
import test from 'node:test'
import { createServer } from 'vite'
import { fileURLToPath } from 'node:url'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

const vite = await createServer({ configFile: false, root: fileURLToPath(new URL('..', import.meta.url)), optimizeDeps: { noDiscovery: true }, server: { middlewareMode: true, hmr: false } })
const { readExecutiveAppearance, executiveCardStyle, PcmExecutiveCustomizer } = await vite.ssrLoadModule('/src/components/PcmExecutiveCustomizer.tsx')
const { PcmExecutiveChart, normalizeExecutiveData } = await vite.ssrLoadModule('/src/components/PcmExecutiveChart.tsx')
test.after(() => vite.close())

test('gráficos não convertem valores inválidos ou ausentes em valores conhecidos', () => {
  assert.deepEqual(normalizeExecutiveData([{ label: 'ausente', value: null }, { label: 'inválido', value: NaN }, { label: 'negativo', value: -2 }, { label: 'zero', value: 0 }]).map(row => row.value), [null, null, null, 0])
})

test('pizza sem total positivo não cria fatias artificiais', () => {
  const html = renderToStaticMarkup(React.createElement(PcmExecutiveChart, { view: 'pie', label: 'Custos', data: [{ label: 'Peças', value: 0 }, { label: 'Serviço', value: null }] }))
  assert.match(html, /Sem valores positivos/)
  assert.match(html, /Não informado/)
  assert.doesNotMatch(html, /NaN|Infinity|<circle/)
})

test('todos os formatos preservam as referências e os valores recebidos', () => {
  for (const view of ['bar','line','pie','donut','table','number']) {
    const html = renderToStaticMarkup(React.createElement(PcmExecutiveChart, { view, label: 'Custos', money: true, data: [{ label: 'Linha A', value: 75.9 }, { label: 'Linha B', value: 20 }] }))
    assert.match(html, /Linha A/)
    assert.match(html, /75,90/)
    assert.doesNotMatch(html, /NaN|Infinity/)
  }
})

test('painel de prazo oferece período próprio e descarta formatos incompatíveis persistidos', () => {
  const html = renderToStaticMarkup(React.createElement(PcmExecutiveCustomizer, { appearance: { cards: {} }, selectedLabels: [], panelKey: 'goals', onChange() {}, onSave() {}, onClose() {} }))
  assert.match(html, /Somente mês atual/)
  assert.match(html, /Somente ano atual/)
  assert.match(html, /Gráfico de rosca/)
  withStorage(JSON.stringify({ panels: { goals: { view: 'line', period: 'year' }, external: { view: 'pie' } } }), () => {
    const saved = readExecutiveAppearance('tenant-a')
    assert.equal(saved.panels.goals.view, undefined)
    assert.equal(saved.panels.goals.period, 'year')
    assert.equal(saved.panels.external.view, 'pie')
  })
})

test('edição de um card não apresenta controles dos outros indicadores ou do financeiro', () => {
  const html = renderToStaticMarkup(React.createElement(PcmExecutiveCustomizer, { appearance: { cards: {} }, selectedLabels: ['MTTR'], onChange() {}, onSave() {}, onClose() {} }))
  assert.match(html, /Editar MTTR/)
  assert.doesNotMatch(html, /<legend>Disponibilidade|<legend>OS abertas|Visualização e cores|Formato de visualização/)
})

test('edição conjunta oferece ajustes únicos para a seleção sem repetir os formulários individuais', () => {
  const html = renderToStaticMarkup(React.createElement(PcmExecutiveCustomizer, { appearance: { cards: {} }, selectedLabels: ['MTTR','MTBF'], onChange() {}, onSave() {}, onClose() {} }))
  assert.match(html, /2 cards selecionados/)
  assert.match(html, /Formato de todos/)
  assert.doesNotMatch(html, /<legend>MTTR|<legend>MTBF/)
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

test('cores antigas são ignoradas e formatos persistidos são preservados', () => {
  withStorage(JSON.stringify({ cards: { MTBF: { title: 'url(https://example.invalid)', value: '#123456', format: 'large' } }, chart: '#abcdef', chartSecondary: 'red', financeView: 'table' }), () => {
    const saved = readExecutiveAppearance('tenant-a')
    assert.equal(saved.cards.MTBF.title, undefined)
    assert.equal(saved.cards.MTBF.value, undefined)
    assert.equal(saved.cards.MTBF.format, 'large')
    assert.equal(saved.chart, undefined)
    assert.equal(saved.chartSecondary, undefined)
    assert.equal(saved.financeView, 'table')
    assert.deepEqual(executiveCardStyle(saved.cards.MTBF), {})
  })
})

test('editor mantém formatos sem seletores de cor para cards e painéis', () => {
  for (const props of [{ selectedLabels: ['MTTR'] }, { selectedLabels: ['MTTR','MTBF'] }, { selectedLabels: [], panelKey: 'goals' }]) {
    const html = renderToStaticMarkup(React.createElement(PcmExecutiveCustomizer, { appearance: { cards: {} }, onChange() {}, onSave() {}, onClose() {}, ...props }))
    assert.doesNotMatch(html, /type="color"|>Fundo<|>Ícone<|>Tema<|Card pequeno|Card grande/)
    assert.match(html, /Restaurar seleção/)
  }
})
