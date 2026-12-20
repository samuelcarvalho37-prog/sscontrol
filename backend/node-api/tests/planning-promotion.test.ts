import assert from 'node:assert/strict';
import test from 'node:test';
import type { PoolClient } from 'pg';
import { PlanningService } from '../src/modules/planning/planning.service.js';
import type { Database } from '../src/infrastructure/database/database.js';
import type { AuthenticatedUser } from '../src/modules/auth/auth.types.js';
import type { MaintenancePlanInput, RequestAuditMetadata } from '../src/modules/planning/planning.types.js';

const actor = {
  id: 'user-1',
  tenantId: 'tenant-1',
  capabilities: ['maintenance.plans.manage'],
} as unknown as AuthenticatedUser;

const audit: RequestAuditMetadata = {
  traceId: 'trace-1',
  userAgent: null,
  ipAddress: '127.0.0.1',
  roleSnapshot: 'PCM',
};

const planInput: MaintenancePlanInput = {
  originWorkOrderId: 'work-order-1',
  code: 'PLN-001',
  name: 'Plano da OS encerrada',
  assetId: 'asset-1',
  componentId: null,
  planType: 'PREVENTIVE',
  checklistTemplateVersionId: null,
  criticality: 'MEDIUM',
  triggerType: 'PERIODICITY',
  triggerValue: null,
  triggerUnit: null,
  recurrenceDays: 30,
  estimatedDurationMinutes: 60,
  lockoutRequired: false,
  evidenceRequired: false,
  maximumSessions: 1,
  stopMode: 'EXECUTOR_DECISION',
  technicalAnalysis: {},
  technicalAreaId: null,
};

function serviceWithRepository(repository: Record<string, unknown>): PlanningService {
  const database = {
    withTransaction: async (_context: unknown, operation: (client: PoolClient) => Promise<unknown>) =>
      operation({} as PoolClient),
  } as Database;
  const service = new PlanningService(database) as unknown as { repository: Record<string, unknown> };
  service.repository = repository;
  return service as unknown as PlanningService;
}

test('plano recusa origem que ainda não foi encerrada e informa o estado atual', async () => {
  const service = serviceWithRepository({
    findWorkOrderForPlanPromotion: async () => ({ id: 'work-order-1', status: 'IN_PROGRESS', asset_id: 'asset-1', component_id: null }),
  });

  await assert.rejects(
    service.createPlan(actor, planInput, audit),
    (cause: unknown) => {
      assert.equal((cause as { code?: string }).code, 'WORK_ORDER_NOT_CLOSED_FOR_PLAN');
      assert.deepEqual((cause as { details?: unknown }).details, {
        work_order_id: 'work-order-1',
        current_status: 'IN_PROGRESS',
        required_status: 'COMPLETED',
      });
      return true;
    },
  );
});

test('promoção repetida da mesma OS retorna o plano existente sem criar outro', async () => {
  let creates = 0;
  const service = serviceWithRepository({
    findWorkOrderForPlanPromotion: async () => ({ id: 'work-order-1', status: 'COMPLETED', asset_id: 'asset-1', component_id: null }),
    findPlanByOriginWorkOrder: async () => ({ id: 'plan-1' }),
    getPlanDetail: async () => ({ id: 'plan-1', codigo: 'PLN-001' }),
    createPlan: async () => { creates += 1; },
  });

  const plan = await service.createPlan(actor, planInput, audit);
  assert.equal(plan.id, 'plan-1');
  assert.equal(creates, 0);
});
