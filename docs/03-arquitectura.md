# 3. Arquitectura

## Tecnología

| Parte | Elección | Motivo |
|---|---|---|
| Lenguaje | TypeScript estricto | Tipos en todo el recorrido |
| API | NestJS | Módulos, guardas de permisos y validación |
| Base de datos | PostgreSQL 17 o posterior. En ensayo y producción, externo al servidor de la API | Transacciones, bloqueos y restricciones |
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
  idiomas/        textos de errores y SMS
  contratos/      esquemas Zod, códigos de error y exportación
  modulos/        uno por módulo de la lista siguiente
  infra/          base de datos, configuración, registros, SMS
  api.ts          arranque de la API
  trabajador.ts   arranque del proceso de trabajos
  migrar.ts       paso de migración
migraciones/
pruebas/          integración, concurrencia y abuso
contrato/         archivos publicados y cambios
config/           valores iniciales de comisiones y usuarios de la base
herramientas/     reglas propias de lint
docs/  prompts/
```

`dominio` no importa nada de las demás carpetas ni paquetes, `contratos` solo usa `dominio` y Zod, e `infra` no conoce los módulos. Un módulo usa otro solo por su `index.ts`, y no hay ciclos. Lo vigila `pnpm lint:dependencias`.

## Módulos de la API
`identidad` (tablas de cuentas), `acceso` (entrada, sesiones, permisos, PIN y la guarda de todas las rutas), `clientes`, `masters`, `agencias`, `tesoreria`, `banco` (justificantes y verificación), `libro`, `tarifas`, `operaciones`, `caja`, `mensajes`, `productos`, `informes`, `alertas`, `auditoria`.

Solo `libro` escribe en `asiento`, `movimiento` y `cuenta`. Los demás lo llaman dentro de su transacción, con sus funciones con nombre: `registrar` no sale del módulo. El saldo lo actualiza la base con cada movimiento (decisión 67). La idempotencia está en `src/infra/idempotencia`, porque la usan todos los módulos.

## Cómo se ejecuta una operación de dinero
El orden es el mismo para el que llama en todas las rutas (decisión 73 y `docs/05`): sesión, permiso, clave, datos, sesión reforzada, contraseña o PIN, y lo demás.
1. Comprobar `Origin` en una escritura. Obtener usuario, rol, agencia y master de la sesión. Comprobar el permiso.
2. **Mirar la clave de idempotencia**, sin escribir: si ya se completó, devolver su respuesta. Después, validar la entrada con su esquema y, si la ruta lo pide, la sesión reforzada. Así, un dato o un estado que hoy no valen no ocultan que la primera sí se hizo.
3. **Reservar la clave de idempotencia** en una transacción corta y propia, que se confirma antes de seguir. La fila queda `en_curso`, con la huella de la petición y un identificador de intento. Si la clave ya existe y no ha caducado:
   - Huella distinta: 409 `IDEMPOTENCIA_DISTINTA`.
   - `en_curso`: 409 `OPERACION_EN_CURSO`, sin esperar.
   - `completada`: devolver la respuesta guardada, con su código HTTP.
4. Comprobar la contraseña o el PIN. El intento se cuenta **antes** de comprobarlo y en una transacción aparte: ni se pierde al revertir ni lo superan muchos a la vez.
5. Abrir la transacción principal.
6. Bloquear las filas afectadas (`FOR UPDATE`) en el orden de «Orden de bloqueo».
7. Comprobar estado, producto, límites, saldo y caja **después** del bloqueo.
8. Escribir operación, asiento, caja, auditoría y mensajes de salida.
9. Marcar la clave como `completada` y guardar la respuesta cifrada, **dentro de la misma transacción principal** y solo si la fila sigue `en_curso` con el mismo intento. Si no se actualiza ninguna fila, revertir todo.
10. Confirmar. El trabajador envía los SMS después.

Si algo falla antes de confirmar, se revierte la transacción principal y se libera la clave en otra transacción corta, solo si sigue siendo del mismo intento.

**Orden de bloqueo.** Es único para toda la API y evita interbloqueos. Cada operación bloquea solo lo que necesita, siempre en este orden, y dentro de cada grupo por id:
1. `usuario`, con `FOR NO KEY UPDATE`: no frena a quien solo lo cita con una clave foránea
2. `master`
3. `agencia`
4. `cliente`
5. `operacion`
6. `devolucion_efectivo`, `incidencia` y `reclamacion_master`, en ese orden
7. La petición de dos personas
8. `caja_sesion`
9. `operacion_bancaria` y `numero_bancario`, en ese orden
10. `cuenta`

Para saber qué master o agencia bloquear se lee antes la operación sin bloqueo, y tras bloquearla se comprueba que no ha cambiado. Nunca se bloquea una fila de un grupo anterior. Si aun así PostgreSQL detecta un interbloqueo, la transacción se revierte entera y se reintenta.

Todo bloqueo de filas pasa por `bloquear()` (`src/infra/base-de-datos/bloqueos.ts`), que recuerda lo ya bloqueado en la transacción: una fila repetida no se pide otra vez, y un grupo anterior o, en la misma tabla, un id menor que otro ya bloqueado lanza `ErrorDeOrdenDeBloqueo` sin bloquear. Una prueba impide `FOR UPDATE` en cualquier otro archivo (decisión 68). El reintento lo hace `reintentarSiInterbloqueo`, que repite la operación entera desde la reserva de la clave, solo ante `40P01` o `40001` y nunca tras un `COMMIT` dudoso.

**Por qué el paso 9 va dentro.** El dinero y la clave se confirman juntos. Si la conexión se corta justo después, el cliente puede ver un 5xx, pero la clave ya está consumida y el reintento devuelve el resultado en vez de repetir la operación.

**Proceso caído a medias.** Una clave `en_curso` abandonada puede volver a reservarse pasado un plazo configurable (`IDEMPOTENCIA_PLAZO_ABANDONO_MS`, 60 segundos, decisión 70), con un intento nuevo y solo con la misma huella. La transacción principal tiene un límite de tiempo menor. Aunque el intento antiguo siguiera vivo, el paso 9 le impide confirmar.

La huella incluye método, ruta y cuerpo (de un archivo, su SHA-256), y excluye PIN, contraseñas y códigos. De una contraseña o un PIN nuevos lleva un HMAC, nunca el valor. Las claves se recuerdan 24 horas desde que se completan. Una fila caducada se trata como inexistente aunque la limpieza aún no la haya borrado.

## Despliegue
- Servicios de este repositorio: `api` y `trabajador`. El Compose de producción no incluye PostgreSQL. Ver «Base de datos externa».
- Cada aplicación tiene su imagen y su dominio, y pasa `/api` a esta API. Las cookies son de ese dominio.
- La API confía en la IP que envían esos servidores, y solo en ellos.
- Entornos: local, ensayo y producción, con bases y claves distintas.
- Migraciones como paso explícito contra la base externa, con el usuario de migración, antes de arrancar la versión nueva, y compatibles con la versión anterior.
- Justificantes en un volumen privado y cifrado de este servidor, accesible solo para `api`. Nunca en un servicio externo ni en una carpeta pública. Forman parte de las copias y del ensayo de restauración.
- Base de datos: copia diaria cifrada y recuperación a un momento concreto (WAL), guardadas fuera del servidor de la base. Quién las hace depende del proveedor (P27) y se documenta en la fase 11. Los justificantes se copian aparte, porque están en el servidor de la API. Restauración ensayada de ambos.

### Base de datos externa
La API y el trabajador se conectan a un PostgreSQL externo: un servicio gestionado o un servidor aparte.

| | Local y pruebas | Ensayo y producción |
|---|---|---|
| PostgreSQL | Docker Compose y Testcontainers | Externo |
| TLS | No hace falta | Obligatorio, `sslmode=verify-full` |

- **Dos usuarios:** `BD_URL_MIGRACION` migra; `BD_URL_APLICACION` no tiene permisos de esquema. La de migración solo se entrega al paso de migración, nunca a `api` ni a `trabajador`.
- **Creación de los usuarios:** `config/base-de-datos/roles.sql`, una vez y como administrador. Los nombres son fijos, `api_migracion` y `api_aplicacion`. Cada migración da a `api_aplicacion` solo los permisos que necesita sobre sus tablas.
- **URL:** solo admiten el parámetro `sslmode`. En `pg`, la URL sustituye a la configuración TLS del código, incluida la CA, y otros parámetros pueden apagar la verificación. Por eso la analiza la API y no se entrega a `pg`.
- **TLS:** se verifican el certificado y el nombre del servidor. La CA se indica en `BD_CA_ARCHIVO`; si falta, se usan las del sistema, y si el sistema no tiene, no arranca. Con `ENTORNO` `ensayo` o `produccion`, si la URL no lleva `sslmode=verify-full`, ni la API, ni el trabajador, ni las migraciones arrancan, y el error lo dice sin mostrar la URL.
- **Pool:** máximo por proceso configurable, más una conexión aparte para `/listo`. La suma de todos los procesos debe caber en el límite de conexiones del proveedor.
- **Tiempos de espera** configurables: para conectar, por consulta, para obtener un bloqueo, para una transacción abierta sin actividad y para la transacción completa (decisión 59). Una transacción de dinero termina siempre antes del plazo para recuperar una clave de idempotencia abandonada.
- **Si se corta la conexión al confirmar,** la API no sabe si la transacción se guardó. Responde 5xx y no la repite por su cuenta: el cliente reenvía con la misma clave. Por eso, la clave solo se libera si la base confirma que sigue `en_curso` con ese intento.
- `/listo` consulta la base con un tiempo de espera corto y falla si no responde o faltan migraciones; que la base tenga otras más nuevas no importa. Responde `NO_DISPONIBLE`, y el motivo solo queda en los registros. `/salud` no depende de la base.
- **Las pruebas automáticas nunca usan la base externa:** crean la suya e ignoran `BD_URL_APLICACION` y `BD_URL_MIGRACION`.

## Transacciones
Todo lo que mueve dinero usa `BaseDeDatos.transaccion`, no la de Drizzle. Cierra las conexiones en mal estado, soporta que PostgreSQL corte la conexión y falla si el `COMMIT` acaba en `ROLLBACK`, que PostgreSQL no comunica como error. Nunca reintenta. Si el fallo llega en el `COMMIT` sin respuesta del servidor, lo marca (`falloAlConfirmar`): no se sabe si se guardó, así que ni se reintenta ni se libera la clave de idempotencia.

## Observabilidad
Registros JSON con id de petición y sin datos sensibles. El mensaje es siempre un texto fijo y los datos van en campos con nombre: solo así se pueden ocultar. El código de un error se registra como `codigoError`. `/salud` (proceso) y `/listo` (base y migraciones). Métricas de errores, latencia, cola de SMS y diferencia del libro.
