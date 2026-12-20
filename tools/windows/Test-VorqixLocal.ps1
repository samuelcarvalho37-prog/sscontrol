[CmdletBinding()]
param([string]$EnvironmentRoot)

$ErrorActionPreference = 'Stop'
$repositoryRoot = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$nodeCommand = (Get-Command node.exe -ErrorAction Stop).Source
$addressingCheck = Join-Path $repositoryRoot 'tools\check-addressing.mjs'

if ($EnvironmentRoot) {
  Write-Warning 'EnvironmentRoot legado será ignorado. A conferência atual usa .env na raiz do checkout.'
}

& $nodeCommand $addressingCheck
if ($LASTEXITCODE -ne 0) {
  throw 'A conferência de endereçamento falhou.'
}

$apiUrl = (Get-Content -LiteralPath (Join-Path $repositoryRoot '.env') | Where-Object { $_ -match '^VORQIX_API_URL=' } | Select-Object -First 1) -replace '^VORQIX_API_URL=', ''
$readyUrl = [Uri]::new([Uri]$apiUrl, '/health/ready')
$ready = Invoke-RestMethod -Uri $readyUrl.AbsoluteUri -TimeoutSec 8
if (-not $ready.data.ok -or -not $ready.data.database.ready) {
  throw 'API ou banco não está pronto segundo /health/ready.'
}

[pscustomobject]@{
  ApiReady = $true
  SchemaVersion = $ready.data.schema_version
  DatabaseReady = $ready.data.database.ready
} | Format-List
