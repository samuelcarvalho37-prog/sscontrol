import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

let vite;
async function policyModule() {
  vite ??= await createServer({
    configFile: false,
    root: fileURLToPath(new URL('..', import.meta.url)),
    optimizeDeps: { noDiscovery: true },
    server: { middlewareMode: true },
  });
  return vite.ssrLoadModule('/src/components/postInterventionPolicy.ts');
}

async function apiClientModule() {
  vite ??= await createServer({
    configFile: false,
    root: fileURLToPath(new URL('..', import.meta.url)),
    optimizeDeps: { noDiscovery: true },
    server: { middlewareMode: true },
  });
  return vite.ssrLoadModule('/src/services/api/client.ts');
}

async function notificationPolicyModule() {
  vite ??= await createServer({
    configFile: false,
    root: fileURLToPath(new URL('..', import.meta.url)),
    optimizeDeps: { noDiscovery: true },
    server: { middlewareMode: true },
  });
  return vite.ssrLoadModule('/src/components/notificationPolicy.ts');
}

async function portalAccessModule() {
  vite ??= await createServer({
    configFile: false,
    root: fileURLToPath(new URL('..', import.meta.url)),
    optimizeDeps: { noDiscovery: true },
    server: { middlewareMode: true },
  });
  return vite.ssrLoadModule('/src/services/auth/portalAccess.ts');
}

test.after(async () => { await vite?.close(); });

test('mapeia seleção de áreas para as políticas persistidas existentes', async () => {
  const { postInterventionPolicySelectionError, selectedPostInterventionPolicy } = await policyModule();
  assert.equal(selectedPostInterventionPolicy(false, false), null);
  assert.equal(selectedPostInterventionPolicy(true, false), 'QUALIDADE');
  assert.equal(selectedPostInterventionPolicy(false, true), 'SEGURANCA');
  assert.equal(selectedPostInterventionPolicy(true, true), 'QUALIDADE_E_SEGURANCA');
  assert.equal(
    postInterventionPolicySelectionError(true, selectedPostInterventionPolicy(false, false)),
    'Selecione ao menos uma área responsável pela liberação pós-intervenção.',
  );
  assert.equal(
    postInterventionPolicySelectionError(false, selectedPostInterventionPolicy(false, false)),
    null,
  );
});

test('mostra a política lida da demanda, sem inferir pela descrição', async () => {
  const { postInterventionPolicyLabel } = await policyModule();
  assert.equal(postInterventionPolicyLabel(false), 'Não exigida');
  assert.equal(postInterventionPolicyLabel(true, 'QUALIDADE'), 'Qualidade');
  assert.equal(postInterventionPolicyLabel(true, 'SEGURANCA'), 'Segurança');
  assert.equal(postInterventionPolicyLabel(true, 'QUALIDADE_E_SEGURANCA'), 'Qualidade + Segurança');
  assert.equal(postInterventionPolicyLabel(true), 'Configuração pendente');
});

test('preserva a política persistida pela API no detalhe da OS', async () => {
  const { nodeActionRequest } = await apiClientModule();
  const request = nodeActionRequest('admin.intervencoes.detalhe', {
    token: 'session-placeholder',
    intervencao_id: 'work-order-id',
  });
  assert.ok(request?.transform);
  const mapped = request.transform({
    id: 'work-order-id',
    status: 'APPROVED',
    analise_tecnica: { exige_liberacao_pos_intervencao: true },
    validacao: {
      id: 'demand-id',
      status: 'OPEN',
      politica_assinatura: 'SEGURANCA',
      assinaturas_exigidas: 1,
      assinaturas_realizadas: 0,
    },
  });
  assert.equal(mapped.exige_liberacao_pos_intervencao, true);
  assert.equal(mapped.demanda.politica_assinatura, 'SEGURANCA');
});

test('não transforma ocorrência operacional em pendência de Qualidade ou Segurança', async () => {
  const {
    notificationNavigation,
    isNotificationActionableForProfile,
    isNotificationVisibleForProfile,
  } = await notificationPolicyModule();
  for (const entityType of [
    'OPERATIONAL_OCCURRENCE',
    'OCORRENCIAS_OPERACIONAIS',
    'PARADAS_EQUIPAMENTO',
  ]) {
    const occurrence = {
      tipo: 'OCCURRENCE_REPORTED',
      entidade_tipo: entityType,
      entidade_id: 'occurrence-internal-id',
    };
    for (const profile of ['QUALIDADE', 'SEGURANCA']) {
      assert.equal(isNotificationActionableForProfile(occurrence, profile), true);
      assert.equal(isNotificationVisibleForProfile(occurrence, profile), true);
      assert.deepEqual(notificationNavigation(occurrence, profile), {
        kind: 'occurrence',
        id: 'occurrence-internal-id',
      });
    }
    assert.equal(isNotificationVisibleForProfile(occurrence, 'PCM'), true);
    assert.deepEqual(notificationNavigation(occurrence, 'PCM'), {
      kind: 'occurrence',
      id: 'occurrence-internal-id',
    });
  }
});

test('notificação de solicitação abre o detalhe da fila compartilhada nos perfis validadores', async () => {
  const { notificationNavigation } = await notificationPolicyModule();
  const request = {
    tipo: 'OCCURRENCE_REPORTED',
    entidade_tipo: 'OPERATIONAL_OCCURRENCE',
    entidade_id: 'shared-request-id',
    solicitacao_pcm: true,
  };

  for (const profile of ['QUALIDADE', 'SEGURANCA']) {
    assert.deepEqual(notificationNavigation(request, profile), {
      kind: 'shared-request',
      id: 'shared-request-id',
    });
  }
  assert.deepEqual(notificationNavigation(request, 'PCM'), {
    kind: 'occurrence',
    id: 'shared-request-id',
  });
  assert.deepEqual(notificationNavigation({ ...request, solicitacao_pcm: false }, 'QUALIDADE'), {
    kind: 'occurrence',
    id: 'shared-request-id',
  });
});

test('PCM vê uma única notificação após a análise e o técnico só recebe item vinculado a OS', async () => {
  const {
    filterNotificationsForProfile,
    isNotificationVisibleForProfile,
    notificationNavigation,
  } = await notificationPolicyModule();
  const occurrence = {
    id: 'occurrence-notification',
    tipo: 'OCCURRENCE_REPORTED',
    entidade_tipo: 'OCORRENCIAS_OPERACIONAIS',
    entidade_id: 'occurrence-id',
    status: 'NAO_LIDA',
  };
  const analysis = {
    id: 'analysis-notification',
    tipo: 'ANALISE_TECNICA',
    entidade_tipo: 'ANALISES_TECNICAS',
    entidade_id: 'analysis-id',
    ocorrencia_origem_id: 'occurrence-id',
    status: 'NAO_LIDA',
  };

  assert.deepEqual(filterNotificationsForProfile([occurrence, analysis], 'PCM').map(item => item.id), ['analysis-notification']);
  assert.equal(isNotificationVisibleForProfile(occurrence, 'TECNICO'), false);
  assert.equal(isNotificationVisibleForProfile(analysis, 'TECNICO'), false);
  assert.equal(notificationNavigation(analysis, 'TECNICO'), null);

  const linkedAnalysis = { ...analysis, ordem_servico_id: 'work-order-id' };
  assert.equal(isNotificationVisibleForProfile(linkedAnalysis, 'TECNICO'), false);
  linkedAnalysis.acao_ordem_servico_id = 'action-id';
  assert.equal(isNotificationVisibleForProfile(linkedAnalysis, 'TECNICO'), true);
  assert.deepEqual(notificationNavigation(linkedAnalysis, 'TECNICO'), {
    kind: 'technician-action',
    actionId: 'action-id',
    workOrderId: 'work-order-id',
  });
});

test('técnico vê e abre notificações nativas de ação e ordem sem campos legados', async () => {
  const { filterNotificationsForProfile, notificationNavigation } = await notificationPolicyModule();
  for (const [entity, destination] of [
    ['WORK_ORDER_ACTION', { kind: 'technician-action', actionId: 'native-id' }],
    ['WORK_ORDER', { kind: 'technician-action', workOrderId: 'native-id' }],
  ]) {
    const item = { id: 'notice', tipo: 'WORK_ORDER_AVAILABLE', entidade_tipo: entity, entidade_id: 'native-id', status: 'NAO_LIDA' };
    assert.equal(filterNotificationsForProfile([item], 'TECNICO').length, 1);
    assert.deepEqual(notificationNavigation(item, 'TECNICO'), destination);
  }
});

test('notificação de falta de peça do PCM abre a pendência pelo ID interno', async () => {
  const { notificationNavigation, notificationActionLabel } = await notificationPolicyModule();
  const notification = {
    tipo: 'PART_SHORTAGE_REPORTED',
    entidade_tipo: 'WORK_ORDER_PART_SHORTAGE',
    entidade_id: 'shortage-internal-id',
    titulo: 'Falta de peça · OS-00000011',
  };
  assert.deepEqual(notificationNavigation(notification, 'PCM'), {
    kind: 'part-shortage',
    id: 'shortage-internal-id',
  });
  assert.deepEqual(notificationNavigation(notification, 'GESTOR'), {
    kind: 'part-shortage',
    id: 'shortage-internal-id',
  });
  assert.equal(notificationNavigation(notification, 'TECNICO'), null);
  assert.equal(notificationActionLabel(notification, 'PCM'), 'Ver contexto');
  assert.equal(notificationNavigation(notification, 'PCM').id.includes('OS-00000011'), false);
});

test('notificação explícita de pós-intervenção abre a demanda exata e mantém deep-link após refresh', async () => {
  const {
    notificationNavigation,
    notificationActionLabel,
    validationDemandFromSearch,
    filterNotificationsForProfile,
  } = await notificationPolicyModule();
  const notification = {
    tipo: 'POST_INTERVENTION_VALIDATION_REQUESTED',
    entidade_tipo: 'DEMANDAS_TECNICAS',
    entidade_id: '7bc8c66a-1418-4f5e-982f-8b897b71ca2f',
    titulo: 'Validação pós-intervenção · OS-00000011',
  };
  assert.deepEqual(notificationNavigation(notification, 'QUALIDADE'), {
    kind: 'technical-demand',
    id: '7bc8c66a-1418-4f5e-982f-8b897b71ca2f',
  });
  assert.deepEqual(notificationNavigation(notification, 'SEGURANCA'), {
    kind: 'technical-demand',
    id: '7bc8c66a-1418-4f5e-982f-8b897b71ca2f',
  });
  assert.equal(notificationActionLabel(notification, 'QUALIDADE'), 'Analisar validação');
  assert.equal(notificationNavigation(notification, 'QUALIDADE').id.includes('OS-00000011'), false);
  assert.deepEqual(
    filterNotificationsForProfile([
      { tipo: 'OCCURRENCE_REPORTED', entidade_tipo: 'OCORRENCIAS_OPERACIONAIS', entidade_id: 'old-occurrence-id' },
      notification,
    ], 'QUALIDADE').map((item) => item.entidade_id),
    ['old-occurrence-id', '7bc8c66a-1418-4f5e-982f-8b897b71ca2f'],
  );
  assert.equal(
    validationDemandFromSearch('?validationDemand=7bc8c66a-1418-4f5e-982f-8b897b71ca2f'),
    '7bc8c66a-1418-4f5e-982f-8b897b71ca2f',
  );
});

test('papéis com capability de revisão entram no portal sem receber acesso genérico de leitura de OS', async () => {
  const { allowsPortal } = await portalAccessModule();
  assert.equal(allowsPortal('GESTOR', 'QUALIDADE', ['maintenance.work-orders.review']), true);
  assert.equal(allowsPortal('GESTOR', 'SEGURANCA', ['maintenance.work-orders.review']), true);
  assert.equal(allowsPortal('GESTOR', 'QUALIDADE', []), false);
});
