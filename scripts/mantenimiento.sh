#!/bin/sh
# Respaldo periódico y registro de disponibilidad (RNF-18 y RNF-11).
#   (sin argumentos)     comprueba el sistema cada minuto y respalda cada RESPALDO_HORAS
#   respaldar            crea un respaldo ahora
#   restaurar CARPETA    reemplaza las bases y repone los documentos de ese respaldo
#   informe              porcentaje de disponibilidad registrado
set -eu
export PGHOST=postgres PGUSER=postgres PGPASSWORD="$DB_PASSWORD"
BASES='auth tramites documentos'
REGISTRO=/respaldos/disponibilidad.csv

respaldar() {
  d=/respaldos/$(date +%Y%m%d-%H%M%S); t=$d.incompleto
  mkdir -p "$t"
  for b in $BASES; do pg_dump -Fc -f "$t/$b.dump" "${b}_db"; done
  # Los archivos nunca se modifican: copiados después de las bases, no falta ninguno
  tar czf "$t/almacen.tgz" -C /almacen .
  (cd "$t" && sha256sum -- *.dump almacen.tgz > SHA256SUMS)
  mv "$t" "$d"
  echo "Respaldo creado: respaldos/$(basename "$d")"
}

restaurar() {
  d=/respaldos/$(basename "$1")
  cd "$d" && sha256sum -c SHA256SUMS
  for b in $BASES; do pg_restore --clean --if-exists --single-transaction -d "${b}_db" "$b.dump"; done
  tar xzf almacen.tgz -C /almacen
  echo 'Datos restaurados'
}

disponible() {
  for u in auth-service:8080/api/auth/salud tramites-service:3001/salud documentos-service:3002/salud frontend/; do
    wget -q -T 5 -O /dev/null "http://$u" || return 1
  done
  nc -z -w 5 kong 8443
}

case "${1:-vigilar}" in
  respaldar) respaldar ;;
  restaurar) restaurar "$2" ;;
  informe)
    awk -F, 'NR>1 { n++; if ($2 == 1) ok++; else caidas = caidas "\n  " $1 } END {
      if (!n) { print "Todavía no hay mediciones"; exit }
      printf "Mediciones: %d, una por minuto\nDisponibilidad: %.2f %% (meta: 95 %%)\n", n, ok * 100 / n
      if (caidas) print "Sin servicio en:" caidas }' "$REGISTRO" ;;
  vigilar)
    [ -f "$REGISTRO" ] || echo 'fecha,disponible' > "$REGISTRO"
    sleep 60
    while :; do
      if disponible 2>/dev/null; then r=1; else r=0; fi
      echo "$(date +%Y-%m-%dT%H:%M:%S%z),$r" >> "$REGISTRO"
      reciente=$(find /respaldos -mindepth 1 -maxdepth 1 -type d -name '????????-??????' -mmin "-$((RESPALDO_HORAS * 60))" | head -n 1)
      [ -n "$reciente" ] || sh "$0" respaldar || echo 'El respaldo falló; se reintenta en un minuto'
      sleep 60
    done ;;
  *) echo 'Use: respaldar | restaurar CARPETA | informe'; exit 1 ;;
esac
