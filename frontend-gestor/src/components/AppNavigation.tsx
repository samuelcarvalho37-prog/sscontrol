import {
  CameraIcon,
  ChartIcon,
  HomeIcon,
  PlusIcon,
  UsersIcon,
  ValidationIcon,
  WrenchIcon,
} from './Icons'

export type GestorSection = 'shared' | 'home' | 'validations' | 'maintenance' | 'tracking' | 'scan' | 'admin' | 'more' | 'tools'

export interface AppNavigationProps {
  active: GestorSection
  validationCount: number
  showAdmin: boolean
  canValidate: boolean
  canScan?: boolean
  canTools?: boolean
  canShared?: boolean
  canTracking?: boolean
  canReportOccurrence?: boolean
  isTechnician?: boolean
  isProduction?: boolean
  canReadAnalytics?: boolean
  canManageMaintenance?: boolean
  compactDevice: boolean
  onNavigate: (section: GestorSection) => void
}

const ITEMS = [
  { id: 'shared' as const, label: 'Solicitar OS', Icon: ChartIcon },
  { id: 'tracking' as const, label: 'Ordens', Icon: ChartIcon },
  { id: 'home' as const, label: 'Validar', Icon: ValidationIcon },
  { id: 'validations' as const, label: 'Acompanhar', Icon: ChartIcon },
  { id: 'maintenance' as const, label: 'Manutenção', Icon: ChartIcon },
  { id: 'tools' as const, label: 'Ferramentas', Icon: UsersIcon },
  { id: 'scan' as const, label: 'Ler QR', Icon: CameraIcon },
  { id: 'admin' as const, label: 'Admin', Icon: UsersIcon },
  { id: 'more' as const, label: 'Conta', Icon: UsersIcon },
]

const PRODUCTION_ITEMS = [
  { id: 'home' as const, label: 'Início', Icon: HomeIcon },
  { id: 'tracking' as const, label: 'Ordens', Icon: WrenchIcon },
  { id: 'shared' as const, label: 'Solicitar OS', Icon: PlusIcon },
  { id: 'scan' as const, label: 'Ler QR Code', Icon: CameraIcon },
]

export function AppNavigation({
  active,
  validationCount,
  showAdmin,
  canValidate,
  canScan = false,
  canTools = false,
  canShared = false,
  canTracking = false,
  canReportOccurrence = false,
  isTechnician = false,
  isProduction = false,
  canReadAnalytics = true,
  canManageMaintenance = false,
  compactDevice,
  onNavigate,
}: AppNavigationProps) {
  const productionItems = active === 'more'
    ? [...PRODUCTION_ITEMS.slice(0, 3), { id: 'more' as const, label: 'Conta', Icon: UsersIcon }]
    : PRODUCTION_ITEMS
  const visibleItems = (isProduction ? productionItems : ITEMS).filter((item) => {
    if (item.id === 'shared') return canShared
    if (item.id === 'tracking') return canTracking
    if (item.id === 'admin') return showAdmin
    if (item.id === 'home') return isProduction || canValidate || isTechnician || canReportOccurrence
    if (item.id === 'validations') return canReadAnalytics
    if (item.id === 'maintenance') return canManageMaintenance
    if (item.id === 'tools') return canTools
    if (item.id === 'scan') return canScan
    if (item.id === 'more' && isProduction) return true
    return true
  })
  return (
    <nav className={`app-navigation app-navigation--${visibleItems.length}${isProduction ? ' app-navigation--production' : ''}`} aria-label="Navegação principal">
      {visibleItems.map(({ id, label, Icon }) => (
        <button
          className={active === id ? 'app-navigation__item is-active' : 'app-navigation__item'}
          type="button"
          key={id}
          aria-current={active === id ? 'page' : undefined}
          onClick={() => onNavigate(id)}
        >
          <span className="app-navigation__icon">
            <Icon />
            {id === 'home' && validationCount > 0 ? (
              <span className="app-navigation__badge">
                {validationCount > 99 ? '99+' : validationCount}
              </span>
            ) : null}
          </span>
          <span>{id === 'home' && isTechnician ? 'Ordens' : id === 'home' && canReportOccurrence && !canValidate ? 'Ocorrências' : label}</span>
        </button>
      ))}
    </nav>
  )
}
