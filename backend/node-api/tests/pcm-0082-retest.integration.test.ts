import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { Pool } from 'pg';
import { buildApp } from '../src/app.js';
import { loadEnvironment } from '../src/config/environment.js';

interface Envelope<T> {
  data: T;
  error?: { code?: string; message?: string; details?: Record<string, unknown> };
}

test('retese PCM 0082: validação, conversão sem plano, ativos, atenção e disponibilidade', { skip: !process.env.SHARED_TEST_ADMIN_URL }, async () => {
  const adminUrl = new URL(process.env.SHARED_TEST_ADMIN_URL!);
  assert.match(adminUrl.pathname, /^\/(?:vorqix_shared_test_|fab_control_node_test_)\d{8}_\d{6}$/);
  assert.equal(new URL(process.env.DATABASE_URL!).pathname, adminUrl.pathname);
  const pool = new Pool({ connectionString: adminUrl.href });
  const app = await buildApp({ environment: loadEnvironment(), logger: true });
  await app.ready();
  const employees = ['USR-PRO-DEMO', 'USR-QUAL-DEMO', 'USR-SEG-DEMO', 'USR-PCM-DEMO'];
  const tokens = new Map<string, string>();
  const passwords: Record<string, string> = {
    'USR-PRO-DEMO': 'DEMO_PRODUCAO_PASSWORD',
    'USR-QUAL-DEMO': 'DEMO_QUALITY_PASSWORD',
    'USR-SEG-DEMO': 'DEMO_SAFETY_PASSWORD',
    'USR-PCM-DEMO': 'DEMO_PCM_PASSWORD',
  };
  const call = (employee: string, method: string, url: string, payload?: unknown) => app.inject({
    method: method as 'GET' | 'POST' | 'PUT',
    url,
    headers: { host: 'localhost', authorization: `Bearer ${tokens.get(employee)}` },
    ...(payload ? { payload } : {}),
  });

  try {
    const identity = await pool.query<{ tenant_id: string; id: string }>(
      `SELECT tenant.id AS tenant_id,ti.id FROM platform.tenants tenant
       JOIN iam.users ti ON ti.tenant_id=tenant.id AND ti.employee_number='USR-TI-DEMO'
       WHERE tenant.slug=$1`,
      [process.env.DEV_TENANT_SLUG],
    );
    assert.ok(identity.rows[0], 'tenant e usuário TI de teste devem existir no banco isolado');
    const tenantId = identity.rows[0].tenant_id;
    for (const employee of employees) {
      const user = await pool.query<{ id: string }>(
        'SELECT id FROM iam.users WHERE tenant_id=$1 AND employee_number=$2',
        [tenantId, employee],
      );
      assert.ok(user.rows[0], `usuário ${employee} ausente no seed de teste`);
      await pool.query(
        `INSERT INTO iam.user_scope_assignments(tenant_id,user_id,scope_type,assigned_by)
         VALUES($1,$2,'TENANT',$3) ON CONFLICT DO NOTHING`,
        [tenantId, user.rows[0].id, identity.rows[0].id],
      );
      const login = await app.inject({
        method: 'POST',
        url: '/v1/auth/login',
        headers: { host: 'localhost' },
        payload: { matricula: employee, senha: process.env[passwords[employee]!] },
      });
      assert.equal(login.statusCode, 200, `login ${employee}: ${JSON.stringify(login.json().error)}`);
      tokens.set(employee, login.json().data.token);
    }

    const sourceAssets = await call('USR-PRO-DEMO', 'GET', '/v1/shared/assets');
    assert.equal(sourceAssets.statusCode, 200, JSON.stringify(sourceAssets.json().error));
    const asset = sourceAssets.json<Envelope<{ itens: { id: string; tag: string }[] }>>().data.itens[0];
    assert.ok(asset, 'o seed deve disponibilizar ao menos um ativo para o fluxo');
    const catalog = await call('USR-PCM-DEMO', 'GET', '/v1/cmms/assets?limite=100');
    assert.equal(catalog.statusCode, 200, JSON.stringify(catalog.json().error));
    assert.ok(catalog.json().data.itens.some((item: { id: string }) => item.id === asset.id));

    const create = await call('USR-PRO-DEMO', 'POST', '/v1/shared/requests', {
      ativo_id: asset.id,
      titulo: 'Teste 0082 · falha crítica com ativo parado',
      descricao: 'Verificação integrada de parada, validação e conversão da ocorrência.',
      tipo: 'CORRECTIVE',
      qualidade: true,
      seguranca: true,
      chave_envio: randomUUID(),
      triagem: {
        situacao_atual: 'Ativo parado para o reteste integrado.',
        equipamento_parado: true,
        risco_parada: true,
        risco_seguranca: true,
        impacto_producao: true,
        impacto_qualidade: false,
        existe_redundancia: false,
      },
    });
    assert.equal(create.statusCode, 200, JSON.stringify(create.json().error));
    const occurrenceId = create.json().data.id as string;

    const blocked = await call('USR-PCM-DEMO', 'POST', `/v1/maintenance/occurrences/${occurrenceId}/decision`, {
      decisao: 'TRATAR', observacao: 'Aguardar aprovação das duas áreas antes do tratamento.',
    });
    assert.equal(blocked.statusCode, 409);
    assert.equal(blocked.json().error.code, 'PRE_OS_VALIDATIONS_REQUIRED');
    assert.match(blocked.json().error.message, /Qualidade.*Segurança/);

    for (const [employee, area] of [['USR-QUAL-DEMO', 'QUALITY'], ['USR-SEG-DEMO', 'SAFETY']]) {
      const queue = await call(employee!, 'GET', `/v1/shared/requests?validacao_pendente=${area}&situacao=OPEN`);
      assert.equal(queue.statusCode, 200, JSON.stringify(queue.json().error));
      assert.ok(queue.json().data.itens.some((item: { id: string }) => item.id === occurrenceId));
      const validation = await call(employee!, 'POST', `/v1/shared/requests/${occurrenceId}/validation`, {
        decisao: 'APPROVE', observacao: `Validação ${area} registrada no teste de integração.`,
      });
      assert.equal(validation.statusCode, 200, JSON.stringify(validation.json().error));
      assert.ok(validation.json().data.decidida_em);
    }

    const ownRequest = await call('USR-QUAL-DEMO', 'POST', '/v1/shared/requests', {
      ativo_id: asset.id,
      titulo: 'Teste de segregação do solicitante',
      descricao: 'O mesmo usuário que abriu não pode validar a própria solicitação.',
      tipo: 'CORRECTIVE', qualidade: true, seguranca: false, chave_envio: randomUUID(),
    });
    assert.equal(ownRequest.statusCode, 200);
    const selfValidation = await call('USR-QUAL-DEMO', 'POST', `/v1/shared/requests/${ownRequest.json().data.id}/validation`, {
      decisao: 'APPROVE', observacao: 'Tentativa própria que deve ser recusada pelo servidor.',
    });
    assert.equal(selfValidation.statusCode, 403);
    assert.equal(selfValidation.json().error.code, 'REQUESTER_CANNOT_VALIDATE');

    const detail = await call('USR-PCM-DEMO', 'GET', `/v1/shared/requests/${occurrenceId}`);
    assert.equal(detail.statusCode, 200);
    assert.equal(detail.json().data.validacoes_pre_os.length, 2);
    assert.ok(detail.json().data.validacoes_pre_os.every((item: { nome: string; decidida_em: string }) => item.nome && item.decidida_em));
    const audit = await pool.query<{ count: number }>(
      `SELECT count(*)::integer AS count FROM audit.events
       WHERE tenant_id=$1 AND entity_id=$2 AND action='SHARED_REQUEST_APPROVED'`,
      [tenantId, occurrenceId],
    );
    assert.equal(audit.rows[0]?.count, 2);
    const criticalRequests = await call('USR-PCM-DEMO', 'GET', '/v1/shared/requests?situacao=OPEN');
    assert.equal(criticalRequests.statusCode, 200);
    assert.ok(criticalRequests.json().data.itens.some((item: { id: string; prioridade: string }) => item.id === occurrenceId && item.prioridade === 'CRITICAL'));

    const start = new Date(Date.now() - 86400000).toISOString();
    const end = new Date(Date.now() + 1000).toISOString();
    const dashboard = await call('USR-PCM-DEMO', 'GET', `/v1/analytics/technical-summary?inicio=${encodeURIComponent(start)}&fim=${encodeURIComponent(end)}&limite_ranking=10`);
    assert.equal(dashboard.statusCode, 200, JSON.stringify(dashboard.json().error));
    assert.equal(dashboard.json().data.pcm.confiabilidade.ativos_considerados,
      catalog.json().data.itens.filter((item: { status_ciclo_vida: string }) => item.status_ciclo_vida === 'ACTIVE').length);
    assert.ok(dashboard.json().data.pcm.atual.solicitacoes_criticas_aguardando_pcm >= 1);
    assert.ok(dashboard.json().data.pcm.atual.ativos_parados >= 1);
    assert.ok(dashboard.json().data.pcm.confiabilidade.disponibilidade_percentual < 100);

    const treatment = await call('USR-PCM-DEMO', 'POST', `/v1/maintenance/occurrences/${occurrenceId}/decision`, {
      decisao: 'TRATAR', observacao: 'As aprovações foram registradas, iniciar tratamento agora.',
    });
    assert.equal(treatment.statusCode, 200, JSON.stringify(treatment.json().error));
    const workOrder = await call('USR-PCM-DEMO', 'POST', '/v1/maintenance/work-orders', {
      decisao_pcm: 'RELEASE', ativo_id: asset.id, tipo_origem: 'OCCURRENCE', entidade_origem_id: occurrenceId,
      tipo_trabalho: 'CORRECTIVE', modo_execucao: 'INTERNAL', categoria_melhoria: null,
      titulo: 'OS corretiva sem plano do reteste 0082', descricao: 'Conversão sem checklist e plano obrigatório.',
      prioridade: 'CRITICAL', responsavel_id: null, programada_para: null,
      analise_tecnica: { parecer_pcm: 'Aprovada após validação da ocorrência.', validacao_qualidade: true, validacao_seguranca: true, especialidade: 'Técnico de Manutenção' },
    });
    assert.equal(workOrder.statusCode, 200, JSON.stringify(workOrder.json().error));
    assert.equal(workOrder.json().data.ativo_id, asset.id);
    assert.ok(['RELEASED', 'IN_PROGRESS'].includes(workOrder.json().data.status));
  } finally {
    await app.close();
    await pool.end();
  }
});
