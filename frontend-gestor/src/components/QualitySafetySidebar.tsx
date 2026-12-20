import type { GestorSection } from './AppNavigation'
import './QualitySafetySidebar.css'

type Props = {
  area: 'QUALIDADE' | 'SEGURANCA'
  active: GestorSection
  canRequest: boolean
  canTrack: boolean
  canScan: boolean
  canValidate: boolean
  canReadAnalytics: boolean
  onNavigate: (section: GestorSection) => void
  onTrack: () => void
  onOpenValidations: () => void
}

export function QualitySafetySidebar({ area, active, canRequest, canTrack, canScan, canValidate, canReadAnalytics, onNavigate, onTrack, onOpenValidations }: Props) {
  const label = area === 'QUALIDADE' ? 'Qualidade' : 'Segurança'
  return <aside className="quality-safety-sidebar" aria-label={`Navegação de ${label}`}>
    <span className="quality-safety-sidebar__label">ÁREA DE {label.toUpperCase()}</span>
    <nav>
      <button type="button" aria-current={active === 'home' ? 'page' : undefined} onClick={() => onNavigate('home')}><b aria-hidden="true">⌂</b> Painel</button>
      {canRequest ? <button type="button" aria-current={active === 'shared' ? 'page' : undefined} onClick={() => onNavigate('shared')}><b aria-hidden="true">＋</b> Solicitar OS</button> : null}
      {canTrack ? <button type="button" aria-current={active === 'tracking' ? 'page' : undefined} onClick={onTrack}><b aria-hidden="true">▤</b> Ordens e ocorrências</button> : null}
      {canReadAnalytics ? <button type="button" aria-current={!canValidate && active === 'validations' ? 'page' : undefined} onClick={() => canValidate ? onOpenValidations() : onNavigate('validations')}><b aria-hidden="true">{canValidate ? '✓' : '⌕'}</b> {canValidate ? 'Validações' : 'Acompanhar'}</button> : null}
      {canScan ? <button type="button" aria-current={active === 'scan' ? 'page' : undefined} onClick={() => onNavigate('scan')}><b aria-hidden="true">⌁</b> Ler QR Code</button> : null}
    </nav>
    <div className="quality-safety-sidebar__footer">
      <button type="button" aria-current={active === 'more' ? 'page' : undefined} onClick={() => onNavigate('more')}><b aria-hidden="true">◌</b> Minha conta</button>
    </div>
  </aside>
}
