import assert from 'node:assert/strict'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
const vite = await createServer({ configFile: false, resolve: { dedupe: ['react','react-dom'] }, root: fileURLToPath(new URL('..', import.meta.url)), optimizeDeps: { noDiscovery: true }, server: { middlewareMode: true, hmr: false } })
const { additionalPcmModules, reconcileModuleUpdates } = await vite.ssrLoadModule('/src/components/PcmAdditionalModules.ts')
const { pcmModuleCatalog } = await vite.ssrLoadModule('/src/components/PcmModuleCatalog.ts')
const { canReadSharedDetail } = await vite.ssrLoadModule(fileURLToPath(new URL('../../frontend/src/components/SharedWorkPanel.tsx', import.meta.url)))
const { PermissionTools } = await vite.ssrLoadModule(fileURLToPath(new URL('../../frontend/src/components/PermissionTools.tsx', import.meta.url)))
const { saveGestorSession } = await vite.ssrLoadModule('/src/services/auth/session.ts')
const { MorePage } = await vite.ssrLoadModule('/src/pages/MorePage.tsx')
const { NotificationCenter } = await vite.ssrLoadModule('/src/components/NotificationCenter.tsx')
const { PcmManagementPanel } = await vite.ssrLoadModule('/src/components/PcmManagementPanel.tsx')
test.after(() => vite.close())
const noop = () => { throw new Error('Renderizar não pode salvar, navegar ou enviar dados') }
test('módulos não repetem a entrada geral de manutenção e obedecem às permissões específicas', () => {
  assert.deepEqual(additionalPcmModules(['permissions.catalog.v2','access.get.cmms.assets']), [])
  const modules = additionalPcmModules(['permissions.catalog.v2','access.get.cmms.qr_context.code','access.post.cmms.parameters'])
  assert.deepEqual(modules.map(item => item.id), ['scan','parameter'])
  assert.equal(modules.find(item => item.id === 'parameter').group, 'Manutenção')
  assert.ok(!modules.some(item => item.id === 'maintenance'))
})
test('solicitações usam a rota autorizada e não duplicam acompanhamento', () => {
  const permissions = ['permissions.catalog.v2','access.get.shared.requests']
  assert.deepEqual(additionalPcmModules(permissions, false).map(item => item.id), ['shared'])
  assert.deepEqual(additionalPcmModules(permissions, true), [])
})
test('catálogo só anuncia módulos cujas áreas de destino estão abertas', () => {
  const permissions = ['permissions.catalog.v2','access.get.cmms.assets','access.get.maintenance.work_orders','access.get.shared.requests']
  assert.deepEqual(pcmModuleCatalog(permissions).map(item => item.id), ['shared'])
  assert.equal(pcmModuleCatalog(['permissions.catalog.v2','access.get.maintenance.work_orders','workspace.tracking.open']).some(item => item.id === 'orders'), false)
  assert.equal(pcmModuleCatalog(['permissions.catalog.v2','access.get.pcm.tracking','workspace.tracking.open']).some(item => item.id === 'orders'), true)
  const reachable = pcmModuleCatalog([...permissions,'access.get.pcm.tracking','workspace.maintenance.open','workspace.tracking.open'])
  assert.deepEqual(reachable.map(item => item.id), ['assets','orders','shared'])
  assert.equal(reachable.find(item => item.id === 'shared')?.area, 'tracking')
})
test('lista de solicitações não implica autorização para abrir detalhes', () => {
  assert.equal(canReadSharedDetail(['permissions.catalog.v2','access.get.shared.requests'], 'requests'), false)
  assert.equal(canReadSharedDetail(['permissions.catalog.v2','access.get.shared.requests','access.get.shared.requests.id'], 'requests'), true)
  assert.equal(canReadSharedDetail(['permissions.catalog.v2','access.get.shared.orders'], 'orders'), false)
  assert.equal(canReadSharedDetail(['permissions.catalog.v2','access.get.shared.orders','access.get.shared.orders.id'], 'orders'), true)
  assert.equal(canReadSharedDetail(['maintenance.shared.read'], 'requests'), true)
})
test('primeira observação estabelece referência sem inventar uma liberação do TI', () => {
  assert.deepEqual(reconcileModuleUpdates(null, ['scan']), { known: ['scan'], pending: [] })
  assert.deepEqual(reconcileModuleUpdates({ known: [], pending: [] }, ['parameter']), { known: ['parameter'], pending: ['parameter'] })
})
test('revogação remove pendências e leitura não gera aviso repetido', () => {
  assert.deepEqual(reconcileModuleUpdates({known:['scan','parameter'],pending:['parameter']}, ['scan']), {known:['scan'],pending:[]})
  assert.deepEqual(reconcileModuleUpdates({known:['scan'],pending:[]}, ['scan']), {known:['scan'],pending:[]})
})
const session = { token: 'not-used', startedAt: '2026-12-06T12:00:00Z', expiresAt: 0, user: {id:'a',nome:'Pessoa',matricula:'001',perfil:'PCM'} }
test('conta não exibe informações técnicas ou vencimento do token', () => {
  const html = renderToStaticMarkup(React.createElement(MorePage, {session}))
  assert.match(html, /Tempo nesta sessão/)
  assert.match(html, /Matrícula/)
  assert.doesNotMatch(html, /Expiração|Contrato da API|Versão|APP_RELEASE/)
})
test('temas ficam em configurações com prévia e seleção acessível', () => {
  const html = renderToStaticMarkup(React.createElement(MorePage, {session,view:'settings',theme:'dark',onThemeChange:noop}))
  assert.match(html, /Personalização/)
  assert.match(html, /name="pcm-theme" checked="" value="dark"/)
  assert.match(html, /pcm-theme-choice__preview--light/)
  assert.match(html, /Preferência deste navegador/)
  assert.doesNotMatch(html, /Tempo nesta sessão/)
})
test('aviso de novo módulo é apresentado mesmo sem consulta de avisos operacionais', () => {
  const html = renderToStaticMarkup(React.createElement(NotificationCenter, {open:true,canRead:false,pcmWorkspace:true,moduleUpdates:[{id:'parameter',label:'Parâmetros dos equipamentos'}],onOpenModules:noop,onClose:noop,onOpenNotification:noop,onUnreadChange:noop,onSessionExpired:noop}))
  assert.match(html, /Novos acessos disponíveis/)
  assert.match(html, /Parâmetros dos equipamentos/)
  assert.match(html, /Conferir módulos adicionais/)
  assert.doesNotMatch(html, /Solicite ao TI|Sem mensagens pendentes/)
})
const report = { mes_atual:'2026-12',externos_mensais:[],metas:[],custos_linhas:[],corretivas_recorrentes:[],corretivas_linhas:[],esperas:[],lancamentos:[],custos_equipamentos:[],paradas_equipamentos:[],pendencias_criticidade:[],horas:{preventivas:0,total:0} }
test('consulta de gestão seleciona análises sem oferecer botões de configuração', () => {
  const previous = globalThis.window
  globalThis.window = { sessionStorage: {getItem:()=>null,removeItem(){},setItem(){}},localStorage: {getItem:()=>null,removeItem(){},setItem(){}}, location: {search:''} }
  let html
  try { html = renderToStaticMarkup(React.createElement(PcmManagementPanel,{report,onOpenOrder:noop})) } finally { if (previous === undefined) delete globalThis.window; else globalThis.window = previous }
  assert.match(html, /Análise de manutenção/)
  const navigation = html.match(/pcm-management__analysis[\s\S]*?<\/select>/)?.[0] ?? ''
  assert.doesNotMatch(navigation, /Orçamento de terceiros|Custo-hora da equipe/)
})

test('configurações financeiras respeitam a permissão de custos usada no servidor', () => {
  const previous = globalThis.window
  const sessionValues = new Map(), localValues = new Map()
  const storage = values => ({getItem:key=>values.get(key) ?? null,setItem:(key,value)=>values.set(key,value),removeItem:key=>values.delete(key)})
  globalThis.window = { sessionStorage:storage(sessionValues),localStorage:storage(localValues),location:{search:''} }
  try {
    saveGestorSession({...session,expiresAt:Date.now()+600000,user:{...session.user,capacidades:['permissions.catalog.v2','access.patch.maintenance.material_usage.materialUsageId.cost']}})
    const html = renderToStaticMarkup(React.createElement(PcmManagementPanel,{report,mode:'settings',onOpenOrder:noop}))
    const nav = html.match(/<nav[\s\S]*?<\/nav>/)?.[0] ?? ''
    assert.match(nav,/Orçamento de terceiros/)
    assert.match(nav,/Custo-hora da equipe/)
    assert.doesNotMatch(nav,/Custos por linha|Corretivas recorrentes/)
    saveGestorSession({...session,expiresAt:Date.now()+600000,user:{...session.user,capacidades:['permissions.catalog.v2']}})
    const denied = renderToStaticMarkup(React.createElement(PcmManagementPanel,{report,mode:'settings',onOpenOrder:noop}))
    assert.match(denied.match(/<nav[\s\S]*?<\/nav>/)?.[0] ?? '',/Orçamento de terceiros/)
    assert.match(denied, /Edição bloqueada neste perfil/)
    assert.match(denied, /<input type="month" disabled=""/)
    assert.match(denied, /Nenhuma taxa foi consultada/)
  } finally { if (previous === undefined) delete globalThis.window; else globalThis.window = previous }
})
test('atalho da revisão abre a revisão em vez do cadastro de parâmetros', () => {
  const html = renderToStaticMarkup(React.createElement(PermissionTools,{apiUrl:'http://localhost',token:'not-used',capabilities:['cmms.parameters.manage','maintenance.checklists.review'],initialMode:'review'}))
  assert.match(html,/<button type="button" aria-pressed="true">Revisar checklist/)
  assert.doesNotMatch(html,/<button type="button" aria-pressed="true">Criar parâmetro/)
})

test('indicadores adicionais abrem somente com acesso às análises técnicas', () => {
  assert.deepEqual(additionalPcmModules(['permissions.catalog.v2','access.get.analytics.technical_summary']), [])
  const modules = additionalPcmModules(['permissions.catalog.v2','access.get.analytics.technical_summary','access.get.maintenance.actions','access.get.maintenance.stops','access.get.maintenance.occurrences','access.get.cmms.assets','access.get.cmms.components'])
  assert.ok(modules.some(item => item.id === 'indicators' && item.group === 'Indicadores'))
})

test('gestão mantém um acesso explícito às configurações sem executar a navegação ao renderizar', () => {
  const previous = globalThis.window
  globalThis.window = { sessionStorage: {getItem:()=>null,removeItem(){},setItem(){}},localStorage: {getItem:()=>null,removeItem(){},setItem(){}}, location: {search:''} }
  try {
    const html = renderToStaticMarkup(React.createElement(PcmManagementPanel,{report,onOpenOrder:noop,onOpenSettings:noop}))
    assert.match(html, /Configurações da manutenção<\/button>/)
  } finally { if (previous === undefined) delete globalThis.window; else globalThis.window = previous }
})
test('atalho de configuração abre diretamente a categoria manutenção', () => {
  const html = renderToStaticMarkup(React.createElement(MorePage,{session,view:'settings',initialSettingsTab:'maintenance',maintenanceSettings:React.createElement('p',null,'Formulários de manutenção')}))
  assert.match(html, /Formulários de manutenção/)
  assert.doesNotMatch(html, /O tema se aplica/)
})
