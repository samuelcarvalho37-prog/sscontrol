import { accessBlockMessage, isAccessBlockCode } from '../../../frontend/src/services/auth/accessBlock'
import { useEffect, useState, type FormEvent, type PointerEvent } from 'react'
import '../styles/login-refinement.css'
import { ApiConnectionPanel } from '../components/ApiConnectionPanel'
import {
  API_COMPATIBLE_RELEASE,
  APP_RELEASE_VERSION,
  isCompatibleRelease,
} from '../release'
import {
  completeFirstAccess,
  loginGestor,
  requestPasswordRecovery,
  revokeGestorSession,
  type GestorSession,
} from '../services/api/auth'
import { ApiRequestError } from '../services/api/client'
import { getApiUrl } from '../services/api/config'
import { getSystemHealth } from '../services/api/system'
import {
  consumeAuthenticationMessage,
  hasCompletedLoginBootstrap,
  markLoginBootstrapCompleted,
} from '../services/auth/session'
import {
  getPortalPresentation,
  portalAllowsProfile,
} from '../portal'

export interface LoginPageProps {
  onAuthenticated: (session: GestorSession) => void
}

type LoginView = 'startup' | 'login' | 'first-access' | 'recovery' | 'connection-error'
type StartupState = 'checking' | 'online' | 'offline' | 'local'

function moveLoginOrbs(event: PointerEvent<HTMLElement>) {
  if (event.pointerType !== 'mouse' || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
  const panel = event.currentTarget
  const bounds = panel.getBoundingClientRect()
  const ambient = panel.querySelector<HTMLElement>('.admin-ambient')
  if (!ambient) return
  panel.querySelectorAll<HTMLElement>('.admin-light').forEach(orb => {
    const centerX = bounds.left + ambient.offsetLeft + orb.offsetLeft + orb.offsetWidth / 2
    const centerY = bounds.top + ambient.offsetTop + orb.offsetTop + orb.offsetHeight / 2
    const dx = event.clientX - centerX
    const dy = event.clientY - centerY
    const radius = orb.offsetWidth / 2 + 220
    const influence = Math.max(0, 1 - Math.hypot(dx, dy) / radius)
    orb.style.setProperty('--orb-x', `${Math.max(-64, Math.min(64, dx * influence * .8))}px`)
    orb.style.setProperty('--orb-y', `${Math.max(-64, Math.min(64, dy * influence * .8))}px`)
  })
}

function resetLoginOrbs(event: PointerEvent<HTMLElement>) {
  event.currentTarget.querySelectorAll<HTMLElement>('.admin-light').forEach(orb => {
    orb.style.removeProperty('--orb-x')
    orb.style.removeProperty('--orb-y')
  })
}

function wait(milliseconds: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, milliseconds))
}

function passwordMeetsRules(password: string): boolean {
  return (
    password.length >= 12 &&
    /[a-z]/.test(password) &&
    /[A-Z]/.test(password) &&
    /\d/.test(password)
  )
}

export function LoginPage({ onAuthenticated }: LoginPageProps) {
  const portal = getPortalPresentation()
  const [view, setView] = useState<LoginView>(
    () => hasCompletedLoginBootstrap() ? 'login' : 'startup',
  )
  const [startupLabel, setStartupLabel] = useState('Carregando o sistema…')
  const [startupState, setStartupState] = useState<StartupState>('checking')
  const [connectionErrorMessage, setConnectionErrorMessage] = useState(
    'Verifique a rede e tente novamente. Nenhuma credencial foi alterada.',
  )
  const [registration, setRegistration] = useState('')
  const [password, setPassword] = useState('')
  const [passwordVisible, setPasswordVisible] = useState(false)
  const [motionPaused, setMotionPaused] = useState(false)
  const [firstAccessRegistration, setFirstAccessRegistration] = useState('')
  const [changeToken, setChangeToken] = useState('')
  const [firstAccessCurrentPassword, setFirstAccessCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmation, setConfirmation] = useState('')
  const [recoveryRegistration, setRecoveryRegistration] = useState('')
  const [recoveryReference, setRecoveryReference] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [showConnection, setShowConnection] = useState(() => !getApiUrl())
  const [error, setError] = useState('')
  const [message, setMessage] = useState(consumeAuthenticationMessage)

  useEffect(() => {
    if (view !== 'startup') return

    let active = true
    const controller = new AbortController()

    async function prepareLogin() {
      setStartupState('checking')
      setStartupLabel('Preparando a interface…')
      await wait(280)
      if (!active) return

      setStartupLabel('Verificando a configuração local…')
      await wait(280)
      if (!active) return

      if (!getApiUrl()) {
        setStartupState('local')
        setStartupLabel('Ambiente local preparado')
        await wait(420)
        if (active) {
          markLoginBootstrapCompleted()
          setView('login')
        }
        return
      }

      setStartupLabel('Conferindo a conexão com a API…')
      const abortTimer = window.setTimeout(() => controller.abort(), 4_500)

      try {
        const health = await getSystemHealth(controller.signal)
        const receivedVersion = health.release_version ?? health.version
        if (!isCompatibleRelease(receivedVersion)) {
          if (!active) return
          setStartupState('offline')
          setStartupLabel('Atualização necessária')
          setConnectionErrorMessage(
            `Versão incompatível: aplicativo ${APP_RELEASE_VERSION}; API ${receivedVersion || 'não identificada'}.`,
          )
          await wait(420)
          if (active) setView('connection-error')
          return
        }
        if (!active) return
        setStartupState('online')
        setStartupLabel('Conexão inicial confirmada')
      } catch {
        if (!active) return
        setStartupState('offline')
        setStartupLabel('Não foi possível confirmar a API')
        setConnectionErrorMessage(
          'Verifique a rede e tente novamente. Nenhuma credencial foi alterada.',
        )
        await wait(420)
        if (active) setView('connection-error')
        return
      } finally {
        window.clearTimeout(abortTimer)
      }

      await wait(420)
      if (active) {
        markLoginBootstrapCompleted()
        setView('login')
      }
    }

    void prepareLogin()
    return () => {
      active = false
      controller.abort()
    }
  }, [view])

  function clearFeedback() {
    setError('')
    setMessage('')
  }

  async function submitLogin(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    clearFeedback()

    const normalizedRegistration = registration.trim()
    if (!normalizedRegistration || !password) {
      setError('Informe a matrícula e a senha para continuar.')
      return
    }

    setSubmitting(true)
    try {
      const result = await loginGestor(normalizedRegistration, password)
      if (!portalAllowsProfile(result.usuario.perfil, result.usuario.capacidades)) {
        const issuedToken = result.token || result.change_token
        if (issuedToken) {
          try {
            await revokeGestorSession(issuedToken)
          } catch {
            // A sessão não é persistida quando o perfil usa o portal incorreto.
          }
        }
        throw new ApiRequestError(
          `Este endereço é exclusivo para o perfil ${portal.exclusiveProfileLabel}. Use o portal correspondente ao seu acesso.`,
          'PORTAL_PROFILE_MISMATCH',
          {
            expected: portal.profile,
            received: result.usuario.perfil,
          },
        )
      }

      if (result.requires_password_change) {
        if (!result.change_token) {
          throw new ApiRequestError(
            'A API não forneceu a autorização de primeiro acesso.',
            'CHANGE_TOKEN_MISSING',
          )
        }

        setFirstAccessRegistration(result.usuario.matricula || normalizedRegistration)
        setChangeToken(result.change_token)
        setFirstAccessCurrentPassword(password)
        setNewPassword('')
        setConfirmation('')
        setPassword('')
        setView('first-access')
        return
      }

      if (!result.token || !result.expira_ms) {
        throw new ApiRequestError(
          'A API não retornou uma sessão válida.',
          'AUTH_SESSION_INVALID',
        )
      }

      onAuthenticated({
        token: result.token,
        startedAt: new Date().toISOString(),
        expiresAt: result.expira_ms,
        user: result.usuario,
      })
    } catch (cause) {
      if (cause instanceof ApiRequestError) {
        if (isAccessBlockCode(cause.code)) {
          setError(accessBlockMessage(cause.code, portal.profile === 'ADMIN'))
          return
        }
        if (cause.code === 'CORS_ORIGIN_DENIED') {
          setError('O endereço deste portal não está autorizado na API. Verifique a configuração da conexão.')
          return
        }
        if (cause.code === 'PORTAL_PROFILE_MISMATCH') {
          setError(cause.message)
          return
        }

        if (cause.code === 'ROLE_NOT_ALLOWED') {
          setError(cause.message)
          return
        }

        if (cause.code === 'ACCOUNT_LOCKED') {
          setError('Conta temporariamente bloqueada. Aguarde a liberação administrativa.')
          return
        }

        if (cause.code === 'USER_INACTIVE') {
          setError('Conta inativa. Solicite a regularização ao TI da empresa.')
          return
        }

        if (
          [
            'API_TIMEOUT',
            'NETWORK_ERROR',
            'HTTP_ERROR',
            'INVALID_JSON',
            'API_URL_MISSING',
            'VERSION_MISMATCH',
          ].includes(cause.code)
        ) {
          setError(cause.message)
          return
        }
      }

      setError('Matrícula ou senha inválida. Verifique os dados informados.')
    } finally {
      setSubmitting(false)
    }
  }

  async function submitFirstAccess(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    clearFeedback()

    if (!passwordMeetsRules(newPassword)) {
      setError(
        'A nova senha deve ter ao menos 12 caracteres, com letra maiúscula, minúscula e número.',
      )
      return
    }

    if (newPassword !== confirmation) {
      setError('A confirmação não corresponde à nova senha.')
      return
    }

    if (!changeToken) {
      setError('A autorização de primeiro acesso expirou. Entre novamente.')
      return
    }

    setSubmitting(true)
    try {
      await completeFirstAccess(changeToken, firstAccessCurrentPassword, newPassword)
      setRegistration(firstAccessRegistration)
      setChangeToken('')
      setFirstAccessCurrentPassword('')
      setNewPassword('')
      setConfirmation('')
      setView('login')
      setMessage('Nova senha definida. Entre novamente para continuar.')
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : 'Não foi possível concluir o primeiro acesso.',
      )
    } finally {
      setSubmitting(false)
    }
  }

  async function submitRecovery(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    clearFeedback()
    setRecoveryReference('')
    const normalizedRegistration = recoveryRegistration.trim()
    if (!normalizedRegistration) {
      setError('Informe sua matrícula para solicitar a recuperação.')
      return
    }

    setSubmitting(true)
    try {
      const result = await requestPasswordRecovery(normalizedRegistration)
      setRecoveryReference(result.request_id)
      setMessage(
        result.message ?? 'Solicitação registrada. Informe a referência ao TI da empresa.',
      )
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : 'Não foi possível registrar a recuperação de acesso.',
      )
    } finally {
      setSubmitting(false)
    }
  }

  if (view === 'startup') {
    return (
      <main className="auth-shell auth-shell--startup vorqix-login">
        <section className="auth-startup" aria-live="polite" aria-busy="true">
          <img className="vorqix-logo" src="/vorqix-logo-transparent.svg" alt="VORQIX — Unidade Industrial" />
          <div className="auth-startup__spinner" aria-hidden="true" />
          <h1>VORQIX</h1>
          <p>{startupLabel}</p>
          <div className="auth-startup__progress" aria-hidden="true">
            <span />
          </div>
          <small>
            {startupState === 'online'
              ? 'API disponível'
              : startupState === 'offline'
                ? 'Conexão pendente'
                : startupState === 'local'
                  ? 'Configuração local preparada'
                  : 'Inicializando recursos essenciais'}
          </small>
        </section>
      </main>
    )
  }

  return (
    <main className="auth-shell vorqix-login" data-portal={portal.profile}>
      <div className="login-composition">
      <aside className="login-context" aria-label="Sobre este ambiente" onPointerMove={moveLoginOrbs} onPointerLeave={resetLoginOrbs}>
        <div className="admin-ambient" data-paused={motionPaused} aria-hidden="true"><i className="admin-light admin-light--one" /><i className="admin-light admin-light--two" />{portal.profile === 'ADMIN' && <i className="admin-light admin-light--three" />}<div className="admin-planes" /></div>
        <div className="admin-brand-reveal">
          <img className="login-official-logo" src="/vorqix-logo-transparent.svg" alt="VORQIX — Unidade Industrial" />
        </div>
        <div className="login-context__body">
          <span className="login-kicker">{portal.profile === 'ADMIN' ? 'ESTRUTURA & GOVERNANÇA' : 'PESSOAS & PROCESSOS'}</span>
          <h2>{portal.profile === 'ADMIN' ? 'Tudo começa\ncom uma boa estrutura.' : 'Cada decisão conecta\no próximo passo.'}</h2>
          <p>{portal.profile === 'ADMIN' ? 'A base que organiza sua empresa e dá direção ao trabalho de cada equipe.' : 'Um ponto de encontro entre planejamento, conhecimento técnico e ação.'}</p>
          <div className="login-signature" data-paused={motionPaused}>
            {portal.profile === 'ADMIN' ? (
              <span className="admin-ambient-caption">Estrutura para crescer. Controle para evoluir.</span>
            ) : (
              <span className="admin-ambient-caption">Visão do conjunto. Precisão em cada decisão.</span>
            )}
            <span>{portal.profile === 'ADMIN' ? 'Estrutura · Acessos · Configuração' : 'Planejamento · Equipes · Manutenção'}</span>
            {portal.profile !== 'ADMIN' && <button className="login-motion-toggle" type="button" aria-pressed={motionPaused} onClick={() => setMotionPaused(current => !current)}>{motionPaused ? 'Retomar animação' : 'Pausar animação'}</button>}
          </div>
        </div>
        <span className="login-context__footer">VORQIX / Unidade industrial</span>
      </aside>
      <section className="auth-panel" aria-labelledby="auth-title">
        <div className="auth-brand">
          <div>
            <span className="eyebrow">{portal.eyebrow}</span>
            <h1 id="auth-title">{view === 'recovery' ? 'Recupere seu acesso' : view === 'first-access' ? 'Defina sua senha' : view === 'connection-error' ? 'Vamos reconectar' : portal.profile === 'ADMIN' ? 'Seu espaço de administração' : 'Conecte-se à sua equipe'}</h1>
          </div>
        </div>

        <p className="auth-intro">{portal.intro}</p>

        {!getApiUrl() ? (
          <p className="feedback feedback--warning">
            Configure a URL publicada da API antes de entrar.
          </p>
        ) : null}

        {view === 'connection-error' ? (
          <div className="auth-connection-error">
            <strong>Não foi possível preparar o acesso</strong>
            <p>{connectionErrorMessage}</p>
            <div className="auth-actions">
              <button
                className="secondary-button"
                type="button"
                onClick={() => setShowConnection(true)}
              >
                Configurar conexão
              </button>
              <button
                className="primary-button"
                type="button"
                onClick={() => setView('startup')}
              >
                Tentar novamente
              </button>
            </div>
          </div>
        ) : null}

        {view === 'login' ? (
          <form className="auth-form" onSubmit={submitLogin}>
            <label>
              Matrícula
              <input
                value={registration}
                onChange={(event) => setRegistration(event.target.value)}
                autoComplete="username"
                autoCapitalize="none"
                spellCheck={false}
                placeholder="Sua matrícula"
                disabled={submitting}
              />
            </label>

            <div className="login-field">
              <label htmlFor="login-password">Senha</label>
              <span className="login-password">
              <input
                id="login-password"
                type={passwordVisible ? 'text' : 'password'}
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                autoComplete="current-password"
                disabled={submitting}
              />
              <button type="button" className="login-password__toggle" aria-label={passwordVisible ? 'Ocultar senha' : 'Mostrar senha'} aria-pressed={passwordVisible} disabled={submitting} onClick={() => setPasswordVisible(current => !current)}>{passwordVisible ? 'Ocultar' : 'Mostrar'}</button>
              </span>
            </div>

            {message ? <p className="feedback feedback--success">{message}</p> : null}
            {error ? <p className="feedback feedback--error" role="alert">{error}</p> : null}

            <button className="primary-button" type="submit" disabled={submitting}>
              {submitting ? 'Entrando…' : 'Entrar'}
            </button>

            <button
              className="auth-link-button"
              type="button"
              disabled={submitting}
              onClick={() => {
                clearFeedback()
                setRecoveryRegistration(registration)
                setRecoveryReference('')
                setView('recovery')
              }}
            >
              Esqueci minha senha
            </button>
          </form>
        ) : null}

        {view === 'first-access' ? (
          <form className="auth-form" onSubmit={submitFirstAccess}>
            <div className="first-access-summary">
              Primeiro acesso da matrícula <strong>{firstAccessRegistration}</strong>
            </div>

            <label>
              Nova senha
              <input
                type="password"
                value={newPassword}
                onChange={(event) => setNewPassword(event.target.value)}
                autoComplete="new-password"
                disabled={submitting}
              />
            </label>

            <label>
              Confirmar nova senha
              <input
                type="password"
                value={confirmation}
                onChange={(event) => setConfirmation(event.target.value)}
                autoComplete="new-password"
                disabled={submitting}
              />
            </label>

            <p className="password-rule">
              Mínimo de 12 caracteres, com maiúscula, minúscula e número.
            </p>

            {error ? <p className="feedback feedback--error">{error}</p> : null}

            <div className="auth-actions">
              <button
                className="secondary-button"
                type="button"
                disabled={submitting}
                onClick={() => {
                  setView('login')
                  setChangeToken('')
                  setError('')
                }}
              >
                Voltar
              </button>

              <button className="primary-button" type="submit" disabled={submitting}>
                {submitting ? 'Salvando…' : 'Definir nova senha'}
              </button>
            </div>
          </form>
        ) : null}

        {view === 'recovery' ? (
          <form className="auth-form" onSubmit={submitRecovery}>
            <div className="first-access-summary">
              Registre a solicitação para que o TI da empresa valide sua identidade e defina uma senha temporária.
            </div>

            <label>
              Matrícula
              <input
                value={recoveryRegistration}
                onChange={(event) => setRecoveryRegistration(event.target.value)}
                autoComplete="username"
                disabled={submitting || Boolean(recoveryReference)}
                autoFocus
              />
            </label>

            {message ? <p className="feedback feedback--success">{message}</p> : null}
            {recoveryReference ? (
              <div className="recovery-reference">
                <span>Referência da solicitação</span>
                <strong>{recoveryReference}</strong>
              </div>
            ) : null}
            {error ? <p className="feedback feedback--error">{error}</p> : null}

            <div className="auth-actions">
              <button
                className="secondary-button"
                type="button"
                disabled={submitting}
                onClick={() => {
                  setView('login')
                  setError('')
                  setMessage('')
                  setRecoveryReference('')
                }}
              >
                Voltar
              </button>
              {!recoveryReference ? (
                <button className="primary-button" type="submit" disabled={submitting}>
                  {submitting ? 'Registrando…' : 'Solicitar recuperação'}
                </button>
              ) : null}
            </div>
          </form>
        ) : null}

        <footer className="auth-footer">
          <button
            type="button"
            className="login-connection-toggle"
            aria-label={showConnection ? 'Ocultar configuração de conexão' : 'Configurar conexão'}
            title={showConnection ? 'Ocultar configuração de conexão' : 'Configurar conexão'}
            aria-expanded={showConnection}
            onClick={() => setShowConnection((current) => !current)}
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true">
              <path d="M4 7h8m4 0h4M4 17h3m4 0h9" />
              <circle cx="14" cy="7" r="2" /><circle cx="9" cy="17" r="2" />
            </svg>
          </button>
        </footer>

        {showConnection ? (
          <div>
          <p className="login-connection-versions">Aplicativo {APP_RELEASE_VERSION} · API compatível {API_COMPATIBLE_RELEASE}</p>
          <ApiConnectionPanel
            compact
            onSaved={() => {
              setShowConnection(false)
              setMessage('Conexão validada. Informe suas credenciais.')
              if (view === 'connection-error') setView('startup')
            }}
          />
          </div>
        ) : null}
      </section>
      </div>
    </main>
  )
}
