[CmdletBinding()]
param()

$ErrorActionPreference = 'Stop'

$repositoryRoot = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$rootEnvironmentFile = Join-Path $repositoryRoot '.env'
$apiDirectory = Join-Path $repositoryRoot 'backend\node-api'
$runtimeDirectory = Join-Path $repositoryRoot '.homologation-runtime\node'
$runtimeCredentialStore = Join-Path $env:LOCALAPPDATA 'FabControl\node-api-dev-credential.xml'

foreach ($requiredPath in @($runtimeCredentialStore)) {
  if (-not (Test-Path -LiteralPath $requiredPath)) {
    throw "Dependência local não encontrada: $requiredPath"
  }
}

if (-not (Test-Path -LiteralPath $rootEnvironmentFile)) {
  throw 'Configure a fonte única .env na raiz antes de iniciar a API.'
}

$rootEnvironmentValues = @{}
foreach ($line in Get-Content -LiteralPath $rootEnvironmentFile) {
  if ($line -match '^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$') {
    $value = $Matches[2]
    if ($value.Length -ge 2 -and (($value.StartsWith('"') -and $value.EndsWith('"')) -or ($value.StartsWith("'") -and $value.EndsWith("'")))) {
      $value = $value.Substring(1, $value.Length - 2)
    }
    $rootEnvironmentValues[$Matches[1]] = $value
  }
}

$requiredConfiguration = @(
  'PORT', 'HOST', 'LOG_LEVEL', 'CORS_ALLOWED_ORIGINS', 'APP_ENVIRONMENT',
  'APP_RELEASE_VERSION', 'API_VERSION', 'SCHEMA_VERSION', 'CONTRACT_VERSION',
  'FRONTEND_VERSION', 'DEFAULT_TENANT_ID', 'AUTH_PASSWORD_PEPPER',
  'AUTH_RECOVERY_HMAC_SECRET', 'AUTH_MAINTENANCE_HMAC_SECRET',
  'VORQIX_DATABASE_HOST', 'VORQIX_DATABASE_PORT', 'VORQIX_DATABASE_NAME',
  'VORQIX_CORS_ALLOWED_ORIGINS'
)
$missingConfiguration = @($requiredConfiguration | Where-Object { -not $rootEnvironmentValues.ContainsKey($_) -or [string]::IsNullOrWhiteSpace($rootEnvironmentValues[$_]) })
if ($missingConfiguration.Count -gt 0) {
  throw "Configuração ausente em .env: $($missingConfiguration -join ', ')."
}
if ([int]$rootEnvironmentValues.PORT -ne [int]$rootEnvironmentValues.VORQIX_API_PORT) {
  throw "API: PORT=$($rootEnvironmentValues.PORT) diverge de VORQIX_API_PORT=$($rootEnvironmentValues.VORQIX_API_PORT)."
}
foreach ($key in @('VORQIX_API_PORT', 'VORQIX_DATABASE_PORT')) {
  $port = 0
  if (-not [int]::TryParse([string]$rootEnvironmentValues[$key], [ref]$port) -or $port -lt 1 -or $port -gt 65535) {
    throw "${key}: porta inválida '$($rootEnvironmentValues[$key])'."
  }
}
if ($rootEnvironmentValues.CORS_ALLOWED_ORIGINS -ne $rootEnvironmentValues.VORQIX_CORS_ALLOWED_ORIGINS) {
  throw 'CORS_ALLOWED_ORIGINS diverge do registro VORQIX_CORS_ALLOWED_ORIGINS em .env.'
}

$databaseName = [string]$rootEnvironmentValues.VORQIX_DATABASE_NAME
if ($databaseName -notmatch '^[a-z][a-z0-9_]{0,62}$') {
  throw 'VORQIX_DATABASE_NAME deve ser um identificador PostgreSQL válido.'
}

$runtimeSecurePassword = Import-Clixml -LiteralPath $runtimeCredentialStore
$runtimeCredential = [System.Net.NetworkCredential]::new('', $runtimeSecurePassword)
$runtimePasswordEncoded = [Uri]::EscapeDataString($runtimeCredential.Password)
$databaseHost = [string]$rootEnvironmentValues.VORQIX_DATABASE_HOST
$databasePort = [int]$rootEnvironmentValues.VORQIX_DATABASE_PORT
$apiPort = [int]$rootEnvironmentValues.VORQIX_API_PORT
$apiHost = [string]$rootEnvironmentValues.HOST
$apiHealthUrl = "http://${apiHost}:${apiPort}/health"
$apiReadyUrl = "http://${apiHost}:${apiPort}/health/ready"
$databaseUrl = "postgresql://fab_control_api_local:${runtimePasswordEncoded}@${databaseHost}:${databasePort}/${databaseName}"

$portOwner = Get-NetTCPConnection -State Listen -LocalPort $apiPort -ErrorAction SilentlyContinue |
  Select-Object -First 1

if ($portOwner) {
  $process = Get-CimInstance Win32_Process -Filter "ProcessId = $($portOwner.OwningProcess)"
  $commandLine = [string]$process.CommandLine
  $apiIdentity = $null
  try {
    $apiIdentity = Invoke-RestMethod -Uri $apiHealthUrl -TimeoutSec 3
  } catch {
    throw "A porta API $apiPort está ocupada por um processo não reconhecido: PID $($portOwner.OwningProcess)."
  }
  if (-not $process -or $process.Name -notmatch '^node(?:\.exe)?$' -or $commandLine -notmatch 'src/server\.ts|dist/server\.js' -or $apiIdentity.data.service -ne 'vorqix-api') {
    throw "A porta API $apiPort está ocupada por um processo não reconhecido: PID $($portOwner.OwningProcess)."
  }

  Stop-Process -Id $portOwner.OwningProcess -Force
  $deadline = [DateTime]::UtcNow.AddSeconds(15)
  while (
    (Get-NetTCPConnection -State Listen -LocalPort $apiPort -ErrorAction SilentlyContinue) -and
    [DateTime]::UtcNow -lt $deadline
  ) {
    Start-Sleep -Milliseconds 200
  }
}

if (Get-NetTCPConnection -State Listen -LocalPort $apiPort -ErrorAction SilentlyContinue) {
  throw "A porta API $apiPort não foi liberada."
}

foreach ($entry in $rootEnvironmentValues.GetEnumerator()) {
  [Environment]::SetEnvironmentVariable($entry.Key, [string]$entry.Value, 'Process')
}
[Environment]::SetEnvironmentVariable('DATABASE_URL', $databaseUrl, 'Process')

New-Item -ItemType Directory -Path $runtimeDirectory -Force | Out-Null
$timestamp = Get-Date -Format 'yyyyMMdd-HHmmss'
$standardOutput = Join-Path $runtimeDirectory "api.restart.$timestamp.stdout.log"
$standardError = Join-Path $runtimeDirectory "api.restart.$timestamp.stderr.log"
$nodeCommand = (Get-Command node.exe -ErrorAction Stop).Source

$apiProcess = Start-Process -FilePath $nodeCommand `
  -ArgumentList @('--enable-source-maps', '--import', 'tsx/esm', 'src/server.ts') `
  -WorkingDirectory $apiDirectory `
  -WindowStyle Hidden `
  -RedirectStandardOutput $standardOutput `
  -RedirectStandardError $standardError `
  -PassThru

$ready = $false
$deadline = [DateTime]::UtcNow.AddSeconds(180)
while ([DateTime]::UtcNow -lt $deadline) {
  try {
    $response = Invoke-WebRequest `
      -Uri $apiReadyUrl `
      -UseBasicParsing `
      -TimeoutSec 2
    if ($response.StatusCode -eq 200) {
      $ready = $true
      break
    }
  } catch {
    Start-Sleep -Milliseconds 350
  }
}

if (-not $ready) {
  throw "A API não iniciou. Consulte: $standardError"
}

[pscustomobject]@{
  ProcessId = $apiProcess.Id
  Ready = $ready
  Database = $databaseName
  SeedExecutado = $false
  CredenciaisAlteradas = $false
  StandardOutput = $standardOutput
  StandardError = $standardError
}
