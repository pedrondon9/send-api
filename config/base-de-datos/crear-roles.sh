#!/bin/sh
# Lo ejecuta la imagen de PostgreSQL al crear una base vacía, solo en local y en las pruebas
set -e
psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" \
  -v clave_migracion="$CLAVE_MIGRACION" -v clave_aplicacion="$CLAVE_APLICACION" \
  -f /roles.sql
