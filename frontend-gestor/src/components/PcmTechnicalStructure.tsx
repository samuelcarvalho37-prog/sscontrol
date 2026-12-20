import { hasAction } from '../services/auth/permissionActions'
import { Pencil } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { MouseEvent as ReactMouseEvent, PointerEvent as ReactPointerEvent } from 'react'
import {
  listAllTechnicalAreas,
  listAllTechnicalRoles,
  saveTechnicalArea,
  saveTechnicalRole,
} from '../services/api/admin'
import { isGestorAuthenticationError } from '../services/api/gestor'
import { useAutoRefresh } from '../hooks/useAutoRefresh'
import type {
  AdminUserStatus,
  TechnicalArea,
  TechnicalAreaInput,
  TechnicalRole,
  TechnicalRoleInput,
} from '../types/admin'
import { CheckIcon, SearchIcon } from './Icons'
import { operationalLabel } from '../../../frontend/src/components/operationalLabels'

interface PcmTechnicalStructureProps {
  onSessionExpired: () => void
  detachedPanel?: 'areas' | 'roles'
  detachedPanels?: Array<'areas' | 'roles'>
  onDetachPanel?: (panel: 'areas' | 'roles') => void
  selectedAreaId?: string
  onSelectedAreaIdChange?: (areaId: string) => void
}

type Editor =
  | { kind: 'area'; value: TechnicalAreaInput }
  | { kind: 'role'; value: TechnicalRoleInput }
  | null

type StatusDrag = {
  kind: 'area' | 'role'
  pointerId: number
  startY: number
  status: AdminUserStatus
  ids: Set<string>
  moved: boolean
}

type PendingStatusBatch = {
  kind: 'area' | 'role'
  ids: string[]
  status: AdminUserStatus
}

function isUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)
}

function isGeneratedAreaCode(value: string): boolean {
  return /^AREA-[0-9a-f-]{36}$/i.test(value)
}

const YES_NO = [{ value: 'SIM', label: 'Sim' }, { value: 'NAO', label: 'Não' }]

function areaInput(area?: TechnicalArea): TechnicalAreaInput {
  return {
    id: area?.id,
    codigo: area?.codigo ?? '',
    nome: area?.nome ?? '',
    descricao: area?.descricao ?? '',
    status: area?.status ?? 'ATIVO',
    exige_assinatura_padrao: String(area?.exige_assinatura_padrao ?? 'NAO').toUpperCase() === 'SIM' ? 'SIM' : 'NAO',
  }
}

function roleInput(areaId: string, role?: TechnicalRole): TechnicalRoleInput {
  return {
    id: role?.id,
    area_id: role?.area_id ?? areaId,
    codigo: role?.codigo ?? '',
    nome: role?.nome ?? '',
    descricao: role?.descricao ?? '',
    status: role?.status ?? 'ATIVO',
    pode_assinar: String(role?.pode_assinar ?? 'NAO').toUpperCase() === 'SIM' ? 'SIM' : 'NAO',
  }
}

export function PcmTechnicalStructure({
  onSessionExpired,
  detachedPanel,
  detachedPanels = [],
  onDetachPanel,
  selectedAreaId: selectedAreaIdProp,
  onSelectedAreaIdChange,
}: PcmTechnicalStructureProps) {
  const canReadAreas = hasAction('GET', '/v1/admin/technical-areas', 'cmms.structure.read')
  const canReadRoles = hasAction('GET', '/v1/admin/technical-roles', 'cmms.structure.read')
  const canCreateArea = hasAction('POST', '/v1/admin/technical-areas', 'admin.technical-structure.manage')
  const canEditArea = hasAction('PATCH', '/v1/admin/technical-areas/:areaId', 'admin.technical-structure.manage')
  const canCreateRole = hasAction('POST', '/v1/admin/technical-roles', 'admin.technical-structure.manage')
  const canEditRole = hasAction('PATCH', '/v1/admin/technical-roles/:roleId', 'admin.technical-structure.manage')
  const [areas, setAreas] = useState<TechnicalArea[]>([])
  const [roles, setRoles] = useState<TechnicalRole[]>([])
  const [localSelectedAreaId, setLocalSelectedAreaId] = useState('')
  const selectedAreaId = selectedAreaIdProp ?? localSelectedAreaId
  const selectedAreaIdRef = useRef(selectedAreaId)
  selectedAreaIdRef.current = selectedAreaId
  const setSelectedAreaId = useCallback((areaId: string) => {
    setLocalSelectedAreaId(areaId)
    onSelectedAreaIdChange?.(areaId)
  }, [onSelectedAreaIdChange])
  const [areaPage, setAreaPage] = useState(false)
  const [areaSearch, setAreaSearch] = useState('')
  const [roleSearch, setRoleSearch] = useState('')
  const [editor, setEditor] = useState<Editor>(null)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [savingStatuses, setSavingStatuses] = useState(false)
  const [statusDragActive, setStatusDragActive] = useState(false)
  const [statusPreviewIds, setStatusPreviewIds] = useState<string[]>([])
  const [pendingStatusBatch, setPendingStatusBatch] = useState<PendingStatusBatch | null>(null)
  const [layoutOrientation, setLayoutOrientation] = useState<'side-by-side' | 'stacked'>(() => window.innerWidth >= 900 ? 'side-by-side' : 'stacked')
  const [splitPercent, setSplitPercent] = useState(42)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [detachContext, setDetachContext] = useState<{ panel: 'areas' | 'roles'; x: number; y: number } | null>(null)
  const requestSequence = useRef(0)
  const splitContainerRef = useRef<HTMLDivElement>(null)
  const splitPointerIdRef = useRef<number | null>(null)
  const statusDragRef = useRef<StatusDrag | null>(null)
  const suppressStatusClickRef = useRef(false)

  const handleFailure = useCallback((cause: unknown, fallback: string) => {
    if (isGestorAuthenticationError(cause)) {
      onSessionExpired()
      return
    }
    setError(cause instanceof Error ? cause.message : fallback)
  }, [onSessionExpired])

  const loadData = useCallback(async (signal?: AbortSignal) => {
    const sequence = ++requestSequence.current
    try {
      const [nextAreas, nextRoles] = await Promise.all([
        hasAction('GET', '/v1/admin/technical-areas', 'cmms.structure.read') ? listAllTechnicalAreas(signal) : Promise.resolve([]),
        hasAction('GET', '/v1/admin/technical-roles', 'cmms.structure.read') ? listAllTechnicalRoles('', signal) : Promise.resolve([]),
      ])
      if (signal?.aborted || sequence !== requestSequence.current) return false

      setAreas(nextAreas)
      setRoles(nextRoles)
      const currentSelection = selectedAreaIdRef.current
      const nextSelection = currentSelection && nextAreas.some((area) => area.id === currentSelection) ? currentSelection : (nextAreas[0]?.id ?? '')
      if (currentSelection !== nextSelection) setSelectedAreaId(nextSelection)
      setError('')
      return true
    } catch (cause) {
      if (signal?.aborted || sequence !== requestSequence.current) return false
      throw cause
    }
  }, [setSelectedAreaId])

  useEffect(() => {
    const controller = new AbortController()
    setLoading(true)
    void loadData(controller.signal)
      .catch((cause) => {
        if (cause instanceof DOMException && cause.name === 'AbortError') return
        handleFailure(cause, 'Não foi possível carregar as áreas e cargos.')
      })
      .finally(() => setLoading(false))
    return () => controller.abort()
  }, [handleFailure, loadData])

  useAutoRefresh(async () => {
    try {
      await loadData()
    } catch (cause) {
      handleFailure(cause, 'Não foi possível sincronizar as áreas e cargos.')
    }
  }, {
    enabled: !editor && !saving && !savingStatuses && !statusDragActive && !pendingStatusBatch,
    intervalMs: 20_000,
  })

  async function applyStatusChanges(kind: 'area' | 'role', ids: string[], status: AdminUserStatus) {
    if (kind === 'area' ? !canEditArea : !canEditRole) return
    const targets = kind === 'area'
      ? areas.filter((area) => ids.includes(area.id) && area.status !== status)
      : roles.filter((role) => ids.includes(role.id) && role.status !== status)
    if (!targets.length) return

    setSavingStatuses(true)
    setError('')
    setNotice('')
    const failures: string[] = []
    let savedCount = 0
    try {
      for (const target of targets) {
        try {
          if (kind === 'area') {
            const area = target as TechnicalArea
            const saved = await saveTechnicalArea({ ...areaInput(area), status })
            setAreas((current) => current.map((item) => item.id === saved.id ? saved : item))
          } else {
            const role = target as TechnicalRole
            const saved = await saveTechnicalRole({ ...roleInput(role.area_id, role), status })
            setRoles((current) => current.map((item) => item.id === saved.id ? saved : item))
          }
          savedCount += 1
        } catch (cause) {
          if (isGestorAuthenticationError(cause)) {
            onSessionExpired()
            break
          }
          failures.push(`${target.nome}: ${cause instanceof Error ? cause.message : 'falha ao salvar'}`)
        }
      }
      if (failures.length) setError(`${savedCount} de ${targets.length} itens alterados. ${failures.join(' · ')}`)
      else if (savedCount) {
        const label = kind === 'area' ? (savedCount === 1 ? 'área' : 'áreas') : (savedCount === 1 ? 'cargo' : 'cargos')
        const verb = kind === 'area'
          ? (status === 'ATIVO' ? 'ativada' : 'desativada')
          : (status === 'ATIVO' ? 'ativado' : 'desativado')
        setNotice(`${savedCount} ${label} ${verb}${savedCount === 1 ? '' : 's'}.`)
      }
    } finally {
      setSavingStatuses(false)
      setStatusPreviewIds([])
    }
  }

  function beginStatusDrag(event: ReactPointerEvent<HTMLButtonElement>, kind: 'area' | 'role', id: string, currentStatus: AdminUserStatus) {
    if (savingStatuses || saving || editor) return
    statusDragRef.current = {
      kind,
      pointerId: event.pointerId,
      startY: event.clientY,
      status: currentStatus === 'ATIVO' ? 'INATIVO' : 'ATIVO',
      ids: new Set([id]),
      moved: false,
    }
    setStatusPreviewIds([id])
    setStatusDragActive(true)
  }

  useEffect(() => {
    if (!statusDragActive) return undefined
    const move = (event: PointerEvent) => {
      const drag = statusDragRef.current
      if (!drag || drag.pointerId !== event.pointerId) return
      if (!drag.moved && Math.abs(event.clientY - drag.startY) >= 7) drag.moved = true
      if (!drag.moved) return
      const target = document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLElement>('[data-technical-status-kind][data-technical-status-id]')
      if (target?.dataset.technicalStatusKind !== drag.kind) return
      const targetId = target.dataset.technicalStatusId
      const targetItem = drag.kind === 'area'
        ? areas.find((area) => area.id === targetId)
        : roles.find((role) => role.id === targetId)
      if (!targetItem || targetItem.status === drag.status || drag.ids.has(targetItem.id)) return
      drag.ids.add(targetItem.id)
      setStatusPreviewIds([...drag.ids])
    }
    const finish = (event: PointerEvent) => {
      const drag = statusDragRef.current
      if (!drag || drag.pointerId !== event.pointerId) return
      statusDragRef.current = null
      setStatusDragActive(false)
      if (!drag.moved) return
      suppressStatusClickRef.current = true
      const ids = [...drag.ids]
      setStatusPreviewIds(ids)
      if (ids.length > 1) {
        setPendingStatusBatch({ kind: drag.kind, ids, status: drag.status })
        return
      }
      void applyStatusChanges(drag.kind, ids, drag.status)
    }
    const cancel = (event: PointerEvent) => {
      if (statusDragRef.current?.pointerId !== event.pointerId) return
      statusDragRef.current = null
      setStatusDragActive(false)
      setStatusPreviewIds([])
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', finish)
    window.addEventListener('pointercancel', cancel)
    return () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', finish)
      window.removeEventListener('pointercancel', cancel)
    }
  }, [areas, roles, statusDragActive])

  function toggleStatusClick(kind: 'area' | 'role', id: string, currentStatus: AdminUserStatus) {
    if (suppressStatusClickRef.current) {
      suppressStatusClickRef.current = false
      return
    }
    void applyStatusChanges(kind, [id], currentStatus === 'ATIVO' ? 'INATIVO' : 'ATIVO')
  }

  function startSplitResize(event: ReactPointerEvent<HTMLButtonElement>) {
    event.preventDefault()
    splitPointerIdRef.current = event.pointerId
    event.currentTarget.setPointerCapture(event.pointerId)
  }

  function resizeSplit(event: ReactPointerEvent<HTMLButtonElement>) {
    if (splitPointerIdRef.current !== event.pointerId) return
    const bounds = splitContainerRef.current?.getBoundingClientRect()
    if (!bounds) return
    const position = layoutOrientation === 'side-by-side'
      ? (event.clientX - bounds.left) / bounds.width
      : (event.clientY - bounds.top) / bounds.height
    setSplitPercent(Math.round(Math.min(75, Math.max(25, position * 100))))
  }

  function finishSplitResize(event: ReactPointerEvent<HTMLButtonElement>) {
    if (splitPointerIdRef.current !== event.pointerId) return
    splitPointerIdRef.current = null
  }

  function nudgeSplit(event: React.KeyboardEvent<HTMLButtonElement>) {
    const decrement = ['ArrowLeft', 'ArrowUp'].includes(event.key)
    const increment = ['ArrowRight', 'ArrowDown'].includes(event.key)
    if (!decrement && !increment) return
    event.preventDefault()
    setSplitPercent((current) => Math.min(75, Math.max(25, current + (decrement ? -3 : 3))))
  }

  const visibleAreas = useMemo(() => {
    const term = areaSearch.trim().toLowerCase()
    return areas.filter((area) => !term || [area.codigo, area.nome, area.descricao]
      .some((value) => String(value ?? '').toLowerCase().includes(term)))
  }, [areaSearch, areas])

  const visibleRoles = useMemo(() => {
    const term = roleSearch.trim().toLowerCase()
    return roles.filter((role) => (!canReadAreas || role.area_id === selectedAreaId) && (!term || [role.codigo, role.nome, role.descricao]
      .some((value) => String(value ?? '').toLowerCase().includes(term))))
  }, [roleSearch, roles, selectedAreaId, canReadAreas])

  const selectedArea = areas.find((area) => area.id === selectedAreaId)
  async function saveEditor() {
    if (!editor || (editor.kind === 'area' ? (editor.value.id ? !canEditArea : !canCreateArea) : (editor.value.id ? !canEditRole : !canCreateRole))) return
    if (!editor.value.nome.trim() || !editor.value.codigo.trim()) {
      setError('Informe o código e o nome do cadastro.')
      return
    }
    if (editor.kind === 'role' && !editor.value.area_id) {
      setError('Selecione a área técnica do cargo.')
      return
    }
    setSaving(true)
    setError('')
    try {
      if (editor.kind === 'area') {
        const saved = await saveTechnicalArea(editor.value)
        setAreas((current) => current.some((area) => area.id === saved.id)
          ? current.map((area) => area.id === saved.id ? saved : area)
          : [...current, saved].sort((left, right) => left.nome.localeCompare(right.nome)))
        setSelectedAreaId(saved.id)
        setNotice(`Área ${saved.nome} salva com auditoria.`)
      } else {
        const saved = await saveTechnicalRole(editor.value)
        setRoles((current) => current.some((role) => role.id === saved.id)
          ? current.map((role) => role.id === saved.id ? saved : role)
          : [...current, saved].sort((left, right) => left.nome.localeCompare(right.nome)))
        setSelectedAreaId(saved.area_id)
        setNotice(`Cargo ${saved.nome} salvo com auditoria.`)
      }
      setEditor(null)
    } catch (cause) {
      handleFailure(cause, 'Não foi possível salvar o cadastro técnico.')
    } finally {
      setSaving(false)
    }
  }

  const showAreasPanel = canReadAreas && (detachedPanel === 'areas' || (!detachedPanel && !detachedPanels.includes('areas')))
  const showRolesPanel = canReadRoles && (detachedPanel === 'roles' || (!detachedPanel && !detachedPanels.includes('roles')))

  useEffect(() => {
    if (!detachContext) return undefined
    const dismiss = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setDetachContext(null)
    }
    window.addEventListener('keydown', dismiss)
    return () => window.removeEventListener('keydown', dismiss)
  }, [detachContext])

  function showDetachMenu(event: ReactMouseEvent<HTMLElement>, panel: 'areas' | 'roles') {
    if (!onDetachPanel || detachedPanel) return
    event.preventDefault()
    setDetachContext({
      panel,
      x: Math.max(8, Math.min(event.clientX, window.innerWidth - 205)),
      y: Math.max(8, Math.min(event.clientY, window.innerHeight - 90)),
    })
  }

  if (loading) return <div className="dashboard-loading">Carregando áreas e cargos…</div>

  return (
    <section className="pcm-resource-technical-structure pcm-technical-structure" data-area-page={areaPage}>
      {error ? <div className="dashboard-error" role="alert"><strong>Cadastro não concluído.</strong><span>{error}</span></div> : null}
      {notice ? <div className="dashboard-notice" role="status">{notice}</div> : null}
      {pendingStatusBatch ? <section className="pcm-resource-technical-batch-confirm" role="alertdialog" aria-label="Confirmar alteração de status"><span>{`Aplicar ${pendingStatusBatch.status === 'ATIVO' ? 'ativação' : 'desativação'} em ${pendingStatusBatch.ids.length} ${pendingStatusBatch.kind === 'area' ? 'áreas' : 'cargos'}?`}</span><div><button type="button" onClick={() => { setPendingStatusBatch(null); setStatusPreviewIds([]) }}>Cancelar</button><button className="primary-button" type="button" onClick={() => { if (!pendingStatusBatch) return; const request = pendingStatusBatch; setPendingStatusBatch(null); void applyStatusChanges(request.kind, request.ids, request.status) }}>Confirmar</button></div></section> : null}


      {!editor && areaPage ? <div className="pcm-resource-breadcrumb"><button type="button" onClick={() => setAreaPage(false)}>Áreas</button><span aria-hidden="true">/</span><strong>{selectedArea?.nome}</strong>{canEditArea ? <button type="button" onClick={() => selectedArea && setEditor({ kind: 'area', value: areaInput(selectedArea) })} aria-label="Editar área selecionada"><Pencil size={15} /></button> : null}</div> : null}
      {editor ? <section className="pcm-resource-technical-editor" role="tabpanel" aria-labelledby="technical-editor-title">
        <header><h2 id="technical-editor-title">{editor.value.id ? 'Editar' : 'Nova'} {editor.kind === 'area' ? 'área técnica' : 'cargo técnico'}</h2></header>
        <form onSubmit={(event) => { event.preventDefault(); void saveEditor() }}>
          <div className="pcm-resource-technical-form">
            {editor.kind === 'role' ? <label><span>Área técnica *</span><select required value={editor.value.area_id} onChange={(event) => setEditor({ kind: 'role', value: { ...editor.value, area_id: event.target.value } })}><option value="">Selecione…</option>{areas.filter((area) => area.status === 'ATIVO' || area.id === editor.value.area_id).map((area) => <option value={area.id} key={area.id}>{area.codigo} · {area.nome}</option>)}</select></label> : null}
            <label><span>Código *</span><input required value={editor.value.codigo} onChange={(event) => setEditor(editor.kind === 'area' ? { kind: 'area', value: { ...editor.value, codigo: event.target.value.toUpperCase() } } : { kind: 'role', value: { ...editor.value, codigo: event.target.value.toUpperCase() } })} placeholder={editor.kind === 'area' ? 'QUALIDADE' : 'INSPETOR'} /></label>
            <label><span>Nome *</span><input required value={editor.value.nome} onChange={(event) => setEditor(editor.kind === 'area' ? { kind: 'area', value: { ...editor.value, nome: event.target.value } } : { kind: 'role', value: { ...editor.value, nome: event.target.value } })} /></label>
            <label><span>Status</span><select value={editor.value.status} onChange={(event) => setEditor(editor.kind === 'area' ? { kind: 'area', value: { ...editor.value, status: event.target.value as AdminUserStatus } } : { kind: 'role', value: { ...editor.value, status: event.target.value as AdminUserStatus } })}><option value="ATIVO">Ativo</option><option value="INATIVO">Inativo</option></select></label>
            <label><span>{editor.kind === 'area' ? 'Exigir assinatura por padrão' : 'Pode assinar documentos'}</span><select value={editor.kind === 'area' ? editor.value.exige_assinatura_padrao : editor.value.pode_assinar} onChange={(event) => setEditor(editor.kind === 'area' ? { kind: 'area', value: { ...editor.value, exige_assinatura_padrao: event.target.value } } : { kind: 'role', value: { ...editor.value, pode_assinar: event.target.value } })}>{YES_NO.map((option) => <option value={option.value} key={option.value}>{option.label}</option>)}</select></label>
            <details className="pcm-resource-technical-extra"><summary title="Informações opcionais do cadastro">Mais detalhes</summary><label><span>Descrição</span><textarea rows={2} value={editor.value.descricao || ''} onChange={(event) => setEditor(editor.kind === 'area' ? { kind: 'area', value: { ...editor.value, descricao: event.target.value } } : { kind: 'role', value: { ...editor.value, descricao: event.target.value } })} /></label></details>
          </div>
          <footer><button type="button" onClick={() => setEditor(null)}>Cancelar</button><button className="primary-button" type="submit" disabled={saving}>{saving ? 'Salvando…' : 'Salvar'}</button></footer>
        </form>
      </section> : <>
      {showAreasPanel && showRolesPanel ? <div className="pcm-resource-technical-layout-toolbar">
        <span>Visualização</span>
        <div role="group" aria-label="Orientação das áreas e cargos">
          <button type="button" className={layoutOrientation === 'stacked' ? 'is-active' : ''} aria-pressed={layoutOrientation === 'stacked'} title="Empilhar áreas e cargos" onClick={() => setLayoutOrientation('stacked')}>Empilhado</button>
          <button type="button" className={layoutOrientation === 'side-by-side' ? 'is-active' : ''} aria-pressed={layoutOrientation === 'side-by-side'} title="Exibir áreas e cargos lado a lado" onClick={() => setLayoutOrientation('side-by-side')}>Lado a lado</button>
        </div>
      </div> : null}

      <div
        ref={splitContainerRef}
        className="pcm-resource-technical-columns pcm-resource-technical-split"
        data-orientation={layoutOrientation}
        data-panel-count={showAreasPanel && showRolesPanel ? '2' : '1'}
        data-detached-panel={detachedPanel ?? ''}
        style={showAreasPanel && showRolesPanel && layoutOrientation === 'side-by-side'
          ? { gridTemplateColumns: `${splitPercent}fr 8px ${100 - splitPercent}fr` }
          : showAreasPanel && showRolesPanel
            ? { gridTemplateRows: `${splitPercent}fr 8px ${100 - splitPercent}fr` }
            : undefined}
      >
        {showAreasPanel ? <section className="pcm-resource-technical-panel" onContextMenu={(event) => showDetachMenu(event, 'areas')}>
          <header title={onDetachPanel && !detachedPanel ? 'Clique com o botão direito para desprender este grupo em uma janela.' : undefined}><h2>Áreas</h2>{canCreateArea ? <button className="primary-button" title="Cadastrar uma nova área técnica" type="button" onClick={() => setEditor({ kind: 'area', value: areaInput() })}>+ Nova</button> : null}</header>
          {areas.length > 8 || areaSearch ? <label className="pcm-resource-technical-search"><SearchIcon /><input value={areaSearch} onChange={(event) => setAreaSearch(event.target.value)} placeholder="Buscar área" aria-label="Buscar área" /></label> : null}
          <div className="pcm-resource-technical-list">
            {visibleAreas.map((area) => (
              <article className={selectedAreaId === area.id ? 'is-active' : ''} key={area.id}>
                <button className="pcm-resource-technical-select" title={`${operationalLabel(area.nome) ?? area.nome}${area.descricao ? ` · ${area.descricao}` : ''}`} type="button" aria-pressed={selectedAreaId === area.id} onClick={() => { setSelectedAreaId(area.id); setAreaPage(true); setRoleSearch('') }}><span><strong>{operationalLabel(area.nome) ?? area.nome}</strong>{area.codigo && !isUuid(area.codigo) && !isGeneratedAreaCode(area.codigo) && area.codigo.normalize('NFD').replace(/[\u0300-\u036f\s]/g, '').toLowerCase() !== area.nome.normalize('NFD').replace(/[\u0300-\u036f\s]/g, '').toLowerCase() ? <b>{operationalLabel(area.codigo) ?? area.codigo}</b> : null}</span></button>
                {canEditArea ? <button className={`pcm-resource-user-status-control is-${area.status.toLocaleLowerCase('pt-BR')}${statusPreviewIds.includes(area.id) ? ' is-preview' : ''}`} type="button" data-technical-status-kind="area" data-technical-status-id={area.id} aria-pressed={area.status === 'ATIVO'} aria-label={`${area.status === 'ATIVO' ? 'Desativar' : 'Ativar'} área ${area.nome}`} title="Clique para alterar. Arraste para aplicar a outras áreas." disabled={savingStatuses || Boolean(pendingStatusBatch)} onPointerDown={(event) => beginStatusDrag(event, 'area', area.id, area.status)} onClick={() => toggleStatusClick('area', area.id, area.status)}>{area.status === 'ATIVO' ? 'Ativa' : 'Inativa'}</button> : <span>{area.status === 'ATIVO' ? 'Ativa' : 'Inativa'}</span>}
                {canEditArea ? <button className="pcm-resource-technical-edit" type="button" aria-label={`Editar área ${area.nome}`} onClick={() => setEditor({ kind: 'area', value: areaInput(area) })}><Pencil size={15} aria-hidden="true" /></button> : null}
              </article>
            ))}
            {!visibleAreas.length ? <div className="pcm-resource-technical-empty">{areaSearch ? 'Nenhuma área corresponde à busca.' : 'Nenhuma área cadastrada. Crie uma área para começar.'}</div> : null}
          </div>
        </section> : null}

        {showAreasPanel && showRolesPanel ? <button
          className="pcm-resource-technical-splitter"
          type="button"
          role="separator"
          aria-label="Redimensionar painéis de áreas e cargos"
          aria-orientation={layoutOrientation === 'side-by-side' ? 'vertical' : 'horizontal'}
          aria-valuemin={25}
          aria-valuemax={75}
          aria-valuenow={splitPercent}
          title="Arraste para redimensionar. Use as setas do teclado para ajustar."
          onPointerDown={startSplitResize}
          onPointerMove={resizeSplit}
          onPointerUp={finishSplitResize}
          onPointerCancel={finishSplitResize}
          onKeyDown={nudgeSplit}
        /> : null}

        {showRolesPanel ? <section className="pcm-resource-technical-panel" onContextMenu={(event) => showDetachMenu(event, 'roles')}>
          <header title={onDetachPanel && !detachedPanel ? 'Clique com o botão direito para desprender este grupo em uma janela.' : undefined}><h2>{selectedArea ? `Cargos · ${operationalLabel(selectedArea.nome) ?? selectedArea.nome}` : 'Cargos'}</h2>{canCreateRole ? <button className="primary-button" title="Cadastrar cargo na área selecionada" type="button" disabled={!selectedAreaId || selectedArea?.status !== 'ATIVO'} onClick={() => setEditor({ kind: 'role', value: roleInput(selectedAreaId) })}>+ Novo</button> : null}</header>
          {roles.length > 8 || roleSearch ? <label className="pcm-resource-technical-search"><SearchIcon /><input value={roleSearch} onChange={(event) => setRoleSearch(event.target.value)} placeholder="Buscar cargo" aria-label="Buscar cargo" /></label> : null}
          <div className="pcm-resource-technical-role-table">
            <div><span>Código e cargo</span><span>Assinatura</span><span>Status</span><span /></div>
            {visibleRoles.map((role) => <article key={role.id}><span title={`${operationalLabel(role.codigo) ?? role.codigo} · ${role.descricao || 'Sem descrição'}`}><b>{operationalLabel(role.codigo) ?? role.codigo}</b><strong>{operationalLabel(role.nome) ?? role.nome}</strong></span><span className={String(role.pode_assinar).toUpperCase() === 'SIM' ? 'is-signature' : ''} title="Permissão para assinar documentos">{String(role.pode_assinar).toUpperCase() === 'SIM' ? <><CheckIcon />Assina</> : 'Não assina'}</span>{canEditRole ? <button className={`pcm-resource-user-status-control is-${role.status.toLocaleLowerCase('pt-BR')}${statusPreviewIds.includes(role.id) ? ' is-preview' : ''}`} type="button" data-technical-status-kind="role" data-technical-status-id={role.id} aria-pressed={role.status === 'ATIVO'} aria-label={`${role.status === 'ATIVO' ? 'Desativar' : 'Ativar'} cargo ${role.nome}`} title="Clique para alterar. Arraste para aplicar a outros cargos." disabled={savingStatuses || Boolean(pendingStatusBatch)} onPointerDown={(event) => beginStatusDrag(event, 'role', role.id, role.status)} onClick={() => toggleStatusClick('role', role.id, role.status)}>{role.status === 'ATIVO' ? 'Ativo' : 'Inativo'}</button> : <span>{role.status === 'ATIVO' ? 'Ativo' : 'Inativo'}</span>}{canEditRole ? <button title={`Editar ${role.nome}`} aria-label={`Editar cargo ${role.nome}`} type="button" onClick={() => setEditor({ kind: 'role', value: roleInput(role.area_id, role) })}><Pencil size={15} aria-hidden="true" /></button> : null}</article>)}
            {!visibleRoles.length ? <div className="pcm-resource-technical-empty">{!selectedArea ? 'Cadastre ou selecione uma área para ver os cargos.' : roleSearch ? 'Nenhum cargo corresponde à busca.' : 'Nenhum cargo nesta área. Adicione um cargo quando precisar.'}</div> : null}
          </div>
        </section> : null}
      </div>
      {!detachedPanel && !showAreasPanel && !showRolesPanel ? <p className="pcm-resource-technical-detached-empty">Áreas e cargos estão abertos em janelas separadas. Feche uma dessas janelas para reencaixar o grupo aqui.</p> : null}
      </>}
      {detachContext ? (
        <>
          <button className="pcm-resource-technical-detach-dismiss" type="button" aria-label="Fechar opções do grupo" onClick={() => setDetachContext(null)} />
          <aside className="pcm-resource-technical-detach-menu" style={{ left: detachContext.x, top: detachContext.y }} aria-label={`Opções de ${detachContext.panel === 'areas' ? 'Áreas' : 'Cargos'}`}>
            <strong>{detachContext.panel === 'areas' ? 'Áreas' : 'Cargos'}</strong>
            <button type="button" onClick={() => {
              onDetachPanel?.(detachContext.panel)
              setDetachContext(null)
            }}>Desprender grupo</button>
          </aside>
        </>
      ) : null}
    </section>
  )
}
