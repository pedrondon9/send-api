# Fase 01 — Base

**Lee:** `docs/03-arquitectura.md`, `docs/06-seguridad.md` (Secretos y Peticiones), `.env.example`.
**Depende de:** 00.

## Objetivo
Una API que arranca, se prueba y se compila, todavía sin negocio.

## Haz
1. Proyecto NestJS con la estructura de `docs/03`. TypeScript estricto, lint y formato.
2. Configuración validada al arrancar, `/salud`, `/listo`, registros JSON con id de petición y datos sensibles ocultos, y formato de error común.
3. PostgreSQL con Docker Compose, **solo para desarrollo**. Migraciones con Drizzle. Un usuario de base para migrar y otro, sin permisos de esquema, para la aplicación.
   Conexión según «Base de datos externa» de `docs/03`: TLS verificado y CA configurable, pool con límite, tiempos de espera, y `/listo` con la base y las migraciones. Comprueba en la documentación del cliente de PostgreSQL cómo trata `sslmode` y la CA: no todos los clientes hacen lo mismo.
4. Pruebas unitarias y de integración con Testcontainers.
5. Lint: prohibir `Math.random` (F20) y `number` en importes; vigilar las dependencias entre módulos.
6. Integración continua con búsqueda de secretos.
7. Comandos reales en `CLAUDE.md` y `README.md` de arranque.

## Pruebas obligatorias
- F24: un fallo responde con su código HTTP y sin traza interna.
- Sin una variable obligatoria, no arranca y la nombra.
- Con `ENTORNO` `ensayo` o `produccion` y una URL sin `sslmode`, o con `disable`, `prefer`, `require` o `verify-ca`: no arrancan la API, el trabajador ni las migraciones, y el mensaje lo dice sin mostrar la URL ni la contraseña.
- Con un PostgreSQL con TLS en un contenedor: conecta con la CA correcta; falla con otra CA y con un nombre de servidor distinto.
- Con la base parada, `/listo` falla dentro de su plazo y `/salud` responde. Al volver, `/listo` se recupera sin reiniciar.
- Con el pool agotado, la petición falla en su plazo y no se queda colgada.
- Las pruebas usan Testcontainers aunque `BD_URL_APLICACION` y `BD_URL_MIGRACION` apunten a otro servidor.
- El usuario de la aplicación no puede crear ni modificar tablas.
- Un registro con `pin`, `contrasena`, `codigo` o `cookie` sale oculto.

## No hagas
Tablas de negocio ni autenticación.
