import { getGestorOccurrence } from '../services/api/gestor'
import type { GestorNotification, GestorOccurrence } from '../types/gestor'

export interface PcmOccurrenceAssetContext {
  occurrenceId: string
  assetId: string
  assetTag: string
  assetName: string
  occurrenceType: string
  priority: string
}

type OccurrenceLoader = (occurrenceId: string) => Promise<GestorOccurrence>

export function shouldShowPcmNotice(notification: GestorNotification, now = new Date()): boolean {
  const entity = text(notification.entidade_tipo).toUpperCase()
  if (['OCORRENCIAS_OPERACIONAIS', 'OPERATIONAL_OCCURRENCE'].includes(entity) && !text(notification.ordem_servico_id)) return true
  const createdAt = notification.criado_em ? new Date(notification.criado_em) : null
  return Boolean(createdAt && !Number.isNaN(createdAt.getTime()) && createdAt.toDateString() === now.toDateString())
}

export type PcmOccurrenceAssetResolution =
  | { status: 'success'; context: PcmOccurrenceAssetContext }
  | { status: 'error'; message: string }
  | { status: 'stale' }

export type PcmOccurrenceNotificationAction =
  | { kind: 'create' }
  | { kind: 'follow'; workOrderId: string; label: string }

export function pcmOccurrenceNotificationAction(
  notification: GestorNotification,
): PcmOccurrenceNotificationAction {
  const workOrderId = text(notification.ordem_servico_id)
  return workOrderId
    ? {
        kind: 'follow',
        workOrderId,
        label: text(notification.ordem_servico_codigo) || 'ordem de serviço',
      }
    : { kind: 'create' }
}

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

function canonicalPriority(value: unknown): string {
  const normalized = text(value)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
  if (['CRITICAL', 'CRITICA', 'CRITICO'].includes(normalized)) return 'CRITICAL'
  if (['HIGH', 'ALTA', 'ALTO'].includes(normalized)) return 'HIGH'
  if (['LOW', 'BAIXA', 'BAIXO'].includes(normalized)) return 'LOW'
  return 'MEDIUM'
}

export function canonicalOccurrenceAsset(
  occurrence: GestorOccurrence,
): PcmOccurrenceAssetContext | null {
  const assetId = text(occurrence.ativo_id)
  if (!assetId) return null

  return {
    occurrenceId: occurrence.id,
    assetId,
    assetTag: text(occurrence.ativo_tag),
    assetName: text(occurrence.ativo_nome),
    occurrenceType: text(occurrence.tipo),
    priority: canonicalPriority(occurrence.severidade ?? occurrence.prioridade),
  }
}

export function createPcmOccurrenceAssetResolver(
  loadOccurrence: OccurrenceLoader = getGestorOccurrence,
) {
  let activeRequest = 0

  return {
    cancel() {
      activeRequest += 1
    },

    async resolve(occurrenceId: string): Promise<PcmOccurrenceAssetResolution> {
      const requestId = ++activeRequest
      const normalizedId = occurrenceId.trim()
      if (!normalizedId) {
        return {
          status: 'error',
          message: 'A notificação não identifica a ocorrência de origem.',
        }
      }

      try {
        const occurrence = await loadOccurrence(normalizedId)
        if (requestId !== activeRequest) return { status: 'stale' }

        const context = canonicalOccurrenceAsset(occurrence)
        if (!context) {
          return {
            status: 'error',
            message: 'A ocorrência não possui um equipamento válido para criar a ordem de serviço.',
          }
        }

        return { status: 'success', context }
      } catch (cause) {
        if (requestId !== activeRequest) return { status: 'stale' }
        return {
          status: 'error',
          message: cause instanceof Error
            ? `Não foi possível carregar o equipamento da ocorrência. ${cause.message}`
            : 'Não foi possível carregar o equipamento da ocorrência.',
        }
      }
    },
  }
}
