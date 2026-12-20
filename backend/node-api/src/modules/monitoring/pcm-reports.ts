import { loadPcmManagement } from './pcm-management.js';
import type { PoolClient, QueryResultRow } from 'pg';
import type { AnalyticsQuery } from './monitoring.types.js';

interface PcmReportsRow extends QueryResultRow {
  readonly relatorios: Readonly<Record<string, unknown>>;
}

/**
 * Consolidated report data for the PCM view.  This query deliberately reads the
 * same time window chosen in the dashboard; it never manufactures an MTTR for
 * a month without completed failures.
 */
export async function loadPcmReports(client: PoolClient, query: AnalyticsQuery): Promise<unknown> {
  const result = await client.query<PcmReportsRow>(
    `WITH bounds AS (
       SELECT $1::timestamptz AS start_at, LEAST($2::timestamptz, now()) AS end_at
     ), scoped_orders AS (
       SELECT work_order.*, asset.tag AS ativo_tag, asset.name AS ativo_nome,
         sector.name AS setor_nome,line.name AS linha_nome, responsible.name AS responsavel_nome
       FROM maintenance.work_orders work_order
       JOIN cmms.assets asset ON asset.id=work_order.asset_id AND asset.tenant_id=work_order.tenant_id
       JOIN cmms.lines line ON line.id=asset.line_id AND line.tenant_id=asset.tenant_id
       JOIN cmms.sectors sector ON sector.id=line.sector_id AND sector.tenant_id=line.tenant_id
       LEFT JOIN iam.users responsible ON responsible.id=work_order.responsible_id AND responsible.tenant_id=work_order.tenant_id
       CROSS JOIN bounds
       WHERE asset.tenant_id=nullif(current_setting('app.tenant_id',true),'')::uuid
         AND asset.lifecycle_status='ACTIVE' AND asset.deleted_at IS NULL
         AND ($3::uuid IS NULL OR asset.id=$3)
         AND maintenance.shared_asset_visible(asset.id,nullif(current_setting('app.user_id',true),'')::uuid)
         AND work_order.created_at < bounds.end_at
     ), period_orders AS (
       SELECT * FROM scoped_orders CROSS JOIN bounds
       WHERE COALESCE(completed_at, scheduled_for, opened_at, created_at) >= bounds.start_at
         AND COALESCE(completed_at, scheduled_for, opened_at, created_at) <= bounds.end_at
     ), execution_by_technician AS (
       SELECT execution.operator_id, person.name AS nome,
         count(*)::integer AS execucoes,
         COALESCE(sum(execution.duration_seconds), 0)::bigint AS segundos_apontados
       FROM maintenance.executions execution
       JOIN iam.users person ON person.id=execution.operator_id AND person.tenant_id=execution.tenant_id
       JOIN scoped_orders work_order ON work_order.id=execution.work_order_id AND work_order.tenant_id=execution.tenant_id
       CROSS JOIN bounds
       WHERE execution.completed_at IS NOT NULL
         AND execution.completed_at >= bounds.start_at AND execution.completed_at <= bounds.end_at
       GROUP BY execution.operator_id, person.name
     ), execution_details AS (
       SELECT execution.id, work_order.id AS ordem_id, action.id AS acao_id,
              person.name AS tecnico_nome, work_order.operational_code AS ordem_codigo,
              work_order.code AS ordem_codigo_legado,
         work_order.title AS titulo, asset.tag AS ativo_tag,
         execution.started_at AS iniciada_em, execution.completed_at AS concluida_em,
         execution.duration_seconds AS duracao_segundos,
         COALESCE(execution.paused_seconds, 0)::bigint AS segundos_pausados,
         COALESCE((SELECT sum(usage.total_cost)
                   FROM maintenance.material_usage usage
                   WHERE usage.tenant_id=execution.tenant_id
                     AND usage.execution_id=execution.id), 0)::numeric AS custo_materiais_total,
         (SELECT count(*)::integer
          FROM maintenance.material_usage usage
          WHERE usage.tenant_id=execution.tenant_id
            AND usage.execution_id=execution.id) AS itens_materiais
       FROM maintenance.executions execution
       JOIN iam.users person ON person.id=execution.operator_id AND person.tenant_id=execution.tenant_id
       JOIN scoped_orders work_order ON work_order.id=execution.work_order_id AND work_order.tenant_id=execution.tenant_id
       LEFT JOIN maintenance.work_order_actions action
         ON action.id=execution.work_order_action_id AND action.tenant_id=execution.tenant_id
       JOIN cmms.assets asset ON asset.id=work_order.asset_id AND asset.tenant_id=work_order.tenant_id
       CROSS JOIN bounds
       WHERE execution.completed_at IS NOT NULL
         AND execution.completed_at >= bounds.start_at AND execution.completed_at <= bounds.end_at
       ORDER BY execution.completed_at DESC
       LIMIT 100
     ), material_costs AS (
       SELECT usage.total_cost, usage.quantity AS quantidade, work_order.id AS work_order_id,
         work_order.operational_code AS ordem_codigo,work_order.title AS titulo,work_order.asset_id,
         work_order.setor_nome,work_order.linha_nome,asset.tag AS ativo_tag, asset.name AS ativo_nome
       FROM maintenance.material_usage usage
       JOIN maintenance.executions execution ON execution.id=usage.execution_id
         AND execution.tenant_id=usage.tenant_id
       JOIN scoped_orders work_order ON work_order.id=execution.work_order_id AND work_order.tenant_id=execution.tenant_id
       JOIN cmms.assets asset ON asset.id=work_order.asset_id AND asset.tenant_id=work_order.tenant_id
       CROSS JOIN bounds
       WHERE execution.completed_at IS NOT NULL
         AND execution.completed_at >= bounds.start_at AND execution.completed_at <= bounds.end_at
     ), annual_material_costs AS (
       SELECT usage.total_cost FROM maintenance.material_usage usage
       JOIN maintenance.executions execution ON execution.id=usage.execution_id
         AND execution.tenant_id=usage.tenant_id
       JOIN maintenance.work_orders work_order ON work_order.id=execution.work_order_id
         AND work_order.tenant_id=execution.tenant_id
       JOIN cmms.assets asset ON asset.id=work_order.asset_id AND asset.tenant_id=work_order.tenant_id
       WHERE execution.completed_at>=date_trunc('year',now()) AND execution.completed_at<=now()
         AND asset.tenant_id=nullif(current_setting('app.tenant_id',true),'')::uuid
         AND asset.lifecycle_status='ACTIVE' AND asset.deleted_at IS NULL
         AND ($3::uuid IS NULL OR asset.id=$3)
         AND maintenance.shared_asset_visible(asset.id,nullif(current_setting('app.user_id',true),'')::uuid)
     ), low_stock_materials AS (
       SELECT material.sku, COALESCE(NULLIF(material.friendly_name, ''), material.name) AS nome,
         material.unit AS unidade, material.current_stock AS estoque_atual,
         material.minimum_stock AS estoque_minimo, material.unit_cost AS valor_unitario
       FROM cmms.materials material
       WHERE material.tenant_id=nullif(current_setting('app.tenant_id',true),'')::uuid
         AND material.status='ACTIVE'
         AND material.deleted_at IS NULL
         AND material.current_stock <= material.minimum_stock
     ), monthly_mttr AS (
       SELECT month_start,
         round(avg(EXTRACT(EPOCH FROM (stop.completed_at-stop.started_at)))
           FILTER (WHERE stop.status='COMPLETED' AND stop.completed_at IS NOT NULL), 2) AS mttr_segundos
       FROM bounds
       CROSS JOIN LATERAL generate_series(
         date_trunc('month', bounds.start_at), date_trunc('month', bounds.end_at), interval '1 month'
       ) AS calendar(month_start)
       LEFT JOIN maintenance.equipment_stops stop
         ON stop.started_at >= calendar.month_start
         AND stop.started_at < calendar.month_start + interval '1 month'
         AND stop.stop_type IN ('UNPLANNED','NAO_PLANEJADA','TECHNICAL_ALERT')
         AND stop.status <> 'CANCELLED'
       LEFT JOIN cmms.assets asset ON asset.id=stop.asset_id AND asset.tenant_id=stop.tenant_id
         AND asset.tenant_id=nullif(current_setting('app.tenant_id',true),'')::uuid
         AND asset.lifecycle_status='ACTIVE' AND asset.deleted_at IS NULL
         AND ($3::uuid IS NULL OR asset.id=$3)
         AND maintenance.shared_asset_visible(asset.id,nullif(current_setting('app.user_id',true),'')::uuid)
       WHERE stop.id IS NULL OR asset.id IS NOT NULL
       GROUP BY month_start
     )
     SELECT jsonb_build_object(
       'ordens', jsonb_build_object(
         'abertas', (SELECT count(*) FROM scoped_orders WHERE status NOT IN ('COMPLETED','CANCELLED')),
         'concluidas_no_periodo', (SELECT count(*) FROM period_orders WHERE status='COMPLETED'),
         'atrasadas', (SELECT count(*) FROM scoped_orders WHERE status NOT IN ('COMPLETED','CANCELLED') AND scheduled_for < now()),
         'por_tipo', COALESCE((SELECT jsonb_agg(row) FROM (
           SELECT work_type AS tipo, count(*)::integer AS quantidade FROM period_orders GROUP BY work_type ORDER BY quantidade DESC, tipo
         ) row), '[]'::jsonb),
         'por_prioridade', COALESCE((SELECT jsonb_agg(row) FROM (
           SELECT priority AS prioridade, count(*)::integer AS quantidade FROM scoped_orders
           WHERE status NOT IN ('COMPLETED','CANCELLED') GROUP BY priority ORDER BY quantidade DESC, prioridade
         ) row), '[]'::jsonb)
       ),
       'preventivas', jsonb_build_object(
         'programadas_no_periodo', (SELECT count(*) FROM period_orders WHERE work_type='PREVENTIVE' AND scheduled_for IS NOT NULL),
         'concluidas_no_prazo', (SELECT count(*) FROM period_orders WHERE work_type='PREVENTIVE' AND status='COMPLETED' AND completed_at <= scheduled_for),
         'concluidas_com_atraso', (SELECT count(*) FROM period_orders WHERE work_type='PREVENTIVE' AND status='COMPLETED' AND completed_at > scheduled_for),
         'pendentes', (SELECT count(*) FROM scoped_orders WHERE work_type='PREVENTIVE' AND status NOT IN ('COMPLETED','CANCELLED')),
         'concluidas_detalhes',COALESCE((SELECT jsonb_agg(row) FROM (
           SELECT id,operational_code AS codigo,title AS titulo,ativo_tag,ativo_nome,setor_nome,
             responsavel_nome,scheduled_for AS programada_para,completed_at AS concluida_em,
             completed_at > scheduled_for AS com_atraso
           FROM period_orders WHERE work_type='PREVENTIVE' AND status='COMPLETED'
             AND scheduled_for IS NOT NULL
           ORDER BY completed_at DESC,id LIMIT 500
         ) row),'[]'::jsonb)
       ),
       'tecnicos', COALESCE((SELECT jsonb_agg(row) FROM (
         SELECT operator_id AS id, nome, execucoes, segundos_apontados FROM execution_by_technician
         ORDER BY segundos_apontados DESC, execucoes DESC, nome LIMIT 20
       ) row), '[]'::jsonb),
       'custos_materiais', jsonb_build_object(
         'total_ano_atual',COALESCE((SELECT sum(total_cost) FROM annual_material_costs),0),
         'por_ordem',COALESCE((SELECT jsonb_agg(row) FROM (
           SELECT work_order_id AS ordem_id,ordem_codigo,titulo,ativo_tag,ativo_nome,setor_nome,linha_nome,
             sum(total_cost) AS custo_total,count(*)::integer AS registros_consumo
           FROM material_costs GROUP BY work_order_id,ordem_codigo,titulo,ativo_tag,ativo_nome,setor_nome,linha_nome
           ORDER BY custo_total DESC,ordem_codigo LIMIT 500
         ) row),'[]'::jsonb),
         'total', COALESCE((SELECT sum(total_cost) FROM material_costs), 0),
         'itens_consumidos', (SELECT count(*)::integer FROM material_costs),
         'ordens_com_consumo', (SELECT count(DISTINCT work_order_id)::integer FROM material_costs),
         'por_ativo', COALESCE((SELECT jsonb_agg(row) FROM (
           SELECT ativo_tag, ativo_nome, sum(total_cost) AS custo_total, count(*)::integer AS itens_consumidos
           FROM material_costs
           GROUP BY ativo_tag, ativo_nome
           ORDER BY custo_total DESC, ativo_tag
           LIMIT 5
         ) row), '[]'::jsonb)
       ),
       'estoque_baixo', jsonb_build_object(
         'quantidade', (SELECT count(*)::integer FROM low_stock_materials),
         'itens', COALESCE((SELECT jsonb_agg(row) FROM (
           SELECT sku, nome, unidade, estoque_atual, estoque_minimo, valor_unitario
           FROM low_stock_materials
           ORDER BY (estoque_atual - estoque_minimo), sku
           LIMIT 10
         ) row), '[]'::jsonb)
       ),
       'almoxarifado',jsonb_build_object(
         'disponiveis',(SELECT count(*) FROM cmms.materials WHERE tenant_id=nullif(current_setting('app.tenant_id',true),'')::uuid AND status='ACTIVE' AND deleted_at IS NULL AND current_stock>0),
         'sem_saldo',(SELECT count(*) FROM cmms.materials WHERE tenant_id=nullif(current_setting('app.tenant_id',true),'')::uuid AND status='ACTIVE' AND deleted_at IS NULL AND current_stock<=0),
         'itens',COALESCE((SELECT jsonb_agg(row) FROM (
           SELECT id,sku,name AS nome,friendly_name AS nome_facil,unit AS unidade,
             current_stock AS estoque_atual,minimum_stock AS estoque_minimo,unit_cost AS valor_unitario
           FROM cmms.materials WHERE tenant_id=nullif(current_setting('app.tenant_id',true),'')::uuid AND status='ACTIVE' AND deleted_at IS NULL
           ORDER BY sku,id LIMIT 500
         ) row),'[]'::jsonb)),
       'execucoes_detalhadas', COALESCE((SELECT jsonb_agg(row) FROM (
         SELECT id, ordem_id, acao_id, tecnico_nome, ordem_codigo, titulo, ativo_tag, iniciada_em,
           concluida_em, duracao_segundos, segundos_pausados,
           custo_materiais_total, itens_materiais
         FROM execution_details ORDER BY concluida_em DESC
       ) row), '[]'::jsonb),
       'mttr_mensal', COALESCE((SELECT jsonb_agg(row) FROM (
         SELECT to_char(month_start, 'YYYY-MM') AS mes, mttr_segundos FROM monthly_mttr ORDER BY month_start
       ) row), '[]'::jsonb)
     ) AS relatorios`,
    [query.startAt, query.endAt, query.assetId],
  );
  const reports = result.rows[0]?.relatorios;
  if (!reports) throw new Error('A consulta de relatórios PCM não retornou dados.');
  return { ...reports, gestao: await loadPcmManagement(client, query) };
}
