import assert from 'node:assert/strict';
import test from 'node:test';
import type { PoolClient } from 'pg';

import { AdminRepository } from '../src/modules/admin/admin.repository.js';

test('diagnóstico de integridade restringe cada fonte e relação ao tenant atual', async () => {
  let capturedSql = '';
  const client = {
    query: async (sql: string) => {
      capturedSql = sql;
      return { rows: [] };
    },
  } as unknown as PoolClient;

  const issues = await new AdminRepository().monitoringIssues(client);

  assert.deepEqual(issues, []);
  assert.match(capturedSql, /current_setting\('app\.tenant_id'\)::uuid/u);
  for (const [table, alias] of [
    ['maintenance.checklist_template_versions', 'version'],
    ['maintenance.maintenance_plan_versions', 'plan'],
    ['maintenance.work_orders', 'work_order'],
    ['maintenance.work_order_actions', 'action'],
    ['maintenance.executions', 'execution'],
    ['maintenance.equipment_stops', 'equipment_stop'],
  ] as const) {
    assert.ok(capturedSql.includes(`FROM ${table} ${alias}`));
    assert.ok(
      capturedSql.includes(`${alias}.tenant_id = (SELECT tenant_id FROM tenant_scope)`),
      `${table} deve filtrar pelo tenant atual`,
    );
  }

  assert.match(
    capturedSql,
    /checklist\.tenant_id = plan\.tenant_id[\s\S]*?checklist\.id = plan\.checklist_template_version_id/u,
  );
  assert.match(
    capturedSql,
    /plan\.tenant_id = work_order\.tenant_id[\s\S]*?plan\.id = work_order\.maintenance_plan_version_id/u,
  );
  assert.match(
    capturedSql,
    /work_order\.tenant_id = action\.tenant_id[\s\S]*?work_order\.id = action\.work_order_id/u,
  );
  assert.match(capturedSql, /item\.tenant_id = version\.tenant_id/u);
  assert.match(capturedSql, /item\.tenant_id = plan\.tenant_id/u);
  assert.match(capturedSql, /item\.tenant_id = work_order\.tenant_id/u);
});
