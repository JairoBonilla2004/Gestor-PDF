# Levanta IntegraSign en la maquina local. Requiere Docker Desktop y Node.js
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
docker info *> $null
if ($LASTEXITCODE -ne 0) { Write-Host 'Abra Docker Desktop y vuelva a intentar.' -ForegroundColor Red; exit 1 }
npm install --prefix scripts --silent
node scripts/preparar.mjs
if ($LASTEXITCODE -ne 0) { exit 1 }
docker compose up -d --build
if ($LASTEXITCODE -ne 0) { exit 1 }
Write-Host ''
Write-Host 'IntegraSign: https://localhost  (acepte el certificado local)' -ForegroundColor Green
Write-Host 'Correos de prueba (solo si usa Mailpit): http://localhost:8025'
