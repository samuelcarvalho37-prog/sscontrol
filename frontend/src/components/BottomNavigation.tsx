import { HomeIcon, QrIcon, SettingsIcon, WrenchIcon } from './Icons'

export type AppSection = 'shared' | 'home' | 'qr' | 'settings' | 'tools'

export interface BottomNavigationProps {
  canTools?: boolean
  canScan?: boolean
  canShared?: boolean
  active: AppSection
  onChange: (section: AppSection) => void
}

const items = [
  { id: 'home' as const, label: 'Início', Icon: HomeIcon },
  { id: 'shared' as const, label: 'Ordens', Icon: WrenchIcon },
  { id: 'tools' as const, label: 'Ferramentas', Icon: SettingsIcon },
  { id: 'qr' as const, label: 'QR Code', Icon: QrIcon },
  { id: 'settings' as const, label: 'Ajustes', Icon: SettingsIcon },
]

export function BottomNavigation({ active, onChange, canShared = false, canTools = false, canScan = true }: BottomNavigationProps) {
  const visibleItems = items.filter(item =>
    (item.id !== 'shared' || canShared)
    && (item.id !== 'tools' || canTools)
    && (item.id !== 'qr' || (canScan && !canShared)),
  )
  return (
    <nav className={`bottom-navigation bottom-navigation--${visibleItems.length}`} aria-label="Navegação principal">
      {visibleItems.map(({ id, label, Icon }) => (
        <button
          key={id}
          type="button"
          className={active === id ? 'nav-item nav-item--active' : 'nav-item'}
          aria-current={active === id ? 'page' : undefined}
          onClick={() => onChange(id)}
        >
          <Icon />
          <span>{label}</span>
        </button>
      ))}
    </nav>
  )
}
