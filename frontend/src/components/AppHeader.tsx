export type ConnectionState = 'checking' | 'online' | 'offline' | 'unconfigured'

export interface AppHeaderProps {
  operatorName: string
  roleLabel: string
  shift: string
  connectionState: ConnectionState
}

const connectionLabels: Record<ConnectionState, string> = {
  checking: 'Verificando',
  online: 'Online',
  offline: 'Offline',
  unconfigured: 'Configurar',
}

export function AppHeader({
  operatorName,
  roleLabel,
  shift,
  connectionState,
}: AppHeaderProps) {
  return (
    <header className="app-header">
      <div>
        <img className="vorqix-logo vorqix-logo--compact" src="/vorqix-logo-transparent.svg" alt="VORQIX — Unidade Industrial" />
        <strong>Olá, {operatorName}</strong>
        <span>{roleLabel} · {shift}</span>
      </div>
      <div className="app-header__actions">
        <div className={`online-badge online-badge--${connectionState}`}>
          <span aria-hidden="true" />
          {connectionLabels[connectionState]}
        </div>
      </div>
    </header>
  )
}
