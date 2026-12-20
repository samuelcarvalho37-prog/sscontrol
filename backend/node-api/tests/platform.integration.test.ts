import assert from 'node:assert/strict';
import { createCipheriv, createHash, createHmac, randomBytes, randomUUID } from 'node:crypto';
import test from 'node:test';
import { Pool } from 'pg';
import { buildApp } from '../src/app.js';
import { PasswordService } from '../src/modules/auth/password.service.js';
import { createTestEnvironment } from './helpers/environment.js';

const runtimeUrl = process.env.TEST_DATABASE_URL;
const migrationUrl = process.env.TEST_MIGRATION_DATABASE_URL;

test('plataforma: MFA, plano, empresa, administrador inicial, contrato e logout', {
  skip: !runtimeUrl || !migrationUrl,
}, async () => {
  assert.ok(runtimeUrl && migrationUrl);
  assert.match(new URL(runtimeUrl).pathname, /\/fab_control_node_test_\d{8}_\d{6}$/u);
  const tenantSlug = `qa-${randomUUID()}`;
  const environment = createTestEnvironment(
    runtimeUrl,
    '00000000-0000-4000-8000-000000000001',
    tenantSlug,
    { APP_ENVIRONMENT: 'HOMOLOGATION', TENANT_BASE_DOMAIN: 'localhost' },
  );
  const administrator = new Pool({ connectionString: migrationUrl, max: 1 });
  const app = await buildApp({ environment });
  const login = `qa-${randomUUID()}`;
  const password = `Qa!${randomBytes(24).toString('hex')}`;
  const secret = randomBytes(20);
  const iv = randomBytes(12);
  const key = createHash('sha256').update(environment.auth.passwordPepper).digest();
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(secret), cipher.final()]);
  const ciphertext = ['v1', iv.toString('base64url'), cipher.getAuthTag().toString('base64url'), encrypted.toString('base64url')].join(':');
  const passwordHash = await new PasswordService(environment.auth.passwordPepper).hash(password);
  try {
    // A unique fixture keeps repeated test runs independent of the one-time
    // bootstrap account. The guard above restricts this to the isolated DB.
    await administrator.query(
      'INSERT INTO platform.platform_operators (login_name,display_name,password_hash,totp_secret_ciphertext) VALUES ($1,$2,$3,$4)',
      [login, 'Operador QA isolado', passwordHash, ciphertext],
    );
    const anonymous = await app.inject({ method: 'GET', url: '/v1/platform/plans' });
    assert.equal(anonymous.statusCode, 401);
    const missingMfa = await app.inject({ method: 'POST', url: '/v1/platform/auth/login', payload: { login, password, code: '' } });
    assert.equal(missingMfa.statusCode, 401);
    const factor = Buffer.alloc(8);
    factor.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000)));
    const digest = createHmac('sha1', secret).update(factor).digest();
    const offset = (digest[digest.length - 1] ?? 0) & 15;
    const code = String((digest.readUInt32BE(offset) & 0x7fffffff) % 1_000_000).padStart(6, '0');
    const signedIn = await app.inject({ method: 'POST', url: '/v1/platform/auth/login', payload: { login, password, code } });
    assert.equal(signedIn.statusCode, 200, 'Login com senha e MFA válidos');
    assert.equal(signedIn.headers['cache-control'], 'no-store');
    const token: string = signedIn.json().data.token;
    const headers = { authorization: `Bearer ${token}` };
    const plan = { code: `QA-${randomUUID().toUpperCase()}`, name: 'Plano QA isolado', description: 'Homologação automática', status: 'ACTIVE', monthly_price: 100, feature_codes: ['CADASTROS'] };
    const createdPlan = await app.inject({ method: 'POST', url: '/v1/platform/plans', headers, payload: plan });
    assert.equal(createdPlan.statusCode, 200, createdPlan.body);
    const planId: string = createdPlan.json().data.plan_id;
    assert.ok(planId);
    const updatedPlan = await app.inject({ method: 'PUT', url: `/v1/platform/plans/${planId}`, headers, payload: { ...plan, monthly_price: 120 } });
    assert.equal(updatedPlan.statusCode, 200, updatedPlan.body);
    const plans = await app.inject({ method: 'GET', url: '/v1/platform/plans', headers });
    assert.equal(plans.statusCode, 200);
    assert.ok(plans.body.includes(planId));
    const tenant = await app.inject({ method: 'POST', url: '/v1/platform/tenants', headers, payload: { display_name: 'Empresa QA isolada', legal_name: 'Empresa QA isolada', slug: tenantSlug, environment: 'HOMOLOGATION' } });
    assert.equal(tenant.statusCode, 200, tenant.body);
    const tenantId: string = tenant.json().data.tenant_id;
    assert.equal(tenant.json().data.subscription_id, null);
    const initialAdmin = await app.inject({ method: 'POST', url: `/v1/platform/tenants/${tenantId}/initial-admin`, headers, payload: { name: 'Administrador QA', employee_number: 'QA-ADMIN', email: 'qa-admin@example.invalid' } });
    assert.equal(initialAdmin.statusCode, 200, 'Criação do administrador inicial');
    assert.ok(initialAdmin.json().data.user_id);
    assert.equal(initialAdmin.headers['cache-control'], 'no-store');
    const initialAdminId: string = initialAdmin.json().data.user_id;
    const tenantHeaders = { host: `${tenantSlug}.localhost` };
    const temporaryPassword: string = initialAdmin.json().data.temporary_password;
    const firstLogin = await app.inject({
      method: 'POST',
      url: '/v1/auth/login',
      headers: tenantHeaders,
      payload: { matricula: 'QA-ADMIN', senha: temporaryPassword },
    });
    assert.equal(firstLogin.statusCode, 200, `Primeiro acesso TI: ${firstLogin.body}`);
    const firstAccess = await app.inject({
      method: 'POST',
      url: '/v1/auth/first-access',
      headers: tenantHeaders,
      payload: {
        change_token: firstLogin.json().data.change_token,
        senha_atual: temporaryPassword,
        nova_senha: `Qa!${randomBytes(24).toString('hex')}`,
      },
    });
    assert.equal(firstAccess.statusCode, 200, `Troca inicial de senha TI: ${firstAccess.body}`);
    const tenantAuthorization = {
      ...tenantHeaders,
      authorization: `Bearer ${firstAccess.json().data.access_token}`,
    };
    const boundary = `----vorqix-support-${randomUUID()}`;
    const screenshot = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/lXcAAAAASUVORK5CYII=',
      'base64',
    );
    const multipart = Buffer.concat([
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="topic"\r\n\r\nACESSO\r\n` +
          `--${boundary}\r\nContent-Disposition: form-data; name="module"\r\n\r\nAcesso TI\r\n` +
          `--${boundary}\r\nContent-Disposition: form-data; name="summary"\r\n\r\nSolicitação de suporte do TI\r\n` +
          `--${boundary}\r\nContent-Disposition: form-data; name="technical_context"\r\n\r\nChamado de teste no tenant isolado.\r\n` +
          `--${boundary}\r\nContent-Disposition: form-data; name="screenshots"; filename="suporte.png"\r\nContent-Type: image/png\r\n\r\n`,
      ),
      screenshot,
      Buffer.from(`\r\n--${boundary}--\r\n`),
    ]);
    const submittedSupport = await app.inject({
      method: 'POST',
      url: '/v1/platform/support-requests',
      headers: {
        ...tenantAuthorization,
        'content-type': `multipart/form-data; boundary=${boundary}`,
      },
      payload: multipart,
    });
    assert.equal(submittedSupport.statusCode, 200, `Solicitação de suporte do TI: ${submittedSupport.body}`);
    const supportRequestId: string = submittedSupport.json().data.id;
    const tenantSupportList = await app.inject({
      method: 'GET',
      url: '/v1/platform/my-support-requests',
      headers: tenantAuthorization,
    });
    assert.equal(tenantSupportList.statusCode, 200);
    assert.ok(tenantSupportList.body.includes(supportRequestId));
    const platformSupportList = await app.inject({
      method: 'GET',
      url: '/v1/platform/support-requests',
      headers,
    });
    assert.equal(platformSupportList.statusCode, 200);
    assert.ok(platformSupportList.body.includes(supportRequestId));
    assert.ok(platformSupportList.body.includes('Solicitação de suporte do TI'));
    assert.ok(platformSupportList.body.includes('Acesso TI'));
    const supportRequest = await app.database.withTransaction(
      { tenantId, userId: initialAdminId },
      async (client) => {
        const result = await client.query<{ id: string }>(
          'SELECT platform.create_support_request($1,$2,$3,$4,$5,$6,$7,$8,$9) AS id',
          [
            tenantId,
            initialAdminId,
            'ERRO',
            'Integração TI e Plataforma',
            'Teste de criação de chamado',
            'Exercita a função SECURITY DEFINER com o contexto de tenant e usuário autenticado.',
            randomUUID(),
            null,
            'REMOTE',
          ],
        );
        return result.rows[0]?.id;
      },
    );
    assert.ok(supportRequest, 'Criação de suporte deve validar o usuário da sessão sem erro de privilégio.');
    const sessionHash = createHash('sha256').update(randomBytes(32)).digest('hex');
    await administrator.query(
      `INSERT INTO iam.sessions
       (tenant_id,user_id,token_hash_sha256,status,environment,expires_at)
       VALUES ($1,$2,$3,'ACTIVE','HOMOLOGATION',clock_timestamp()+interval '1 hour')`,
      [tenantId, initialAdminId, sessionHash],
    );
    const resetAdmin = await app.inject({
      method: 'POST',
      url: `/v1/platform/tenants/${tenantId}/initial-admin/reset`,
      headers,
      payload: {},
    });
    assert.equal(resetAdmin.statusCode, 200, `Redefinição do administrador TI inicial: ${resetAdmin.body}`);
    assert.equal(resetAdmin.headers['cache-control'], 'no-store');
    assert.equal(resetAdmin.json().data.user_id, initialAdminId);
    assert.equal(resetAdmin.json().data.login, 'QA-ADMIN');
    assert.ok(resetAdmin.json().data.temporary_password);
    const resetState = await administrator.query<{
      first_access_required: boolean;
      session_status: string;
      reset_audit_count: string;
      password_hash: string;
    }>(
      `SELECT account.first_access_required,
              session.status AS session_status,
              credential.password_hash,
              (SELECT count(*) FROM platform.platform_audit_events audit
               WHERE audit.tenant_id=$1
                 AND audit.action='PLATFORM_TENANT_INITIAL_ADMIN_PASSWORD_RESET')::text AS reset_audit_count
       FROM iam.users account
       JOIN iam.sessions session ON session.tenant_id=account.tenant_id AND session.user_id=account.id
       JOIN iam.credentials credential ON credential.tenant_id=account.tenant_id AND credential.user_id=account.id AND credential.credential_type='PASSWORD'
       WHERE account.tenant_id=$1 AND account.id=$2 AND session.token_hash_sha256=$3`,
      [tenantId, initialAdminId, sessionHash],
    );
    assert.equal(resetState.rows[0]?.first_access_required, true);
    assert.equal(resetState.rows[0]?.session_status, 'REVOKED');
    assert.equal(resetState.rows[0]?.reset_audit_count, '1');
    assert.equal(
      await new PasswordService(environment.auth.passwordPepper).verify(
        resetState.rows[0]?.password_hash ?? '',
        resetAdmin.json().data.temporary_password,
      ),
      true,
      'A senha temporária retornada deve corresponder à nova credencial persistida',
    );
    const duplicateAdmin = await app.inject({ method: 'POST', url: `/v1/platform/tenants/${tenantId}/initial-admin`, headers, payload: { name: 'Outro administrador QA', employee_number: 'QA-ADMIN-2', email: 'qa-admin-2@example.invalid' } });
    assert.equal(duplicateAdmin.statusCode, 409, 'Não deve criar outro administrador inicial');
    const subscription = await app.inject({ method: 'PATCH', url: `/v1/platform/tenants/${tenantId}/subscription`, headers, payload: { plan_id: planId, status: 'ACTIVE', monthly_price: 120, discount_percent: 10, implementation_days: 7, feature_codes: ['CADASTROS'] } });
    assert.equal(subscription.statusCode, 200, subscription.body);
    assert.ok(subscription.json().data.subscription_id);
    const invalidPrice = await app.inject({ method: 'PUT', url: `/v1/platform/plans/${planId}`, headers, payload: { ...plan, monthly_price: -1 } });
    assert.equal(invalidPrice.statusCode, 400);
    const invalidCode = await app.inject({ method: 'POST', url: '/v1/platform/plans', headers, payload: { ...plan, code: 'plano inválido' } });
    assert.equal(invalidCode.statusCode, 400, 'Código inválido deve retornar validação, não erro interno');
    const logout = await app.inject({ method: 'POST', url: '/v1/platform/auth/logout', headers });
    assert.equal(logout.statusCode, 200);
    const expired = await app.inject({ method: 'GET', url: '/v1/platform/plans', headers });
    assert.equal(expired.statusCode, 401);
  } finally {
    await app.close();
    await administrator.end();
  }
});
