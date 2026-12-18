# Fase 01 — Base

**Lee:** `docs/03-arquitectura.md`, `docs/06-seguridad.md` (Secretos y Peticiones), `.env.example`.
**Depende de:** 00.

## Objetivo
Una API que arranca, se prueba y se compila, todavía sin negocio.

## Haz
1. Proyecto NestJS con la estructura de `docs/03`. TypeScript estricto, lint y formato.
2. Configuración validada al arrancar, `/salud`, `/listo`, registros JSON con id de petición y datos sensibles ocultos, y formato de error común.
3. PostgreSQL con Docker Compose. Migraciones con Drizzle. Un usuario de base para migrar y otro, sin permisos de esquema, para la aplicación.
4. Pruebas unitarias y de integración con Testcontainers.
5. Lint: prohibir `Math.random` (F20) y `number` en importes; vigilar las dependencias entre módulos.
6. Integración continua con búsqueda de secretos.
7. Comandos reales en `CLAUDE.md` y `README.md` de arranque.

## Pruebas obligatorias
- F24: un fallo responde con su código HTTP y sin traza interna.
- Sin una variable obligatoria, no arranca y la nombra.
- Un registro con `pin`, `contrasena`, `codigo` o `cookie` sale oculto.

## No hagas
Tablas de negocio ni autenticación.
