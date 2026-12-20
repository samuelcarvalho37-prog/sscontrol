[CmdletBinding()]
param([string]$EnvironmentRoot)

$ErrorActionPreference = 'Stop'
$canonicalLauncher = Join-Path $PSScriptRoot 'Start-VorqixPhase0.ps1'

if (-not (Test-Path -LiteralPath $canonicalLauncher)) {
  throw 'Inicializador canônico ausente: tools/windows/Start-VorqixPhase0.ps1.'
}

if ($EnvironmentRoot) {
  Write-Warning 'EnvironmentRoot legado será ignorado. A fonte de configuração atual é .env na raiz do checkout.'
}

& $canonicalLauncher
if ($LASTEXITCODE -and $LASTEXITCODE -ne 0) {
  exit $LASTEXITCODE
}
