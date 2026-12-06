import type { GestorSection } from './AppNavigation'
import {
  CameraIcon,
  ChecklistIcon,
  HomeIcon,
  PlusIcon,
  SettingsIcon,
  WrenchIcon,
} from './Icons'
import './TechnicianWorkspace.css'

type Props = {
  active: GestorSection
  canRequest: boolean
  canScan: boolean
  onNavigate: (section: GestorSection) => void
}

const dashboardScroller = '.profile-shell--tecnico > .app-content'

export function TechnicianSidebar({ active, canRequest, canScan, onNavigate }: Props) {
  function openDashboard() {
    onNavigate('home')
    document.querySelector<HTMLElement>(dashboardScroller)?.scrollTo({ top: 0, behavior: 'instant' })
  }

  function openDashboardArea(selector: '#technician-actions' | '#technician-history') {
    onNavigate('home')

    // O painel do técnico é carregado sob demanda. Repetimos a tentativa até
    // ele montar, e rolamos o contêiner real (não a janela externa).
    let attempts = 0
    const reveal = () => {
      const target = document.querySelector<HTMLElement>(selector)
      const scroller = document.querySelector<HTMLElement>(dashboardScroller)
      if (target && scroller) {
        const top = target.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop - 12
        scroller.scrollTo({ top: Math.max(0, top), behavior: 'smooth' })
        return
      }
      if (attempts++ < 12) window.setTimeout(reveal, 80)
    }
    window.requestAnimationFrame(reveal)
  }

  return <aside className="technician-sidebar" aria-label="Navegação do técnico">
    <span className="technician-sidebar__label">ÁREA DO TÉCNICO</span>
    <nav>
      <button type="button" aria-current={active === 'home' ? 'page' : undefined} onClick={openDashboard}><HomeIcon />Painel técnico</button>
      <button type="button" aria-current={active === 'home' ? 'page' : undefined} onClick={() => openDashboardArea('#technician-actions')}><ChecklistIcon />Minhas OS</button>
      {canRequest ? <button type="button" aria-current={active === 'shared' ? 'page' : undefined} onClick={() => onNavigate('shared')}><PlusIcon />Solicitar OS</button> : null}
      <button type="button" aria-current={active === 'home' ? 'page' : undefined} onClick={() => openDashboardArea('#technician-history')}><WrenchIcon />Histórico</button>
      {canScan ? <button type="button" aria-current={active === 'scan' ? 'page' : undefined} onClick={() => onNavigate('scan')}><CameraIcon />Ler QR Code</button> : null}
    </nav>
    <div className="technician-sidebar__footer">
      <button type="button" aria-current={active === 'more' ? 'page' : undefined} onClick={() => onNavigate('more')}><SettingsIcon />Minha conta</button>
      <small>VORQIX · manutenção</small>
    </div>
  </aside>
}
