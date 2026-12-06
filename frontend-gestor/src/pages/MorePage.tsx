import { useEffect, useState, type ReactNode } from 'react'
import type { GestorSession } from '../services/api/auth'
import { getApiUrl } from '../services/api/config'
import { getSystemHealth } from '../services/api/system'

export interface MorePageProps { session: GestorSession; view?: 'account' | 'settings'; theme?: 'light' | 'dark'; onThemeChange?: (theme: 'light' | 'dark') => void; maintenanceSettings?: ReactNode; initialSettingsTab?: 'appearance' | 'maintenance' }
function formatDate(value: string): string { const date = new Date(value); return Number.isFinite(date.getTime()) ? date.toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : 'Não informado' }
export function MorePage({ session, view = 'account', theme = 'light', onThemeChange, maintenanceSettings, initialSettingsTab = 'appearance' }: MorePageProps) {
  const [now, setNow] = useState(Date.now())
  const [settingsTab, setSettingsTab] = useState<'appearance' | 'maintenance'>(initialSettingsTab)
  const [connection, setConnection] = useState('')
  const [testing, setTesting] = useState(false)
  useEffect(() => { const timer = window.setInterval(() => setNow(Date.now()), 30_000); return () => window.clearInterval(timer) }, [])
  const minutes = Math.max(0, Math.floor((now - new Date(session.startedAt).getTime()) / 60000))
  async function testConnection() { setTesting(true); setConnection(''); try { await getSystemHealth(); setConnection('Conexão disponível') } catch { setConnection('Não foi possível conectar. Tente novamente em instantes.') } finally { setTesting(false) } }
  return <main className="content more-page pcm-preferences">
    <header className="page-heading"><div><h1>{view === 'account' ? 'Minha conta' : 'Configurações'}</h1><p>{view === 'account' ? 'Seus dados e sua sessão atual.' : 'Preferências do ambiente e ajustes da manutenção.'}</p></div></header>
    {view === 'account' ? <div className="more-layout"><section className="session-panel"><h2>Dados da conta</h2><dl>
      <div><dt>Nome</dt><dd>{session.user.nome}</dd></div><div><dt>Matrícula</dt><dd>{session.user.matricula}</dd></div><div><dt>Perfil</dt><dd>{session.user.perfil}</dd></div><div><dt>Conectado desde</dt><dd>{formatDate(session.startedAt)}</dd></div><div><dt>Tempo nesta sessão</dt><dd>{Number.isFinite(minutes) ? `${Math.floor(minutes / 60)} h ${minutes % 60} min` : 'Não informado'}</dd></div>
    </dl></section><section className="connection-panel"><h2>Conexão</h2><p>Servidor do ambiente</p><p className="pcm-preferences__server">{getApiUrl()}</p><button type="button" onClick={() => void testConnection()} disabled={testing}>{testing ? 'Verificando…' : 'Verificar conexão'}</button><p role="status">{connection}</p></section></div> : <>
      <nav className="pcm-preferences__tabs" aria-label="Categorias de configuração"><button type="button" aria-pressed={settingsTab === 'appearance'} onClick={() => setSettingsTab('appearance')}>Personalização</button>{maintenanceSettings && <button type="button" aria-pressed={settingsTab === 'maintenance'} onClick={() => setSettingsTab('maintenance')}>Manutenção</button>}</nav>
      {settingsTab === 'appearance' ? <section className="session-panel"><h2>Personalização</h2><p>O tema se aplica a todas as telas, cards e módulos deste ambiente.</p><label>Tema<select value={theme} onChange={event => onThemeChange?.(event.target.value as 'light' | 'dark')} disabled={!onThemeChange}><option value="light">Claro</option><option value="dark">Escuro</option></select></label></section> : maintenanceSettings}
    </>}
  </main>
}
