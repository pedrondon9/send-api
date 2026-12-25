# Estado

Claude Code actualiza este archivo al terminar cada fase.

**Fase en curso:** 05, en la rama `fase-05`. Entrega A (acceso) hecha y corregida tras la primera revisión de Pedro (decisiones 83 a 87); pendiente de que la apruebe; la B (gestión) no empieza antes
**Versión del contrato:** 1.1.0

| Fase | Estado | Fecha | Notas |
|---|---|---|---|
| 00 Revisar y preparar el repositorio | Terminada | 2026-12-19 | Cerrada definitivamente por Pedro. Resultado en `docs/revision-inicial.md`. Solo diseño: aún no hay código ni comandos `pnpm` |
| 01 Base | Terminada | 2026-12-22 | Fusionada en `main`. Arranca, se prueba y se compila, sin negocio. Revisada y corregida; integración continua en verde |
| 02 Dinero y comisiones | Terminada | 2026-12-22 | Fusionada en `main`. `src/dominio`: `Xaf`, puntos básicos, validación de tarifa, cálculo y reparto de envíos, anulaciones y monedero, y estados de una operación. Cobertura completa obligatoria en `pnpm prueba`. Decisiones 62 y 63 |
| 03 Contrato publicado | Terminada | 2026-12-23 | Fusionada en `main`. Revisada y corregida; integración continua en verde. Contrato `1.0.0` desde los esquemas Zod de `src/contratos`, con 256 rutas que responden 501 `NO_IMPLEMENTADO`. `pnpm contrato:comprobar` y `contrato:publicar`. Tarifa del contrato a `validarTarifa`. Respuestas abiertas y copias `…Entrada` estrictas de `Destinatario`, `Comisiones` y `Tramo`. Decisiones 64 a 66 |
| 04 Libro de movimientos | Terminada | 2026-12-23 | Fusionada en `main`. Revisada y corregida; integración continua en verde. Tablas `master`, `agencia`, `operacion` (mínima), `cuenta`, `asiento`, `movimiento` e `idempotencia`, con sus reglas en la base. El saldo lo actualiza la base con cada movimiento. `src/modulos/libro`: una función por asiento de `docs/04`, `invertir` y `verificarLibro`. Registro de bloqueos en el orden de `docs/03`, reintento ante interbloqueos, servicio de idempotencia con respuesta cifrada y `pnpm libro:verificar`. Decisiones 67 a 71 |
| 05 Personal, sesiones y permisos | En curso | | Entrega A: tablas de identidad, contrato `1.1.0`, guarda global, `Origin`, entrada, TOTP, bloqueos, activación, recuperación, PIN, espera, `/yo`, bandeja de SMS con proveedor simulado, `pg-boss` y `pnpm servidor`. Módulo `src/modulos/acceso`. Entrega B: gestión de personal, masters y puntos de venta, y acciones de dos personas. Decisiones 72 a 87 |
| 06 Clientes y SMS | Pendiente | | |
| 07 Envíos en agencia y caja | Pendiente | | |
| 08 Monedero | Pendiente | | |
| 09 Administración en la API | Pendiente | | |
| 10 Revisión de seguridad | Pendiente | | |
| 11 Ensayo, despliegue y piloto | Pendiente | | |

## Contrato
Publicado `1.0.0` el 2026-12-22 y rehecho el 2026-12-23, tras la revisión y antes de que ninguna app lo copiara: respuestas sin `additionalProperties: false`, copias `…Entrada` estrictas de los esquemas compartidos y `NumeroDeCuenta`. Se publicó con las decisiones 48 a 56, los asuntos menores de `docs/revision-inicial.md` y las peticiones de las apps. Copia guardada en `contrato/publicado/openapi.json` y etiqueta `contrato-1.0.0`, subida a GitHub. Cambios para las apps en `contrato/CAMBIOS.md`. Todas las rutas responden 501 hasta que su fase las construya.

## Claves foráneas pendientes
Columnas uuid que apuntan a tablas que aún no existen. `pruebas/integracion/libro/esquema.prueba.ts` las lista y falla si aparece otra sin anotar; cada fase añade la suya y la quita de las dos listas.

| Columna | Apunta a | Fase |
|---|---|---|
| `asiento.devolucion_id` | `devolucion_efectivo` | 07 |
| `asiento.incidencia_id` | `incidencia` | 07 |
| `cuenta.cliente_id` | `cliente` | 06 |

## Invariantes pendientes en `libro:verificar`
Desde la fase 04 se comprueban completos el 1 y el 2, y que cada cierre va a las cuentas y con los importes de su apertura. Del 8, 10, 11, 12, 13 y 15, lo que se ve con el libro: en qué asientos puede moverse cada cuenta (`src/modulos/libro/flujos.ts`), que la red de la empresa no recibe comisión, que un asiento de red no mezcla dos masters, que un inverso es exacto y que un master desactivado tiene su red a cero.
- **Fase 07:** 3 y 4 (envíos pendientes y comisión por repartir contra `operacion`), 5 (cajas), 9 (lo abonado no supera la comisión de cada operación), 12 (ninguna devolución que entregar en la red de un master de baja), 13 (`devoluciones_pendientes` contra `devolucion_efectivo`) y 14 (`incidencias_reservadas` contra las incidencias abiertas).
- **Fase 08:** 3 y 4 para los retiros.
- **Fase 09:** 6 (reembolsos), 7 (salidas de la central), 10 (cada salida de `banco_respaldo` con su entrada verificada o su transferencia devuelta), 15 (solo hacia una cuenta bancaria de ese master) y 16 (reclamaciones).

## Deuda conocida
- **Fase 05, entrega B:** cambiar el límite de puntos de venta de un master guarda una alerta de tipo `limite_master` (decisiones 85 y 87), que el contrato 1.1.0 no tiene: `crearAlerta` debe admitirlo sin tocar el contrato.
- **Fase 09:** publicar `limite_master` en `Alerta.tipo`, en la versión del contrato de esa fase y junto con las demás peticiones pendientes, antes de que `admin/alertas` deje de responder 501 (decisión 87).
- **Fase 05, entrega B:** las tablas de peticiones de dos personas comparten el puesto `peticion` del orden de bloqueo: `bloquear()` recibe hoy el nombre de la tabla, y habrá que darle ese puesto a cada una.
- **Fase 05:** el `.env` local de cada máquina necesita las cuatro claves y los tres orígenes para arrancar la API (README).
- **Fases 07 y 09:** crear las alertas que el libro deja indicadas: `redNoAlcanza` al devolver una comisión, lo que pone Send en una incidencia y `saldo_insuficiente` al anular una recarga de master ya aceptada.
- **Fase 07:** dar a `api_aplicacion` `UPDATE` sobre alguna columna de `operacion` (su estado): sin él no puede bloquearla con `FOR UPDATE`.
- **Fase 07:** el estado de `incidencia` impide resolverla dos veces. Si no se apartó nada, resolver a favor de la agencia no escribe ningún asiento, y el libro no puede saber que ya se resolvió: una segunda resolución, a favor de quien reclama, se aceptaría y la pagaría Send. Quien llame a `resolverIncidencia` bloquea la fila de `incidencia` (antes que las cuentas), comprueba que sigue abierta y la cierra en la misma transacción. Comprueba también que lo reclamado (tipo y devolución) es lo guardado en ella. Añadir una prueba sin nada apartado: dos resoluciones, también a la vez, y solo una se acepta.
- **Fase 07:** validar `entregarDevolucion` contra `devolucion_efectivo`: la devolución existe, es de esa operación, sigue `pendiente`, la entrega la agencia asignada y el importe es el suyo. El libro solo comprueba que no pasa de lo que la operación debe devolver y que esa devolución no se ha entregado ya.
- **Fases 07 y 08:** bloquear la `operacion` (con `bloquear()`, antes de las cuentas) antes de llamar a `libro.invertir` o de cerrar una operación (pagarla, anularla o devolver su comisión). Hoy el libro comprueba sin ese bloqueo si ya está cerrada: repetir un paso después da `ESTADO_NO_VALIDO`, pero no dos a la vez. Dos llamadas a la vez no duplican dinero, porque lo impiden los índices únicos de `asiento`, pero la segunda acaba en `23505` y llega como 500 `ERROR_INTERNO`. Con la operación bloqueada, la segunda ve el cierre y responde `ESTADO_NO_VALIDO`. Añadir una prueba con dos `invertir` simultáneos.
- **Fase 07:** `Yo.espera.disponible` es hoy el tope entero: falta restar los envíos y las recargas de monedero hechos desde `espera_salidas.desde`.
- **Fase 09:** el tope y las horas de la espera están en `src/modulos/acceso/espera.ts`; pasan a `parametro`.
- **Fase 06:** la cookie de sesión del cliente no se renueva con el uso: se envía una vez, al entrar, con los 30 días de inactividad (`src/modulos/acceso/sesiones.ts`), y el navegador la borra ese día aunque use la app a diario. Al construir la entrada de clientes, volver a enviarla cuando la sesión se alarga, con una prueba (hallazgo 7 de la revisión de la entrega A).
- **Fase 06:** el límite de códigos por dispositivo de «Abuso del registro» (`docs/06`) llega con el registro de clientes.
- **Fases 04 a 09:** cada ruta que se construye sale de `moduloDeRutasSinNegocio` (`src/infra/http/rutas-del-contrato.ts`) y se sirve desde su módulo, con su permiso y sus esquemas. Las respuestas reales se validan en las pruebas con los esquemas estrictos del contrato, como ya se hace con las 501.
- **Fase 07:** el libro no usa `repartirAnulacion`: toma la parte de quien envió con `tomarEnOrden`. Decidir si se conserva. Si se conserva: `repartirAnulacion` recibe un `RepartoDeEnvio`, que exige un `paga` aunque un envío pendiente no tenga agencia que pague. No cambia el dinero, porque no usa `partePaga`. Cambiar la firma a `repartirAnulacion(tarifa, comision, envia, opciones)` antes de que haya código que la llame.
- **Fase 09:** en `PATCH /admin/parametros`, `cambios[].valor` es texto libre en el contrato, sin formato ni longitud máxima. Validar cada valor según su clave antes de guardarlo o de crear la petición de dos personas: los importes (`importe_minimo_recarga`, `importe_minimo_retiro` y los límites) con `XafPositivo`, los plazos y contadores como enteros en su rango, y una clave desconocida con `VALIDACION`.
- **Fase 11:** la imagen de producción necesita los certificados de CA del sistema si no se indica `BD_CA_ARCHIVO`.
- **Fase 11:** los contenedores de la API y del trabajador llevan `init: true` (o un init equivalente como PID 1), para que SIGTERM llegue a Node y el trabajador se cierre limpio.
- **Fase 11:** ejecutar cada noche pruebas de mutación automáticas (por ejemplo, con Stryker) sobre `src/dominio` y `src/modulos/libro`. En la fase 04 se hicieron a mano y solo sobre `src/modulos/libro/asientos.ts`.
- La regla de lint de importes los reconoce por su nombre fuera del dominio. Dentro, el tipo `Xaf` y la regla que prohíbe `Number()`, `parseInt`, `parseFloat` y `Math` en `src/dominio` lo cubren.
- TypeScript se queda en la 6.0: `typescript-eslint` aún no admite la 7.

## Dudas
La fase 00 no admite más preguntas. Al empezar una fase se miran las suyas en «Dudas para fases posteriores» de `docs/revision-inicial.md` y se preguntan a Pedro. Las nuevas se anotan allí con su fase.
