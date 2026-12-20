import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createCipheriv, createHash, randomBytes } from 'node:crypto';
import { Pool } from 'pg';

import { loadEnvironment } from '../../config/environment.js';
import { PasswordService } from '../auth/password.service.js';

const rootEnvironmentFile = fileURLToPath(new URL('../../../../../.env', import.meta.url));
if (existsSync(rootEnvironmentFile)) process.loadEnvFile(rootEnvironmentFile);

const environment = loadEnvironment();
const connectionString = environment.database.migrationUrl;
if (!connectionString) {
  throw new Error('Configure MIGRATION_DATABASE_URL no processo protegido do servidor.');
}

const login =
  process.env.PLATFORM_BREAK_GLASS_LOGIN?.trim().toLowerCase() ??
  `breakglass-${randomBytes(6).toString('hex')}`;
const displayName = process.env.PLATFORM_BREAK_GLASS_NAME?.trim() ?? 'Acesso emergencial VORQIX';
if (!/^[^\s@]{3,120}$/u.test(login)) {
  throw new Error('PLATFORM_BREAK_GLASS_LOGIN deve conter de 3 a 120 caracteres sem espaços.');
}
if (displayName.length < 2 || displayName.length > 120) {
  throw new Error('PLATFORM_BREAK_GLASS_NAME deve conter de 2 a 120 caracteres.');
}

function encodeBase32(bytes: Buffer): string {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = '';
  for (const byte of bytes) bits += byte.toString(2).padStart(8, '0');
  let encoded = '';
  for (let offset = 0; offset < bits.length; offset += 5) {
    const chunk = bits.slice(offset, offset + 5).padEnd(5, '0');
    encoded += alphabet[Number.parseInt(chunk, 2)] ?? '';
  }
  return encoded;
}

function encryptTotpSecret(secret: string, pepper: string): string {
  const key = createHash('sha256').update(pepper, 'utf8').digest();
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(secret, 'utf8'), cipher.final()]);
  return `v1:${iv.toString('base64url')}:${cipher.getAuthTag().toString('base64url')}:${encrypted.toString('base64url')}`;
}

const temporaryPassword = `${randomBytes(36).toString('base64url')}Aa1!`;
const totpSecret = encodeBase32(randomBytes(20));
const encryptedTotpSecret = encryptTotpSecret(totpSecret, environment.auth.passwordPepper);
const passwordHash = await new PasswordService(environment.auth.passwordPepper).hash(temporaryPassword);
const pool = new Pool({
  application_name: `vorqix-platform-break-glass/${environment.release.api}`,
  connectionString,
  max: 1,
  ssl:
    environment.database.sslMode === 'verify-full'
      ? {
          rejectUnauthorized: true,
          ...(environment.database.sslCa ? { ca: environment.database.sslCa } : {}),
        }
      : false,
});

try {
  const result = await pool.query<{ id: string }>(
    `SELECT platform.create_break_glass_operator($1,$2,$3,$4) AS id`,
    [login, displayName, passwordHash, encryptedTotpSecret],
  );
  const operator = result.rows[0];
  if (!operator) throw new Error('O quebra-vidro não criou o acesso de Plataforma.');
  const label = encodeURIComponent(`VORQIX Plataforma:${login}`);
  const issuer = encodeURIComponent('VORQIX Plataforma');
  const provisioningUri = `otpauth://totp/${label}?secret=${totpSecret}&issuer=${issuer}&algorithm=SHA1&digits=6&period=30`;
  process.stdout.write(
    `${JSON.stringify({
      status: 'created',
      operator_id: operator.id,
      login,
      temporary_password: temporaryPassword,
      expires_at: new Date(Date.now() + 20 * 60_000).toISOString(),
      password_change_required: true,
      totp_setup_uri: provisioningUri,
      warning: 'A senha temporária aceita um único login e expira em 20 minutos.',
    })}\n`,
  );
} finally {
  await pool.end();
}
