import { workDate, workLabels, workText, type SharedRow } from './sharedWorkModel'
import tozziOrderLogo from './tozzi-order-logo.png?inline'

type Fields = Record<string, unknown>
type Cell = { label?: string; value: string }
export type OrderSection = { title: string; status?: string; rows: Cell[][] }
export type OrderDocument = {
  code: string
  title: string
  status: string
  completed: boolean
  company: { name: string; logo: string; color?: string }
  sections: OrderSection[]
}

const list = (value: unknown): Fields[] => Array.isArray(value) ? value : []
const label = (value: unknown) => workLabels[String(value)] ?? value
const cells = (values: [string, unknown][]): Cell[] => values.flatMap(([key, value]) =>
  value == null || value === '' || value === '—' ? [] : [{ label: key, value: String(value) }],
)
const message = (value: string) => [[{ value }]]

function checklistRows(value: unknown) {
  return list(value).flatMap((item, index) => [
    cells([['Item ' + (index + 1), item.titulo]]),
    cells([['Instrução', item.instrucao]]),
    cells([['Resposta', typeof item.resposta === 'boolean' ? (item.resposta ? 'Sim' : 'Não') :
      item.resposta == null ? null : [item.resposta, item.unidade].filter(value => value != null && value !== '').join(' ')]]),
    cells([['Observação', item.observacao]]),
  ])
}

export function buildOrderDocument(row: SharedRow): OrderDocument {
  const company = row.identidade_documento as Fields | undefined
  const configuredLogo = typeof company?.logo_data_url === 'string' && /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(company.logo_data_url)
    ? company.logo_data_url : ''
  const useTozziLogo = !configuredLogo && company?.slug === 'tozzi-alimentos'
  const occurrence = row.ocorrencia_original as Fields | null
  const executions = list(row.execucoes)
  const qualitySignatures = list(row.assinaturas).filter(signature => {
    const scope = String(signature.area || signature.perfil || '').toUpperCase()
    return scope.split(',').some(role => ['QUALITY', 'QUALIDADE'].includes(role.trim()))
  })
  const validation = row.validacao_qualidade_exigida === false ? 'Não exigida'
    : qualitySignatures.length ? 'Assinada'
    : row.validacao_qualidade_exigida === true ? 'Pendente'
    : 'Sem registro'
  const sections: OrderSection[] = [
    { title: 'Dados da ordem', rows: [
      cells([['Linha', row.linha], ['Equipamento', [row.ativo_tag, row.ativo_nome].filter(Boolean).join(' · ')]]),
      cells([['Responsável designado', row.responsavel], ['Criada em', workDate(row.criada_em)], ['Encerrada em', workDate(row.encerrada_em)]]),
      cells([['Setor', row.setor], ['Prioridade', label(row.prioridade)], ['Tipo', label(row.tipo_trabalho)]]),
      cells([['Programada para', workDate(row.programada_para)]]),
      ...(!occurrence ? [cells([['Descrição da OS', row.descricao]])] : []),
    ] },
    { title: 'Ocorrência original', rows: occurrence ? [
      ...(occurrence.titulo && occurrence.titulo !== row.titulo ? [cells([['Título', occurrence.titulo]])] : []),
      cells([['Relato', occurrence.descricao]]),
      cells([['Registrada por', occurrence.responsavel], ['Registrada em', workDate(occurrence.data)]]),
    ] : message('Nenhuma ocorrência vinculada disponível para consulta.') },
    { title: 'Retorno da Manutenção', rows: executions.length ? executions.flatMap(execution => [
      cells([['Resultado', execution.resultado], ['Observação', execution.observacao]]),
      cells([['Responsável pela execução', execution.executor], ['Início', workDate(execution.inicio)], ['Conclusão técnica', workDate(execution.conclusao)]]),
      cells([['Situação da execução', label(execution.status)]]),
    ]) : message('Nenhuma execução registrada.') },
    { title: 'Validação da Qualidade', status: validation, rows: qualitySignatures.length ? qualitySignatures.map(signature =>
      cells([['Resultado', signature.significado], ['Responsável', signature.nome], ['Assinada em', workDate(signature.data)]]),
    ) : message(validation === 'Pendente' ? 'Aguardando assinatura da Qualidade.' :
      validation === 'Não exigida' ? 'A OS não exigiu assinatura da Qualidade.' : 'Sem registro de assinatura da Qualidade.') },
  ]
  const answered = executions.filter(execution => list(execution.checklist).length)
  const checklist = answered.length ? answered.flatMap(execution => [
    cells([['Execução', workDate(execution.conclusao ?? execution.inicio)]]),
    ...checklistRows(execution.checklist),
  ]) : checklistRows(row.checklist_planejado)
  if (checklist.length) sections.push({ title: answered.length ? 'Checklist' : 'Checklist previsto', rows: checklist })
  return {
    code: workText(row.codigo),
    title: workText(row.titulo),
    status: workText(label(row.status)),
    completed: row.status === 'COMPLETED',
    company: {
      name: String(company?.nome || row.planta || 'Unidade industrial'),
      logo: configuredLogo || (useTozziLogo ? tozziOrderLogo : ''),
      color: typeof company?.cor === 'string' && /^#[0-9a-f]{6}$/i.test(company.cor) ? company.cor : useTozziLogo ? '#b51624' : undefined,
    },
    sections: sections.map(section => ({ ...section, rows: section.rows.filter(row => row.length) })),
  }
}
