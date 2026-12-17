#!/bin/sh
# Una base y un usuario por microservicio: ninguno puede leer los datos de otro
set -e
for s in auth tramites documentos; do
  psql -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" <<SQL
CREATE USER ${s} PASSWORD '${DB_PASSWORD}';
CREATE DATABASE ${s}_db OWNER ${s};
REVOKE ALL ON DATABASE ${s}_db FROM PUBLIC;
SQL
done
