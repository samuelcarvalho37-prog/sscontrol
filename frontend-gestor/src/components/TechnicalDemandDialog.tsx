import { useEffect, useState } from 'react'
import { awaitsPostInterventionCompletion } from './postInterventionPolicy'
import { useDialogFocus } from '../hooks/useDialogFocus'
import { operationalLabel } from '../../../frontend/src/components/operationalLabels'
import {
  decideGestorTechnicalDemand,
  getGestorChecklistModelDetail,
  isGestorAuthenticationError,
  validateGestorTechnicalDemand,
} from '../services/api/gestor'
import type {
  GestorChecklistModelDetail,
  GestorTechnicalContext,
  GestorTechnicalDemand,
} from '../types/gestor'
import {
  CheckIcon,
  ChecklistIcon,
  ChevronRightIcon,
  ShieldIcon,
  ValidationIcon,
} from './Icons'

interface TechnicalDemandDialogProps {
  demand: GestorTechnicalDemand
  context: GestorTechnicalContext
  onClose: () => void
  onProgress: (message: string) => Promise<void>
  onChanged: (message: string) => Promise<void>
  onSessionExpired: () => void
}

function upper(value: unknown): string {
  return String(value ?? '').trim().toLocaleUpperCase('pt-BR')
}

function humanize(value: unknown): string {
  const knownLabel = operationalLabel(value)
  if (knownLabel) return knownLabel
  const normalized = String(value ?? '')
    .trim()
    .replaceAll('_', ' ')
    .toLocaleLowerCase('pt-BR')
  return normalized
    ? normalized.charAt(0).toLocaleUpperCase('pt-BR') + normalized.slice(1)
    : 'Não informado'
}

function isChecklist(demand: GestorTechnicalDemand): boolean {
  return ['CHECKLIST_MODELO', 'PLANO_CHECKLIST'].includes(
    upper(demand.entidade_tipo),
  )
}

function policyLabel(value?: string): string {
  const labels: Record<string, string> = {
    QUALIDADE_OU_SEGURANCA: 'Qualidade ou Segurança',
    QUALIDADE: 'Somente Qualidade',
    SEGURANCA: 'Somente Segurança',
    QUALIDADE_E_SEGURANCA: 'Qualidade e Segurança',
    PERSONALIZADA: 'Validador autorizado',
  }
  return labels[upper(value)] || 'Filtro técnico'
}

function pendingValidatorLabel(value?: string): string {
  const labels: Record<string, string> = {
    QUALIDADE: 'Qualidade validará esta liberação.',
    SEGURANCA: 'Segurança validará esta liberação.',
    QUALIDADE_OU_SEGURANCA:
      'Qualidade ou Segurança poderá validar esta liberação.',
    QUALIDADE_E_SEGURANCA:
      'Qualidade e Segurança precisarão validar esta liberação.',
  }
  return labels[upper(value)] || 'As áreas validadoras configuradas validarão esta liberação.'
}

export function TechnicalDemandDialog({
  demand,
  context,
  onClose,
  onProgress,
  onChanged,
  onSessionExpired,
}: TechnicalDemandDialogProps) {
  const [detail, setDetail] = useState<GestorChecklistModelDetail | null>(null)
  const [showAllItems, setShowAllItems] = useState(false)
  const [returning, setReturning] = useState(false)
  const [opinion, setOpinion] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [loadingDetail, setLoadingDetail] = useState(false)
  const [error, setError] = useState('')
  const [attestationConfirmed, setAttestationConfirmed] = useState(false)
  const dialogRef = useDialogFocus(onClose, submitting)

  useEffect(() => {
    if (!isChecklist(demand) || !demand.entidade_id) return
    const controller = new AbortController()
    setLoadingDetail(true)
    void getGestorChecklistModelDetail(demand.entidade_id, controller.signal)
      .then(setDetail)
      .catch((cause: unknown) => {
        if (controller.signal.aborted) return
        if (isGestorAuthenticationError(cause)) {
          onSessionExpired()
          return
        }
        setError(
          cause instanceof Error
            ? cause.message
            : 'Não foi possível abrir o conteúdo do checklist.',
        )
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoadingDetail(false)
      })
    return () => controller.abort()
  }, [demand, onSessionExpired])

  const requiredAreaSignatures = Array.isArray(demand.areas_validadoras)
    ? demand.areas_validadoras.filter(area => area.necessaria !== false).length
    : 0
  const required = requiredAreaSignatures || Math.max(1, Number(demand.assinaturas_necessarias ?? 1))
  const completed = Math.max(0, Number(demand.assinaturas_realizadas ?? 0))
  const pending = Math.max(0, required - completed)
  const visibleItems = showAllItems ? detail?.itens : detail?.itens.slice(0, 4)
  const awaitingPostInterventionExecution = awaitsPostInterventionCompletion(demand)
  const isPostInterventionRelease =
    upper(demand.tipo) === 'POST_INTERVENTION_RELEASE'
  const isInitialWorkOrderValidation = upper(demand.tipo) === 'WORK_ORDER_VALIDATION'
  const areaCode = upper(context.identidade.area_codigo)
  const areaName = upper(context.identidade.area_nome)
  const isQuality = areaCode.includes('QUAL') || areaName.includes('QUAL')
  const isSafety =
    areaCode.includes('SEG') ||
    areaName.includes('SEGUR') ||
    areaName.includes('SAUDE')
  const requiresAreaAttestation =
    isPostInterventionRelease && (isQuality || isSafety)
  const areaAttestation = isQuality
    ? 'Confirmo que todas as Boas Práticas de Fabricação aplicáveis foram verificadas e que a intervenção foi executada de maneira correta.'
    : 'Confirmo que as possíveis causas e controles de segurança foram verificados e que não há risco residual impeditivo para a operação.'
  const missingOpinion = opinion.trim().length < 5
  const missingAttestation = !returning && requiresAreaAttestation && !attestationConfirmed
  let actionGuidance = ''
  if (!context.pode_validar) {
    actionGuidance = 'Seu perfil tem acesso de acompanhamento. Apenas as áreas validadoras podem assinar.'
  } else if (!awaitingPostInterventionExecution) {
    if (missingOpinion) {
      actionGuidance = returning
        ? 'Descreva a correção necessária no campo acima (mínimo de 5 caracteres).'
        : 'Preencha o parecer técnico no campo acima (mínimo de 5 caracteres).'
    }
    if (missingAttestation) {
      const attestationGuidance = isQuality
        ? 'Confirme a verificação das BPF.'
        : 'Confirme a verificação dos riscos de segurança.'
      actionGuidance = [actionGuidance, attestationGuidance].filter(Boolean).join(' ')
    }
  }
  const conclusionPreview =
    awaitingPostInterventionExecution
      ? 'A OS ainda aguarda a conclusão técnica da execução antes de receber as assinaturas finais.'
      : pending > 1
      ? `Após esta assinatura, ainda será necessária a validação de ${pending - 1} área(s) antes da conclusão da OS.`
      : 'Após esta assinatura, a OS será concluída e o registro permanecerá disponível para auditoria.'

  function fail(cause: unknown, fallback: string) {
    if (isGestorAuthenticationError(cause)) {
      onSessionExpired()
      return
    }
    setError(cause instanceof Error ? cause.message : fallback)
  }

  async function approve() {
    if (!context.pode_validar) {
      setError('Seu perfil é de acompanhamento e não possui permissão para assinar.')
      return
    }
    if (awaitingPostInterventionExecution) {
      setError('A liberação pós-intervenção estará disponível após a conclusão técnica da OS.')
      return
    }
    if (missingOpinion) {
      setError('Registre um parecer técnico objetivo.')
      return
    }
    if (requiresAreaAttestation && !attestationConfirmed) {
      setError('Confirme a declaração obrigatória da sua área antes de validar a ocorrência.')
      return
    }
    if (detail && detail.itens.length === 0) {
      setError('Este checklist não possui etapas. Solicite a correção ao Administrador.')
      return
    }
    setSubmitting(true)
    setError('')
    try {
      const result = await validateGestorTechnicalDemand(
        demand.id,
        requiresAreaAttestation
          ? `Validação 100% — ${areaAttestation}\n\nParecer: ${opinion.trim()}`
          : opinion.trim(),
      )
      if (result.completed) {
        await onChanged(
          isPostInterventionRelease
            ? 'Validação final registrada. A OS foi concluída e preservada para auditoria.'
            : isInitialWorkOrderValidation || upper(demand.entidade_tipo) === 'ORDEM_SERVICO_RASCUNHO'
            ? 'Documento assinado e liberado para o Operador.'
            : 'Documento assinado e aprovado.',
        )
        return
      }
      await onProgress(
        `Assinatura permanente registrada. Falta ${result.assinaturas_pendentes ?? 1} assinatura.`,
      )
      onClose()
    } catch (cause) {
      fail(cause, 'Não foi possível assinar e aprovar o documento.')
    } finally {
      setSubmitting(false)
    }
  }

  async function requestCorrection() {
    if (awaitingPostInterventionExecution || !context.pode_validar) return
    if (missingOpinion) {
      setError('Explique o ajuste que o Administrador precisa fazer.')
      return
    }
    setSubmitting(true)
    setError('')
    try {
      await decideGestorTechnicalDemand(
        demand.id,
        'DEVOLVER_ADMIN',
        opinion.trim(),
      )
      await onChanged('Documento devolvido ao Administrador para correção.')
    } catch (cause) {
      fail(cause, 'Não foi possível solicitar a correção.')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="review-overlay validation-gate-overlay" role="presentation">
      <section
        ref={dialogRef}
        className="review-dialog validation-gate-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="validation-gate-title"
      >
        <header>
          <div>
            <span className="eyebrow">
              {isInitialWorkOrderValidation ? 'VALIDAÇÃO INICIAL DA OS' : 'VALIDAÇÃO TÉCNICA'} · {context.identidade.area_nome}
            </span>
            <h2 id="validation-gate-title">{demand.titulo}</h2>
            <p>
              {demand.ordem_codigo || `${humanize(demand.entidade_tipo)} · ${demand.entidade_id}`}
              {demand.ativo_tag ? ` · ${demand.ativo_tag}` : ''}
              {demand.ativo_nome ? ` · ${demand.ativo_nome}` : ''}
            </p>
          </div>
          <button type="button" disabled={submitting} onClick={onClose} aria-label="Fechar">×</button>
        </header>

        <div className="validation-gate-dialog__body">
          <section className="validation-gate-summary">
            <span><ShieldIcon /></span>
            <div>
              <small>O ADMINISTRADOR SOLICITOU</small>
              <strong>{demand.descricao || 'Revise o documento e confirme se ele pode seguir.'}</strong>
              <p>{humanize(demand.prioridade)} · {policyLabel(demand.politica_assinatura)}</p>
            </div>
          </section>

          <section className="validation-gate-progress">
            <header>
              <strong>Assinaturas desta versão</strong>
              <span>{completed}/{required}</span>
            </header>
            <div>
              {(demand.areas_validadoras || []).map((area) => (
                <article className={area.assinada || area.necessaria === false ? 'is-complete' : ''} key={area.id}>
                  {area.assinada || area.necessaria === false ? <CheckIcon /> : <ShieldIcon />}
                  <span>
                    <strong>{area.nome || humanize(area.codigo)}</strong>
                    <small>
                      {area.assinada
                        ? 'Assinatura registrada'
                        : area.necessaria === false
                          ? 'Assinatura alternativa não necessária'
                          : 'Aguardando assinatura'}
                    </small>
                  </span>
                </article>
              ))}
              {!demand.areas_validadoras?.length ? (
                <article>
                  <ShieldIcon />
                  <span>
                    <strong>{policyLabel(demand.politica_assinatura)}</strong>
                    <small>{pending} assinatura(s) pendente(s)</small>
                  </span>
                </article>
              ) : null}
            </div>
          </section>

          {isPostInterventionRelease ? (
            <section className="validation-gate-progress" aria-label="Histórico da validação pós-intervenção">
              <header>
                <strong>Histórico da validação</strong>
                <span>{humanize(demand.status)}</span>
              </header>
              <div>
                {(demand.historico ?? []).map((event, index) => (
                  <article key={`${event.acao}-${event.ocorrido_em}-${index}`}>
                    <span>
                      <strong>{humanize(event.acao)}{event.decisao ? ` · ${humanize(event.decisao)}` : ''}</strong>
                      <small>
                        {event.usuario || 'Usuário do fluxo'} · {new Date(event.ocorrido_em).toLocaleString('pt-BR')}
                        {event.motivo ? ` · ${event.motivo}` : ''}
                      </small>
                    </span>
                  </article>
                ))}
                {!demand.historico?.length ? (
                  <article><span><small>Não há eventos anteriores registrados.</small></span></article>
                ) : null}
              </div>
            </section>
          ) : null}

          {awaitingPostInterventionExecution ? (
            <div className="feedback feedback--info" role="status">
              Aguardando a conclusão técnica da OS. Após o técnico concluir checklist,
              evidências e relatório, {pendingValidatorLabel(demand.politica_assinatura)}
            </div>
          ) : null}

          {isPostInterventionRelease ? (
            <section className="validation-gate-conclusion">
              <header>
                <span><ValidationIcon /></span>
                <div>
                  <small>PRÉVIA DA CONCLUSÃO</small>
                  <strong>Liberação pós-intervenção da OS</strong>
                </div>
              </header>
              <p>{conclusionPreview}</p>
              <ul>
                <li>
                  {awaitingPostInterventionExecution
                    ? 'O técnico precisa concluir checklist, evidências e relatório da execução.'
                    : 'Execução técnica, checklist e evidências já foram registrados.'}
                </li>
                <li>
                  {isQuality
                    ? 'Qualidade valida as BPF aplicáveis.'
                    : isSafety
                      ? 'Segurança valida causas, controles e risco residual.'
                      : 'As áreas exigidas precisam registrar as assinaturas pendentes.'}
                </li>
              </ul>
            </section>
          ) : null}

          {isChecklist(demand) ? (
            <section className="validation-gate-checklist">
              <header>
                <span><ChecklistIcon /></span>
                <div>
                  <small>CONTEÚDO PARA CONFERÊNCIA</small>
                  <strong>{detail?.plano.nome || demand.titulo}</strong>
                  <p>
                    {loadingDetail
                      ? 'Carregando etapas…'
                      : `${detail?.itens.length ?? 0} etapa(s) · revisão ${detail?.plano.revisao ?? 1}`}
                  </p>
                </div>
              </header>
              <div>
                {visibleItems?.map((item, index) => (
                  <article key={item.id}>
                    <b>{String(item.ordem ?? index + 1).padStart(2, '0')}</b>
                    <span>
                      <strong>{item.titulo || 'Etapa sem título'}</strong>
                      <small>
                        {humanize(item.tipo_resposta)}
                        {upper(item.evidencia_obrigatoria) === 'SIM'
                          ? ' · evidência obrigatória'
                          : ''}
                      </small>
                    </span>
                  </article>
                ))}
              </div>
              {(detail?.itens.length ?? 0) > 4 ? (
                <button type="button" onClick={() => setShowAllItems((value) => !value)}>
                  {showAllItems ? 'Mostrar resumo' : `Ver todas as ${detail?.itens.length} etapas`}
                </button>
              ) : null}
            </section>
          ) : null}

          {!awaitingPostInterventionExecution ? <label className="validation-gate-opinion">
            <span>{returning ? 'Correção necessária *' : 'Parecer técnico *'}</span>
            <textarea
              rows={3}
              value={opinion}
              onChange={(event) => setOpinion(event.target.value)}
              placeholder={
                returning
                  ? 'Descreva objetivamente o que deve ser corrigido.'
                  : 'Registre a conclusão da sua revisão.'
              }
            />
          </label> : null}

          {requiresAreaAttestation && !returning && !awaitingPostInterventionExecution ? (
            <button
              className={`validation-gate-attestation ${attestationConfirmed ? 'is-confirmed' : ''}`}
              type="button"
              aria-pressed={attestationConfirmed}
              disabled={submitting}
              onClick={() => setAttestationConfirmed((current) => !current)}
            >
              <span className="validation-gate-attestation__mark" aria-hidden="true">
                {attestationConfirmed ? <CheckIcon /> : null}
              </span>
              <span className="validation-gate-attestation__content">
                <strong>{isQuality ? 'BPF verificadas' : 'Riscos de segurança verificados'}</strong>
                {areaAttestation}
              </span>
            </button>
          ) : null}

          {error ? <div className="feedback feedback--error" role="alert">{error}</div> : null}
        </div>

        <footer>
          {actionGuidance ? <p id="validation-gate-guidance" className="validation-gate-guidance" role="status">{actionGuidance}</p> : null}
          <button
            className="secondary-button"
            type="button"
            disabled={submitting}
            onClick={() => {
              if (awaitingPostInterventionExecution) { onClose(); return }
              setReturning((value) => !value)
              setOpinion('')
              setError('')
            }}
          >
            <ValidationIcon />
            {awaitingPostInterventionExecution ? 'Fechar' : returning ? 'Voltar à aprovação' : 'Solicitar correção'}
          </button>
          <button
            className="primary-button"
            type="button"
            aria-describedby={actionGuidance ? 'validation-gate-guidance' : undefined}
            disabled={
              submitting ||
              loadingDetail || awaitingPostInterventionExecution || !context.pode_validar ||
              missingOpinion || missingAttestation
            }
            onClick={() => void (returning ? requestCorrection() : approve())}
          >
            {awaitingPostInterventionExecution
              ? 'Aguardando conclusão técnica'
              : submitting
              ? 'Registrando…'
              : returning
                ? 'Devolver ao Administrador'
                : isPostInterventionRelease
                  ? 'Validar 100% e assinar'
                  : isInitialWorkOrderValidation
                    ? 'Assinar liberação inicial'
                  : 'Assinar e aprovar'}
            {!submitting ? <ChevronRightIcon /> : null}
          </button>
        </footer>
      </section>
    </div>
  )
}
