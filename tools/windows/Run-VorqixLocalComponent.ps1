[CmdletBinding()]
param(
  [Parameter(Mandatory = $true)][string]$EnvironmentRoot,
  [Parameter(Mandatory = $true)][ValidateSet('API', 'Operador', 'Gestor', 'Administrador', 'Producao')][string]$Component
)

$ErrorActionPreference = 'Stop'
$canonicalLauncher = Join-Path $PSScriptRoot 'Start-VorqixPhase0.ps1'

if (-not (Test-Path -LiteralPath $canonicalLauncher)) {
  throw 'Inicializador canônico ausente: tools/windows/Start-VorqixPhase0.ps1.'
}

Write-Warning "O inicializador individual '$Component' foi aposentado. Subindo o ambiente completo pelo registro de .env."
& $canonicalLauncher
if ($LASTEXITCODE -and $LASTEXITCODE -ne 0) {
  exit $LASTEXITCODE
}
