# Ejecuta las pruebas en una copia aislada del sistema. Al terminar la detiene; la instalacion normal no se toca.
Set-Location (Split-Path $PSScriptRoot)
$c = 'compose', '-p', 'integrasign-pruebas', '-f', 'docker-compose.yml', '-f', 'pruebas/docker-compose.pruebas.yml'
npm install --prefix pruebas --silent
docker @c up -d --build
if ($LASTEXITCODE -ne 0) { exit 1 }
Start-Sleep 25
node pruebas/e2e.mjs
$r = $LASTEXITCODE
docker @c stop
exit $r
