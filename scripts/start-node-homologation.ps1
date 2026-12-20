[CmdletBinding()]
param([switch]$Restart)

$ErrorActionPreference = 'Stop'
$repositoryRoot = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$canonicalLauncher = Join-Path $repositoryRoot 'tools\windows\Start-VorqixPhase0.ps1'

if (-not (Test-Path -LiteralPath $canonicalLauncher)) {
  throw 'Inicializador canônico ausente: tools/windows/Start-VorqixPhase0.ps1.'
}

Write-Warning 'O launcher de seed/reset foi aposentado para preservar usuários e dados. A configuração e as portas são lidas de .env; nenhuma senha é gerada ou rotacionada nesta subida.'
if ($Restart) {
  Write-Warning 'O inicializador canônico valida ocupação e reinicia somente a API VORQIX reconhecida.'
}

& $canonicalLauncher
if ($LASTEXITCODE -and $LASTEXITCODE -ne 0) {
  exit $LASTEXITCODE
}
