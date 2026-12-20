param(
  [string]$PostgresBin = 'C:\Program Files\PostgreSQL\18\bin',
  [string]$HostName,
  [int]$Port,
  [string]$DatabaseAdminUser = 'postgres',
  [string]$AdminCredentialStore = (Join-Path $env:LOCALAPPDATA 'FabControl\postgres-dev-credential.xml'),
  [string]$RuntimeCredentialStore = (Join-Path $env:LOCALAPPDATA 'FabControl\node-api-dev-credential.xml'),
  [string]$RuntimeDatabaseUser = 'fab_control_api_local',
  [switch]$SharedWorkflowOnly
)

$ErrorActionPreference = 'Stop'

$createdb = Join-Path $PostgresBin 'createdb.exe'
$psql = Join-Path $PostgresBin 'psql.exe'
$npm = (Get-Command npm.cmd -ErrorAction Stop).Source

foreach ($executable in @($createdb, $psql)) {
  if (-not (Test-Path -LiteralPath $executable)) {
    throw "Dependencia local nao encontrada em $executable."
  }
}

if (-not (Test-Path -LiteralPath $AdminCredentialStore)) {
  throw "Credencial administrativa protegida nao encontrada em $AdminCredentialStore."
}

$apiDirectory = Split-Path -Parent $PSScriptRoot
$repositoryDirectory = Split-Path -Parent (Split-Path -Parent $apiDirectory)
$rootEnvironmentFile = Join-Path $repositoryDirectory '.env'
if (-not (Test-Path -LiteralPath $rootEnvironmentFile)) {
  throw "Registro de enderecamento nao encontrado em $rootEnvironmentFile."
}
$rootEnvironment = @{}
Get-Content -LiteralPath $rootEnvironmentFile | ForEach-Object {
  if ($_ -match '^\s*([A-Za-z_][A-Za-z0-9_]*)=(.*)\s*$') {
    $rootEnvironment[$Matches[1]] = $Matches[2].Trim().Trim('"').Trim("'")
  }
}
foreach ($requiredKey in @('VORQIX_DATABASE_HOST', 'VORQIX_DATABASE_PORT', 'PORT', 'CORS_ALLOWED_ORIGINS', 'APP_RELEASE_VERSION', 'API_VERSION', 'SCHEMA_VERSION', 'CONTRACT_VERSION', 'FRONTEND_VERSION', 'DEFAULT_TENANT_ID', 'DEV_TENANT_SLUG')) {
  if (-not $rootEnvironment.ContainsKey($requiredKey) -or [string]::IsNullOrWhiteSpace($rootEnvironment[$requiredKey])) {
    throw "O registro .env nao define $requiredKey."
  }
}
$registeredHost = $rootEnvironment['VORQIX_DATABASE_HOST']
$registeredPort = [int]$rootEnvironment['VORQIX_DATABASE_PORT']
if ($HostName -and $HostName -ne $registeredHost) {
  throw "Host solicitado ($HostName) diverge do registro ($registeredHost)."
}
if ($Port -gt 0 -and $Port -ne $registeredPort) {
  throw "Porta solicitada ($Port) diverge do registro PostgreSQL ($registeredPort)."
}
$HostName = $registeredHost
$Port = $registeredPort
$contractFile = Join-Path $repositoryDirectory 'database\postgres\tests\001_schema_contract.sql'
$databaseName = 'fab_control_node_test_' + (Get-Date -Format 'yyyyMMdd_HHmmss')
if ($RuntimeDatabaseUser -notmatch '^[a-z][a-z0-9_]{0,62}$') {
  throw 'O usuario runtime deve conter apenas letras minusculas, numeros e underscore.'
}
$runtimeUser = $RuntimeDatabaseUser
$runtimePasswordBytes = [byte[]]::new(36)
$randomNumberGenerator = [System.Security.Cryptography.RandomNumberGenerator]::Create()
$randomNumberGenerator.GetBytes($runtimePasswordBytes)
$randomNumberGenerator.Dispose()
$runtimePassword = [Convert]::ToBase64String($runtimePasswordBytes)

$adminSecurePassword = Import-Clixml -LiteralPath $AdminCredentialStore
$adminCredential = [System.Net.NetworkCredential]::new('', $adminSecurePassword)
$adminPassword = $adminCredential.Password
$adminPasswordEncoded = [Uri]::EscapeDataString($adminPassword)
$runtimePasswordEncoded = [Uri]::EscapeDataString($runtimePassword)
$adminUrl = "postgresql://${DatabaseAdminUser}:${adminPasswordEncoded}@${HostName}:${Port}/${databaseName}"
$runtimeUrl = "postgresql://${runtimeUser}:${runtimePasswordEncoded}@${HostName}:${Port}/${databaseName}"

$credentialDirectory = Split-Path -Parent $RuntimeCredentialStore
if (-not (Test-Path -LiteralPath $credentialDirectory)) {
  New-Item -ItemType Directory -Path $credentialDirectory | Out-Null
}

$env:PGPASSWORD = $adminPassword

try {
  Write-Host "[1/6] Criando banco isolado $databaseName..."
  & $createdb `
    -h $HostName `
    -p $Port `
    -U $DatabaseAdminUser `
    --encoding=UTF8 `
    $databaseName

  if ($LASTEXITCODE -ne 0) {
    throw 'Falha ao criar o banco isolado da API.'
  }

  $env:NODE_ENV = 'test'
  $env:HOST = '127.0.0.1'
  $env:PORT = '3333'
  $env:LOG_LEVEL = 'silent'
  $env:TRUST_PROXY = 'false'
  $env:BODY_LIMIT_BYTES = '1048576'
  $env:CORS_ALLOWED_ORIGINS = $rootEnvironment['CORS_ALLOWED_ORIGINS']
  $env:OPENAPI_ENABLED = 'false'
  $env:DATABASE_URL = $adminUrl
  $env:MIGRATION_DATABASE_URL = $adminUrl
  $env:DATABASE_SSL_MODE = 'disable'
  $env:DATABASE_POOL_MAX = '4'
  $env:DATABASE_IDLE_TIMEOUT_MS = '5000'
  $env:DATABASE_CONNECTION_TIMEOUT_MS = '5000'
  $env:DATABASE_STATEMENT_TIMEOUT_MS = '15000'
  $env:DEFAULT_TENANT_ID = $rootEnvironment['DEFAULT_TENANT_ID']
  $env:DEV_TENANT_SLUG = $rootEnvironment['DEV_TENANT_SLUG']
  $env:APP_ENVIRONMENT = 'DEVELOPMENT'
  $env:APP_RELEASE_VERSION = $rootEnvironment['APP_RELEASE_VERSION']
  $env:API_VERSION = $rootEnvironment['API_VERSION']
  $env:SCHEMA_VERSION = $rootEnvironment['SCHEMA_VERSION']
  $env:CONTRACT_VERSION = $rootEnvironment['CONTRACT_VERSION']
  $env:FRONTEND_VERSION = $rootEnvironment['FRONTEND_VERSION']
  $env:AUTH_SESSION_HOURS = '8'
  $env:AUTH_FIRST_ACCESS_MINUTES = '15'
  $env:AUTH_MAINTENANCE_SESSION_MINUTES = '30'
  $env:AUTH_MAX_FAILED_ATTEMPTS = '5'
  $env:AUTH_LOCK_MINUTES = '15'
  $env:AUTH_RECOVERY_COOLDOWN_MINUTES = '10'
  $env:AUTH_PASSWORD_PEPPER = 'local-test-password-pepper-never-used-in-production'
  $env:AUTH_RECOVERY_HMAC_SECRET = 'local-test-recovery-secret-never-used-in-production'
  $env:AUTH_MAINTENANCE_HMAC_SECRET = 'local-test-maintenance-secret-never-used-in-production'

  Write-Host '[2/6] Aplicando migracoes...'
  & $npm --prefix $apiDirectory run db:migrate
  if ($LASTEXITCODE -ne 0) {
    throw 'As migracoes da API falharam.'
  }

  $createRuntimeRole = @'
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_catalog.pg_roles
    WHERE rolname = '__RUNTIME_ROLE__'
  ) THEN
    CREATE ROLE __RUNTIME_ROLE__
      LOGIN
      INHERIT
      NOSUPERUSER
      NOCREATEDB
      NOCREATEROLE
      NOREPLICATION
      NOBYPASSRLS;
  END IF;
END;
$$;
'@
  $createRuntimeRole = $createRuntimeRole.Replace('__RUNTIME_ROLE__', $runtimeUser)

  Write-Host '[3/6] Preparando usuario runtime restrito...'
  & $psql `
    -X `
    -q `
    -h $HostName `
    -p $Port `
    -U $DatabaseAdminUser `
    -d $databaseName `
    -v ON_ERROR_STOP=1 `
    -c $createRuntimeRole

  if ($LASTEXITCODE -ne 0) {
    throw 'Falha ao preparar o usuario restrito da API.'
  }

  $escapedRuntimePassword = $runtimePassword.Replace("'", "''")
  $runtimeGrantSql = @"
ALTER ROLE $runtimeUser PASSWORD '$escapedRuntimePassword';
GRANT fab_control_runtime TO $runtimeUser;
GRANT EXECUTE ON FUNCTION platform.resolve_active_tenant_by_slug(text, text)
  TO $runtimeUser;
"@

  $runtimeGrantSql | & $psql `
    -X `
    -q `
    -h $HostName `
    -p $Port `
    -U $DatabaseAdminUser `
    -d $databaseName `
    -v ON_ERROR_STOP=1 `
    -f -

  if ($LASTEXITCODE -ne 0) {
    throw 'Falha ao proteger o usuario restrito da API.'
  }

  $runtimeSecuritySql = @'
DO $$
BEGIN
  IF (SELECT rolsuper OR rolcreaterole OR rolcreatedb OR rolbypassrls
      FROM pg_catalog.pg_roles
      WHERE rolname = '__RUNTIME_ROLE__') THEN
    RAISE EXCEPTION 'O runtime isolado possui privilegios administrativos ou BYPASSRLS.';
  END IF;

  IF NOT has_function_privilege(
    '__RUNTIME_ROLE__',
    'platform.resolve_active_tenant_by_slug(text, text)',
    'EXECUTE'
  ) THEN
    RAISE EXCEPTION 'O runtime isolado nao possui EXECUTE no resolvedor pre-auth.';
  END IF;

  IF has_function_privilege(
    'fab_control_runtime',
    'platform.resolve_active_tenant_by_slug(text, text)',
    'EXECUTE'
  ) THEN
    RAISE EXCEPTION 'fab_control_runtime recebeu EXECUTE indevido no resolvedor pre-auth.';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM information_schema.routine_privileges
    WHERE specific_schema = 'platform'
      AND routine_name = 'resolve_active_tenant_by_slug'
      AND grantee = 'PUBLIC'
      AND privilege_type = 'EXECUTE'
  ) THEN
    RAISE EXCEPTION 'PUBLIC recebeu EXECUTE indevido no resolvedor pre-auth.';
  END IF;
END;
$$;
'@
  $runtimeSecuritySql = $runtimeSecuritySql.Replace('__RUNTIME_ROLE__', $runtimeUser)

  $runtimeSecuritySql | & $psql `
    -X `
    -q `
    -h $HostName `
    -p $Port `
    -U $DatabaseAdminUser `
    -d $databaseName `
    -v ON_ERROR_STOP=1 `
    -f -

  if ($LASTEXITCODE -ne 0) {
    throw 'O contrato de seguranca do runtime isolado foi reprovado.'
  }

  Write-Host '[4/6] Validando contrato relacional...'
  & $psql `
    -X `
    -q `
    -h $HostName `
    -p $Port `
    -U $DatabaseAdminUser `
    -d $databaseName `
    -v ON_ERROR_STOP=1 `
    -f $contractFile

  if ($LASTEXITCODE -ne 0) {
    throw 'O contrato relacional foi reprovado.'
  }

  $runtimePassword |
    ConvertTo-SecureString -AsPlainText -Force |
    Export-Clixml -LiteralPath $RuntimeCredentialStore

  $databaseRecord = Join-Path $credentialDirectory 'last-node-api-test-db.txt'
  Set-Content -LiteralPath $databaseRecord -Value $databaseName -Encoding Ascii

  $env:TEST_DATABASE_URL = $runtimeUrl
  $env:TEST_MIGRATION_DATABASE_URL = $adminUrl
  $env:DATABASE_URL = $runtimeUrl

  if (-not $SharedWorkflowOnly) {
    Write-Host '[5/6] Executando testes da API...'
    & $npm --prefix $apiDirectory test
    if ($LASTEXITCODE -ne 0) {
      throw 'Os testes da API falharam.'
    }
  }

  $env:DEMO_TI_PASSWORD = "Test!$([Guid]::NewGuid().ToString('N'))"
  $env:DEMO_QUALITY_PASSWORD = "Test!$([Guid]::NewGuid().ToString('N'))"
  $env:DEMO_SAFETY_PASSWORD = "Test!$([Guid]::NewGuid().ToString('N'))"
  $env:DEMO_MAINTENANCE_PASSWORD = "Test!$([Guid]::NewGuid().ToString('N'))"
  $env:DEMO_PCM_PASSWORD = "Test!$([Guid]::NewGuid().ToString('N'))"
  $env:DEMO_PRODUCAO_PASSWORD = "Test!$([Guid]::NewGuid().ToString('N'))"

  Write-Host '[6/6] Validando seed idempotente em duas execucoes...'
  1..2 | ForEach-Object {
    & $npm --prefix $apiDirectory run seed:homologation
    if ($LASTEXITCODE -ne 0) {
      throw "A carga de homologacao falhou na execucao $_."
    }
  }

  Write-Host '[7/8] Executando integração do fluxo compartilhado no banco isolado...'
  $env:SHARED_TEST_ADMIN_URL = $adminUrl
  Push-Location $apiDirectory
  try {
    & node --import tsx --test --test-force-exit '.\tests\pcm-0082-retest.integration.test.ts'
    $sharedTestExitCode = $LASTEXITCODE
  }
  finally {
    Pop-Location
  }
  if ($sharedTestExitCode -ne 0) {
    throw 'A integração do fluxo compartilhado falhou.'
  }

  if (-not $SharedWorkflowOnly) {
    Write-Host '[8/8] Validando login e sessão dos perfis atuais...'
    Push-Location $apiDirectory
    try {
      & node --import tsx/esm '.\scripts\verify-demo-logins.mjs'
      $verificationExitCode = $LASTEXITCODE
    }
    finally {
      Pop-Location
    }
    if ($verificationExitCode -ne 0) {
      throw 'A verificação de login dos perfis atuais falhou.'
    }
  }

  Write-Host "Validacao Node.js concluida em $databaseName."
  if ($SharedWorkflowOnly) {
    Write-Host 'Integracao do fluxo compartilhado e carga de homologacao no banco isolado foram aprovadas.'
  }
  else {
    Write-Host 'Testes e carga idempotente de homologacao foram aprovados.'
  }
  Write-Host 'O banco foi preservado e a senha local foi protegida pelo Windows.'
}
finally {
  @(
    'PGPASSWORD',
    'DATABASE_URL',
    'MIGRATION_DATABASE_URL',
    'TEST_DATABASE_URL',
    'TEST_MIGRATION_DATABASE_URL',
    'SHARED_TEST_ADMIN_URL',
    'AUTH_PASSWORD_PEPPER',
    'AUTH_RECOVERY_HMAC_SECRET',
    'AUTH_MAINTENANCE_HMAC_SECRET',
    'DEMO_TI_PASSWORD',
    'DEMO_QUALITY_PASSWORD',
    'DEMO_SAFETY_PASSWORD',
    'DEMO_MAINTENANCE_PASSWORD',
    'DEMO_PCM_PASSWORD',
    'DEMO_PRODUCAO_PASSWORD'
  ) | ForEach-Object {
    Remove-Item "Env:$_" -ErrorAction SilentlyContinue
  }
}
