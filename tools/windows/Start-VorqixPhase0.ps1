[CmdletBinding()]
param()

$ErrorActionPreference = 'Stop'
$repositoryRoot = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$environmentFile = Join-Path $repositoryRoot '.env'
$runtimeDirectory = Join-Path $repositoryRoot '.homologation-runtime\node'
$apiDirectory = Join-Path $repositoryRoot 'backend\node-api'
$productionDirectory = Join-Path $repositoryRoot 'frontend'
$managementDirectory = Join-Path $repositoryRoot 'frontend-gestor'

if (-not (Test-Path -LiteralPath $environmentFile)) {
  throw 'Falta .env na raiz. Copie .env.example, preencha os segredos locais e mantenha o registro de portas.'
}

$settings = @{}
foreach ($line in Get-Content -LiteralPath $environmentFile) {
  if ($line -match '^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$') {
    $value = $Matches[2]
    if ($value.Length -ge 2 -and (($value.StartsWith('"') -and $value.EndsWith('"')) -or ($value.StartsWith("'") -and $value.EndsWith("'")))) {
      $value = $value.Substring(1, $value.Length - 2)
    }
    $settings[$Matches[1]] = $value
  }
}

$requiredAddressKeys = @(
  'VORQIX_API_URL', 'VORQIX_API_PORT', 'VORQIX_PRODUCTION_URL', 'VORQIX_PRODUCTION_PORT',
  'VORQIX_MANAGEMENT_URL', 'VORQIX_MANAGEMENT_PORT', 'VORQIX_TI_URL', 'VORQIX_TI_PORT',
  'VORQIX_PLATFORM_URL', 'VORQIX_DATABASE_HOST', 'VORQIX_DATABASE_PORT',
  'VORQIX_DATABASE_NAME', 'VORQIX_POSTGRES_SERVICE'
)
$missingAddressKeys = @($requiredAddressKeys | Where-Object { -not $settings.ContainsKey($_) -or [string]::IsNullOrWhiteSpace($settings[$_]) })
if ($missingAddressKeys.Count -gt 0) {
  throw "Endereçamento ausente em .env: $($missingAddressKeys -join ', ')."
}
foreach ($key in @('VORQIX_API_PORT', 'VORQIX_PRODUCTION_PORT', 'VORQIX_MANAGEMENT_PORT', 'VORQIX_TI_PORT', 'VORQIX_DATABASE_PORT')) {
  $port = 0
  if (-not [int]::TryParse([string]$settings[$key], [ref]$port) -or $port -lt 1 -or $port -gt 65535) {
    throw "${key}: porta inválida '$($settings[$key])'."
  }
}
if ([int]$settings.PORT -ne [int]$settings.VORQIX_API_PORT) {
  throw "API: PORT=$($settings.PORT) diverge de VORQIX_API_PORT=$($settings.VORQIX_API_PORT)."
}
if ($settings.CORS_ALLOWED_ORIGINS -ne $settings.VORQIX_CORS_ALLOWED_ORIGINS) {
  throw 'CORS_ALLOWED_ORIGINS diverge de VORQIX_CORS_ALLOWED_ORIGINS no .env.'
}

$postgresService = [string]$settings.VORQIX_POSTGRES_SERVICE
if ([string]::IsNullOrWhiteSpace($postgresService)) {
  throw 'PostgreSQL: VORQIX_POSTGRES_SERVICE não está definido no .env.'
}
$service = Get-Service -Name $postgresService -ErrorAction Stop
if ($service.Status -ne 'Running') {
  Start-Service -Name $postgresService
  $service.WaitForStatus('Running', [TimeSpan]::FromSeconds(30))
}
$pgIsReady = Join-Path ${env:ProgramFiles} 'PostgreSQL\18\bin\pg_isready.exe'
if (-not (Test-Path -LiteralPath $pgIsReady)) {
  throw "PostgreSQL: pg_isready não encontrado para o serviço $postgresService."
}
& $pgIsReady -h ([string]$settings.VORQIX_DATABASE_HOST) -p ([string]$settings.VORQIX_DATABASE_PORT) *> $null
if ($LASTEXITCODE -ne 0) {
  throw "PostgreSQL ($postgresService): serviço está $($service.Status), mas a porta $($settings.VORQIX_DATABASE_PORT) não aceita conexões."
}

function Get-PortOwner([int]$Port) {
  $connection = Get-NetTCPConnection -State Listen -LocalPort $Port -ErrorAction SilentlyContinue | Select-Object -First 1
  if (-not $connection) { return $null }
  $process = Get-CimInstance Win32_Process -Filter "ProcessId = $($connection.OwningProcess)"
  return [pscustomobject]@{ Port = $Port; ProcessId = $connection.OwningProcess; Name = $process.Name; CommandLine = $process.CommandLine }
}

New-Item -ItemType Directory -Path $runtimeDirectory -Force | Out-Null
$timestamp = Get-Date -Format 'yyyyMMdd-HHmmss'
$npmCommand = (Get-Command npm.cmd -ErrorAction Stop).Source
$nodeCommand = (Get-Command node.exe -ErrorAction Stop).Source
$apiRestart = Join-Path $repositoryRoot 'scripts\restart-node-api-preserve-data.ps1'
$apiReady = $false
$apiUri = [Uri]$settings.VORQIX_API_URL
$apiHealthUrl = [Uri]::new($apiUri, '/health')
$apiReadyUrl = [Uri]::new($apiUri, '/health/ready')
$apiPortOwner = Get-NetTCPConnection -State Listen -LocalPort ([int]$settings.VORQIX_API_PORT) -ErrorAction SilentlyContinue | Select-Object -First 1
if ($apiPortOwner) {
  $apiProcess = Get-CimInstance Win32_Process -Filter "ProcessId = $($apiPortOwner.OwningProcess)"
  try {
    $apiIdentity = Invoke-RestMethod -Uri $apiHealthUrl.AbsoluteUri -TimeoutSec 3
    $apiReadiness = Invoke-RestMethod -Uri $apiReadyUrl.AbsoluteUri -TimeoutSec 3
    $apiReady = $apiProcess.Name -match '^node(?:\.exe)?$' -and
      [string]$apiProcess.CommandLine -match 'src/server\.ts|dist/server\.js' -and
      $apiIdentity.data.service -eq 'vorqix-api' -and
      [int]$apiIdentity.data.port -eq [int]$settings.VORQIX_API_PORT -and
      $apiIdentity.data.environment -eq $settings.APP_ENVIRONMENT -and
      $apiIdentity.data.tenant -eq $settings.VITE_DEV_TENANT_SLUG -and
      $apiIdentity.data.version -eq $settings.API_VERSION -and
      $apiReadiness.data.ok -eq $true -and
      $apiReadiness.data.database.ready -eq $true -and
      [int]$apiReadiness.data.database.server_port -eq [int]$settings.VORQIX_DATABASE_PORT -and
      $apiReadiness.data.database.database_name -eq $settings.VORQIX_DATABASE_NAME -and
      $apiReadiness.data.schema_version -eq $settings.SCHEMA_VERSION
  } catch {
    $apiReady = $false
  }
  if (-not $apiReady) {
    Write-Output "API: PID $($apiPortOwner.OwningProcess) precisa ser reiniciado; a identidade ou /health/ready não corresponde ao registro."
  }
}
if (-not $apiReady) {
  & $apiRestart
  if ($LASTEXITCODE -and $LASTEXITCODE -ne 0) { throw 'A API não reiniciou corretamente.' }
} else {
  Write-Output "API: já está pronta na porta $($settings.VORQIX_API_PORT); sessão e banco preservados."
}

$fronts = @(
  @{ Name = 'Producao'; Directory = $productionDirectory; Port = [int]$settings.VORQIX_PRODUCTION_PORT; Service = 'vorqix-production'; Profile = $null },
  @{ Name = 'Gestao'; Directory = $managementDirectory; Port = [int]$settings.VORQIX_MANAGEMENT_PORT; Service = 'vorqix-management'; Profile = 'SHARED' },
  @{ Name = 'TI-Plataforma'; Directory = $managementDirectory; Port = [int]$settings.VORQIX_TI_PORT; Service = 'vorqix-management'; Profile = 'ADMIN' }
)

foreach ($front in $fronts) {
  $owner = Get-PortOwner $front.Port
  if ($owner) {
    $identity = $null
    try {
      $identity = Invoke-RestMethod -Uri "http://127.0.0.1:$($front.Port)/health" -TimeoutSec 3
    } catch {
      throw "$($front.Name): porta $($front.Port) ocupada por $($owner.Name), PID $($owner.ProcessId); /health não responde."
    }
    $identityMatches = $identity.service -eq $front.Service -and
      [int]$identity.port -eq $front.Port -and
      $identity.environment -eq $settings.APP_ENVIRONMENT -and
      $identity.tenant -eq $settings.VITE_DEV_TENANT_SLUG -and
      $identity.version -eq $settings.VITE_FRONTEND_VERSION -and
      $identity.api_url -eq $settings.VITE_API_BASE_URL
    if ($front.Profile) { $identityMatches = $identityMatches -and $identity.profile -eq $front.Profile }
    if (-not $identityMatches) {
      throw "$($front.Name): porta $($front.Port) ocupada por identidade divergente, PID $($owner.ProcessId), serviço '$($identity.service)', perfil '$($identity.profile)'."
    }
    Write-Output "$($front.Name): já está pronto e corresponde ao registro na porta $($front.Port)."
    continue
  }
  if (-not (Test-Path -LiteralPath (Join-Path $front.Directory 'node_modules\.bin\vite.cmd'))) {
    throw "$($front.Name): dependências Vite não instaladas em $($front.Directory)."
  }
  $previousProfile = [Environment]::GetEnvironmentVariable('VITE_PORTAL_PROFILE', 'Process')
  if ($front.Profile) {
    [Environment]::SetEnvironmentVariable('VITE_PORTAL_PROFILE', $front.Profile, 'Process')
  } else {
    [Environment]::SetEnvironmentVariable('VITE_PORTAL_PROFILE', $null, 'Process')
  }
  try {
    Start-Process -FilePath $npmCommand `
      -ArgumentList @('run', 'dev', '--', '--host', '127.0.0.1', '--port', [string]$front.Port, '--strictPort') `
      -WorkingDirectory $front.Directory `
      -WindowStyle Hidden `
      -RedirectStandardOutput (Join-Path $runtimeDirectory "$($front.Name).$timestamp.stdout.log") `
      -RedirectStandardError (Join-Path $runtimeDirectory "$($front.Name).$timestamp.stderr.log") | Out-Null
  } finally {
    [Environment]::SetEnvironmentVariable('VITE_PORTAL_PROFILE', $previousProfile, 'Process')
  }
}

function Wait-Http([string]$Name, [string]$Uri) {
  $deadline = [DateTime]::UtcNow.AddSeconds(45)
  while ([DateTime]::UtcNow -lt $deadline) {
    try {
      $response = Invoke-WebRequest -Uri $Uri -UseBasicParsing -TimeoutSec 2
      if ($response.StatusCode -eq 200) { return }
    } catch {
      Start-Sleep -Milliseconds 300
    }
  }
  $port = ([Uri]$Uri).Port
  $owner = Get-PortOwner $port
  if ($owner) {
    throw "${Name}: não respondeu em $Uri. Processo PID $($owner.ProcessId), $($owner.Name)."
  }
  throw "${Name}: não iniciou em $Uri; nenhum processo está ouvindo na porta $port."
}

Wait-Http 'Produção' "http://127.0.0.1:$($settings.VORQIX_PRODUCTION_PORT)/health"
Wait-Http 'Gestão' "http://127.0.0.1:$($settings.VORQIX_MANAGEMENT_PORT)/health"
Wait-Http 'TI/Plataforma' "http://127.0.0.1:$($settings.VORQIX_TI_PORT)/health"

& $nodeCommand (Join-Path $repositoryRoot 'tools\check-addressing.mjs')
if ($LASTEXITCODE -ne 0) { throw 'A conferência do registro de endereços falhou.' }

Write-Output "Mapa local: API $($settings.VORQIX_API_URL); PostgreSQL $($settings.VORQIX_DATABASE_HOST):$($settings.VORQIX_DATABASE_PORT)/$($settings.VORQIX_DATABASE_NAME); Produção $($settings.VORQIX_PRODUCTION_URL); Gestão $($settings.VORQIX_MANAGEMENT_URL); TI/Plataforma $($settings.VORQIX_TI_URL)/plataforma."
