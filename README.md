# API

API de envío de dinero nacional. Reglas de trabajo en `CLAUDE.md`, documentos en `docs/` y fase en curso en `docs/ESTADO.md`.

## Requisitos
- Node 26, indicado en `.node-version`. Con fnm: `fnm use`.
- pnpm 12: `npm install -g pnpm@12`.
- Docker, para la base local y las pruebas de integración.

## Arrancar en local
```
pnpm install
cp .env.example .env
# Escribe en .env una clave distinta en cada una de estas: openssl rand -base64 32
#   CLAVE_CIFRADO_DATOS, CLAVE_SESION, CLAVE_PIN y CLAVE_HMAC_CODIGOS
pnpm base:local      # PostgreSQL 18 en Docker, solo para esta máquina
pnpm migrar
pnpm dev             # API en http://localhost:3000
pnpm dev:trabajador  # en otra terminal
```
Comprueba `http://localhost:3000/salud` y `http://localhost:3000/listo`.

Si el puerto 5432 está ocupado, define `BD_PUERTO_LOCAL` antes de `pnpm base:local` y cambia el puerto en las dos URL de `.env`. Para borrar la base local y sus datos: `docker compose down -v`.

## Primeras cuentas
Ninguna ruta crea al primer superadministrador: lo hace un comando, que muestra un enlace de activación una sola vez.
```
pnpm servidor superadmin --usuario ana --nombre "Ana Nsue" --telefono 222000001
pnpm servidor master-empresa --nombre "Agencias propias" --titular "Ana Nsue" --telefono 222000002
pnpm servidor restablecer --usuario ana   # último recurso: acceso perdido
```
Crea hasta tres superadministradores. Cada uso queda en la auditoría y crea una alerta. En local, los SMS se leen en `http://localhost:3000/simulado/sms` con el trabajador en marcha. En ensayo hace falta `SMS_SIMULADO_CLAVE` o `SMS_SIMULADO_IPS` (`contrato/ENSAYO.md`).

## Comprobar
```
pnpm comprobar            # formato, tipos, lint y pruebas unitarias
pnpm prueba:integracion   # con PostgreSQL real, en contenedores propios
```
Las pruebas nunca usan las bases de `.env`.

Cada prueba por propiedades genera 100 ejemplos; la integración continua, 10.000. Para repetir en local lo de la integración continua: `PROPIEDADES_EJEMPLOS=10000 pnpm prueba`.

## Migraciones
`pnpm migracion:nueva --name <nombre>` genera el archivo a partir de `src/infra/base-de-datos/esquema.ts`. Con `--custom`, uno vacío para escribir el SQL a mano. Cada tabla nueva da a `api_aplicacion` solo los permisos que necesita. Una migración ya aplicada no se edita.

## Ensayo y producción
La base es externa: PostgreSQL 17 o posterior, con `sslmode=verify-full`. Los usuarios se crean con `config/base-de-datos/roles.sql`. Detalles en «Base de datos externa» de `docs/03-arquitectura.md`.
