import { useState } from 'react'
import { type SharedRow, workDate, workLabels, workText } from './sharedWorkModel'
import { downloadOrderPdf, printOrder, type OrderDocument } from './qualityOrderDocument'

type RecordFields = Record<string, unknown>

function fields(values: [string, unknown][]): string[] {
  return values.flatMap(([name, value]) => value == null || value === '' || value === '—' ? [] : [`${name}: ${value}`])
}

function buildDocument(row: SharedRow): OrderDocument {
  const occurrence = row.ocorrencia_original as RecordFields | null
  const executions = (row.execucoes ?? []) as RecordFields[]
  const signatures = ((row.assinaturas ?? []) as RecordFields[]).filter(signature =>
    signature.area
      ? ['QUALITY', 'QUALIDADE'].includes(String(signature.area))
      : String(signature.perfil ?? '').split(',').some(role => ['QUALITY', 'QUALIDADE'].includes(role.trim())),
  )
  return {
    code: workText(row.codigo),
    title: workText(row.titulo),
    sections: [
      {
        title: 'Dados da ordem',
        lines: fields([
          ['Situação', workLabels[String(row.status)] ?? row.status],
          ['Linha', row.linha],
          ['Equipamento', [row.ativo_tag, row.ativo_nome].filter(Boolean).join(' · ')],
          ['Responsável designado', row.responsavel],
          ['Criada em', workDate(row.criada_em)],
          ['Encerrada em', workDate(row.encerrada_em)],
        ]),
      },
      {
        title: 'Ocorrência original',
        lines: occurrence ? fields([
          ['Título', occurrence.titulo],
          ['Relato', occurrence.descricao],
          ['Registrada por', occurrence.responsavel],
          ['Registrada em', workDate(occurrence.data)],
        ]) : ['Nenhuma ocorrência vinculada disponível para consulta.'],
      },
      {
        title: 'Retorno da Manutenção',
        lines: executions.length ? executions.flatMap(execution => fields([
          ['Resultado', execution.resultado],
          ['Observação', execution.observacao],
          ['Responsável pela execução', execution.executor],
          ['Início', workDate(execution.inicio)],
          ['Conclusão técnica', workDate(execution.conclusao)],
          ['Situação da execução', workLabels[String(execution.status)] ?? execution.status],
        ])) : ['Nenhuma execução registrada.'],
      },
      {
        title: 'Validação da Qualidade',
        lines: signatures.length ? signatures.flatMap(signature => [
          'Assinada',
          ...fields([
            ['Resultado', signature.significado],
            ['Responsável', signature.nome],
            ['Assinada em', workDate(signature.data)],
          ]),
        ]) : [row.validacao_qualidade_exigida === false ? 'Não exigida' : 'Sem registro de assinatura da Qualidade'],
      },
    ],
  }
}

export function QualityOrderHistory({ row }: { row: SharedRow }) {
  const [error, setError] = useState('')
  const document = buildDocument(row)
  function exportOrder(action: (order: OrderDocument) => void) {
    setError('')
    try { action(document) }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Não foi possível preparar a OS.') }
  }
  return (
    <>
      {document.sections.slice(1).map(section => (
        <section key={section.title} aria-label={section.title}>
          <h3>{section.title}</h3>
          {section.lines.map((line, index) => <p key={index} className="shared-work__multiline">{line}</p>)}
        </section>
      ))}
      <div className="shared-work__actions">
        <button type="button" onClick={() => exportOrder(downloadOrderPdf)}>Baixar PDF</button>
        <button type="button" onClick={() => exportOrder(printOrder)}>Imprimir OS</button>
      </div>
      {error ? <p role="alert">{error}</p> : null}
    </>
  )
}
