# Cambios del contrato

## 1.1.0
Del 2026-12-23. **Compatible con `1.0.0`:** no quita ni cambia ningún campo. Añade un código de error y lo declara donde faltaba. Conviene copiar el archivo de tu app y tratar los códigos nuevos.

| Aplicación | Qué cambia | Qué hacer |
|---|---|---|
| Todas | **`CONTRASENA_INCORRECTA` 403:** la contraseña actual no es correcta y la sesión sigue abierta. Lo responden `/yo/contrasena`, `/yo/pin`, `/yo/desbloquear`, `/yo/telefono/codigo`, `/yo/pin/recuperar/codigo` y `/yo/pin/recuperar`, que dejan de declarar `NO_AUTENTICADO` | Mostrar el error junto al campo. **No cerrar la sesión.** `NO_AUTENTICADO` significa siempre que hay que volver a entrar y, en `/acceso/entrar`, que las credenciales no valen |
| Todas | Esas mismas rutas pueden responder `DEMASIADOS_INTENTOS`. También las que envían o comprueban un código, y `/acceso/totp/confirmar` | Esperar `detalle.esperaSegundos` |
| Todas | `/acceso/segundo-factor` declara `NO_AUTENTICADO`: pasaron más de 10 minutos desde la contraseña, o no hubo | Volver a pedir la contraseña |
| Administración | `/acceso/totp/confirmar` declara `ESTADO_NO_VALIDO`: no se ha empezado con `/acceso/totp/iniciar` | Empezar de nuevo |
| Administración | `PATCH /admin/usuarios/{id}` declara `ESTADO_NO_VALIDO` si dejaría la central sin un superadmin activo, `SIN_PERMISO` sobre uno mismo y `TELEFONO_EN_USO` al reactivar si otra cuenta usa ya su teléfono | Tratarlos |
| Administración | `PATCH /admin/agencias/{id}` declara, al reactivar, `TELEFONO_EN_USO` y `LIMITE_SUPERADO` (el límite de puntos de su master) | Tratarlos |

**Aclaraciones, sin cambio en el archivo de rutas**
- **Orden de las comprobaciones** (petición 27). Es el mismo en todas las rutas: cuerpo legible y `Origin`, sesión, permiso, `Idempotency-Key`, datos, sesión reforzada, contraseña o PIN, y lo demás. Tabla en `docs/05-api.md`.
- **La clave de idempotencia es de cada usuario** (petición 28). La misma persona recibe el primer resultado también desde otra sesión. **Si entra otra persona, no reenvíes la petición pendiente de la anterior:** se ejecutaría como una nueva.
- Una contraseña o un PIN **nuevos** cuentan al comparar una petición repetida: con otro valor, usa otra clave. La contraseña actual, el PIN con el que se confirma y los códigos siguen sin contar.
- **`Origin` es obligatorio en toda escritura** y debe ser el de la app en la que se abrió la sesión. Un navegador lo envía solo; un proxy de desarrollo no debe quitarlo ni cambiarlo.
- **Una ruta sin construir ya no responde siempre 501:** antes comprueba `Origin`, sesión y permiso, así que sin entrar responde 401 y con otro rol 403.
- Activar la cuenta y recuperar la contraseña no abren sesión: después hay que entrar.
- Una sesión dura como mucho 12 horas en administración y 16 en un punto de venta, aunque haya actividad.

## 1.0.0
Primera versión publicada, del 2026-12-22, y **rehecha el 2026-12-23**, antes de que ninguna app la copiara: si copiaste un archivo el 2026-12-22, vuelve a copiarlo. El bueno tiene el esquema `NumeroDeCuenta`. Desde aquí rige `docs/10-contrato-y-repositorios.md`: dentro de la versión 1 nada se rompe, y una comprobación automática rechaza una ruptura sin subir la versión mayor. Las apps deben tolerar valores de enum y campos de respuesta desconocidos, porque llegan en versiones menores. Por eso las respuestas no cierran sus campos (no llevan `additionalProperties: false`): no las valides en modo estricto. Las entradas sí son estrictas: un campo que el contrato no tiene responde `VALIDACION`.

**Qué archivo copiar, sin editarlo**

| Aplicación | Archivo | Rutas |
|---|---|---|
| Cliente | `contrato/openapi.cliente.json` | Acceso, cuenta propia, datos públicos y monedero |
| Punto de venta (agente) | `contrato/openapi.agente.json` | Acceso, cuenta propia, datos públicos y `/agencia` |
| Administración, para la central y los masters | `contrato/openapi.admin.json` | Acceso, cuenta propia, `/admin` y `/master` |

Los tipos se generan con `openapi-typescript`; la API comprueba que compilan en modo estricto. Los importes son texto (`Xaf: string`): nunca `number`.

**Todas las rutas responden 501 `NO_IMPLEMENTADO`** con el formato de error común hasta que su fase las construya (desde `1.1.0`, después de comprobar la sesión). Cómo probar mientras tanto, en `contrato/ENSAYO.md`.

### Qué rompe respecto a borrador.9

| Aplicación | Qué rompe | Qué hacer |
|---|---|---|
| Todas | `CODIGO_SMS` pasa a `CODIGO_INCORRECTO`, también para un código TOTP equivocado | Cambiar el código que se trata |
| Todas | `POST /yo/contrasena` y `POST /yo/pin` exigen `Idempotency-Key` | Enviar la clave |
| Todas | Ninguna entrada de dinero admite `"0"` (`XafPositivo`). Solo `comisionVista`, el efectivo de la caja y los valores de una tarifa | No enviar 0; validarlo antes es opcional, la API responde `VALIDACION` |
| Cliente | Las rutas `/monedero` exigen el permiso `cliente` | Nada, si solo las llama un cliente |
| Cliente | `POST /monedero/retiros` exige `comisionVista` | Enviar la comisión que vio el cliente. Si cambió, `ESTADO_NO_VALIDO` con la nueva en `detalle.comision` |
| Cliente | `POST /monedero/operaciones/{ref}/anular` exige `pin` | Pedir el PIN. Errores nuevos: `PIN_INCORRECTO`, `PIN_BLOQUEADO` |
| Cliente | `POST /yo/telefono/confirmar` y `POST /yo/pin/recuperar` exigen `Idempotency-Key` | Enviar la clave |
| Cliente | `OperacionClienteDetalle.codigo` es `null` en los envíos pendientes mientras `Yo.espera` no sea `null` | No mostrar el código entonces |
| Agente | `POST /agencia/monedero/buscar` y `…/confirmar` pueden responder `CUENTA_BLOQUEADA` | Explicar que el cliente está bloqueado |
| Agente | `POST /agencia/cobros/{ref}/pagar` y `POST /agencia/monedero/{ref}/confirmar` pueden responder `PRODUCTO_INACTIVO` | Tratarlo |
| Todas | Los esquemas que comparten entradas y salidas se publican dos veces: abiertos con su nombre para las respuestas, y estrictos con el sufijo `Entrada` para las peticiones. Son `DestinatarioEntrada` (envíos de agencia y del monedero), `ComisionesEntrada` y `TramoEntrada` (tarifas) | Regenerar tipos y usar los `…Entrada` al construir una petición |
| Administración | `Comisiones`: los porcentajes llevan el sufijo `Pb` (`ivaPb`, `pagoDeEnvioAppPb`, `enviaPb`, `pagaPb`, `clientePb`, `agentePb`) y se añaden `appSobreAgenciaPb` y `appRedondeo`, obligatorios | Regenerar tipos y cambiar el formulario de tarifa |
| Administración | `POST /admin/tarifas/simular` devuelve `errores` y `avisos` como objetos con `campo` y `motivo`, no como texto | Mostrar el error junto a su campo |
| Administración | `POST /admin/recargas/{id}/anular` responde `{ recarga, peticion }`. Verificada o aceptada, crea una petición que confirma otra persona en `admin/anulaciones-recarga` | Mostrar la petición pendiente. Ya no se rechaza por estar verificada |
| Administración | `POST /admin/iva/pagos` exige `cuentaDestino`, y `POST /admin/tesoreria/movimientos` también en una retirada de ganancias o una devolución de capital: una cuenta de destino registrada | Registrarlas antes en `…/cuentas-destino` y elegir una |
| Administración | Confirmar un cambio de cuenta bancaria exige el `numero` completo | Pedirlo. Si no coincide, `VALIDACION` con `detalle.motivo = "numero_no_coincide"` |
| Administración | `POST /admin/reembolsos/{id}/reasignar` exige `comprobadoEnBanco` | Pedir la confirmación expresa |
| Administración | `POST /master/puntos/{id}/pin/desbloquear` exige el `pin` del master | Pedirlo |
| Administración | Exigen `Idempotency-Key`: `PATCH` de agencias, masters, puntos, usuarios y productos; `PUT /admin/tarifas/{id}`; resolver una alerta; bloquear y desbloquear un cliente; y `comprobar` en los cambios de teléfono | Enviar la clave. Bloquear y desbloquear un cliente piden además sesión reforzada |
| Administración | Resolver una alerta propia responde `SIN_PERMISO` con `detalle.motivo = "alerta_propia"` | Explicar que debe cerrarla otra persona |

La comprobación automática encuentra 729 rupturas entre `borrador.9` y `1.0.0`; 558 son respuestas que dejan de cerrar sus campos. Esta tabla las agrupa.

### Qué añade

| Aplicación | Qué añade |
|---|---|
| Todas | Códigos `NO_IMPLEMENTADO` 501, `NO_DISPONIBLE` 503 y `CUERPO_DEMASIADO_GRANDE` 413. `x-errores` lleva siempre `NO_ENCONTRADO` en las rutas con `{id}` o `{ref}`, y `IDEMPOTENCIA_DISTINTA` y `OPERACION_EN_CURSO` en las que tienen `Idempotency-Key` |
| Todas | El título del contrato es «Contrato de la API», sin el nombre comercial, que es provisional |
| Administración | `NumeroDeCuenta`, el número de cuenta completo con su formato. En las respuestas solo aparece en `CuentaDestino` y `CuentaDestinoSend`; en las demás, los últimos 4 |
| Cliente | Más errores declarados en retiros: `CUENTA_SIN_VERIFICAR`, `PRODUCTO_INACTIVO`, `LIMITE_SUPERADO` |
| Administración | `puedeConfirmar` y `motivoNoConfirmar` en las 16 peticiones de dos personas (petición 24) |
| Administración | Cuentas de destino de Send para la tesorería y el IVA, con confirmación de otra persona |
| Administración | Retener un envío y quitar la retención; reabrir una incidencia; reasignar salidas de tesorería, pagos del IVA y salidas de fondos por devolver |
| Administración | `ordenanteComprobado` al verificar un ingreso de master |
| Administración | Enlaces de invitación y restablecimiento con la forma `https://<origen>/activar#t=<token>`: el origen de administración para la central y los masters, el del punto de venta para los agentes. El token va tras `#` |

## 1.0.0-borrador.9
Sigue siendo un borrador. Ampliado el 2026-12-19, antes de compartirlo, con teléfonos no válidos, incidencias que cubre Send, reclamaciones y fondos por devolver: solo añade rutas, campos de respuesta y valores. Si copiaste el archivo antes, vuelve a copiarlo: hubo varios contenidos con este mismo número. **El bueno es el que tiene `topeEnvios` descrito como «enviar o recargar a monederos»**, en los tres archivos. **Los masters entran en la versión 1.** Si vienes de `borrador.1`, puedes saltarte los intermedios: la tabla siguiente lo incluye todo.

**Qué archivo copiar, sin editarlo**

| Aplicación | Archivo |
|---|---|
| Cliente | `contrato/openapi.cliente.json` |
| Punto de venta (agente) | `contrato/openapi.agente.json` |
| Administración, para la central y los masters | `contrato/openapi.admin.json` |

### Qué rompe respecto a borrador.1

| Aplicación | Qué rompe | Qué hacer |
|---|---|---|
| Cliente | **Anular un envío ya no devuelve la comisión.** Anular un retiro devuelve todo | Cambiar los textos. Avisar antes de enviar y antes de anular, y mostrar `devolucion` |
| Cliente | `OperacionCliente.tipo` usa `TipoOperacionCliente`, con cuatro valores | Regenerar tipos |
| Cliente | En `Yo`, `agencia.tipo` desaparece; `tipo` y `rol` añaden `master` | Regenerar tipos |
| Cliente | Errores nuevos: `OPERACION_EN_CURSO`, `TELEFONO_EN_USO` y, al entrar, `CUENTA_BLOQUEADA` y `DEMASIADOS_INTENTOS` | Tratarlos |
| Agente | Desaparecen `POST /agencia/comisiones/cobrar` y `POST /agencia/reembolsos` | Quitar las pantallas: la comisión es de su master |
| Agente | En `ResumenAgencia`, `comisionDisponible` pasa a `comisionPorRecoger` | Mostrarla solo como información |
| Agente | `Yo.agencia.tipo` desaparece. El tipo está en `ResumenAgencia.master` | Leerlo de ahí |
| Cliente y Agente | `POST /yo/pin` exige `pinActual` si ya hay un PIN | Pedirlo. Si se olvidó: el cliente usa `/yo/pin/recuperar`; el agente, su master |
| Cliente y Agente | `Yo` añade `espera`. Errores nuevos: `SALIDA_EN_ESPERA` y, en Agente, `PRUEBA_NO_VALIDA` | Mostrar hasta cuándo y cuánto queda |
| Agente | Anular un envío devuelve al cliente solo el importe, exige `prueba` y responde `AnulacionAgente` | Pedir antes el SMS con `POST /agencia/operaciones/{ref}/anular/codigo`. Mostrar `devolucion` como efectivo a entregar |
| Agente | `POST /agencia/devoluciones/{id}/confirmar` exige `documento`, `prueba` y `efectivoEntregado`, y responde `EntregaAgente` | Pedir antes el SMS con `POST /agencia/devoluciones/{id}/codigo` |
| Agente | `TipoOperacion` cambia: salen `reembolso_agente` y `cobro_comision`, y entran los de la red y la central | Tratar `recarga_agente`, `retirada_agente` y `recogida_comision` en los movimientos |
| Agente | `POST /agencia/envios` puede responder `TELEFONO_NO_VALIDO` | Pedir otro teléfono del remitente, sin explicar de quién es |
| Agente | `POST /agencia/recargas/{id}/aceptar` puede responder `SALDO_INSUFICIENTE` | Explicar que su master ya no tiene ese saldo |
| Agente | `POST /acceso/invitacion/completar` exige `codigo` | Pedir antes el SMS con `POST /acceso/invitacion/codigo` |
| Agente | `POST /agencia/operaciones/{ref}/recibo-sms` exige `Idempotency-Key` | Enviar la clave |
| Agente | En `RecargaAgente`, `cancelada` pasa a `anulada` | Cambiar el valor |
| Administración | `TipoAgente` pasa a `TipoMaster`, sin `financiado`. El tipo no se elige: lo deduce la API | Regenerar tipos y quitarlo de los formularios |
| Administración | `EstadoCuenta` añade `bloqueada` y `en_liquidacion` | Tratarlos |
| Administración | `Comisiones.agentes` solo lleva `capital_propio` | Quitar los demás del formulario. El `interno` es siempre 0 % |
| Administración | Desaparece `POST /admin/agencias`: cada master crea sus puntos de venta | Usar `POST /master/puntos` |
| Administración | Desaparece `POST /admin/agencias/{id}/recargas` | La central recarga masters en `POST /admin/masters/{id}/recargas`; el master, sus puntos |
| Administración | La agencia no tiene `tipo`, ni se puede cambiar con `PATCH` | Leer `master.tipo` |
| Administración | `telefono` desaparece de `AgenciaAdmin` y `AgenciaEntrada`: ahora son `telefonoPublico` y `telefonoAcceso` | Dos campos en el formulario |
| Administración | `PATCH /admin/agencias/{id}` ya no acepta `telefono`, solo `telefonoPublico`. Con `activa: true`, solo un superadmin | El de acceso, en `POST /admin/agencias/{id}/telefono-acceso` |
| Administración | `RecargaAgente` deja de usarse para la central: son `RecargaMaster` y `RecargaPunto` | Regenerar tipos |
| Administración | Los reembolsos son de masters: `agencia` pasa a `master`, hay `origen` y estados nuevos | Regenerar tipos |
| Administración | `POST /admin/reembolsos/{id}/aprobar` exige haberlo tomado antes, `aCuentaDestino: true` y `justificantes` | Tomar, transferir, subir el justificante y aprobar |
| Administración | Un reembolso grande necesita la confirmación de otra persona antes de transferir | Usar `POST /admin/reembolsos/{id}/confirmar` |
| Administración | `POST /admin/reembolsos/{id}/rechazar` exige `sinTransferencia: true` si está `en_proceso` | Pedir una confirmación expresa |
| Administración | `POST /admin/operaciones/{ref}/anular` devuelve solo el importe, y rechaza recargas, reembolsos y movimientos de la central | Para un error de Send, `POST /admin/operaciones/{ref}/devolver-comision`, que confirma otra persona |
| Administración | `PATCH /admin/parametros` exige `Idempotency-Key` y responde `parametros` y `cambio` | Si `cambio` no es `null`, mostrar que espera confirmación |
| Administración | `POST /admin/agencias/{id}/pin/desbloquear` y cambiar `activa` en `PATCH /admin/agencias/{id}` piden segundo factor | Reforzar la sesión |
| Administración | `POST /acceso/invitacion/completar` exige `codigo` | Igual que en Agente |
| Administración | Exigen `Idempotency-Key`: `POST /admin/usuarios`, `POST /admin/agencias/{id}/pin/desbloquear`, `POST /admin/reembolsos/{id}/rechazar`, `POST /admin/tarifas` y `proponer`, `aprobar` y `rechazar` de una tarifa | Enviar la clave |
| Administración | `POST /admin/usuarios` exige `telefonoAcceso`, y `motivo` si el rol es superadmin. Puede devolver `usuario` e `invitacion` en `null`, con un `nombramiento` pendiente | Añadir los campos y mostrar que espera confirmación |
| Administración | `PATCH /admin/usuarios/{id}` ya no acepta `rol: superadmin` | Usar `POST /admin/usuarios/{id}/ascender` |
| Administración | `POST /acceso/totp/iniciar` puede responder `SEGUNDO_FACTOR`, y cualquier ruta de la central, `SEGUNDO_FACTOR_PENDIENTE` | Reforzar, o llevar a configurar el TOTP |
| Administración | En `UsuarioCentral`, `segundoFactor` pasa a `segundoFactorActivo`, y `rol` usa `RolCentral` | Cambiar los nombres |
| Administración | `Invitacion.enlace` puede ser `null`; nuevo `enlaceVisible` | Si es `false`, ofrecer generar otro enlace |
| Administración | Aprobar una tarifa puede responder `SIN_PERMISO` con `detalle.motivo = "relacion_reciente"` | Explicar que debe hacerlo otra persona |

### Novedades respecto a borrador.8

**Cliente. Rompe si ya usabas borrador.8:**
- `POST /yo/pin` exige `pinActual` si `Yo.pinCreado` es `true`. Para un PIN olvidado, `/yo/pin/recuperar/codigo` y `/yo/pin/recuperar`.
- `Yo.espera`: tras recuperar la contraseña, cambiar el PIN olvidado o cambiar el teléfono, no se puede enviar ni retirar durante 24 horas. Esas rutas responden `SALIDA_EN_ESPERA`.

**Punto de venta. Rompe si ya usabas borrador.8:**
- **PIN:** igual que el cliente, pero si se olvida lo desbloquea su master. Durante la espera se pueden crear envíos hasta `Yo.espera.disponible`; pagar no tiene límite.
- **Anular, en orden:** `anular/codigo`, que envía un SMS al remitente, y `anular` con `prueba: { "metodo": "sms", "codigo": "…" }`. Desde `alternativaDesde` se acepta también `codigo_cobro` con el documento del remitente. En ese caso llega `comprobante`: imprímelo para que lo firme. El resultado de antes está ahora en `resultado`.
- **Entregar una devolución:** el mismo orden con `devoluciones/{id}/codigo` y `confirmar`, siempre con el documento. Sin SMS, `prueba: { "metodo": "documento" }`.
- Sin SMS hay un tope diario por agencia: `LIMITE_SUPERADO`. Indica que contacte con la central.
- Aceptar una recarga puede responder `LIMITE_SUPERADO`: su master alcanzó su tope de hoy, y se puede aceptar otro día. `compensacion_reclamacion` puede aparecer en los movimientos.
- Crear un envío puede responder `TELEFONO_NO_VALIDO`: pide otro teléfono del remitente.
- El saldo de una anulación de la central ya no sube al anular, sino al entregar el efectivo.

**Administración. Rompe si ya usabas borrador.8:**
- `PATCH /admin/parametros` exige clave y responde `{ parametros, cambio }`. `Parametro` añade `dosPersonas`.
- `POST /admin/operaciones/{ref}/anular` y `devolver-comision` admiten `agenciaDevolucion`, obligatoria si la agencia de origen no está operativa.
- Devolver la comisión ya no responde `SALDO_INSUFICIENTE` y vale también para envíos anulados en los últimos 30 días. `DevolucionComision` añade `yaAnulado`, `faltaCubierta` y `agenciaDevolucion`.
- Desbloquear el PIN de una agencia y cambiar `activa` piden segundo factor.
- **Corrección:** los envíos pendientes **sí impiden** la baja de un master. `Liquidacion` añade `devolucionesPendientes`, `incidenciasAbiertas` y `salidasSinConciliar`.
- `ReembolsoAdmin` añade `tomableDesde`. `conciliacion` y `OperacionBancaria.estado` añaden `devuelta`.
- Los topes que exigen otra persona se miden por la suma de 24 horas: usa `confirmacion` y `estado`, no compares importes.
- `Aprobacion.tipo` añade `parametro`, `transferencia_devuelta`, `levantar_espera` e `incidencia`. Alertas nuevas: `devolucion_sin_codigo`, `transferencia_devuelta`, `incidencia_sin_saldo` y `telefono_repetido`.
- **Incidencias:** resolver a favor del remitente nunca falla por saldo. `pagos` dice quién paga, y `reclamacion`, si Send adelantó dinero.
- **Reclamaciones:** en `/admin/reclamaciones` se compensan o se declaran incobrables, y otra persona lo confirma en `/admin/peticiones-reclamacion`. El dinero puede salir también de un punto de venta de esa red: `origen` `saldo_punto` o `comision_punto`, con `agencia`. `Liquidacion` añade `reclamacionPendiente`.
- **Masters:** con una reclamación abierta, `POST /master/reembolsos` responde `RECLAMACION_ABIERTA`. `ResumenMaster.reclamacionPendiente` dice cuánto debe: muéstralo y desactiva el botón. Sus recargas a puntos tienen entonces un tope diario: `LIMITE_SUPERADO` y `recargasDisponiblesHoy`.
- **Master de baja:** lo que devuelve el banco queda en `/admin/fondos-por-devolver`. Se registra una cuenta bancaria nueva, se pide la salida, otra persona la confirma y quien la pidió la transfiere. `Tesoreria` añade `fondosPorDevolver`. Su alerta no se puede cerrar a mano.
- Tipo nuevo `devolucion_fondos` en operaciones, banco y aprobaciones; `compensacion_reclamacion` en operaciones y aprobaciones, y `reclamacion_incobrable` en aprobaciones. El filtro de `GET /admin/banco/operaciones` admite `devuelta`.
- **Masters:** `POST /yo/pin` exige `pinActual`. Durante una espera, pedir un reembolso o recargar un punto de venta responde `SALIDA_EN_ESPERA`.

**Última ampliación (2026-12-19).** Solo añade campos de respuesta, valores y descripciones:
- **Cliente:** nada que cambiar.
- **Punto de venta, espera:** las recargas de monedero comparten el tope de `Yo.espera.disponible` con los envíos. `POST /agencia/monedero/{ref}/confirmar` puede responder `SALIDA_EN_ESPERA` también en una recarga.
- **Punto de venta, devoluciones:** `Devolucion.beneficiario` dice si el dinero es para el `remitente` o el `destinatario`. Muéstralo: el documento y el SMS son los de esa persona.
- **Administración, incidencias de cobro:** `POST /admin/incidencias` admite un envío pagado. `Incidencia` añade `tipo`, `documentoPago` y `pagadaEn`, y el estado `a_favor_destinatario`. `DevolucionAdmin` añade `beneficiario`.
- **Administración, alertas nuevas:** `pago_misma_red` e `incidencias_cobro_repetidas`.
- **Administración, masters:** `ResumenMaster` y `Liquidacion` añaden `incidenciasSinCubrir`. Si no es 0, se aplica lo mismo que con una reclamación: `RECLAMACION_ABIERTA` y el tope de recargas.
- **Administración, banco:** un número repetido entre entradas, o entre salidas, responde `VALIDACION` con `detalle.motivo = "numero_repetido"`.

| Ruta nueva | Aplicación | Permiso | Clave | Segundo factor |
|---|---|---|---|---|
| `POST /yo/pin/recuperar/codigo` | Cliente | `cliente` | No | No |
| `POST /yo/pin/recuperar` | Cliente | `cliente` | No | No |
| `GET /admin/esperas` | Administración | `esperas.levantar` | No | No |
| `POST /admin/esperas/{id}/levantar` | Administración | `esperas.levantar` | Sí | Sí |
| `POST /admin/esperas/{id}/confirmar` | Administración | `esperas.levantar` | Sí | Sí |
| `POST /admin/esperas/{id}/rechazar` | Administración | `esperas.levantar` | Sí | No |
| `POST /agencia/operaciones/{ref}/anular/codigo` | Agente | `agencia` | No | No |
| `POST /agencia/devoluciones/{id}/codigo` | Agente | `agencia` | No | No |
| `GET /admin/devoluciones` | Administración | `operaciones.ver` | No | No |
| `POST /admin/devoluciones/{id}/asignar` | Administración | `operaciones.anular` | Sí | Sí |
| `POST /admin/devoluciones/{id}/autorizar` | Administración | `operaciones.anular` | Sí | Sí |
| `GET /admin/informes/efectivo-devuelto` | Administración | `operaciones.ver` | No | No |
| `GET /admin/incidencias` | Administración | `operaciones.anular` | No | No |
| `POST /admin/incidencias` | Administración | `operaciones.anular` | Sí | Sí |
| `POST /admin/incidencias/{id}/resolver` | Administración | `operaciones.anular` | Sí | Sí |
| `POST /admin/incidencias/{id}/rechazar` | Administración | `operaciones.anular` | Sí | Sí |
| `GET /admin/transferencias-devueltas` | Administración | `banco.operar` | No | No |
| `POST /admin/banco/operaciones/{id}/devuelta` | Administración | `banco.operar` | Sí | Sí |
| `POST /admin/transferencias-devueltas/{id}/confirmar` | Administración | `banco.verificar` | Sí | Sí |
| `POST /admin/transferencias-devueltas/{id}/rechazar` | Administración | `banco.verificar` | Sí | No |
| `GET /admin/cambios-parametros` | Administración | `configuracion.cambiar` | No | No |
| `POST /admin/cambios-parametros/{id}/confirmar` | Administración | `configuracion.cambiar` | Sí | Sí |
| `POST /admin/cambios-parametros/{id}/rechazar` | Administración | `configuracion.cambiar` | Sí | No |
| `GET /admin/informes/reclamaciones-masters` | Administración | `operaciones.ver` | No | No |
| `GET /admin/reclamaciones` | Administración | `operaciones.ver` | No | No |
| `POST /admin/reclamaciones/{id}/compensar` | Administración | `masters.gestionar` | Sí | Sí |
| `POST /admin/reclamaciones/{id}/incobrable` | Administración | `masters.gestionar` | Sí | Sí |
| `GET /admin/peticiones-reclamacion` | Administración | `masters.gestionar` | No | No |
| `POST /admin/peticiones-reclamacion/{id}/confirmar` | Administración | `masters.gestionar` | Sí | Sí |
| `POST /admin/peticiones-reclamacion/{id}/rechazar` | Administración | `masters.gestionar` | Sí | No |
| `GET /admin/fondos-por-devolver` | Administración | `masters.recargar` | No | No |
| `GET /admin/fondos-por-devolver/salidas` | Administración | `masters.recargar` | No | No |
| `POST /admin/fondos-por-devolver/salidas` | Administración | `masters.recargar` | Sí | Sí |
| `POST /admin/fondos-por-devolver/salidas/{id}/confirmar` | Administración | `masters.recargar` | Sí | Sí |
| `POST /admin/fondos-por-devolver/salidas/{id}/transferir` | Administración | `masters.recargar` | Sí | Sí |
| `POST /admin/fondos-por-devolver/salidas/{id}/rechazar` | Administración | `masters.recargar` | Sí | No |

## 1.0.0-borrador.8
Sustituido por `borrador.9`, que incluye la tabla completa respecto a `borrador.1`.

### Novedades respecto a borrador.7
**Cliente y punto de venta:** no cambia ninguna ruta, campo ni valor de los que usan; solo descripciones.

**Administración. Rompe si ya usabas borrador.7:**
- `tipo` desaparece de `MasterEntrada` y de `PATCH /admin/masters/{id}`. Se sigue leyendo en `Master.tipo`.
- `activo` desaparece de `PATCH /admin/masters/{id}`. La baja tiene su propio proceso y es definitiva.
- `devolverComision` desaparece de `POST /admin/operaciones/{ref}/anular`. Es una petición aparte que confirma otra persona. Puede responder `SALDO_INSUFICIENTE`: no se anula y queda una alerta.
- `EstadoCuenta` añade `en_liquidacion`.
- `POST /admin/reembolsos/{id}/tomar` puede responder `SIN_PERMISO` a quien lo pidió. `ReembolsoAdmin` añade `pedidoPor`.
- `Aprobacion.tipo` añade `devolucion_comision`, `liquidacion_master` y `baja_master`. Alerta nueva: `devolucion_sin_saldo`.

**Baja de un master:** pedir la liquidación, confirmarla otra persona, concentrar el dinero, reembolsarlo, pedir la baja y confirmarla otra persona. `GET /admin/masters/{id}/liquidacion` dice qué falta, con `puedeReembolsar` y `puedeDarDeBaja`.

| Ruta nueva | Permiso | Clave | Segundo factor |
|---|---|---|---|
| `POST /admin/operaciones/{ref}/devolver-comision` | `operaciones.anular` | Sí | Sí |
| `GET /admin/devoluciones-comision` | `operaciones.anular` | No | No |
| `POST /admin/devoluciones-comision/{id}/confirmar` | `operaciones.anular` | Sí | Sí |
| `POST /admin/devoluciones-comision/{id}/rechazar` | `operaciones.anular` | Sí | No |
| `GET /admin/masters/{id}/liquidacion` | `operaciones.ver` | No | No |
| `POST /admin/masters/{id}/liquidacion` | `masters.gestionar` | Sí | Sí |
| `POST /admin/masters/{id}/liquidacion/concentrar` | `masters.gestionar` | Sí | Sí |
| `POST /admin/masters/{id}/liquidacion/reembolsar` | `masters.gestionar` | Sí | Sí |
| `POST /admin/masters/{id}/baja` | `masters.gestionar` | Sí | Sí |
| `GET /admin/bajas-master` | `masters.gestionar` | No | No |
| `POST /admin/bajas-master/{id}/confirmar` | `masters.gestionar` | Sí | Sí |
| `POST /admin/bajas-master/{id}/rechazar` | `masters.gestionar` | Sí | No |

## 1.0.0-borrador.7
Sustituido por `borrador.9`, que incluye la tabla completa respecto a `borrador.1`.

### Novedades respecto a borrador.6

**Rompe si ya usabas borrador.6**
- Cliente: las tres primeras filas.
- Agente: las seis primeras filas. Además, desaparecen `GET /agencia/reembolsos`, su `anular`, y `cuentaBancaria` y `reembolsosReservados` del resumen.
- Administración: lo relativo a masters, tipos, recargas, anulación y justificantes. La cuenta bancaria pasa de la agencia al master: `POST /admin/masters/{id}/cuenta-bancaria`. `Bloqueo.origen` cambia `manual` por `master` y `central`, y su `motivo` puede ser `null`. El permiso `agencias.recargar` pasa a `masters.recargar`.

**Dos públicos en Administración.** Tras entrar, `Yo.rol` decide las pantallas. El rol `master` solo puede usar `/master/…` y las rutas de su propia cuenta; entra con teléfono, contraseña y SMS, crea su PIN en `POST /yo/pin` y lo introduce en cada acción con dinero. No usa TOTP.

**Justificantes.** Primero se sube el archivo con `multipart/form-data` y una `Idempotency-Key`; después se envía su id en `justificantes`. JPG, PNG o PDF, hasta 10 MB y 5 por operación. Error nuevo: `ARCHIVO_NO_VALIDO` (422). No guardes los archivos en el dispositivo.

**Orden de cada proceso**
- Recarga de un master: solicitar (opcional), registrar, verificar otra persona y aceptar el master.
- Reembolso: tomar, confirmar si es grande, transferir, subir el justificante, aprobar y conciliar otra persona.
- Retirada de ganancias, devolución de capital e IVA: pedir, confirmar otra persona, transferir solo con `puedeTransferir: true`, registrar la transferencia y conciliar otra persona.

**Campos que evitan errores:** `puedeVerificar`, `puedeTransferir`, `puedeAceptar`, `repetidoEn` (mismo archivo en otra operación) y `operativa` (el punto de venta puede trabajar).

Alertas nuevas: `no_en_banco`, `conciliacion_vencida` y `justificante_repetido`.

| Ruta nueva de la central | Permiso | Clave | Segundo factor |
|---|---|---|---|
| `POST /admin/masters/{id}/cuenta-bancaria` | `masters.gestionar` | Sí | Sí |
| `GET /admin/masters` | `operaciones.ver` | No | No |
| `POST /admin/masters` | `masters.gestionar` | Sí | Sí |
| `GET /admin/masters/{id}` | `operaciones.ver` | No | No |
| `PATCH /admin/masters/{id}` | `masters.gestionar` | No | Sí |
| `GET /admin/masters/{id}/puntos` | `operaciones.ver` | No | No |
| `POST /admin/masters/{id}/bloquear` | `masters.gestionar` | Sí | Sí |
| `POST /admin/masters/{id}/desbloquear` | `masters.gestionar` | Sí | Sí |
| `POST /admin/masters/{id}/pin/desbloquear` | `masters.gestionar` | Sí | Sí |
| `POST /admin/masters/{id}/invitacion` | `masters.gestionar` | Sí | Sí |
| `GET /admin/cambios-telefono/masters` | `masters.gestionar` | No | No |
| `POST /admin/cambios-telefono/masters/{id}/comprobar` | `masters.gestionar` | No | No |
| `POST /admin/cambios-telefono/masters/{id}/confirmar` | `masters.gestionar` | Sí | Sí |
| `POST /admin/cambios-telefono/masters/{id}/rechazar` | `masters.gestionar` | Sí | No |
| `POST /admin/masters/{id}/telefono-acceso` | `masters.gestionar` | Sí | Sí |
| `POST /admin/agencias/{id}/recoger-comision` | `masters.gestionar` | Sí | Sí |
| `POST /admin/banco/justificantes` | `banco.operar` | Sí | No |
| `GET /admin/banco/justificantes/{id}/archivo` | `banco.operar` | No | No |
| `GET /admin/banco/operaciones` | `banco.operar` | No | No |
| `GET /admin/banco/operaciones/{id}` | `banco.operar` | No | No |
| `GET /admin/banco/operaciones/{id}/justificantes` | `banco.operar` | No | No |
| `POST /admin/banco/operaciones/{id}/justificantes` | `banco.operar` | Sí | No |
| `POST /admin/banco/operaciones/{id}/verificar` | `banco.verificar` | Sí | Sí |
| `GET /admin/recargas` | `operaciones.ver` | No | No |
| `POST /admin/masters/{id}/recargas` | `masters.recargar` | Sí | Sí |
| `POST /admin/recargas/{id}/registrar` | `masters.recargar` | Sí | Sí |
| `POST /admin/recargas/{id}/confirmar` | `masters.recargar` | Sí | Sí |
| `POST /admin/recargas/{id}/rechazar` | `masters.recargar` | Sí | No |
| `GET /admin/tesoreria` | `tesoreria.ver` | No | No |
| `POST /admin/tesoreria/recargas` | `masters.recargar` | Sí | Sí |
| `GET /admin/tesoreria/movimientos` | `ganancias.retirar` | No | No |
| `POST /admin/tesoreria/movimientos` | `ganancias.retirar` | Sí | Sí |
| `POST /admin/tesoreria/movimientos/{id}/confirmar` | `ganancias.retirar` | Sí | Sí |
| `POST /admin/tesoreria/movimientos/{id}/transferir` | `ganancias.retirar` | Sí | Sí |
| `POST /admin/tesoreria/movimientos/{id}/rechazar` | `ganancias.retirar` | Sí | No |
| `GET /admin/iva/pagos` | `iva.pagar` | No | No |
| `POST /admin/iva/pagos` | `iva.pagar` | Sí | Sí |
| `POST /admin/iva/pagos/{id}/confirmar` | `iva.pagar` | Sí | Sí |
| `POST /admin/iva/pagos/{id}/transferir` | `iva.pagar` | Sí | Sí |
| `POST /admin/iva/pagos/{id}/rechazar` | `iva.pagar` | Sí | No |
| `GET /admin/informes/conciliacion` | `banco.verificar` | No | No |

| Ruta nueva del master | Permiso | Clave | PIN |
|---|---|---|---|
| `GET /master/resumen` | `red.ver` | No | No |
| `GET /master/puntos` | `red.ver` | No | No |
| `POST /master/puntos` | `red.gestionar` | Sí | No |
| `GET /master/puntos/{id}` | `red.ver` | No | No |
| `PATCH /master/puntos/{id}` | `red.gestionar` | No | No |
| `POST /master/puntos/{id}/invitacion` | `red.gestionar` | Sí | No |
| `POST /master/puntos/{id}/bloquear` | `red.gestionar` | Sí | No |
| `POST /master/puntos/{id}/desbloquear` | `red.gestionar` | Sí | No |
| `POST /master/puntos/{id}/pin/desbloquear` | `red.gestionar` | Sí | No |
| `GET /master/puntos/{id}/recargas` | `red.ver` | No | No |
| `POST /master/puntos/{id}/recargas` | `red.saldo` | Sí | Sí |
| `POST /master/recargas-puntos/{id}/anular` | `red.saldo` | Sí | Sí |
| `POST /master/puntos/{id}/retiradas` | `red.saldo` | Sí | Sí |
| `GET /master/operaciones` | `red.ver` | No | No |
| `GET /master/movimientos` | `red.ver` | No | No |
| `GET /master/informes/comisiones` | `red.ver` | No | No |
| `POST /master/comisiones/recoger` | `red.comisiones` | Sí | Sí |
| `POST /master/comisiones/a-saldo` | `red.comisiones` | Sí | Sí |
| `POST /master/justificantes` | `red.saldo` | Sí | No |
| `GET /master/justificantes/{id}/archivo` | `red.saldo` | No | No |
| `GET /master/recargas` | `red.ver` | No | No |
| `POST /master/recargas` | `red.saldo` | Sí | Sí |
| `POST /master/recargas/{id}/aceptar` | `red.saldo` | Sí | Sí |
| `GET /master/reembolsos` | `red.ver` | No | No |
| `POST /master/reembolsos` | `red.saldo` | Sí | Sí |
| `POST /master/reembolsos/{id}/anular` | `red.saldo` | Sí | Sí |

## 1.0.0-borrador.6
Sigue siendo un borrador. Si vienes de `borrador.1`, puedes saltarte los intermedios: la tabla siguiente lo incluye todo.

**Qué archivo copiar, sin editarlo**

| Aplicación | Archivo |
|---|---|
| Cliente | `contrato/openapi.cliente.json` |
| Punto de venta (agente) | `contrato/openapi.agente.json` |
| Administración | `contrato/openapi.admin.json` |

### Qué rompe respecto a borrador.1

| Aplicación | Qué rompe | Qué hacer |
|---|---|---|
| Cliente | Nada | Tratar los errores nuevos: `OPERACION_EN_CURSO`, `TELEFONO_EN_USO` y, al entrar, `CUENTA_BLOQUEADA` y `DEMASIADOS_INTENTOS` |
| Agente | `POST /acceso/invitacion/completar` exige `codigo` | Pedir antes el SMS con `POST /acceso/invitacion/codigo` |
| Agente | `POST /agencia/operaciones/{ref}/recibo-sms` exige `Idempotency-Key` | Enviar la clave |
| Agente | En `RecargaAgente`, `cancelada` pasa a `anulada` | Cambiar el valor |
| Agente | Pedir un reembolso baja el `saldo` al momento. Antes no bajaba hasta aprobarlo | Mostrar `reembolsosReservados` junto al saldo |
| Agente | `Reembolso.estado` añade `en_proceso` y `anulado` | Tratar los valores nuevos |
| Agente | `POST /agencia/reembolsos` responde `SIN_CUENTA_BANCARIA` si la agencia no tiene cuenta registrada | Ocultar la opción si `cuentaBancaria` es `null` y pedir que contacte con la central |
| Administración | `POST /acceso/invitacion/completar` exige `codigo` | Igual que en Agente |
| Administración | Exigen `Idempotency-Key`: `POST /admin/agencias`, `POST /admin/usuarios`, `POST /admin/agencias/{id}/pin/desbloquear`, `POST /admin/reembolsos/{id}/rechazar`, `POST /admin/tarifas` y `proponer`, `aprobar` y `rechazar` de una tarifa | Enviar la clave |
| Administración | `telefono` desaparece de `AgenciaAdmin` y `AgenciaEntrada`: ahora son `telefonoPublico` y `telefonoAcceso` | Dos campos en el formulario |
| Administración | `PATCH /admin/agencias/{id}` ya no acepta `telefono`, solo `telefonoPublico` | El de acceso, en `POST /admin/agencias/{id}/telefono-acceso` |
| Administración | `PATCH /admin/agencias/{id}` con `activa: true` solo lo puede hacer un superadmin | Tratar `SIN_PERMISO` |
| Administración | `POST /admin/usuarios` exige `telefonoAcceso`, y `motivo` si el rol es superadmin | Añadir los campos |
| Administración | `POST /admin/usuarios` puede devolver `usuario` e `invitacion` en `null`, con un `nombramiento` pendiente | Mostrar que espera confirmación |
| Administración | `PATCH /admin/usuarios/{id}` ya no acepta `rol: superadmin` | Usar `POST /admin/usuarios/{id}/ascender` |
| Administración | `POST /admin/agencias` puede responder `SEGUNDO_FACTOR` | Reforzar la sesión y repetir con la misma clave |
| Administración | `POST /acceso/totp/iniciar` puede responder `SEGUNDO_FACTOR` si ya hay un TOTP activo | Reforzar antes |
| Administración | Cualquier ruta con sesión puede responder `SEGUNDO_FACTOR_PENDIENTE` | Llevar a configurar el TOTP |
| Administración | En `UsuarioCentral`, `segundoFactor` pasa a `segundoFactorActivo` | Cambiar el nombre |
| Administración | `Invitacion.enlace` puede ser `null`; nuevo `enlaceVisible` | Si es `false`, ofrecer generar otro enlace |
| Administración | Al crear una recarga, `ingreso` pasa a `numeroIngreso`; devuelve `RecargaAdmin`, y `cancelada` pasa a `anulada` | Cambiar los nombres |
| Administración | `POST /admin/operaciones/{ref}/anular` rechaza las recargas y los reembolsos de agente | Usar `POST /admin/recargas/{id}/anular` o `POST /admin/reembolsos/{id}/rechazar` |
| Administración | `POST /admin/reembolsos/{id}/aprobar` solo funciona en `en_proceso` y para quien lo tomó | Llamar antes a `POST /admin/reembolsos/{id}/tomar`, **antes de ir al banco** |
| Administración | `POST /admin/reembolsos/{id}/rechazar` exige `sinTransferencia: true` si está `en_proceso` | Pedir una confirmación expresa de que no se transfirió |
| Administración | `Reembolso` pasa a `ReembolsoAdmin`, y su estado añade `en_proceso` y `anulado` | Regenerar tipos y tratar los valores nuevos |
| Administración | Aprobar una tarifa puede responder `SIN_PERMISO` con `detalle.motivo = "relacion_reciente"` | Explicar que debe hacerlo otra persona |
| Administración | `POST /admin/reembolsos/{id}/aprobar` exige `aCuentaDestino: true` | Pedir que confirme que la transferencia fue a la cuenta mostrada |
| Administración | Un reembolso grande no se aprueba hasta que otra persona lo confirma | Usar `POST /admin/reembolsos/{id}/confirmar` |

### Novedades respecto a borrador.5
Cierra la ronda de borradores del contrato.

**Rompe si ya usabas borrador.5**
- Cliente: nada.
- Agente: la fila de `SIN_CUENTA_BANCARIA`.
- Administración: las dos últimas filas de la tabla, y en `Aprobacion` el `motivo` puede ser `null`.

**Agente**
- `ResumenAgencia` añade `cuentaBancaria`: banco, titular y últimos 4, o `null`.
- `Reembolso` añade `enRevision`: la cuenta cambió y la central debe revisarlo.

**Administración**
- **Reembolsos, en orden:** tomar; si `confirmacion` es `pendiente`, que otra persona lo confirme; transferir a `cuentaDestino` solo con `puedeTransferir: true`; y aprobar.
- `cuentaDestino.numero` llega completo solo a quien lo tiene tomado. No lo guardes en el dispositivo.
- Si `enRevision` es `true`, ofrece `revisar`. En `en_proceso`, pregunta si ya se transfirió y envía `transferido`.
- `AgenciaAdmin` añade `cuentaBancaria`. Se cambia con dos personas.
- El límite es el parámetro `reembolso_confirmacion_desde`.
- `Aprobacion.tipo` añade `cuenta_bancaria` y `reembolso`. Alerta nueva: `comando_servidor`.

| Ruta nueva | Permiso | Clave | Segundo factor |
|---|---|---|---|
| `POST /admin/agencias/{id}/cuenta-bancaria` | `agencias.gestionar` | Sí | Sí |
| `GET /admin/cambios-cuenta-bancaria` | `agencias.gestionar` | No | No |
| `POST /admin/cambios-cuenta-bancaria/{id}/confirmar` | `agencias.gestionar` | Sí | Sí |
| `POST /admin/cambios-cuenta-bancaria/{id}/rechazar` | `agencias.gestionar` | Sí | No |
| `POST /admin/reembolsos/{id}/confirmar` y `/revisar` | `agencias.recargar` | Sí | Sí |
| `GET /admin/informes/reembolsos` (JSON o CSV) | `operaciones.ver` | No | No |

## 1.0.0-borrador.5
Sigue siendo un borrador. Si vienes de `borrador.1`, puedes saltarte los intermedios: la tabla siguiente lo incluye todo.

**Qué archivo copiar, sin editarlo**

| Aplicación | Archivo |
|---|---|
| Cliente | `contrato/openapi.cliente.json` |
| Punto de venta (agente) | `contrato/openapi.agente.json` |
| Administración | `contrato/openapi.admin.json` |

### Qué rompe respecto a borrador.1

| Aplicación | Qué rompe | Qué hacer |
|---|---|---|
| Cliente | Nada | Tratar los errores nuevos: `OPERACION_EN_CURSO`, `TELEFONO_EN_USO` y, al entrar, `CUENTA_BLOQUEADA` y `DEMASIADOS_INTENTOS` |
| Agente | `POST /acceso/invitacion/completar` exige `codigo` | Pedir antes el SMS con `POST /acceso/invitacion/codigo` |
| Agente | `POST /agencia/operaciones/{ref}/recibo-sms` exige `Idempotency-Key` | Enviar la clave |
| Agente | En `RecargaAgente`, `cancelada` pasa a `anulada` | Cambiar el valor |
| Agente | Pedir un reembolso baja el `saldo` al momento. Antes no bajaba hasta aprobarlo | Mostrar `reembolsosReservados` junto al saldo |
| Agente | `Reembolso.estado` añade `en_proceso` y `anulado` | Tratar los valores nuevos |
| Administración | `POST /acceso/invitacion/completar` exige `codigo` | Igual que en Agente |
| Administración | Exigen `Idempotency-Key`: `POST /admin/agencias`, `POST /admin/usuarios`, `POST /admin/agencias/{id}/pin/desbloquear`, `POST /admin/reembolsos/{id}/rechazar`, `POST /admin/tarifas` y `proponer`, `aprobar` y `rechazar` de una tarifa | Enviar la clave |
| Administración | `telefono` desaparece de `AgenciaAdmin` y `AgenciaEntrada`: ahora son `telefonoPublico` y `telefonoAcceso` | Dos campos en el formulario |
| Administración | `PATCH /admin/agencias/{id}` ya no acepta `telefono`, solo `telefonoPublico` | El de acceso, en `POST /admin/agencias/{id}/telefono-acceso` |
| Administración | `PATCH /admin/agencias/{id}` con `activa: true` solo lo puede hacer un superadmin | Tratar `SIN_PERMISO` |
| Administración | `POST /admin/usuarios` exige `telefonoAcceso`, y `motivo` si el rol es superadmin | Añadir los campos |
| Administración | `POST /admin/usuarios` puede devolver `usuario` e `invitacion` en `null`, con un `nombramiento` pendiente | Mostrar que espera confirmación |
| Administración | `PATCH /admin/usuarios/{id}` ya no acepta `rol: superadmin` | Usar `POST /admin/usuarios/{id}/ascender` |
| Administración | `POST /admin/agencias` puede responder `SEGUNDO_FACTOR` | Reforzar la sesión y repetir con la misma clave |
| Administración | `POST /acceso/totp/iniciar` puede responder `SEGUNDO_FACTOR` si ya hay un TOTP activo | Reforzar antes |
| Administración | Cualquier ruta con sesión puede responder `SEGUNDO_FACTOR_PENDIENTE` | Llevar a configurar el TOTP |
| Administración | En `UsuarioCentral`, `segundoFactor` pasa a `segundoFactorActivo` | Cambiar el nombre |
| Administración | `Invitacion.enlace` puede ser `null`; nuevo `enlaceVisible` | Si es `false`, ofrecer generar otro enlace |
| Administración | Al crear una recarga, `ingreso` pasa a `numeroIngreso`; devuelve `RecargaAdmin`, y `cancelada` pasa a `anulada` | Cambiar los nombres |
| Administración | `POST /admin/operaciones/{ref}/anular` rechaza las recargas y los reembolsos de agente | Usar `POST /admin/recargas/{id}/anular` o `POST /admin/reembolsos/{id}/rechazar` |
| Administración | `POST /admin/reembolsos/{id}/aprobar` solo funciona en `en_proceso` y para quien lo tomó | Llamar antes a `POST /admin/reembolsos/{id}/tomar`, **antes de ir al banco** |
| Administración | `POST /admin/reembolsos/{id}/rechazar` exige `sinTransferencia: true` si está `en_proceso` | Pedir una confirmación expresa de que no se transfirió |
| Administración | `Reembolso` pasa a `ReembolsoAdmin`, y su estado añade `en_proceso` y `anulado` | Regenerar tipos y tratar los valores nuevos |
| Administración | Aprobar una tarifa puede responder `SIN_PERMISO` con `detalle.motivo = "relacion_reciente"` | Explicar que debe hacerlo otra persona |

### Novedades respecto a borrador.4

**Rompe si ya usabas borrador.4**
- Cliente: nada.
- Agente: las dos filas de reembolsos de la tabla.
- Administración: las filas de reembolsos de la tabla, y `POST /acceso/reforzar` ya no da `CUENTA_BLOQUEADA`, sino `DEMASIADOS_INTENTOS`.

**Las tres aplicaciones**
- `entrar` y `segundo-factor` pueden responder `DEMASIADOS_INTENTOS`, con la espera en `detalle.esperaSegundos`. Muestra cuánto falta; no digas que la cuenta está bloqueada ni pidas llamar a la central.
- `CUENTA_BLOQUEADA` queda para un bloqueo puesto a mano: ahí sí, que contacte con la central.

**Agente**
- Rutas nuevas: `GET /agencia/reembolsos` y `POST /agencia/reembolsos/{id}/anular`, con PIN y clave, solo mientras está `pendiente`.
- `ResumenAgencia` añade `reembolsosReservados`. No está incluido en `saldo`.
- `POST /agencia/reembolsos` puede responder `PIN_BLOQUEADO`.
- Si un bloqueo automático llega con la sesión abierta, se puede seguir trabajando.

**Administración**
- **Reembolsos, en orden:** tomar, transferir en el banco y aprobar con el número. En `en_proceso`, ofrece aprobar y rechazar solo si `tomadoPorMi` es `true`. En `pendiente` se puede tomar o rechazar. `aprobar` ya no da `SALDO_INSUFICIENTE`.
- **Acciones de dos personas.** Confirmar o aprobar puede dar `SIN_PERMISO` con `detalle.motivo = "relacion_reciente"`: una de las dos creó, ascendió, restableció o cambió el teléfono de la otra en los últimos 30 días, o la cuenta de quien confirma tiene menos de 30 días.
- `Bloqueo` añade `hasta`: `null` si es manual.
- `AgenciaAdmin` añade `reembolsosReservados`, y `RegistroAuditoria`, `segundaPersona`.
- Alertas nuevas: `cuenta_bloqueada`, `reembolso_detenido` y `dos_personas`.

| Ruta nueva | Permiso | Clave | Segundo factor |
|---|---|---|---|
| `POST /admin/reembolsos/{id}/tomar` | `agencias.recargar` | Sí | Sí |
| `POST /admin/reembolsos/{id}/reasignar` | `reembolsos.reasignar`, solo superadmin | Sí | Sí |
| `GET /admin/aprobaciones` (JSON o CSV) | `auditoria.ver` | No | No |

## 1.0.0-borrador.4
Sigue siendo un borrador. Si vienes de `borrador.1`, puedes saltarte los intermedios: la tabla siguiente lo incluye todo.

**Qué archivo copiar, sin editarlo**

| Aplicación | Archivo |
|---|---|
| Cliente | `contrato/openapi.cliente.json` |
| Punto de venta (agente) | `contrato/openapi.agente.json` |
| Administración | `contrato/openapi.admin.json` |

### Qué rompe respecto a borrador.1

| Aplicación | Qué rompe | Qué hacer |
|---|---|---|
| Cliente | Nada | Tratar los errores nuevos: `OPERACION_EN_CURSO`, `TELEFONO_EN_USO` y `CUENTA_BLOQUEADA` al entrar |
| Agente | `POST /acceso/invitacion/completar` exige `codigo` | Pedir antes el SMS con `POST /acceso/invitacion/codigo` |
| Agente | `POST /agencia/operaciones/{ref}/recibo-sms` exige `Idempotency-Key` | Enviar la clave |
| Agente | En `RecargaAgente`, `cancelada` pasa a `anulada` | Cambiar el valor |
| Administración | `POST /acceso/invitacion/completar` exige `codigo` | Igual que en Agente |
| Administración | Exigen `Idempotency-Key`: `POST /admin/agencias`, `POST /admin/usuarios`, `POST /admin/agencias/{id}/pin/desbloquear`, `POST /admin/reembolsos/{id}/rechazar`, `POST /admin/tarifas` y `proponer`, `aprobar` y `rechazar` de una tarifa | Enviar la clave |
| Administración | `telefono` desaparece de `AgenciaAdmin` y `AgenciaEntrada`: ahora son `telefonoPublico` y `telefonoAcceso` | Dos campos en el formulario |
| Administración | `PATCH /admin/agencias/{id}` ya no acepta `telefono`, solo `telefonoPublico` | El de acceso, en `POST /admin/agencias/{id}/telefono-acceso` |
| Administración | `PATCH /admin/agencias/{id}` con `activa: true` solo lo puede hacer un superadmin | Tratar `SIN_PERMISO` |
| Administración | `POST /admin/usuarios` exige `telefonoAcceso`, y `motivo` si el rol es superadmin | Añadir los campos |
| Administración | `POST /admin/usuarios` puede devolver `usuario` e `invitacion` en `null`, con un `nombramiento` pendiente | Mostrar que espera confirmación |
| Administración | `PATCH /admin/usuarios/{id}` ya no acepta `rol: superadmin` | Usar `POST /admin/usuarios/{id}/ascender` |
| Administración | `POST /admin/agencias` puede responder `SEGUNDO_FACTOR` | Reforzar la sesión y repetir con la misma clave |
| Administración | `POST /acceso/totp/iniciar` puede responder `SEGUNDO_FACTOR` si ya hay un TOTP activo | Reforzar antes |
| Administración | Cualquier ruta con sesión puede responder `SEGUNDO_FACTOR_PENDIENTE` | Llevar a configurar el TOTP |
| Administración | En `UsuarioCentral`, `segundoFactor` pasa a `segundoFactorActivo` | Cambiar el nombre |
| Administración | `Invitacion.enlace` puede ser `null`; nuevo `enlaceVisible` | Si es `false`, ofrecer generar otro enlace |
| Administración | Al crear una recarga, `ingreso` pasa a `numeroIngreso`; devuelve `RecargaAdmin`, y `cancelada` pasa a `anulada` | Cambiar los nombres |
| Administración | `POST /admin/operaciones/{ref}/anular` rechaza las recargas de agente | Usar `POST /admin/recargas/{id}/anular` |

### Novedades respecto a borrador.3

**Las tres aplicaciones**
- Errores nuevos: `TELEFONO_EN_USO` (409) y `SEGUNDO_FACTOR_PENDIENTE` (403, solo en Administración).
- `POST /acceso/entrar` y `/acceso/segundo-factor` pueden responder `CUENTA_BLOQUEADA`. Indica que debe contactar con la central.

**Cliente**
- `TELEFONO_EN_USO` puede llegar al completar el registro o al confirmar un cambio de teléfono.
- `Agencia.telefono` no cambia de nombre: es el público.

**Administración**
- **Peticiones con dos personas.** Cambiar un teléfono de acceso, crear o ascender a un superadmin y restablecer a un superadmin quedan en `pendiente` hasta que otra persona lo confirma. No ofrezcas confirmar a quien lo pidió. Estados: `pendiente`, `completado`, `rechazado` y `caducado`.
- **Cambio de teléfono, en orden:** pedirlo; introducir en `comprobar` el código que recibió el número nuevo, en 5 minutos; y que otra persona lo confirme.
- `AgenciaAdmin` y `UsuarioCentral` añaden `bloqueo`: origen, motivo y fecha, o `null`.
- `POST /acceso/reforzar` admite `metodo: recuperacion`.
- Tras entrar con un código de recuperación, lleva directamente a configurar un TOTP nuevo.

| Ruta nueva | Permiso | Clave | Segundo factor |
|---|---|---|---|
| `POST /admin/agencias/{id}/telefono-acceso`, `/bloquear` y `/desbloquear` | `agencias.gestionar` | Sí | Sí |
| `POST /admin/usuarios/{id}/telefono-acceso`, `/bloquear`, `/desbloquear` y `/ascender` | `usuarios.gestionar` | Sí | Sí |
| `GET /admin/cambios-telefono/agencias` | `agencias.gestionar` | No | No |
| `GET /admin/cambios-telefono/usuarios` | `usuarios.gestionar` | No | No |
| `POST /admin/cambios-telefono/agencias/{id}/comprobar` y `/admin/cambios-telefono/usuarios/{id}/comprobar` | El de su lista | No | No |
| `POST /admin/cambios-telefono/agencias/{id}/confirmar` y `/admin/cambios-telefono/usuarios/{id}/confirmar` | El de su lista | Sí | Sí |
| `POST /admin/cambios-telefono/agencias/{id}/rechazar` y `/admin/cambios-telefono/usuarios/{id}/rechazar` | El de su lista | Sí | No |
| `GET /admin/nombramientos` | `usuarios.gestionar` | No | No |
| `POST /admin/nombramientos/{id}/confirmar` | `usuarios.gestionar` | Sí | Sí |
| `POST /admin/nombramientos/{id}/rechazar` y `/admin/restablecimientos/{id}/rechazar` | `usuarios.gestionar` | Sí | No |

## 1.0.0-borrador.3
Sigue siendo un borrador. Si vienes de `borrador.1`, puedes saltarte el `borrador.2`: la tabla siguiente lo incluye todo.

**Qué archivo copiar, sin editarlo**

| Aplicación | Archivo |
|---|---|
| Cliente | `contrato/openapi.cliente.json` |
| Punto de venta (agente) | `contrato/openapi.agente.json` |
| Administración | `contrato/openapi.admin.json` |

### Qué rompe respecto a borrador.1

| Aplicación | Qué rompe | Qué hacer |
|---|---|---|
| Cliente | Nada | Tratar el error nuevo `OPERACION_EN_CURSO` |
| Agente | `POST /acceso/invitacion/completar` exige `codigo` | Pedir antes el SMS con `POST /acceso/invitacion/codigo` |
| Agente | `POST /agencia/operaciones/{ref}/recibo-sms` exige `Idempotency-Key` | Enviar la clave |
| Agente | En `RecargaAgente`, `cancelada` pasa a `anulada` | Cambiar el valor |
| Administración | `POST /acceso/invitacion/completar` exige `codigo` | Igual que en Agente |
| Administración | Exigen `Idempotency-Key`: `POST /admin/agencias`, `POST /admin/usuarios`, `POST /admin/agencias/{id}/pin/desbloquear`, `POST /admin/reembolsos/{id}/rechazar`, `POST /admin/tarifas` y `proponer`, `aprobar` y `rechazar` de una tarifa | Enviar la clave |
| Administración | `POST /admin/usuarios` exige `telefono` | Añadir el campo al formulario |
| Administración | `POST /admin/agencias` puede responder `SEGUNDO_FACTOR` | Reforzar la sesión y repetir con la misma clave |
| Administración | En `UsuarioCentral`, `segundoFactor` pasa a `segundoFactorActivo` | Cambiar el nombre |
| Administración | `Invitacion.enlace` puede ser `null`; nuevo `enlaceVisible` | Si es `false`, ofrecer generar otro enlace |
| Administración | Crear una recarga devuelve `RecargaAdmin` en vez de `RecargaAgente`, y `cancelada` pasa a `anulada` | Regenerar tipos y cambiar el valor |
| Administración | `POST /admin/operaciones/{ref}/anular` rechaza las recargas de agente | Usar `POST /admin/recargas/{id}/anular` |

### Para las tres aplicaciones
- **Solo una respuesta 2xx consume la `Idempotency-Key`.** Tras cualquier error puedes corregir y repetir con la misma clave, por ejemplo con otro PIN.
- **Ante un 5xx o un corte, reenvía lo mismo con la misma clave.** La operación pudo completarse. Con una clave nueva podrías duplicarla.
- **Las claves se recuerdan 24 horas.** No reenvíes automáticamente una petición más antigua: consulta antes si la operación existe.
- `POST /acceso/segundo-factor` admite `metodo`, opcional. Si no lo envías, funciona como antes. `recuperacion` es solo para Administración.

### Agente
- La activación pasa a tener dos pasos: `POST /acceso/invitacion/codigo` envía el SMS al teléfono registrado, y `completar` lo exige. Errores: `NO_ENCONTRADO` si el enlace ya no vale, `CODIGO_SMS` y `DEMASIADOS_INTENTOS`.

### Administración
- **Códigos de recuperación.** `POST /acceso/totp/iniciar` devuelve 10, con formato `ABCDE-FGH23`. Muéstralos una vez y pide guardarlos. Para entrar con uno, envía `metodo: recuperacion`.
- **Restablecer el acceso** devuelve ahora `restablecimiento` e `invitacion`. Si la persona es superadmin, `estado` es `pendiente` e `invitacion` es `null` hasta que otro superadmin lo confirme. El enlace lo recibe quien confirma.
- `POST /admin/recargas/{id}/anular` pide segundo factor.
- `UsuarioCentral` y `AgenciaAdmin` añaden `estadoCuenta`, `segundoFactorActivo` e `invitacionCaducaEn`. Ofrece otro enlace cuando `estadoCuenta` sea `invitada`.
- `RecargaAdmin` añade `numeroIngreso`, `motivoAnulacion`, `anuladaPor` y `anuladaEn`.
- Nuevo tipo de alerta: `codigo_recuperacion`.
- Rutas nuevas respecto a `borrador.2`:

| Ruta | Para qué | Permiso | Clave | Segundo factor |
|---|---|---|---|---|
| `POST /acceso/invitacion/codigo` | Envía el SMS de activación. También en la app del agente | Pública | No | No |
| `GET /admin/restablecimientos` | Lista los restablecimientos, con filtro por estado | `usuarios.gestionar` | No | No |
| `POST /admin/restablecimientos/{id}/confirmar` | Otro superadmin confirma y recibe el enlace | `usuarios.gestionar` | Sí | Sí |

## 1.0.0-borrador.2
Sigue siendo un borrador: hay cambios que rompen con `borrador.1`.

**Qué archivo copiar, sin editarlo**

| Aplicación | Archivo |
|---|---|
| Cliente | `contrato/openapi.cliente.json` |
| Punto de venta (agente) | `contrato/openapi.agente.json` |
| Administración | `contrato/openapi.admin.json` |

Después de copiarlo, regenera los tipos.

### Para las tres aplicaciones
- **Respuesta perdida.** Si una petición con `Idempotency-Key` se queda sin respuesta, reenvía la misma petición con la misma clave. Recibirás el primer resultado, con el mismo código HTTP. Guarda la clave y el cuerpo hasta tener una respuesta.
- **Error nuevo: `OPERACION_EN_CURSO` (409).** La primera petición aún no ha terminado. Espera y reenvía con la misma clave. No lo muestres como un fallo ni generes otra clave.
- `IDEMPOTENCIA_DISTINTA` (409) significa que la clave ya se usó con otro cuerpo. Puede darse en toda ruta que exige la clave.

### Cliente
- No cambia ninguna ruta ni ningún campo.

### Punto de venta
- **Rompe:** en `RecargaAgente`, el estado `cancelada` pasa a llamarse `anulada`.
- La central ya puede anular una recarga pendiente. Si el agente la acepta después, recibe `ESTADO_NO_VALIDO`: actualiza la lista.
- Las rutas para listar y aceptar recargas no cambian.

### Administración
- **Rompe:** ahora exigen `Idempotency-Key`:
  - `POST /admin/tarifas/{id}/aprobar`
  - `POST /admin/agencias`
  - `POST /admin/usuarios`
- **Rompe:** `Invitacion` añade `enlaceVisible`, y `enlace` puede ser `null`. Al repetir una petición, llega la misma agencia o usuario con `enlaceVisible: false` y sin enlace. En ese caso, ofrece generar otro.
- **Rompe:** en `RecargaAgente`, el estado `cancelada` pasa a llamarse `anulada`.
- **`SEGUNDO_FACTOR` no consume la clave.** Refuerza la sesión con `POST /acceso/reforzar` y repite la misma petición con la misma clave.
- `AgenciaAdmin` añade `recargasPendientes` (número) e `importePendiente` (XAF). El importe pendiente no está incluido en `saldo`.
- Rutas nuevas:

| Ruta | Para qué | Permiso | Clave | Segundo factor |
|---|---|---|---|---|
| `POST /admin/agencias/{id}/invitacion` | Otro enlace si la cuenta no se ha activado. Anula el anterior | `agencias.gestionar` | Sí | Sí |
| `POST /admin/usuarios/{id}/invitacion` | Lo mismo, para personal de la central | `usuarios.gestionar` | Sí | Sí |
| `POST /admin/usuarios/{id}/restablecer-acceso` | Cierra las sesiones, anula contraseña y segundo factor, y da un enlace de 72 horas. Con motivo. Nunca sobre uno mismo | `usuarios.gestionar` | Sí | Sí |
| `GET /admin/agencias/{id}/recargas` | Recargas de un agente, filtradas por estado y con cursor | `operaciones.ver` | No | No |
| `POST /admin/recargas/{id}/anular` | Anula una recarga que el agente no ha aceptado. Con motivo | `agencias.recargar` | Sí | No |

- El enlace para restablecer el acceso se completa en `POST /acceso/invitacion/completar`, igual que el de alta.

## 1.0.0-borrador.1
Primer borrador, escrito antes que el código. La fase 03 lo revisa y publica `1.0.0`.
