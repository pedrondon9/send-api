-- Crea los dos usuarios de la base. Se ejecuta una sola vez, con psql, como administrador de la
-- base y conectado a la base de la API:
--
--   psql "<conexión de administrador>" -v ON_ERROR_STOP=1 \
--     -v clave_migracion=... -v clave_aplicacion=... -f config/base-de-datos/roles.sql
--
-- En local y en las pruebas lo hace crear-roles.sh al crear el contenedor.
-- Los nombres son fijos porque las migraciones dan permisos a api_aplicacion tabla a tabla.

CREATE ROLE api_migracion LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE PASSWORD :'clave_migracion';
CREATE ROLE api_aplicacion LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE PASSWORD :'clave_aplicacion';

-- PUBLIC puede conectarse y crear tablas temporales si no se le quita
REVOKE ALL ON DATABASE :"DBNAME" FROM PUBLIC;
GRANT CONNECT, CREATE, TEMPORARY ON DATABASE :"DBNAME" TO api_migracion;
GRANT CONNECT ON DATABASE :"DBNAME" TO api_aplicacion;

REVOKE ALL ON SCHEMA public FROM PUBLIC;
GRANT USAGE, CREATE ON SCHEMA public TO api_migracion;
GRANT USAGE ON SCHEMA public TO api_aplicacion;
