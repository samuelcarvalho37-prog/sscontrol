import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { CAPABILITY_CATALOG, routeCapability } from '../src/modules/auth/capability-catalog.js';
import { effectiveCapabilities, policyAllows } from '../src/modules/auth/permission-policy.js';
import { CAPABILITY_MATRIX_ASSIGNMENTS, DETAILED_PERMISSION_CATALOG, PERMISSION_CATALOG } from '../src/modules/auth/permission-catalog.js';
import { CAPABILITY_MATRIX_EXCLUSIONS } from '../src/modules/auth/capability-matrix.js';
import { AdminRepository } from '../src/modules/admin/admin.repository.js';
import type { PoolClient } from 'pg';

const full = { personalizavel: true, permissoes: null, recursos: null };
test('perfis padrão liberam os fluxos básicos por função sem ampliar operações críticas', async () => {
  const grants = new Map<string, readonly string[]>();
  const client = {
    query: async (sql: string, values: readonly unknown[] = []) => {
      if (sql.includes('INSERT INTO iam.roles'))
        return { rows: [{ id: `role:${String(values[1])}` }] };
      if (sql.includes('INSERT INTO iam.role_capabilities')) {
        grants.set(String(values[1]).replace(/^role:/u, ''), values[2] as readonly string[]);
        assert.match(sql, /ON CONFLICT.*DO NOTHING/su);
        return { rows: [] };
      }
      throw new Error(`Consulta inesperada no teste de modelos: ${sql}`);
    },
  } as unknown as PoolClient;

  await new AdminRepository().ensureDefaultProfiles(client, 'tenant-test');

  for (const profile of ['PCM', 'QUALIDADE', 'SEGURANCA', 'PRODUCAO']) {
    const capabilities = new Set(grants.get(profile));
    assert.ok(capabilities.has('maintenance.shared.read'), `${profile} deve consultar solicitações e OS`);
    assert.ok(capabilities.has('maintenance.shared.request'), `${profile} deve abrir solicitação`);
  }
  assert.equal(grants.has('GESTOR_TECNICO'), false, 'gestor separado não é mais provisionado');
  assert.equal(grants.has('OPERADOR'), false, 'operador separado não é mais provisionado');
  assert.ok(grants.get('PCM')?.includes('maintenance.checklists.read'));
  assert.ok(grants.get('PCM')?.includes('maintenance.plans.read'));
  assert.ok(grants.get('PCM')?.includes('access.post.maintenance.work_orders.workOrderId.promote_to_plan'));
  assert.ok(grants.get('QUALIDADE')?.includes('maintenance.shared.read'));
  assert.ok(grants.get('QUALIDADE')?.includes('maintenance.shared.observe.quality'));
  assert.ok(!grants.get('QUALIDADE')?.includes('maintenance.shared.observe.safety'));
  assert.ok(grants.get('SEGURANCA')?.includes('maintenance.shared.read'));
  assert.ok(grants.get('SEGURANCA')?.includes('maintenance.shared.observe.safety'));
  assert.ok(!grants.get('SEGURANCA')?.includes('maintenance.shared.observe.quality'));
  assert.ok(!grants.get('TECNICO')?.includes('maintenance.shared.request'));
  assert.ok(!grants.get('PRODUCAO')?.includes('maintenance.work-orders.release'));
});
test('acompanhamento de qualidade e segurança preserva decisões específicas', () => {
  const code = 'maintenance.shared.observe.quality';
  assert.ok(effectiveCapabilities([code], full).includes(code));
  assert.ok(!effectiveCapabilities([code], full).includes('maintenance.shared.observe.safety'));
  assert.ok(!effectiveCapabilities([code], { ...full, recursos: ['CADASTROS'] }).includes(code));
});
test('cada ação protegida do catálogo tem identidade única e explicação de impacto', () => {
  assert.equal(new Set(CAPABILITY_CATALOG.map((item) => item.id)).size, CAPABILITY_CATALOG.length);
  for (const item of CAPABILITY_CATALOG) {
    assert.ok(item.nome.length > 3);
    assert.ok(item.impacto.length > 3);
    if (item.rota) {
      const split = item.rota.indexOf(' ');
      assert.equal(
        routeCapability(item.rota.slice(0, split), item.rota.slice(split + 1), item.legado),
        item.id,
      );
    }
  }
});
test('a matriz expõe 64 capacidades sem duplicar ou perder permissões detalhadas', () => {
  assert.equal(PERMISSION_CATALOG.length + CAPABILITY_MATRIX_EXCLUSIONS.length, 64);
  assert.equal(PERMISSION_CATALOG.length, 64 - CAPABILITY_MATRIX_EXCLUSIONS.length);
  assert.equal(new Set(PERMISSION_CATALOG.map((item) => item.id)).size, PERMISSION_CATALOG.length);
  assert.ok(CAPABILITY_MATRIX_EXCLUSIONS.every((item) => item.reason.length > 20));
  assert.ok(CAPABILITY_MATRIX_ASSIGNMENTS.every((assignment) => assignment.detailed.length > 0));
  const mapped = CAPABILITY_MATRIX_ASSIGNMENTS.flatMap((assignment) => assignment.detailed.map((item) => item.id));
  assert.equal(mapped.length, DETAILED_PERMISSION_CATALOG.length);
  assert.equal(new Set(mapped).size, mapped.length);
});
test('nível sensível implica os níveis inferiores do mesmo recurso sem cruzar recursos', () => {
  const sensitive = 'cap.pessoas_acesso.sensivel';
  const readUsers = routeCapability('GET', '/v1/admin/users', 'admin.identity.read');
  const readAssets = routeCapability('GET', '/v1/cmms/assets', 'cmms.assets.read');
  assert.equal(policyAllows({ ...full, permissoes: [sensitive] }, readUsers), true);
  assert.equal(policyAllows({ ...full, permissoes: [sensitive] }, readAssets), false);
});
test('criar e editar parâmetros são independentes e não mudam o perfil ou o tema', () => {
  const create = routeCapability('POST', '/v1/cmms/parameters', '');
  const edit = routeCapability('PATCH', '/v1/cmms/parameters/:parameterId', '');
  assert.notEqual(create, edit);
  const active = effectiveCapabilities([create], full);
  assert.ok(active.includes(create));
  assert.ok(!active.includes(edit));
  assert.ok(active.includes('cmms.parameters.manage'));
});
test('QR e consulta de ativos têm permissões distintas', () => {
  assert.notEqual(
    routeCapability('GET', '/v1/cmms/qr-context/:code', ''),
    routeCapability('GET', '/v1/cmms/assets', ''),
  );
});
test('teto do plano restringe ações e módulos sem conceder ações ao usuário', () => {
  const create = routeCapability('POST', '/v1/cmms/parameters', '');
  assert.equal(policyAllows({ ...full, permissoes: [] }, create), false);
  assert.equal(policyAllows({ ...full, recursos: [] }, create), false);
  assert.ok(!effectiveCapabilities([], full).includes(create));
  assert.ok(
    !effectiveCapabilities([create], { ...full, permissoes: [] }).includes(
      'cmms.parameters.manage',
    ),
  );
});
test('rotas de governança distinguem documentos, importação e restauração', () => {
  const routes = [
    ['GET', '/v1/admin/documents'],
    ['GET', '/v1/admin/imports'],
    ['POST', '/v1/admin/backups/:backupId/restore'],
  ] as const;
  const keys = routes.map(([method, path]) =>
    routeCapability(method, path, 'admin.governance.read'),
  );
  assert.equal(new Set(keys).size, 3);
});
test('rotas estáticas autorizadas permanecem cobertas pelo catálogo', async () => {
  for (const module of [
    'admin/admin',
    'catalog/catalog',
    'governance/governance',
    'monitoring/monitoring',
    'operations/operations',
    'planning/planning',
  ]) {
    const source = await readFile(
      new URL(`../src/modules/${module}.routes.ts`, import.meta.url),
      'utf8',
    );
    const routePattern = /app\.(get|post|put|patch|delete)\('([^']+)'/g;
    const matches = Array.from(source.matchAll(routePattern));
    for (let i = 0; i < matches.length; i++) {
      const match = matches[i];
      if (!match?.[1] || !match[2]) continue;
      const block = source.slice(match.index, matches.at(i + 1)?.index ?? source.length);
      const original = /authorize\(request, '([^']+)'/.exec(block);
      if (original?.[1])
        assert.notEqual(
          routeCapability(match[1], match[2], original[1]),
          original[1],
          `${module} ${match[2]}`,
        );
    }
  }
});
test('promoção de OS encerrada exige capacidade granular de planos', () => {
  const route = '/v1/maintenance/work-orders/:workOrderId/promote-to-plan';
  const capability = routeCapability('POST', route, 'maintenance.plans.manage');
  assert.equal(capability, 'access.post.maintenance.work_orders.workOrderId.promote_to_plan');
  assert.ok(effectiveCapabilities([capability], full).includes('maintenance.plans.manage'));
  assert.ok(!effectiveCapabilities(['maintenance.plans.manage'], full).includes(capability));
});
