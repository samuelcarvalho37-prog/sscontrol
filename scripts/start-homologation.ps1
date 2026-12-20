[CmdletBinding()]
param([switch]$Restart)

$ErrorActionPreference = 'Stop'
$repositoryRoot = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$canonicalLauncher = Join-Path $repositoryRoot 'tools\windows\Start-VorqixPhase0.ps1'

if (-not (Test-Path -LiteralPath $canonicalLauncher)) {
  throw 'Inicializador canônico ausente: tools/windows/Start-VorqixPhase0.ps1.'
}

if ($Restart) {
  Write-Warning 'A reinicialização segue o inicializador canônico: apenas a API reconhecida é reiniciada e as frentes validam a identidade da porta.'
}

& $canonicalLauncher
if ($LASTEXITCODE -and $LASTEXITCODE -ne 0) {
  exit $LASTEXITCODE
}
