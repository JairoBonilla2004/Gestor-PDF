# Respaldo y restauracion de IntegraSign (3 bases de datos y repositorio documental local).
# El servicio "mantenimiento" ya respalda cada 24 horas en la carpeta respaldos.
#   .\respaldo.ps1                                Crea un respaldo ahora
#   .\respaldo.ps1 -Restaurar AAAAMMDD-HHMMSS     Reemplaza los datos actuales por los del respaldo
#   .\respaldo.ps1 -Disponibilidad                Muestra el porcentaje de disponibilidad
param([string]$Restaurar, [switch]$Disponibilidad)
Set-Location $PSScriptRoot
function Invoke-Tarea { docker compose run --rm --no-deps mantenimiento sh /mantenimiento.sh @args; if ($LASTEXITCODE -ne 0) { throw "No se pudo completar: $args" } }

if ($Disponibilidad) { Invoke-Tarea informe; exit 0 }
if (-not $Restaurar) {
  Invoke-Tarea respaldar
  Write-Host 'Guarde aparte .env y la carpeta secrets: sin ellos los enlaces y sesiones no se recuperan.'
  exit 0
}
if ((Read-Host 'Se reemplazaran TODOS los datos actuales. Escriba SI para continuar') -cne 'SI') { exit 1 }
$servicios = 'auth-service', 'tramites-service', 'documentos-service'
docker compose stop @servicios
try { Invoke-Tarea restaurar (Split-Path $Restaurar -Leaf) } finally { docker compose start @servicios }
