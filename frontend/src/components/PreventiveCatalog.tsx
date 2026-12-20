import { useEffect, useId, useRef, useState } from 'react'
import './PreventiveCatalog.css'

export interface PreventiveCatalogPage {
  itens: Array<{
    id: string
    codigo: string
    nome: string
    ativo_tag: string
    ativo_nome: string
    componente_nome: string | null
    planta_nome: string
    setor_nome: string
    linha_nome: string
    status: string
    revisao: number
    tipo_disparo: string
    valor_disparo: number | null
    unidade_disparo: string | null
    recorrencia_dias: number | null
    duracao_estimada_minutos: number | null
    cronograma_provisorio: boolean
    checklist_nome: string
    checklist_status: string
    plano_itens_count: number
    etapas: string[]
  }>
  pagina: number
  possui_mais: boolean
}

type Plan = PreventiveCatalogPage['itens'][number]

interface Props {
  token: string
  load: (token: string, search: string, page: number, signal: AbortSignal) =>
    Promise<{ data?: PreventiveCatalogPage | null }>
}

const versionLabels: Record<string, string> = {
  DRAFT: 'Rascunho', IN_REVIEW: 'Em validação', CHANGES_REQUESTED: 'Ajustes solicitados',
  APPROVED: 'Aprovado', PUBLISHED: 'Publicado', REJECTED: 'Reprovado', SUPERSEDED: 'Substituído',
}

function cadence(plan: Plan): string {
  if (plan.tipo_disparo === 'PERIODICITY' && plan.recorrencia_dias) return `A cada ${plan.recorrencia_dias} dias`
  if (plan.tipo_disparo === 'HOUR_METER' && plan.valor_disparo !== null) return `A cada ${plan.valor_disparo} ${plan.unidade_disparo ?? 'h'}`
  const triggers: Record<string, string> = {
    CONDITION: 'Por condição', MANUAL: 'Acionamento manual', OCCURRENCE: 'Por ocorrência',
  }
  return triggers[plan.tipo_disparo] ?? 'A definir'
}

function PlanCard({ plan }: { plan: Plan }) {
  return (
    <details className="preventive-catalog__plan">
      <summary>
        <span className="preventive-catalog__heading">
          <strong>{plan.nome}</strong>
          <small>{plan.codigo} · {plan.ativo_tag} · {plan.ativo_nome}</small>
        </span>
        <span className="preventive-catalog__status" data-published={plan.status === 'PUBLISHED'}>
          {versionLabels[plan.status] ?? 'Status a conferir'}
        </span>
      </summary>
      <div className="preventive-catalog__detail">
        <p>{[plan.planta_nome, plan.setor_nome, plan.linha_nome, plan.componente_nome].filter(Boolean).join(' / ')}</p>
        <dl>
          <div><dt>Frequência</dt><dd>{cadence(plan)}{plan.cronograma_provisorio && ' (provisória)'}</dd></div>
          <div><dt>Duração estimada</dt><dd>{plan.duracao_estimada_minutos ? `${plan.duracao_estimada_minutos} min` : 'A definir'}</dd></div>
          <div><dt>Revisão do plano</dt><dd>{plan.revisao}</dd></div>
        </dl>
        <h3>{plan.checklist_nome}</h3>
        <p>{versionLabels[plan.checklist_status] ?? 'Status a conferir'} · {plan.plano_itens_count} etapa(s)</p>
        {plan.etapas.length > 0 && <ol>{plan.etapas.map((step, index) => <li key={index}>{step}</li>)}</ol>}
        {plan.plano_itens_count > plan.etapas.length && <p>Veja as demais etapas no checklist do PCM.</p>}
      </div>
    </details>
  )
}

export function PreventiveCatalog({ token, load }: Props) {
  const [open, setOpen] = useState(false)
  const [input, setInput] = useState('')
  const [query, setQuery] = useState({ search: '', page: 1 })
  const [result, setResult] = useState<PreventiveCatalogPage | null>(null)
  const [error, setError] = useState('')
  const dialog = useRef<HTMLDialogElement>(null)
  const titleId = useId()

  useEffect(() => {
    if (open && dialog.current && !dialog.current.open) dialog.current.showModal()
  }, [open])

  useEffect(() => {
    if (!open) return
    const request = new AbortController()
    setError('')
    setResult(null)
    void load(token, query.search, query.page, request.signal).then(({ data }) => {
      if (request.signal.aborted) return
      if (!data) throw new Error('O catálogo não retornou dados.')
      setResult(data)
    }).catch((cause: unknown) => {
      if (!request.signal.aborted) setError(cause instanceof Error ? cause.message : 'Não foi possível consultar os planos.')
    })
    return () => request.abort()
  }, [load, open, query, token])

  return (
    <>
      <button className="preventive-catalog-trigger" type="button" aria-haspopup="dialog" onClick={() => setOpen(true)}>
        <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <rect x="3" y="5" width="18" height="16" rx="2" /><path d="M7 3v4m10-4v4M3 10h18m-13 6 2.5 2.5L16 13" />
        </svg>
        Planos preventivos
      </button>
      {open && (
        <dialog ref={dialog} className="preventive-catalog" aria-labelledby={titleId} onClose={() => setOpen(false)}>
          <header className="preventive-catalog__header">
            <h2 id={titleId}>Planos preventivos</h2>
            <button type="button" onClick={() => dialog.current?.close()}>Fechar</button>
          </header>
          <div className="preventive-catalog__body">
            <form className="preventive-catalog__search" onSubmit={(event) => {
              event.preventDefault()
              setQuery({ search: input.trim(), page: 1 })
            }}>
              <label>
                Buscar plano ou equipamento
                <input value={input} maxLength={160} onChange={(event) => setInput(event.target.value)} placeholder="Ex.: Linha 01 ou L01-EQ15" />
              </label>
              <button type="submit">Buscar</button>
            </form>
            {error && <div role="alert" className="preventive-catalog__message">
              {error}
              <button type="button" onClick={() => setQuery({ ...query })}>Tentar novamente</button>
            </div>}
            {!result && !error && <p role="status">Carregando planos preventivos…</p>}
            {result && (result.itens.length === 0
              ? <p role="status">Nenhum plano preventivo publicado está visível para este perfil e escopo. Se o PCM já cadastrou um plano, peça ao TI para conferir o acesso do perfil ao catálogo.</p>
              : <div className="preventive-catalog__results">{result.itens.map(plan => <PlanCard key={plan.id} plan={plan} />)}</div>)}
            {result && (result.possui_mais || query.page > 1) && <nav className="preventive-catalog__pagination" aria-label="Páginas dos planos preventivos">
              <button type="button" disabled={query.page === 1} onClick={() => setQuery({ ...query, page: query.page - 1 })}>Anterior</button>
              <span>Página {result.pagina}</span>
              <button type="button" disabled={!result.possui_mais || query.page >= 500} onClick={() => setQuery({ ...query, page: query.page + 1 })}>Próxima</button>
            </nav>}
          </div>
        </dialog>
      )}
    </>
  )
}
