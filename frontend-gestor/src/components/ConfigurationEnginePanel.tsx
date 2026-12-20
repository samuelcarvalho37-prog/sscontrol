import { useCallback, useEffect, useMemo, useState } from 'react'
import { CheckIcon, RefreshIcon, SettingsIcon, ShieldIcon } from './Icons'
import {
  getConfigurationEngineState,
  listConfigurationVersions,
  publishConfigurationDraft,
  rollbackConfiguration,
  saveConfigurationDraft,
  updateAdminWorkflowPolicy,
  validateConfiguration,
} from '../services/api/admin'
import { isGestorAuthenticationError } from '../services/api/gestor'
import type {
  ConfigurationDefinition,
  ConfigurationEngineState,
  ConfigurationValidation,
  ConfigurationValue,
  ConfigurationVersion,
} from '../types/admin'

interface ConfigurationEnginePanelProps {
  onSessionExpired: () => void
}

const GROUP_LABELS: Record<ConfigurationDefinition['grupo'], string> = {
  OPERACAO: 'Operação e manutenção',
  EVIDENCIAS: 'Evidências',
  WORKFLOW: 'Validação técnica',
  INDICADORES: 'Indicadores e metas',
}

const CONFIG_OPTION_LABELS: Record<string, string> = {
  OBRIGATORIA: 'Obrigatória',
  DECISAO_EXECUTOR: 'Decisão do executor',
  SEM_PARADA: 'Sem parada',
}

const IMMEDIATE_POLICY_KEYS = new Set([
  'workflow.tecnico.politica_validacao_padrao',
  'workflow.tecnico.exige_segregacao_padrao',
  'workflow.tecnico.assinaturas_padrao',
])

const PROTECTED_KEY_LABELS: Record<string, string> = {
  'versão': 'Versão de lançamento',
  'versão da aplicação': 'Versão do aplicativo',
  'versão da API': 'Versão da API',
  'versão do banco': 'Versão do banco de dados',
  'versão do contrato': 'Versão do contrato',
  'versão do frontend': 'Versão do frontend',
  ambiente: 'Ambiente',
  autenticação: 'Autenticação e sessões',
  'matriz de permissões': 'Matriz de permissões',
  'regra do horímetro': 'Regra do horímetro',
  'workflow técnico': 'Fluxo técnico',
  'schema do motor': 'Estrutura do motor de configuração',
  'snapshot de execução': 'Configuração publicada',
  'release.version': 'Versão de lançamento',
  'app.version': 'Versão do aplicativo',
  'api.version': 'Integração do sistema',
  'schema.version': 'Estrutura de dados',
  'contract.version': 'Contrato de integração',
  'frontend.version': 'Interface administrativa',
  'app.environment': 'Ambiente',
  'auth.schema.version': 'Segurança de acesso',
  'permissions.matrix.capabilities.v1': 'Matriz de permissões',
  'horimetro.regra': 'Regra de horímetro',
  'workflow.tecnico.schema.version': 'Fluxo técnico',
  'configuration.engine.schema.version': 'Motor de configuração',
  'configuration.runtime.snapshot.v1': 'Configuração publicada',
}

function configOptionLabel(value: string): string {
  return CONFIG_OPTION_LABELS[value] ?? value.replaceAll('_', ' ')
}

function formatDate(value?: string): string {
  if (!value) return 'Ainda não publicada'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' }).format(date)
}

function shortHash(value?: string): string {
  if (!value) return 'padrão protegido'
  return `${value.slice(0, 10)}…${value.slice(-6)}`
}

function sameConfiguration(
  left: Record<string, ConfigurationValue>,
  right: Record<string, ConfigurationValue>,
): boolean {
  return JSON.stringify(left) === JSON.stringify(right)
}

export function ConfigurationEnginePanel({ onSessionExpired }: ConfigurationEnginePanelProps) {
  const [engine, setEngine] = useState<ConfigurationEngineState | null>(null)
  const [versions, setVersions] = useState<ConfigurationVersion[]>([])
  const [values, setValues] = useState<Record<string, ConfigurationValue>>({})
  const [validation, setValidation] = useState<ConfigurationValidation | null>(null)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [persistedSegregation, setPersistedSegregation] = useState(false)

  const load = useCallback(async (signal?: AbortSignal) => {
    const [state, history] = await Promise.all([
      getConfigurationEngineState(signal),
      listConfigurationVersions(signal),
    ])
    setEngine(state)
    setPersistedSegregation(state.ativa.configuracao['workflow.tecnico.exige_segregacao_padrao'] === true)
    setVersions(history)
    setValues(state.rascunho?.configuracao ?? state.ativa.configuracao)
    setValidation(state.rascunho?.validacao ?? null)
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    setLoading(true)
    void load(controller.signal)
      .catch((cause) => {
        if (cause instanceof DOMException && cause.name === 'AbortError') return
        if (isGestorAuthenticationError(cause)) return onSessionExpired()
        setError(cause instanceof Error ? cause.message : 'Não foi possível carregar o motor.')
      })
      .finally(() => setLoading(false))
    return () => controller.abort()
  }, [load, onSessionExpired])

  const savedValues = engine?.rascunho?.configuracao ?? engine?.ativa.configuracao ?? {}
  const dirty = !sameConfiguration(values, savedValues)
  const changedKeys = useMemo(() => {
    if (!engine) return []
    return engine.catalogo.filter((definition) => !IMMEDIATE_POLICY_KEYS.has(definition.chave)).filter((definition) => (
      values[definition.chave] !== engine.ativa.configuracao[definition.chave]
    ))
  }, [engine, values])

  function handleFailure(cause: unknown, fallback: string) {
    if (isGestorAuthenticationError(cause)) {
      onSessionExpired()
      return
    }
    setError(cause instanceof Error ? cause.message : fallback)
  }

  async function refresh(message?: string) {
    setBusy('refresh')
    setError('')
    try {
      await load()
      if (message) setNotice(message)
    } catch (cause) {
      handleFailure(cause, 'Não foi possível atualizar o motor.')
    } finally {
      setBusy('')
    }
  }

  async function saveDraft() {
    if (!engine) return
    setBusy('save')
    setError('')
    setNotice('')
    try {
      const draft = await saveConfigurationDraft(values, engine.ativa.id)
      setEngine({ ...engine, rascunho: draft })
      setValues(draft.configuracao)
      setValidation(draft.validacao)
      setNotice(draft.validacao.valido
        ? 'Rascunho salvo e isolado do ambiente ativo.'
        : 'Rascunho salvo, mas ainda possui erros de validação.')
    } catch (cause) {
      handleFailure(cause, 'Não foi possível salvar o rascunho.')
    } finally {
      setBusy('')
    }
  }

  async function validate() {
    setBusy('validate')
    setError('')
    setNotice('')
    try {
      const result = await validateConfiguration(values)
      setValidation(result)
      setNotice(result.valido
        ? 'Validação concluída: tipos, limites, lista branca e integridade aprovados.'
        : `${result.erros.length} problema(s) impedem a publicação.`)
    } catch (cause) {
      handleFailure(cause, 'Não foi possível validar a configuração.')
    } finally {
      setBusy('')
    }
  }

  async function publish() {
    if (!engine?.rascunho || dirty || !validation?.valido) return
    if (!window.confirm(`Publicar ${changedKeys.length} alteração(ões) no ambiente ativo?`)) return
    setBusy('publish')
    setError('')
    try {
      const result = await publishConfigurationDraft(engine.rascunho.id)
      await refresh(result.aviso || `Versão ${result.ativa.numero} publicada com integridade validada.`)
    } catch (cause) {
      handleFailure(cause, 'Não foi possível publicar o rascunho.')
    } finally {
      setBusy('')
    }
  }

  async function applyWorkflowPolicy() {
    if (!engine) return
    const segregationWillBeDisabled = persistedSegregation && engine.ativa.configuracao['workflow.tecnico.exige_segregacao_padrao'] !== true
    let motivo = ''
    if (segregationWillBeDisabled) {
      if (!window.confirm('Desligar a segregação permite que o executor assine a própria liberação. Deseja continuar?')) return
      motivo = window.prompt('Informe o motivo da mudança (mínimo 8 caracteres).')?.trim() ?? ''
      if (motivo.length < 8) {
        setError('Informe um motivo de pelo menos 8 caracteres para desligar a segregação.')
        return
      }
    }
    setBusy('workflow-policy')
    setError('')
    setNotice('')
    try {
      const result = await updateAdminWorkflowPolicy({
        politica_validacao: String(engine.ativa.configuracao['workflow.tecnico.politica_validacao_padrao'] ?? 'QUALIDADE_OU_SEGURANCA') as 'QUALIDADE_OU_SEGURANCA' | 'QUALIDADE' | 'SEGURANCA' | 'QUALIDADE_E_SEGURANCA',
        exige_segregacao: engine.ativa.configuracao['workflow.tecnico.exige_segregacao_padrao'] === true,
        assinaturas_exigidas: Number(engine.ativa.configuracao['workflow.tecnico.assinaturas_padrao'] ?? 1),
        ...(motivo ? { motivo } : {}),
      })
      await load()
      setNotice(result.updated ? 'Política aplicada imediatamente. O fluxo não depende de publicação do motor.' : 'A política selecionada já está ativa.')
    } catch (cause) {
      handleFailure(cause, 'Não foi possível aplicar a política operacional.')
    } finally {
      setBusy('')
    }
  }

  async function rollback(version: ConfigurationVersion) {
    if (!engine || version.status === 'ATIVA') return
    const reason = window.prompt(`Motivo para restaurar a versão ${version.numero}:`, '')?.trim() ?? ''
    if (!reason) return
    if (reason.length < 10) {
      setError('O motivo do rollback deve ter pelo menos 10 caracteres.')
      return
    }
    setBusy(`rollback:${version.id}`)
    setError('')
    try {
      const result = await rollbackConfiguration(version.id, engine.ativa.id, reason)
      await refresh(result.aviso || `Rollback concluído como nova versão ${result.ativa.numero}.`)
    } catch (cause) {
      handleFailure(cause, 'Não foi possível concluir o rollback.')
    } finally {
      setBusy('')
    }
  }

  function updateValue(definition: ConfigurationDefinition, raw: string | boolean) {
    let next: ConfigurationValue = raw
    if (definition.tipo === 'INTEIRO') next = Math.floor(Number(raw))
    if (definition.tipo === 'NUMERO') next = Number(raw)
    setValues((current) => ({ ...current, [definition.chave]: next }))
    setValidation(null)
    setNotice('')
  }

  if (loading) return <div className="config-engine-loading">Carregando Motor de Configuração…</div>
  if (!engine) return <div className="dashboard-error"><strong>Motor indisponível.</strong><span>{error}</span></div>

  const editableCatalog = engine.catalogo.filter((item) => !IMMEDIATE_POLICY_KEYS.has(item.chave))
  const groups = Array.from(new Set(editableCatalog.map((item) => item.grupo)))

  return (
    <section className="config-engine" role="tabpanel">
      <header className="config-engine__hero">
        <div>
          <span className="eyebrow">CONFIGURAÇÃO OPERACIONAL</span>
          <h2>Política de validação</h2>
          <p>A Plataforma define módulos e limites do plano. O TI escolhe validação e segregação aqui; essas escolhas entram em vigor imediatamente, sem publicar uma versão.</p>
        </div>
        <button className="icon-text-button" type="button" disabled={Boolean(busy)} onClick={() => void refresh('Motor atualizado.') }>
          <RefreshIcon /> Atualizar
        </button>
      </header>

      <section className="config-engine__workflow-policy" aria-labelledby="workflow-policy-title">
        <div>
          <span className="eyebrow">APLICAÇÃO IMEDIATA</span>
          <h3 id="workflow-policy-title">Quem valida e quantas assinaturas são necessárias</h3>
          <p>Assinantes são definidos pelos cargos técnicos ativos com “Pode assinar” em Equipes técnicas. A política abaixo passa a valer ao aplicar.</p>
        </div>
        <label>Áreas de validação
          <select value={String(engine.ativa.configuracao['workflow.tecnico.politica_validacao_padrao'] ?? 'QUALIDADE_OU_SEGURANCA')} onChange={(event) => setEngine({ ...engine, ativa: { ...engine.ativa, configuracao: { ...engine.ativa.configuracao, 'workflow.tecnico.politica_validacao_padrao': event.target.value } } })}>
            <option value="QUALIDADE_OU_SEGURANCA">Qualidade ou Segurança</option>
            <option value="QUALIDADE">Somente Qualidade</option>
            <option value="SEGURANCA">Somente Segurança</option>
            <option value="QUALIDADE_E_SEGURANCA">Qualidade e Segurança</option>
          </select>
        </label>
        <label>Assinaturas padrão
          <select value={String(engine.ativa.configuracao['workflow.tecnico.assinaturas_padrao'] ?? 1)} onChange={(event) => setEngine({ ...engine, ativa: { ...engine.ativa, configuracao: { ...engine.ativa.configuracao, 'workflow.tecnico.assinaturas_padrao': Number(event.target.value) } } })}>
            {[1, 2, 3, 4, 5].map((count) => <option value={count} key={count}>{count}</option>)}
          </select>
        </label>
        <small className="config-engine__policy-note">Quando a OS exigir áreas específicas, a quantidade de assinaturas segue as áreas validadoras configuradas para aquela ordem.</small>
        <label className="config-engine__segregation">
          <input type="checkbox" checked={engine.ativa.configuracao['workflow.tecnico.exige_segregacao_padrao'] === true} onChange={(event) => setEngine({ ...engine, ativa: { ...engine.ativa, configuracao: { ...engine.ativa.configuracao, 'workflow.tecnico.exige_segregacao_padrao': event.target.checked } } })} />
          Impedir que o executor assine a própria liberação
        </label>
        <button className="primary-button" type="button" disabled={Boolean(busy)} onClick={() => void applyWorkflowPolicy()}>{busy === 'workflow-policy' ? 'Aplicando…' : 'Aplicar agora'}</button>
      </section>

      {error ? <div className="dashboard-error" role="alert"><strong>Operação bloqueada.</strong><span>{error}</span></div> : null}
      {notice ? <div className="dashboard-notice" role="status">{notice}</div> : null}

      <details className="config-engine__legacy">
        <summary>Outros parâmetros operacionais e histórico versionado</summary>
        <p>Este histórico é mantido para compatibilidade e rastreabilidade. Ele não controla módulos, planos, acesso dos perfis nem a política imediata de validação.</p>
      <div className="config-engine__status-grid">
        <article><span>Versão ativa</span><strong>{engine.ativa.numero ? `v${engine.ativa.numero}` : 'Padrão seguro'}</strong><small>{formatDate(engine.ativa.publicado_em)}</small></article>
        <article><span>Integridade</span><strong className="config-integrity"><ShieldIcon /> {engine.ativa.integridade}</strong><small>{shortHash(engine.ativa.hash_sha256)}</small></article>
        <article><span>Rascunho</span><strong>{engine.rascunho ? 'Em edição' : 'Nenhum'}</strong><small>{engine.rascunho ? formatDate(engine.rascunho.atualizado_em) : 'Runtime isolado'}</small></article>
        <article><span>Impacto preparado</span><strong>{changedKeys.length}</strong><small>parâmetro(s) diferente(s)</small></article>
      </div>

      <div className="config-engine__layout">
        <section className="config-editor">
          <div className="config-protected-notice">
            <ShieldIcon />
            <span><strong>Núcleo protegido</strong><small>Autenticação, versões da aplicação, schema, permissões, hashes e catálogo de checklist não podem ser alterados aqui.</small></span>
          </div>

          {groups.map((group) => (
            <section className="config-group" key={group}>
              <header><span>{GROUP_LABELS[group]}</span><small>{editableCatalog.filter((item) => item.grupo === group).length} {editableCatalog.filter((item) => item.grupo === group).length === 1 ? 'controle' : 'controles'}</small></header>
              <div className="config-fields">
                {editableCatalog.filter((item) => item.grupo === group).map((definition) => {
                  const issue = validation?.erros.find((item) => item.chave === definition.chave)
                  return (
                    <label className={issue ? 'config-field is-invalid' : 'config-field'} key={definition.chave}>
                      <span><strong>{definition.nome}</strong><small>{definition.descricao}</small></span>
                      {definition.tipo === 'BOOLEANO' ? (
                        <span className="permission-switch">
                          <input type="checkbox" checked={Boolean(values[definition.chave])} onChange={(event) => updateValue(definition, event.target.checked)} />
                          <i aria-hidden="true" />
                        </span>
                      ) : definition.tipo === 'ENUM' ? (
                        <select value={String(values[definition.chave] ?? definition.padrao)} onChange={(event) => updateValue(definition, event.target.value)}>
                          {definition.opcoes?.map((option) => <option key={option} value={option}>{configOptionLabel(option)}</option>)}
                        </select>
                      ) : (
                        <span className="config-number-input">
                          <input
                            type="number"
                            min={definition.minimo}
                            max={definition.maximo}
                            step={definition.tipo === 'INTEIRO' ? 1 : 0.1}
                            value={Number(values[definition.chave] ?? definition.padrao)}
                            onChange={(event) => updateValue(definition, event.target.value)}
                          />
                          {definition.unidade ? <i>{definition.unidade}</i> : null}
                        </span>
                      )}
                      {issue ? <em>{issue.mensagem}</em> : null}
                    </label>
                  )
                })}
              </div>
            </section>
          ))}

          <footer className="config-actions">
            <span>{dirty ? 'Alterações ainda não salvas.' : validation?.valido ? 'Rascunho validado e pronto.' : 'Salve ou valide antes de publicar.'}</span>
            <button type="button" disabled={Boolean(busy) || !dirty} onClick={() => void saveDraft()}>{busy === 'save' ? 'Salvando…' : 'Salvar rascunho'}</button>
            <button type="button" disabled={Boolean(busy)} onClick={() => void validate()}><CheckIcon /> {busy === 'validate' ? 'Validando…' : 'Validar'}</button>
            <button className="primary-button" type="button" disabled={Boolean(busy) || dirty || !engine.rascunho || !validation?.valido || changedKeys.length === 0} onClick={() => void publish()}>
              {busy === 'publish' ? 'Publicando…' : 'Publicar versão'}
            </button>
          </footer>
        </section>

        <aside className="config-sidebar">
          <section>
            <header><SettingsIcon /><span><strong>Alterações preparadas</strong><small>Comparadas com a versão ativa</small></span></header>
            {changedKeys.length ? changedKeys.map((definition) => (
              <article className="config-change" key={definition.chave}>
                <strong>{definition.nome}</strong>
                <small>{String(engine.ativa.configuracao[definition.chave])} → {String(values[definition.chave])}</small>
              </article>
            )) : <p className="config-empty">Nenhuma diferença no rascunho.</p>}
          </section>

          <section>
            <header><ShieldIcon /><span><strong>Chaves bloqueadas</strong><small>{engine.protegidas.length} controles estruturais</small></span></header>
            <div className="config-protected-keys">{engine.protegidas.map((key) => <span key={key} title={key}>{PROTECTED_KEY_LABELS[key] ?? key}</span>)}</div>
          </section>

          <section>
            <header><RefreshIcon /><span><strong>Histórico imutável</strong><small>Rollback gera uma nova versão</small></span></header>
            <div className="config-version-list">
              {versions.length ? versions.map((version) => (
                <article key={version.id}>
                  <span><strong>v{version.numero}</strong><small>{version.origem === 'ROLLBACK' ? 'Rollback' : 'Publicação'} · {formatDate(version.criado_em)}</small><code>{shortHash(version.hash_sha256)}</code></span>
                  {version.status === 'ATIVA'
                    ? <b>Ativa</b>
                    : <button type="button" disabled={Boolean(busy)} onClick={() => void rollback(version)}>{busy === `rollback:${version.id}` ? 'Restaurando…' : 'Restaurar'}</button>}
                </article>
              )) : <p className="config-empty">A primeira publicação criará a versão 1.</p>}
            </div>
          </section>
        </aside>
      </div>
      </details>
    </section>
  )
}
