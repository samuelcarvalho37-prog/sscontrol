import assert from 'node:assert/strict'
import test from 'node:test'
import { allowsPortal } from '../frontend-gestor/src/services/auth/portalAccess.ts'

test('sessão de Gestão comporta os perfis operacionais atuais', () => {
  for (const role of ['PCM', 'TECNICO', 'QUALIDADE', 'SEGURANCA']) {
    assert.equal(allowsPortal('SHARED', role, []), true)
  }
})

test('acesso depende da capacidade, não de nome de perfil', () => {
  assert.equal(allowsPortal('ADMIN', 'CUSTOM_RH', ['admin.identity.read']), true)
  assert.equal(allowsPortal('ADMIN', 'ADMIN', []), false)
  assert.equal(allowsPortal('GESTOR', 'QUALIDADE', ['maintenance.work-orders.read']), true)
  assert.equal(allowsPortal('GESTOR', 'PCM', ['analytics.technical.read']), true)
  assert.equal(allowsPortal('GESTOR', 'TECNICO', []), false)
})

test('TI mantém o acesso administrativo pelo perfil atual', () => {
  assert.equal(allowsPortal('ADMIN', 'ADMIN'), true)
})
