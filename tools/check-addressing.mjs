import net from 'node:net'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(fileURLToPath(new URL('..', import.meta.url)))
const envPath = resolve(root, '.env')

function parseEnv(source) {
  return Object.fromEntries(source.split(/\r?\n/u).flatMap((line) => {
    const match = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/u)
    if (!match || match[1].startsWith('#')) return []
    const value = match[2].replace(/^(?:"(.*)"|'(.*)')$/u, (_whole, doubleQuoted, singleQuoted) => doubleQuoted ?? singleQuoted)
    return [[match[1], value]]
  }))
}

function requireValue(env, name) {
  const value = env[name]?.trim()
  if (!value) throw new Error(`Configuração ausente em .env: ${name}`)
  return value
}

function assertPortFromUrl(env, urlKey, portKey, serviceName) {
  const url = new URL(requireValue(env, urlKey))
  const expected = Number(requireValue(env, portKey))
  const actual = Number(url.port || (url.protocol === 'https:' ? 443 : 80))
  if (actual !== expected) {
    throw new Error(`${serviceName}: porta registrada ${expected}, URL aponta para ${actual}.`)
  }
  return url
}

function tcpReachable(host, port, service) {
  return new Promise((resolvePromise, reject) => {
    const socket = net.createConnection({ host, port })
    socket.setTimeout(2500)
    socket.once('connect', () => { socket.destroy(); resolvePromise() })
    socket.once('timeout', () => { socket.destroy(); reject(new Error(`${service}: timeout na porta ${port}.`)) })
    socket.once('error', (error) => reject(new Error(`${service}: porta ${port} indisponível (${error.code ?? error.message}).`)))
  })
}

async function getJson(url, service) {
  let response
  try {
    response = await fetch(url, { signal: AbortSignal.timeout(5000), headers: { Accept: 'application/json' } })
  } catch (error) {
    throw new Error(`${service}: não respondeu em ${url} (${error.message}).`)
  }
  if (!response.ok) throw new Error(`${service}: HTTP ${response.status} em ${url}.`)
  try {
    const payload = await response.json()
    return payload.data ?? payload
  } catch {
    throw new Error(`${service}: resposta de ${url} não contém JSON válido.`)
  }
}

function assertIdentity(actual, expected, service) {
  for (const [key, value] of Object.entries(expected)) {
    if (actual[key] !== value) {
      throw new Error(`${service}: identidade divergente em ${key}; esperado "${value}", encontrado "${actual[key] ?? 'ausente'}".`)
    }
  }
}

async function main() {
  const [envSource, registrySource] = await Promise.all([
    readFile(envPath, 'utf8'),
    readFile(resolve(root, '.env.example'), 'utf8'),
  ])
  const env = parseEnv(envSource)
  const registry = parseEnv(registrySource)
  const registeredKeys = [
    'VORQIX_API_URL', 'VORQIX_API_PORT',
    'VORQIX_PRODUCTION_URL', 'VORQIX_PRODUCTION_PORT',
    'VORQIX_MANAGEMENT_URL', 'VORQIX_MANAGEMENT_PORT',
    'VORQIX_TI_URL', 'VORQIX_TI_PORT', 'VORQIX_PLATFORM_URL',
    'VORQIX_DATABASE_HOST', 'VORQIX_DATABASE_PORT', 'VORQIX_POSTGRES_SERVICE',
    'VORQIX_CORS_ALLOWED_ORIGINS', 'CORS_ALLOWED_ORIGINS',
  ]
  for (const key of registeredKeys) {
    const registeredValue = requireValue(registry, key)
    const localValue = requireValue(env, key)
    if (localValue !== registeredValue) {
      throw new Error(`${key}: .env diverge do registro fixo em .env.example.`)
    }
  }
  const apiUrl = assertPortFromUrl(env, 'VORQIX_API_URL', 'VORQIX_API_PORT', 'API')
  const productionUrl = assertPortFromUrl(env, 'VORQIX_PRODUCTION_URL', 'VORQIX_PRODUCTION_PORT', 'Produção')
  const managementUrl = assertPortFromUrl(env, 'VORQIX_MANAGEMENT_URL', 'VORQIX_MANAGEMENT_PORT', 'Gestão')
  const tiUrl = assertPortFromUrl(env, 'VORQIX_TI_URL', 'VORQIX_TI_PORT', 'TI/Plataforma')
  const platformUrl = new URL(requireValue(env, 'VORQIX_PLATFORM_URL'))
  if (platformUrl.origin !== tiUrl.origin) {
    throw new Error(`Plataforma: URL ${platformUrl.origin} diverge da origem TI ${tiUrl.origin}.`)
  }
  const databasePort = Number(requireValue(env, 'VORQIX_DATABASE_PORT'))
  if (!Number.isInteger(databasePort) || databasePort < 1 || databasePort > 65_535) {
    throw new Error(`PostgreSQL: porta inválida ${env.VORQIX_DATABASE_PORT}.`)
  }

  const expectedOrigins = [productionUrl, managementUrl, tiUrl].map((url) => url.origin).sort()
  const actualOrigins = requireValue(env, 'CORS_ALLOWED_ORIGINS').split(',').map((origin) => origin.trim()).filter(Boolean).sort()
  if (JSON.stringify(actualOrigins) !== JSON.stringify(expectedOrigins)) {
    throw new Error(`CORS: origens divergentes. Esperado ${expectedOrigins.join(', ')}; encontrado ${actualOrigins.join(', ')}.`)
  }

  await tcpReachable(requireValue(env, 'VORQIX_DATABASE_HOST'), databasePort, 'PostgreSQL')
  process.stdout.write('PostgreSQL: porta, host e alcance conferidos.\n')

  const api = await getJson(new URL('/health', apiUrl), 'API')
  assertIdentity(api, {
    service: 'vorqix-api',
    port: Number(env.VORQIX_API_PORT),
    environment: requireValue(env, 'APP_ENVIRONMENT'),
    tenant: env.VITE_DEV_TENANT_SLUG ?? 'multi-tenant',
    version: requireValue(env, 'API_VERSION'),
  }, 'API')
  const apiReadiness = await getJson(new URL('/health/ready', apiUrl), 'API readiness')
  assertIdentity(apiReadiness, {
    app: 'vorqix-api',
    name: 'VORQIX API',
    port: Number(env.VORQIX_API_PORT),
    environment: requireValue(env, 'APP_ENVIRONMENT'),
    version: requireValue(env, 'API_VERSION'),
    schema_version: requireValue(env, 'SCHEMA_VERSION'),
  }, 'API readiness')
  if (Number(apiReadiness.database?.server_port) !== databasePort) {
    throw new Error(`API: conectada à porta PostgreSQL ${apiReadiness.database?.server_port ?? 'desconhecida'}; registro informa ${databasePort}.`)
  }
  process.stdout.write(`API: ${apiUrl.origin} · ${api.service} · ${api.version} · ${api.environment}\n`)

  const fronts = [
    { name: 'Produção', url: productionUrl, service: 'vorqix-production' },
    { name: 'Gestão', url: managementUrl, service: 'vorqix-management' },
    { name: 'TI/Plataforma', url: tiUrl, service: 'vorqix-management' },
  ]
  for (const front of fronts) {
    let corsResponse
    try {
      corsResponse = await fetch(new URL('/health', apiUrl), {
        method: 'OPTIONS',
        headers: {
          Origin: front.url.origin,
          'Access-Control-Request-Method': 'GET',
          'Access-Control-Request-Headers': 'content-type',
        },
        signal: AbortSignal.timeout(5000),
      })
    } catch (error) {
      throw new Error(`${front.name}: API não concluiu preflight CORS (${error.message}).`)
    }
    if (!corsResponse.ok || corsResponse.headers.get('access-control-allow-origin') !== front.url.origin) {
      throw new Error(`${front.name}: API recusou CORS para ${front.url.origin} (HTTP ${corsResponse.status}, ACAO=${corsResponse.headers.get('access-control-allow-origin') ?? 'ausente'}).`)
    }
    const identity = await getJson(new URL('/health', front.url), front.name)
    assertIdentity(identity, {
      service: front.service,
      port: Number(front.url.port),
      environment: requireValue(env, 'APP_ENVIRONMENT'),
      tenant: env.VITE_DEV_TENANT_SLUG ?? 'multi-tenant',
      version: env.VITE_FRONTEND_VERSION ?? 'unknown',
      api_url: apiUrl.origin,
    }, front.name)
    process.stdout.write(`${front.name}: ${front.url.origin} · ${identity.service} · API ${identity.api_url} · CORS OK\n`)
  }

  if (platformUrl.pathname !== '/plataforma') {
    throw new Error(`Plataforma: rota registrada deveria ser /plataforma, encontrada ${platformUrl.pathname}.`)
  }
  process.stdout.write(`Plataforma: ${platformUrl.href} · origem TI/Plataforma conferida.\n`)
}

main().catch((error) => {
  process.stderr.write(`ENDEREÇAMENTO REPROVADO: ${error.message}\n`)
  process.exitCode = 1
})
