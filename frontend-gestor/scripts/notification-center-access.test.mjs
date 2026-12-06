import assert from 'node:assert/strict'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

const vite = await createServer({
  configFile: false,
  root: fileURLToPath(new URL('..', import.meta.url)),
  optimizeDeps: { noDiscovery: true },
  server: { middlewareMode: true },
})
const { NotificationCenter } = await vite.ssrLoadModule('/src/components/NotificationCenter.tsx')
test.after(() => vite.close())

function render(overrides = {}) {
  const unexpectedAction = () => { throw new Error('A apresentação da central não deve executar ações') }
  return renderToStaticMarkup(React.createElement(NotificationCenter, {
    open: true,
    profile: 'PCM',
    onClose: unexpectedAction,
    onOpenNotification: unexpectedAction,
    onUnreadChange: unexpectedAction,
    onSessionExpired: unexpectedAction,
    ...overrides,
  }))
}

function readButton(html) {
  const footer = html.match(/<footer class="manager-notification-footer">([\s\S]*?)<\/footer>/)?.[1]
  assert.ok(footer, 'O rodapé deve apresentar o estado da consulta')
  const button = footer.match(/<button\b([^>]*)>/)?.[1]
  assert.notEqual(button, undefined, 'O comando de leitura deve existir')
  return button
}

test('perfil sem consulta recebe orientação antes dos efeitos, sem falso estado de sucesso', () => {
  const html = render({ canRead: false })
  assert.match(html, /role="alert"/)
  assert.match(html, /Consultar avisos/)
  assert.match(html, /Solicite ao TI/)
  assert.doesNotMatch(html, /manager-notification-empty|Sem mensagens pendentes|Nenhuma pendência de leitura/)
  assert.match(readButton(html), /\bdisabled=""/)
})

test('primeira apresentação aguarda a consulta sem buscar dados durante SSR', (context) => {
  const fetch = context.mock.method(globalThis, 'fetch', () => {
    throw new Error('A consulta não pode ser iniciada durante a renderização')
  })
  const html = render()
  assert.equal(fetch.mock.callCount(), 0)
  assert.match(html, /Sincronizando alertas/)
  assert.doesNotMatch(html, /role="alert"|manager-notification-empty|Sem mensagens pendentes|Nenhuma pendência de leitura/)
  assert.match(readButton(html), /\bdisabled=""/)
})

test('central fechada não apresenta diálogo nem executa ações durante renderização', () => {
  assert.equal(render({ open: false, canRead: false }), '')
})
