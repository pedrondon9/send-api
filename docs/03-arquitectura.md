# 3. Arquitectura

## Tecnología

| Parte | Elección | Motivo |
|---|---|---|
| Lenguaje | TypeScript estricto | Tipos en todo el recorrido |
| API | NestJS | Módulos, guardas de permisos y validación |
| Base de datos | PostgreSQL | Transacciones, bloqueos y restricciones |
| Acceso a datos | Drizzle, con SQL directo donde convenga | Control de `FOR UPDATE` y de las migraciones |
| Trabajos | Tabla de salida + `pg-boss` | Sin otro servicio que mantener |
| Validación y contrato | Zod, exportado a OpenAPI 3.1 | Una sola fuente |
| Pruebas | Vitest y Testcontainers | PostgreSQL real |
| Servidor | Docker Compose | Simple de operar |

Cambiar una elección requiere proponerlo con motivo antes de hacerlo.

## Estructura

```
src/
  dominio/        dinero, comisiones, estados. Puro, sin dependencias externas
  contratos/      esquemas Zod, códigos de error y exportación
  modulos/        uno por módulo de la lista siguiente
  infra/          base de datos, configuración, registros, SMS
  api.ts          arranque de la API
  trabajador.ts   arranque del proceso de trabajos
migraciones/
pruebas/          integración, concurrencia y abuso
contrato/         archivos publicados y cambios
config/           valores iniciales de comisiones
docs/  prompts/
```

`dominio` no importa nada de las demás carpetas. Una prueba lo vigila.

## Módulos de la API
`identidad`, `clientes`, `agencias`, `libro`, `tarifas`, `operaciones`, `caja`, `mensajes`, `productos`, `informes`, `alertas`, `auditoria`.

Solo `libro` escribe en `asiento`, `movimiento` y `cuenta`. Los demás lo llaman dentro de su transacción.

## Cómo se ejecuta una operación de dinero
1. Validar la entrada con su esquema.
2. Obtener usuario, rol y agencia de la sesión. Comprobar permiso.
3. Abrir la transacción y registrar la clave de idempotencia. Si ya existe con el mismo contenido, devolver el resultado guardado; si el contenido es distinto, error 409.
4. Comprobar el PIN. Los fallos se cuentan en una transacción aparte, para que no se pierdan al revertir.
5. Bloquear operación y cuentas (`FOR UPDATE`), siempre en orden de id.
6. Comprobar estado, producto, límites, saldo y caja **después** del bloqueo.
7. Escribir operación, asiento, caja, auditoría y mensajes de salida.
8. Confirmar. El trabajador envía los SMS después.

## Despliegue
- Servicios de este repositorio: `api`, `trabajador` y `postgres`. PostgreSQL nunca se publica a internet.
- Cada aplicación tiene su imagen y su dominio, y pasa `/api` a esta API. Las cookies son de ese dominio.
- La API confía en la IP que envían esos servidores, y solo en ellos.
- Entornos: local, ensayo y producción, con bases y claves distintas.
- Migraciones como paso explícito, antes de arrancar la versión nueva, y compatibles con la versión anterior.
- Copia diaria cifrada fuera del servidor y archivado continuo (WAL). Restauración ensayada.

## Observabilidad
Registros JSON con id de petición y sin datos sensibles. `/salud` (proceso) y `/listo` (base y migraciones). Métricas de errores, latencia, cola de SMS y diferencia del libro.
