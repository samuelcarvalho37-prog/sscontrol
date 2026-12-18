import assert from 'node:assert/strict'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'

const vite = await createServer({
  configFile: false,
  root: fileURLToPath(new URL('..', import.meta.url)),
  optimizeDeps: { noDiscovery: true },
  server: { middlewareMode: true, hmr: false },
})
const { isOpenCriticalPlantOrder } = await vite.ssrLoadModule('/src/components/technicianPlantOrders.ts')
test.after(() => vite.close())

test('críticas encerradas saem da consulta, e a que aguarda validação permanece', () => {
  const orders = [
    { code: 'OS-00000021', priority: 'CRITICAL', status: 'COMPLETED' },
    { code: 'OS-00000026', priority: 'CRITICAL', status: 'CONCLUÍDA' },
    { code: 'OS-00000027', priority: 'CRITICAL', status: 'COMPLETED' },
    { code: 'OS-00000024', priority: 'CRITICAL', status: 'IN_TECHNICAL_REVIEW' },
    { code: 'OS-00000025', priority: 'HIGH', status: 'IN_PROGRESS' },
    { code: 'OS-CANCELADA', priority: 'CRITICAL', status: 'CANCELLED' },
  ]
  assert.deepEqual(orders.filter(isOpenCriticalPlantOrder).map(order => order.code), ['OS-00000024'])
})

test('ordens críticas liberadas e em execução continuam visíveis', () => {
  for (const status of ['RELEASED', 'IN_PROGRESS']) {
    assert.equal(isOpenCriticalPlantOrder({ priority: 'CRITICAL', status }), true)
  }
})
