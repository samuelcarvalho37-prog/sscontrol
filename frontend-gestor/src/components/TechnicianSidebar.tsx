import type { GestorSection } from './AppNavigation'

export type TechnicianArea = 'panel' | 'orders' | 'history'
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
  area: TechnicianArea
  onOpenArea: (area: TechnicianArea) => void
}

export function TechnicianSidebar({ active, area, canRequest, canScan, onNavigate, onOpenArea }: Props) {
  return <aside className="technician-sidebar" aria-label="Navegação do técnico">
    <span className="technician-sidebar__label">ÁREA DO TÉCNICO</span>
    <nav>
      <button type="button" aria-current={active === 'home' && area === 'panel' ? 'page' : undefined} onClick={() => onOpenArea('panel')}><HomeIcon />Painel técnico</button>
      <button type="button" aria-current={active === 'home' && area === 'orders' ? 'page' : undefined} onClick={() => onOpenArea('orders')}><ChecklistIcon />Minhas OS</button>
      {canRequest ? <button type="button" aria-current={active === 'shared' ? 'page' : undefined} onClick={() => onNavigate('shared')}><PlusIcon />Solicitar OS</button> : null}
      <button type="button" aria-current={active === 'home' && area === 'history' ? 'page' : undefined} onClick={() => onOpenArea('history')}><WrenchIcon />Histórico</button>
      {canScan ? <button type="button" aria-current={active === 'scan' ? 'page' : undefined} onClick={() => onNavigate('scan')}><CameraIcon />Ler QR Code</button> : null}
    </nav>
    <div className="technician-sidebar__footer">
      <button type="button" aria-current={active === 'more' ? 'page' : undefined} onClick={() => onNavigate('more')}><SettingsIcon />Minha conta</button>
      <small>VORQIX · manutenção</small>
    </div>
  </aside>
}
