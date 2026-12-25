# 5. Contrato de la API

Prefijo `/api/v1`. OpenAPI se genera desde los esquemas de `src/contratos`. Versiones en `docs/10-contrato-y-repositorios.md`.

## Reglas comunes
- Estados HTTP reales. El sistema anterior respondía 200 a los errores: eso se acaba.
- Importes como texto: `"100000"`.
- Escrituras de dinero: cabecera `Idempotency-Key` (UUID) obligatoria. También en las demás rutas que la declaran en el contrato.
- Listas con cursor y máximo de 100 elementos.
- Filtros de búsqueda como texto literal. Nunca expresiones regulares recibidas del cliente.
- Las respuestas usan esquemas de salida explícitos. Nunca se devuelve una fila completa.

Error:

```json
{ "codigo": "SALDO_INSUFICIENTE", "mensaje": "Saldo insuficiente", "detalle": {}, "peticion": "id" }
```

Códigos: `NO_AUTENTICADO` 401, `SIN_PERMISO` 403, `NO_ENCONTRADO` 404, `VALIDACION` 422, `ARCHIVO_NO_VALIDO` 422, `ESTADO_NO_VALIDO` 409, `IDEMPOTENCIA_DISTINTA` 409, `OPERACION_EN_CURSO` 409, `SALDO_INSUFICIENTE` 409, `SIN_CUENTA_BANCARIA` 409, `RECLAMACION_ABIERTA` 409, `CAJA_CERRADA` 409, `EFECTIVO_INSUFICIENTE` 409, `CODIGO_O_IMPORTE` 404, `CIUDAD_NO_VALIDA` 409, `MISMA_AGENCIA` 409, `PIN_INCORRECTO` 403, `PIN_BLOQUEADO` 423, `LIMITE_SUPERADO` 409, `PRODUCTO_INACTIVO` 409, `CUENTA_BLOQUEADA` 403, `CUENTA_SIN_VERIFICAR` 403, `SEGUNDO_FACTOR` 403, `SEGUNDO_FACTOR_PENDIENTE` 403, `TELEFONO_EN_USO` 409, `TELEFONO_NO_VALIDO` 422, `CODIGO_INCORRECTO` 422, `CONTRASENA_INCORRECTA` 403, `PRUEBA_NO_VALIDA` 422, `SALIDA_EN_ESPERA` 409, `ERROR_INTERNO` 500, `DEMASIADOS_INTENTOS` 429, `CUERPO_DEMASIADO_GRANDE` 413, `NO_DISPONIBLE` 503, `NO_IMPLEMENTADO` 501.

`CODIGO_INCORRECTO` vale para un código SMS y para uno TOTP. `CONTRASENA_INCORRECTA` llega en las rutas que piden la contraseña actual con la sesión abierta; `NO_AUTENTICADO` significa que la sesión no existe o caducó y, solo en `acceso/entrar`, que las credenciales no valen. `NO_DISPONIBLE` llega si la base no responde a tiempo, y `CUERPO_DEMASIADO_GRANDE`, con un cuerpo de más de 100 KB (decisión 60). `NO_IMPLEMENTADO` lo dan las rutas que aún no tienen negocio. Estos cuatro, `ERROR_INTERNO`, `NO_AUTENTICADO`, `SIN_PERMISO`, `VALIDACION`, `DEMASIADOS_INTENTOS` y `SEGUNDO_FACTOR_PENDIENTE` pueden llegar en cualquier ruta de su clase aunque no figuren en su `x-errores`.

Un cuerpo JSON con más de 20 niveles de anidamiento responde `VALIDACION`: ninguno del contrato pasa de 4.

## En qué orden se comprueba una petición
Es el mismo en todas las rutas (petición 27, decisión 73). La primera que falla da la respuesta:

| Paso | Si falla |
|---|---|
| 1. Cuerpo legible y, en una escritura, `Origin` de una app | `CUERPO_DEMASIADO_GRANDE`, `VALIDACION`, `SIN_PERMISO` con `detalle.motivo = "origen"` |
| 2. Sesión | `NO_AUTENTICADO`, `SEGUNDO_FACTOR_PENDIENTE` |
| 3. Permiso | `SIN_PERMISO` |
| 4. `Idempotency-Key` | El primer resultado, `OPERACION_EN_CURSO` o `IDEMPOTENCIA_DISTINTA`. `VALIDACION` si falta o no es un UUID |
| 5. Datos | `VALIDACION` |
| 6. Sesión reforzada | `SEGUNDO_FACTOR` |
| 7. Contraseña o PIN | `CONTRASENA_INCORRECTA`, `PIN_INCORRECTO`, `PIN_BLOQUEADO`, `DEMASIADOS_INTENTOS` |
| 8. Existencia, estado, espera, límites y saldo | `NO_ENCONTRADO`, `ESTADO_NO_VALIDO`, `SALIDA_EN_ESPERA`, `LIMITE_SUPERADO`, `SALDO_INSUFICIENTE`… |

Un `VALIDACION` que depende de lo guardado, como un `pinActual` que falta, llega en el paso 8. Las rutas sin negocio comprueban los tres primeros antes de responder 501.

## Idempotencia y respuesta perdida
No hay una ruta para preguntar qué pasó. Si se pierde la respuesta, el cliente reenvía **la misma petición con la misma `Idempotency-Key`**:

| Situación | Respuesta |
|---|---|
| La primera terminó con 2xx | Su resultado, con el mismo código HTTP. No se ejecuta otra vez |
| La primera sigue en curso | 409 `OPERACION_EN_CURSO`, sin esperar. El cliente reenvía después con la misma clave |
| La misma clave, en curso o consumida, con una petición distinta | 409 `IDEMPOTENCIA_DISTINTA` |
| La primera respondió con un error | La clave quedó libre. La petición se ejecuta |

- **Solo una respuesta 2xx consume la clave.** Cualquier error la deja libre, porque no se ha movido nada: `VALIDACION`, `PIN_INCORRECTO`, `SEGUNDO_FACTOR`, `SALDO_INSUFICIENTE`, 5xx y los demás. Tras corregir el PIN o reforzar la sesión, se repite con la misma clave y se ejecuta una sola vez. **Excepción, el `COMMIT` dudoso:** si la conexión con la base se corta al confirmar, la API no sabe si la operación se guardó. Responde 503 `NO_DISPONIBLE` y la clave queda `en_curso` hasta el plazo de abandono (`IDEMPOTENCIA_PLAZO_ABANDONO_MS`): mientras tanto, reenviarla responde 409 `OPERACION_EN_CURSO`. Si se guardó, la clave ya está consumida y la repetición devuelve el resultado. Si no, pasado el plazo se ejecuta una sola vez.
- **Un 5xx o un corte visto por el cliente no prueba que la operación fallara:** la respuesta pudo perderse después de confirmar. Se reenvía lo mismo con la misma clave, nunca con una nueva.
- La petición se compara por una huella de método, ruta y cuerpo que excluye PIN, contraseñas y códigos. Una contraseña o un PIN **nuevos** sí cuentan: con otro valor hace falta otra clave.
- **La clave es de cada usuario** (petición 28). La misma persona, desde otra sesión, recibe el primer resultado. Otra persona con la misma clave hace una petición nueva, que se ejecuta: la app no reenvía una petición pendiente si ha entrado otra persona.
- **Las claves se recuerdan 24 horas.** Después pueden reutilizarse, y la misma petición se ejecutaría otra vez. Pasado ese plazo, el cliente no reenvía automáticamente: consulta antes si la operación existe.
- Las respuestas guardadas van cifradas y se borran a las 24 horas.

El funcionamiento interno está en `docs/03-arquitectura.md`.

**Enlaces de un solo uso.** Al repetir una petición que devuelve un enlace, la API responde con el mismo recurso, sin crear otro y sin volver a mostrar el enlace: `enlaceVisible: false` y `enlace: null`. El enlace no se guarda con el resultado de la petición. Si se perdió, se genera otro y el anterior deja de valer.

## Rutas
Están en `contrato/openapi.json`, con 256 operaciones. Las que aún no tienen negocio responden 501 `NO_IMPLEMENTADO`. Extensiones propias:

| Clave | Significado |
|---|---|
| `x-apps` | Aplicaciones que la usan: `cliente`, `agente`, `admin` |
| `x-permiso` | `publica`, `sesion` (cualquier usuario), `cliente` (solo clientes), `agencia`, `red.…` (solo el rol master, siempre sobre su red) o una clave de permiso de `docs/02` |
| `x-errores` | Errores de negocio que puede devolver. Incluye siempre `NO_ENCONTRADO` en las rutas con `{id}` o `{ref}`, y `OPERACION_EN_CURSO` e `IDEMPOTENCIA_DISTINTA` en las que llevan `Idempotency-Key` |

**Qué rutas llevan `Idempotency-Key` (petición 23).** Toda escritura que crea algo o tiene efectos, también las que no mueven dinero. No la llevan, por un motivo escrito en la prueba `pruebas/unitarias/contrato/reglas.prueba.ts`:
- las que devuelven un secreto o cambian la sesión, y las de un solo uso sin sesión, donde no hay usuario al que ligar la clave: `acceso/registro/completar`, `entrar`, `segundo-factor`, `reforzar`, `totp/iniciar`, `totp/confirmar`, `invitacion/completar`, `recuperar/completar` y el recibo. Activar la cuenta y recuperar la contraseña no abren sesión: después se entra;
- las que envían un código nuevo, porque repetir debe enviar otro: `…/codigo` en registro, recuperación, invitación, teléfono, recuperación del PIN, anulación y devoluciones;
- las que solo consultan: `registro/comprobar`, `cobros/buscar`, `monedero/buscar` y `tarifas/simular`;
- las que dan lo mismo al repetirlas: `acceso/salir`, `DELETE yo/sesiones/{id}`, `PATCH monedero/avisos` y `yo/desbloquear`.

## Notas
- **PIN.** `yo/pin` exige `pinActual` si `Yo.pinCreado` es `true`. Tras un desbloqueo es `false` y se crea uno nuevo. El cliente que lo olvidó usa `yo/pin/recuperar`. `yo/telefono/…` y `yo/pin/recuperar…` son solo del cliente: cualquier otro recibe `SIN_PERMISO`.
- **Espera.** `Yo.espera` dice hasta cuándo y, en un punto de venta, cuánto puede enviar o recargar a monederos, sumado. `SALIDA_EN_ESPERA` lleva `detalle.hasta` y `detalle.disponible`. La central la termina en `admin/esperas/{id}/levantar`, y otra persona lo confirma.
- **Prueba del remitente.** `anular/codigo` y `devoluciones/{id}/codigo` son siempre el primer paso. `alternativaDesde` dice desde cuándo se acepta la prueba sin SMS; antes, `ESTADO_NO_VALIDO` con `detalle.motivo = "pedir_sms"`. Si el SMS falla, se adelanta: la app lo ve al consultar la operación o la lista de devoluciones. Un código SMS equivocado responde `CODIGO_INCORRECTO`; un documento o código de cobro que no coincide, `PRUEBA_NO_VALIDA`, sin decir cuál. `comprobante` llega solo si hay que imprimirlo y firmarlo.
- **Devoluciones de efectivo.** Una anulación de la central crea una. `agenciaDevolucion` es obligatoria si la agencia de origen no está operativa: si falta, `VALIDACION` con `detalle.motivo = "agencia_devolucion"`. `admin/devoluciones` las lista, `asignar` cambia la agencia y `autorizar` permite una entrega sin SMS por encima del tope.
- **Parámetros.** Si algún cambio toca uno con `dosPersonas`, no se aplica ninguno hasta confirmarlo en `admin/cambios-parametros`.
- **Transferencia devuelta.** Se registra en `admin/banco/operaciones/{id}/devuelta` y se confirma en `admin/transferencias-devueltas`. Con `aFondosPorDevolver`, el dinero queda en `admin/fondos-por-devolver` hasta registrar una cuenta nueva y pedir allí su salida.
- **Incidencias.** `tipo` dice si se reclama una anulación, una entrega o un cobro. Sobre un envío pagado, sin `devolucion`, es de su cobro: reclama el destinatario, responde la agencia que pagó y `documentoPago` muestra el tipo y los últimos 4 del documento registrado al pagar. `beneficiario`, en una devolución, dice a quién se entrega. Resolver a favor de quien reclama no falla por saldo. `pagos` dice de dónde sale el dinero, y `reclamacion`, lo que adelantó Send. El total por master está en `admin/informes/reclamaciones-masters`.
- **Reclamaciones.** Se compensan o se declaran incobrables en `admin/reclamaciones/{id}`, y otra persona lo confirma en `admin/peticiones-reclamacion`. Mientras haya una abierta, o una incidencia sin cubrir, pedir un reembolso responde `RECLAMACION_ABIERTA`; `reclamacionPendiente` e `incidenciasSinCubrir` lo dicen por adelantado. Las recargas a puntos tienen entonces un tope diario: `LIMITE_SUPERADO` lleva `detalle.disponible`, y `recargasDisponiblesHoy` lo adelanta.
- **`TELEFONO_NO_VALIDO`** llega al crear un envío en agencia. No dice de quién es el número: la app pide otro teléfono del remitente.
- **Masters.** Sus rutas empiezan por `/master` y van en la app de administración. El master sale de la sesión; un id de otra red responde `NO_ENCONTRADO`. Entra con teléfono, contraseña y SMS, sin TOTP ni sesión reforzada: confirma con su PIN.
- El tipo de un master no se envía nunca: la API lo deduce. Un punto de venta no tiene tipo: se lee en `master.tipo`. `operativa` es `false` si está de baja o bloqueado, o si lo está su master. Un punto de una red detenida recibe `CUENTA_BLOQUEADA`.
- `origen` de un bloqueo es `automatico`, `master` o `central`. Si lo puso la central, el master ve `motivo: null` y no puede quitarlo.
- **Justificantes.** Primero se sube el archivo (`multipart/form-data`) y después se usa su id al registrar la operación. Un archivo no usado en 24 horas se descarta; uno usado no se borra. Registrar sin ninguno responde `VALIDACION`.
- **Número bancario repetido.** Es único entre todas las entradas y entre todas las salidas: si se repite, `VALIDACION` con `detalle.motivo = "numero_repetido"`.
- **Bandeja «Por verificar»:** `admin/banco/operaciones?estado=por_verificar`. `puedeVerificar` indica si le toca a quien pregunta, y `repetidoEn` avisa de un archivo ya usado.
- `admin/tesoreria/movimientos` y `admin/iva/pagos` siguen el mismo orden: pedir, confirmar, transferir y conciliar. `puedeTransferir` indica cuándo.
- **Anular un envío no devuelve la comisión.** `devolucion` dice cuánto recibe el cliente, antes y después de anular. Para devolver también la comisión, con el envío pendiente o ya anulado, la central lo pide en `admin/operaciones/{ref}/devolver-comision` y otra persona lo confirma en `admin/devoluciones-comision/{id}/confirmar`.
- **Baja de un master:** `admin/masters/{id}/liquidacion` (pedir), `admin/bajas-master/{id}/confirmar`, `liquidacion/concentrar`, `liquidacion/reembolsar` y, cuando `puedeDarDeBaja` es `true`, `admin/masters/{id}/baja`, que se confirma en la misma bandeja.
- `cobros/buscar` devuelve un permiso de pago de 5 minutos, ligado a agencia y usuario. `pagar` lo exige.
- `comisionVista` es la comisión que vio la persona. Si no coincide con la vigente, responde `ESTADO_NO_VALIDO` con la nueva en `detalle.comision` y no mueve dinero.
- Las acciones sensibles de administración piden una sesión reforzada en los últimos 5 minutos. Si falta, responden `SEGUNDO_FACTOR` sin consumir la `Idempotency-Key`.
- `invitacion`, en agencias y usuarios, genera otro enlace solo mientras `estadoCuenta` sea `invitada`, también tras restablecer el acceso; si no, responde `ESTADO_NO_VALIDO`. Cada enlace nuevo anula el anterior.
- Activar una cuenta tiene dos pasos: `acceso/invitacion/codigo` envía el SMS al teléfono registrado, y `acceso/invitacion/completar` exige ese código. Un enlace usado, caducado o anulado responde `NO_ENCONTRADO` en ambos.
- **Enlace de invitación y de restablecimiento:** `https://<origen>/activar#t=<token>`. El origen es el de la app de la cuenta: `ORIGEN_ADMIN` para la central y los masters, `ORIGEN_AGENTE` para los puntos de venta. El token va en el fragmento para que no llegue a ningún servidor ni a sus registros; la app lo envía como `token`.
- `restablecer-acceso` sobre uno mismo responde `SIN_PERMISO`. Si la persona es superadmin, devuelve `estado: pendiente` e `invitacion: null`; el enlace lo recibe quien confirma en `restablecimientos/{id}/confirmar`. Reglas en `docs/06-seguridad.md`.
- `acceso/segundo-factor` acepta `metodo`. Si falta, se usa el que indicó `acceso/entrar`. `recuperacion` es solo para la central.
- `SEGUNDO_FACTOR_PENDIENTE` puede darlo cualquier ruta con sesión de la central: la sesión solo sirve para `acceso/totp/iniciar`, `acceso/totp/confirmar` y `acceso/salir`. No figura en `x-errores` de cada ruta.
- `acceso/entrar` responde `CUENTA_BLOQUEADA`, por un bloqueo manual, solo si la contraseña es correcta. Si no, `NO_AUTENTICADO`, para no revelar qué cuentas existen.
- `TELEFONO_EN_USO` llega a un cliente solo después de demostrar con un SMS que el número es suyo. Pedir el código responde siempre igual.
- **Peticiones con dos personas.** Un superadmin nuevo, un ascenso, un cambio de teléfono de acceso y el restablecimiento de un superadmin quedan `pendiente`. Se consultan en `admin/nombramientos`, `admin/cambios-telefono/…` y `admin/restablecimientos`, y se confirman o rechazan allí.
- En un cambio de teléfono, quien lo pidió introduce en `comprobar` el código que recibió el número nuevo. Sin eso, `confirmar` responde `ESTADO_NO_VALIDO`. Si el código caduca, se pide el cambio otra vez y la petición anterior queda sustituida.
- `PATCH` de un usuario no asciende a superadmin, y `PATCH` de una agencia no cambia el teléfono de acceso.
- El campo `telefono` de `GET /agencias` es el público.
- `estadoCuenta`, `segundoFactorActivo` e `invitacionCaducaEn` de una agencia son los de su titular. El agente no usa TOTP: `segundoFactorActivo` indica que comprobó su teléfono.
- **Segunda persona.** Toda petición de dos personas trae `puedeConfirmar` y, si es `false`, `motivoNoConfirmar`: `solicitante` (la pidió, o es la persona afectada), `relacion_reciente` (regla de los 30 días de `docs/02`), `participo` (en una incidencia, la abrió, la reabrió o resolvió la primera), `paso_pendiente` (falta un paso, como comprobar el teléfono nuevo) o `estado` (ya no está pendiente). Confirmar pese a la regla de los 30 días responde `SIN_PERMISO` con `detalle.motivo = "relacion_reciente"`.
- **Demasiados intentos.** Durante un bloqueo automático, `entrar`, `segundo-factor` y `reforzar` responden `DEMASIADOS_INTENTOS` sin comprobar la contraseña ni el código, con `detalle.esperaSegundos`. Responden igual si la cuenta no existe. `CUENTA_BLOQUEADA` queda para el bloqueo manual.
- `bloqueo.hasta` es el fin de un bloqueo automático, y `null` en uno manual.
- **Reembolsos.** `tomar` antes de transferir; después, `aprobar` o `rechazar`. Aprobar uno `pendiente` responde `ESTADO_NO_VALIDO`; resolver uno que tomó otra persona, `SIN_PERMISO`. Rechazar uno `en_proceso` sin `sinTransferencia: true` responde `VALIDACION`. `tomadoPorMi` indica si puede resolverlo quien pregunta.
- `cuentaDestino.numero` llega completo solo a quien lo tiene `en_proceso`, al tomarlo y al consultar la lista. Para los demás es `null`.
- Con `puedeTransferir: false` no se transfiere: falta la confirmación de otra persona o una revisión. Aprobar responde `ESTADO_NO_VALIDO`, con `detalle.motivo` `confirmacion_pendiente` o `cuenta_cambiada`.
- `revisar` uno `en_proceso` sin decir si ya se transfirió responde `VALIDACION`.
- El cambio de cuenta bancaria sigue el patrón de las peticiones con dos personas, en `admin/cambios-cuenta-bancaria`.
- `admin/informes/reembolsos` incluye los que tuvieron algún paso en el periodo. `totalAprobado` suma solo los aprobados en él.
- `reembolsosReservados` no está incluido en `saldo`.
- `admin/aprobaciones` es el informe de acciones de dos personas, en JSON con cursor o en CSV con todo el periodo. `segundaPersona` aparece también en la auditoría.
- Una recarga de master se anula **solo** en `admin/recargas/{id}/anular`, con motivo y sesión reforzada. Sin verificar, se anula al momento y sin mover dinero. Verificada, o ya aceptada, crea una petición que otra persona confirma en `admin/anulaciones-recarga`: la verificada libera el número del ingreso, y la aceptada se revierte con su asiento. Si el master ya no tiene ese saldo, confirmar responde `SALDO_INSUFICIENTE`, no mueve nada y crea una alerta. La de un punto de venta, su master en `master/recargas-puntos/{id}/anular`. `admin/operaciones/{ref}/anular` la rechaza con `ESTADO_NO_VALIDO` e indica la ruta correcta en `detalle.ruta`. Hace lo mismo con los reembolsos y los movimientos de la central.
- El punto de venta no ve quién anuló una recarga ni el motivo. El master no ve quién tomó su reembolso, la transferencia ni el motivo de un rechazo: usa `Reembolso`, y la central, `ReembolsoAdmin`.
- El master no ve nombres, teléfonos ni documentos de los clientes de su red.
- El número de documento completo solo viaja hacia el servidor. Las respuestas llevan los últimos 4.
- En CSV, las celdas que empiezan por `=`, `+`, `-` o `@` se neutralizan.
- **Cuentas de destino de Send.** Las salidas de tesorería y los pagos del IVA solo van a una cuenta registrada: se piden en `admin/tesoreria/cuentas-destino` o `admin/iva/cuentas-destino`, y otra persona las confirma o rechaza en `…/cambios-cuenta-destino`. `MovimientoCentral.cuentaDestino` lleva el número completo solo para quien puede confirmar, transferir o conciliar. `transferir`, y `rechazar` una ya confirmada, son de quien la confirmó; `verificar` exige `aCuentaDestino`. Si quien confirmó ya no puede seguir, la central la pasa a otra persona en `…/reasignar`.
- **Fondos por devolver.** En `admin/fondos-por-devolver/salidas/{id}`, `transferir` y `rechazar` una ya confirmada son también de quien la confirmó, que recibe el número completo.
- **Confirmar una cuenta bancaria,** de un master o de Send, exige `numero` completo. Si no coincide, `VALIDACION` con `detalle.motivo = "numero_no_coincide"`.
- **Incidencias.** `rechazar` responde `SIN_PERMISO` a quien la abrió. Se reabren en `admin/incidencias/{id}/reabrir` hasta `reabribleHasta`. Abrir una de `anulacion` que no hizo un agente, o de una entrega sin hacer, responde `ESTADO_NO_VALIDO`.
- **Código de cobro en espera.** `OperacionClienteDetalle.codigo` es `null` en los envíos pendientes mientras `Yo.espera` no sea `null`.
- **Cliente bloqueado.** Buscar o confirmar una recarga o un retiro suyos responde `CUENTA_BLOQUEADA`. La central retiene un envío en `admin/operaciones/{ref}/retener` y lo libera en `quitar-retencion`, con `operaciones.anular`. Bloquear y desbloquear un cliente llevan `Idempotency-Key` y sesión reforzada.
- **Importes.** Ninguna entrada de dinero admite 0 (`XafPositivo`). Solo lo admiten `comisionVista`, el efectivo de la caja y los valores de una tarifa. Recargas y retiros tienen además su mínimo, en los parámetros `importe_minimo_recarga` e `importe_minimo_retiro`.
- **Monedero.** Sus rutas exigen el permiso `cliente`: un agente o la central reciben `SIN_PERMISO`. Anular desde la app exige el PIN. `comisionVista` también en los retiros.
- **Tarifa.** `Comisiones` usa el sufijo `Pb` en los porcentajes, en puntos básicos (3000 = 30 %). `appSobreAgenciaPb` y `appRedondeo` sirven para sugerir la comisión de la app; cada tramo lleva la suya. `tarifas/simular` y `VALIDACION` al guardar devuelven los errores con `campo` y `motivo`, como los da `validarTarifa`: entre ellos `suma_fuera_de_rango`, si el importe de un tramo más su comisión no cabe en el rango de importes.
- **Desbloquear el PIN de un punto** (`master/puntos/{id}/pin/desbloquear`) exige el PIN del master.
