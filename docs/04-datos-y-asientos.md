# 4. Datos y asientos

## Convenciones
- Ids UUID generados por el servidor. Fechas `timestamptz` en UTC; se muestran en `Africa/Malabo`.
- «Hoy», en informes y cajas, es el día civil de `Africa/Malabo`.
- Importes `bigint` en XAF. Porcentajes `integer` en puntos básicos.
- Teléfonos en formato E.164 (`+240…`).

## Tablas principales

**Identidad:** `usuario` (tipo cliente, agente, master o central; `telefono_acceso`; nombre de usuario en la central; rol en la central, uno por persona; hash de contraseña, estado, creado_por, creado_con_comando), `credencial_pin` (hash, fallos, bloqueado_en; sin plazo), `espera_salidas` (usuario, causa, desde, hasta, tope de envíos, terminada_en), `levantamiento_espera` (espera, motivo, estado, solicitado_por, confirmado_por, rechazado_por, caducidad), `segundo_factor` (secreto TOTP cifrado, último paso usado, y el nuevo mientras se configura), `codigo_recuperacion` (hash, vigente, usado_en), `invitacion` (usuario, hash del enlace, caducidad, usada_en, anulada_en), `restablecimiento_acceso`, `nombramiento` (alta o ascenso a superadmin) y `cambio_telefono` (número anterior y nuevo, comprobado_en), las tres con persona afectada, motivo, estado, solicitado_por, confirmado_por, rechazado_por, motivo de rechazo y caducidad, `vinculo_cuentas` (autor, cuenta afectada, tipo: creación, cambio de rol, restablecimiento o teléfono, fecha; solo se añade), `usuario_bloqueo` (origen: automático, master o central; motivo, autor, desde, hasta, dispositivo si solo afecta a uno), `intento_acceso` (contadores por IP, por cuenta e IP, por cuenta, por dispositivo y por sesión; su clave es un HMAC, sin IP ni teléfono), `dispositivo` (usuario, hash de su identificador, reconocido_hasta), `entrada_pendiente` (entre la contraseña y el segundo factor; no es una sesión), `sesion` (hash del token, aplicación, dispositivo, limitada, reforzada, inactividad y caducidad), `codigo_verificacion` (hash, propósito, teléfono, intentos, caducidad; también para un teléfono sin cuenta, para responder igual).

**Personas:** `cliente` (usuario, nombre, verificado_en, bloqueado), `documento` (tipo, número cifrado, huella HMAC para buscar, últimos 4), `persona_ocasional` (remitentes y destinatarios sin cuenta).

**Masters y agencias:** `master` (nombre, titular, usuario, `limite_puntos`, `es_empresa`, estado; sin columna de tipo: `interno` si `es_empresa`, si no `capital_propio`), `baja_master` (master, tipo: liquidación o baja, motivo, estado, solicitado_por, confirmado_por, rechazado_por, caducidad), `ciudad` (nombre, región continental o insular, activa), `agencia` (**`master_id` obligatorio e inmutable**, nombre, ciudad, dirección, horario, `telefono_publico`, estado; sin tipo: se lee del master), `agencia_usuario`, `cuenta_bancaria` (master, banco, titular, número cifrado, últimos 4, vigente; no se edita, se añade otra), `cambio_cuenta_bancaria` (master, cuenta nueva, motivo, estado, solicitado_por, confirmado_por, rechazado_por, caducidad), `cuenta_destino_send` (uso: ganancias, IVA o capital; banco, titular, número cifrado, últimos 4, vigente; no se edita, se añade otra), `cambio_cuenta_destino` (cuenta nueva, motivo, estado, solicitado_por, confirmado_por, rechazado_por, caducidad).

**Tarifas:** `tarifa_version` (estado, motivo, propuesta_por, aprobada_por, vigente_desde, porcentajes; el tipo interno no tiene porcentaje), `tarifa_tramo` (hasta, agencia, app).

**Operaciones:** `operacion` (referencia única, tipo, estado, importe, comisión, tarifa_version, agencia_origen, tipo_master_origen, agencia_pago, tipo_master_pago, ciudad_cobro, remitente, destinatario, cliente, creada_por, pagada_por, fechas), `operacion_codigo` (huella HMAC única, código cifrado, intentos), `retencion_envio` (operación, motivo, retenido_por, desde, quitada_por, motivo de quitarla, hasta), `anulacion` (motivo, autor, origen: agente, central o cliente; prueba, documento comprobado), `devolucion_efectivo` (operación, origen: anulación, devolver comisión o incidencia; beneficiario: remitente o destinatario; importe, agencia de entrega, estado, prueba, autorizada_por, entregada_por, entregada_en), `devolucion_asignacion` (devolución, agencia, asignada_por, motivo, fecha; solo se añade), `incidencia` (operación, tipo: anulación, entrega o cobro; devolución si es de una entrega, agencia reclamada, documento registrado al pagar si es de un cobro, importe, lo apartado de cada cuenta, lo que adelantó Send, motivo, estado, abierta_por, resuelta_por, resolución, reabre_a), `reclamacion_master` (master, incidencia, importe, fecha, estado, cerrada_en), `peticion_reclamacion` (reclamación, tipo: compensación o incobrable, origen, agencia si sale de un punto de venta, importe, motivo, estado, solicitado_por, confirmado_por, rechazado_por, caducidad), `recarga_agente` (operación, master, agencia, aceptada_en, anulada_en, anulada_por, motivo de anulación), `reembolso_master` (operación, master, origen: saldo o comisión, estado, tomado_por, tomado_en, cuenta_bancaria de destino, en_revision, requiere_confirmacion, confirmado_por, confirmado_en, transferencia, sin_transferencia, motivo de rechazo, resuelto_por, resuelto_en), `reembolso_toma` (reembolso, persona, asignado_por, motivo, fecha; solo se añade), `idempotencia` (usuario, clave, huella, estado `en_curso` o `completada`, intento, código HTTP, respuesta cifrada, reservada_en, caduca_en).

**Devolver comisión:** `devolucion_comision` (operación, motivo, estado, solicitado_por, confirmado_por, rechazado_por, caducidad, lo tomado de cada cuenta y lo que cubrió Send).

**Banco y tesorería:** `recarga_master` (operación, master, origen: banco o tesorería, estado, número de ingreso, creada_por, confirmada_por, aceptada_en, cierre), `anulacion_recarga` (recarga, aceptada, motivo, estado, solicitado_por, confirmado_por, rechazado_por, caducidad; la de una aceptada enlaza el asiento inverso), `movimiento_central` (tipo, importe, cuenta_destino_send si es una salida, estado, motivo, solicitado_por, confirmado_por, transferido_por, rechazado_por, caducidad), `operacion_bancaria` (tipo, sentido, importe, número, estado, registrada_por, vence, operación de origen), `transferencia_devuelta` (operación bancaria, importe, número, fecha valor, motivo, estado, registrada_por, confirmada_por, rechazada_por, caducidad), `salida_fondos` (master, importe, cuenta_bancaria de destino, motivo, estado, solicitado_por, confirmado_por, transferido_por, rechazado_por, caducidad), `numero_bancario` (sentido, número normalizado, operación bancaria o transferencia devuelta, vigente), `verificacion_bancaria` (operación bancaria, persona, encontrada, fecha valor, importe visto, nota, fecha; solo se añade), `justificante` (operación bancaria, ruta, tipo real, tamaño, SHA-256 del archivo recibido y del guardado, subido_por, subido_en, motivo; solo se añade).

**Libro:** `cuenta` (tipo, titular, saldo, versión), `asiento` (operación, tipo, devolución o incidencia si el asiento es de una, asiento_inverso_de), `movimiento` (asiento, cuenta, importe con signo).

**Caja:** `caja_sesion` (agencia, usuario, apertura, cierre, contado, diferencia), `caja_movimiento` (importe con signo, operación, motivo).

**Resto:** `mensaje_salida` (texto cifrado, que se borra al terminar), `sms_simulado` (solo en local y ensayo), `producto`, `parametro` (clave, valor, protegido), `cambio_parametros` (cambios, motivo, estado, solicitado_por, confirmado_por, rechazado_por, caducidad), `alerta`, `auditoria` (con `segunda_persona` en las acciones de dos personas).

**Respuestas de idempotencia.** Pueden contener códigos de cobro y números de cuenta. Se guardan cifradas con la clave de datos, nunca incluyen un enlace de invitación y un trabajo periódico las borra, junto con su clave, a las 24 horas.

## Restricciones en la base
- `movimiento.importe <> 0`, y una cuenta como mucho una vez por asiento.
- El saldo lo actualiza un disparador al insertar cada movimiento; cualquier otro `UPDATE` de una cuenta falla, y una cuenta nace con saldo 0. Las de un master y de una agencia se crean con ellos (decisión 67). Un asiento solo recibe movimientos en la transacción que lo crea.
- Cada asiento tiene una clase y no se repite la clase en una operación: un envío se paga o se anula, un retiro se paga o se invierte, un reembolso se aprueba o se invierte. Los de entrega van por devolución y los de incidencia por incidencia, con la misma clase para las dos resoluciones. Un disparador comprueba que el tipo cabe en el de la operación, que un cierre sigue a su apertura, que «devolver comisión» sigue a una anulación y que una transferencia devuelta sigue a una transferencia.
- Un disparador diferido comprueba al confirmar que cada asiento suma cero y tiene al menos dos movimientos.
- `cuenta.saldo >= 0` en todas las cuentas, salvo `banco_respaldo` e `ingresos_send`.
- **`agencia.master_id`:** obligatorio, sin permiso de `UPDATE` y con un disparador que rechaza cualquier cambio.
- `master`: un solo `es_empresa`; un disparador impide cambiar la marca en cualquier master, y con ella el tipo.
- `master`: de `en_liquidacion` solo se pasa a `desactivada`, y de `desactivada` a nada. El de la empresa no admite ninguno de los dos. Lo impone un disparador.
- `CHECK` en `baja_master` y `devolucion_comision`: quien confirma es distinto de quien pide. Una sola petición pendiente por master y por operación.
- `CHECK` en `reembolso_master`: quien lo toma es distinto de quien lo pidió.
- `CHECK` en `levantamiento_espera`, `transferencia_devuelta` y `cambio_parametros`: quien confirma es distinto de quien pide. En `incidencia`, quien la resuelve, en cualquier sentido, es distinto de quien la abrió.
- `devolucion_comision`: una sola completada por operación. `transferencia_devuelta`: una sola completada por salida.
- `incidencia`, por un disparador: la de una anulación exige `anulacion.origen = agente` en un envío de agencia, y la de una entrega, una devolución `entregada`.
- `incidencia` reabierta: `reabre_a` es único y apunta a una resuelta a favor de la agencia que no sea ella misma una reapertura. Un disparador comprueba que quien la reabre no abrió ni resolvió la primera, y que quien la resuelve no resolvió la primera.
- `retencion_envio`: una sola abierta por operación.
- `incidencia`: una sola por anulación, por entrega o por cobro, sin contar la reapertura. La de una entrega tiene devolución, y su importe es el de esta; las demás no tienen devolución, y su importe es el del envío. `reclamacion_master`: una por incidencia, y nunca contra `es_empresa` (lo impone un disparador); su importe, su master y un estado cerrado no cambian.
- `CHECK` en `peticion_reclamacion`: quien confirma es distinto de quien pide. Una sola pendiente por reclamación. Una compensación tiene origen e importe mayor que 0, y agencia solo si sale de un punto de venta. Un disparador comprueba que esa agencia es de la red del master reclamado.
- `CHECK` en `salida_fondos`: quien confirma es distinto de quien pide, y `transferido_por` es `confirmado_por`. Quien la concilia es distinto de ambos. Una sola sin terminar por master.
- `devolucion_efectivo`: una `entregada` tiene agencia, persona, fecha y prueba.
- `UPDATE` y `DELETE` denegados en `asiento`, `movimiento`, `auditoria`, `justificante`, `verificacion_bancaria` para el usuario de la aplicación.
- Índices únicos: `referencia`, huella del código pendiente, `(usuario, clave)` de idempotencia, un solo asiento de cada tipo por operación; los de entrega, por devolución, y los de incidencia, por incidencia, con un tipo distinto para abrir, completar y resolver, una sola caja abierta por usuario, una sola tarifa vigente.
- Número de operación bancaria: índice único parcial en `numero_bancario` sobre `(sentido, número)`, solo filas vigentes. Está en una tabla común porque las transferencias devueltas son también entradas. La fila se escribe al solicitar o registrar una entrada, o al registrar la transferencia de una salida. La de una entrada deja de ser vigente si se rechaza, se anula, caduca o no aparece en el banco; la de una salida, nunca.
- `CHECK` en `verificacion_bancaria` y `movimiento_central`: quien verifica o confirma es distinto de quien registró o pidió. En una salida, `transferido_por` es `confirmado_por`, y quien verifica es distinto de ambos y de quien pidió.
- Una salida de `movimiento_central` tiene `cuenta_destino_send`, del uso que le corresponde. Una sola vigente por uso. `CHECK` en `cambio_cuenta_destino`: quien confirma es distinto de quien pide.
- `CHECK` en `recarga_master`: de origen tesorería, solo hacia `es_empresa`.
- Una `operacion_bancaria` no existe sin al menos un justificante: disparador diferido.
- `telefono_acceso`: índice único en `usuario`, común a central, masters, agentes y clientes.
- Una sola invitación vigente, un solo bloqueo abierto de cada origen y una sola petición pendiente de cada tipo por usuario.
- `CHECK` en `restablecimiento_acceso`, `nombramiento` y `cambio_telefono`: quien lo pide y quien lo confirma son distintos entre sí y distintos de la persona afectada.
- Una sola `cuenta_bancaria` vigente por master.
- `CHECK` en `cambio_cuenta_bancaria` y `reembolso_master`: quien pide o toma y quien confirma son distintos.
- `CHECK` en `reembolso_master`: un `aprobado` no está en revisión, y si requiere confirmación tiene `confirmado_por`.
- `CHECK` en `reembolso_master`: `en_proceso` y `aprobado` tienen `tomado_por`; `aprobado` tiene transferencia; un rechazo tras tomarlo tiene `sin_transferencia` en verdadero.
- `CHECK` en `usuario_bloqueo`: uno automático tiene siempre `hasta`, 24 horas después como máximo.
- `CHECK` de estados y de que `pagada` tenga agencia, usuario y fecha de pago.

## Cuentas del libro

| Cuenta | Titular |
|---|---|
| `banco_respaldo` | Única. Su saldo es negativo: representa el dinero que hay en el banco |
| `tesoreria_central` | Única: dinero de Send para su propia red |
| `master` | Una por master: su saldo |
| `comision_master` | Una por master: comisión recogida |
| `agente` | Una por agencia: su saldo |
| `comision_agencia` | Una por agencia: comisión por recoger. A cero con un master `interno` |
| `reembolsos_reservados` | Una por master: apartado para reembolsos y cobros de comisión sin resolver |
| `incidencias_reservadas` | Una por agencia: apartado por incidencias abiertas, de ella y de su master |
| `fondos_por_devolver` | Una por master de baja: dinero suyo que devolvió el banco. No es de Send |
| `salidas_reservadas` | Única: retiradas, pagos de IVA y devoluciones de capital o de fondos, pedidas y sin transferir |
| `cliente` | Una por cliente |
| `envios_pendientes` | Única |
| `devoluciones_pendientes` | Única: efectivo que falta entregar a remitentes |
| `por_repartir` | Única: comisión cobrada y aún no repartida |
| `iva_por_pagar` | Única |
| `ingresos_send` | Única; puede ser negativa |

**El efectivo no está en el libro.** Se lleva en `caja_movimiento`.

## Asientos
`A` importe, `C` comisión, `D` importe de una devolución o lo reclamado en una incidencia, `e` parte de quien envía, `p` parte de quien paga, `v` IVA. Con un master `interno`, `e`, `p` y `g` son 0 y lo que falta va a `ingresos_send`.

| Operación | Movimientos | Caja |
|---|---|---|
| Envío en agencia | agente −(A+C) · envios_pendientes +A · comision_agencia origen +e · por_repartir +(C−e) | origen +(A+C) |
| Pago de envío en agencia | envios_pendientes −A · agente pago +A · por_repartir −(C−e) · comision_agencia pago +p · iva +v · ingresos_send +(C−e−p−v) | pago −A |
| Envío desde la app | cliente −(A+C) · envios_pendientes +A · por_repartir +C | — |
| Pago de envío de la app | envios_pendientes −A · agente pago +A · por_repartir −C · comision_agencia pago +p · iva +v · ingresos_send +(C−p−v) | pago −A |
| Recarga de monedero | agente −A · cliente +(A−C) · comision_agencia +g · iva +v · ingresos_send +(C−g−v) | +A |
| Retiro: reserva | cliente −(A+C) · envios_pendientes +A · por_repartir +C | — |
| Retiro: pago | envios_pendientes −A · agente +A · por_repartir −C · comision_agencia +g · iva +v · ingresos_send +(C−g−v) | −A |
| **Anular un envío en agencia**, el agente | envios_pendientes −A · agente origen +A · por_repartir −(C−e) · iva +v · ingresos_send +(C−e−v) | origen −A |
| **Anular un envío en agencia**, la central | envios_pendientes −A · devoluciones_pendientes +A · por_repartir −(C−e) · iva +v · ingresos_send +(C−e−v) | — |
| **Anular un envío de la app** | envios_pendientes −A · cliente +A · por_repartir −C · iva +v · ingresos_send +(C−v) | — |
| «Devolver comisión», en agencia | comision_agencia origen −e1 · comision_master −e2 · master −e3 · ingresos_send −(C−e1−e2−e3) · devoluciones_pendientes +C | — |
| «Devolver comisión», en la app | ingresos_send −C · cliente +C | — |
| Entregar una devolución de importe `D` | devoluciones_pendientes −D · agente que entrega +D | la que entrega −D |
| Asignar una devolución a otra agencia | Ninguno | — |
| Incidencia: al abrirla, y al completar lo apartado | agente −x1 · comision_agencia −x2 · comision_master −x3 · master −x4 · incidencias_reservadas +X, con X = x1+x2+x3+x4 ≤ D | — |
| Incidencia a favor de quien reclama | incidencias_reservadas −X · ingresos_send −(D−X) · devoluciones_pendientes +D | — |
| Incidencia a favor de la agencia | incidencias_reservadas −X · agente +x1 · comision_agencia +x2 · comision_master +x3 · master +x4 | — |
| Anular un retiro | Inverso exacto de la reserva | — |
| Recarga de master: solicitar, registrar, verificar, rechazar, o anular sin aceptar | Ninguno | — |
| Anular una recarga de master ya aceptada, al confirmarlo | master −A · banco_respaldo +A. Si vino de la tesorería, master de la empresa −A · tesoreria_central +A. Si el master no tiene A, no se escribe nada y se crea una alerta | — |
| Recarga de master por ingreso, al aceptarla | banco_respaldo −A · master +A | — |
| Recarga de la tesorería, al aceptarla | tesoreria_central −A · master de la empresa +A | — |
| Recarga a un punto de venta, al aceptarla | master −A · agente +A | — |
| Retirada de saldo de un punto de venta | agente −A · master +A | — |
| Recoger comisión | comision_agencia −A · comision_master +A | — |
| Comisión a saldo | comision_master −A · master +A | — |
| Reembolso o cobro de comisión: al pedirlo | master o comision_master −A · reembolsos_reservados +A | — |
| Reembolso: tomar, confirmar, revisar, reasignar o conciliar | Ninguno | — |
| Reembolso: al aprobarlo | reembolsos_reservados −A · banco_respaldo +A | — |
| Reembolso: al rechazarlo o anularlo | Inverso exacto de la petición: vuelve a su origen | — |
| Transferencia devuelta, al confirmarla | banco_respaldo −A · cuenta de origen de la salida +A (master, comision_master, ingresos_send, iva_por_pagar, tesoreria_central o fondos_por_devolver) | — |
| La misma, si el master ya está de baja | banco_respaldo −A · fondos_por_devolver +A | — |
| Compensación de una reclamación, al confirmarla | master, comision_master, fondos_por_devolver, o agente o comision_agencia de un punto de su red −X · ingresos_send +X | — |
| Reclamación: crearla o declararla incobrable | Ninguno | — |
| Reinversión, al confirmarla | ingresos_send −A · tesoreria_central +A | — |
| Aportación de capital, al verificarla | banco_respaldo −A · tesoreria_central +A | — |
| Salida de la central: al pedirla | ingresos_send, iva_por_pagar, tesoreria_central o fondos_por_devolver −A · salidas_reservadas +A | — |
| Salida de la central: al registrar la transferencia | salidas_reservadas −A · banco_respaldo +A | — |
| Salida de la central: al rechazarla o caducar | Inverso exacto de la petición | — |

Ejemplo, envío de 100.000 con los dos masters `capital_propio`: `C` 2.000, `e` 700, `p` 700, `v` 300, Send 300. Anulado: por_repartir −1.300 · iva +300 · ingresos_send +1.000, y `comision_agencia` conserva los 700.

En recargas y retiros, `C = floor(A × porcentaje del cliente)` y `g = floor(C × porcentaje del agente)`: la parte del agente se calcula **sobre la comisión**, igual que en `docs/02`. Como `g` más el IVA no superan `C`, Send nunca pone dinero. Los movimientos de importe cero no se escriben.

**Anulación de un envío.** No es un inverso: es un asiento propio, enlazado con el de creación, que devuelve el importe y reparte la comisión. Si anula la central, el importe espera en `devoluciones_pendientes` y solo llega al `agente` de la agencia que entrega el efectivo, sea la de origen o una del master de la empresa. Nunca toca `comision_agencia` ni `comision_master`, así que no puede fallar porque el master ya la recogiera.

**Devolver comisión.** Es un segundo asiento. Con un envío pendiente va en la misma transacción que la anulación, y las dos partes forman una sola devolución de `A + C`. Con uno ya anulado va solo, y crea una devolución de `C`.

`e1`, `e2` y `e3` se toman de `comision_agencia` de la agencia de origen, `comision_master` y `master`, en ese orden, cada una hasta su saldo y sin pasar de `e` en total. Lo apartado en `reembolsos_reservados` no se toca. Si no llegan a `e`, la diferencia la pone `ingresos_send` y se crea una alerta: nunca falla por saldo. Las cuentas se bloquean antes de repartir, en orden de id. En un envío de la app `e` es 0. `ingresos_send` puede quedar en negativo.

Ejemplo con 100.000: el cliente recibe 102.000; 700 salen de la red de quien envió y 1.300 de Send, que acababa de recibir 1.000. Send pierde los 300 del IVA. Si la red solo tuviera 200, Send pondría 1.800 y perdería 800.

**Incidencias.** `D` es `A` si se reclama una anulación o un cobro, y el importe de la devolución si se reclama una entrega: puede ser `A`, `A + C` o `C`. En la de un cobro, `agente` y `comision_agencia` son los de la agencia que pagó, y `comision_master` y `master`, los de su master. Lo apartado se completa como mucho una vez, al resolverla. Las cuentas se toman en el orden de la tabla, cada una hasta su saldo, y se bloquean antes en orden de id. `reembolsos_reservados` no se toca. Se guarda cuánto salió de cada una, para poder devolverlo. Al resolver a favor de quien reclama nunca falla por saldo: la diferencia la pone `ingresos_send`, y en la misma transacción se crean la reclamación y la alerta. Con el master de la empresa el asiento es el mismo, pero no hay reclamación: lo que pone Send es una pérdida, guardada en la incidencia.

Ejemplo con 100.000: la agencia tiene 30.000, su comisión por recoger es 700, su master tiene 2.300 de comisión recogida y 40.000 de saldo. Se apartan 73.000 y Send adelanta 27.000. Si lo reclamado fuera la entrega de una comisión de 2.000, se apartarían 2.000 de la agencia y se crearía una devolución de 2.000, no de 100.000.

**Reclamaciones.** Cada compensación es una operación `compensacion_reclamacion` con un solo asiento. Se bloquean la fila del master, la reclamación y las cuentas, y se comprueban otra vez el saldo y lo pendiente. Pedir un reembolso o una salida de fondos bloquea la misma fila, así que no puede colarse mientras se crea la reclamación. Crear y aceptar una recarga a un punto de venta también la bloquean, para que dos a la vez no superen el tope diario. Abrir y resolver una incidencia, también: una sin cubrir activa el mismo bloqueo y el mismo tope. El orden completo está en `docs/03-arquitectura.md`.

Declararla incobrable no tiene asiento: `ingresos_send` ya bajó al adelantar el dinero. Ejemplo: Send adelanta 27.000; se compensan 20.000 del saldo del master y 2.000 de su comisión, y los 5.000 restantes se declaran incobrables. `ingresos_send` queda en −5.000 respecto al principio, que es la pérdida del informe.

**Fondos por devolver.** Si el master está de baja se decide al confirmar la transferencia devuelta, con su fila bloqueada. La salida usa `salidas_reservadas`, como las demás de la central.

**Ganancias.** Reinvertir o retirar solo se permite hasta el saldo de `ingresos_send`, aunque la cuenta admita negativos por otras causas. Se comprueba con la cuenta bloqueada.

**Recargas y recogidas.** Anular una recarga pendiente solo cambia su estado: aún no hay asiento que invertir. Una vez aceptada ya no se anula. Al aceptarla se comprueba de nuevo el saldo de origen.

**Reembolsos.** La reserva es siempre del mismo master que pide. Aprobar nunca falla por saldo: el importe ya está apartado. Cada reembolso tiene el asiento de petición y, como mucho, uno más: el de aprobación o el inverso. Solo tras una aprobación puede haber un tercero, el de transferencia devuelta. Una restricción única lo garantiza. Confirmar y revisar no mueven dinero.

Pedir, tomar y cambiar la cuenta bancaria bloquean primero la fila del master. Así, ningún reembolso se toma con una cuenta que se está cambiando.

**Liquidación de un master.** No tiene asientos propios. Concentrar usa, con la central como autora, los de «recarga de master» (solo las ya verificadas), «retirada de saldo», «recoger comisión» y «comisión a saldo»; devolver usa los de «reembolso». La baja definitiva bloquea la fila del master, las de sus agencias y todas sus cuentas, y comprueba que están a cero:
- `master`, `comision_master` y `reembolsos_reservados` del master;
- `agente` y `comision_agencia` de cada agencia suya;
- `incidencias_reservadas` de cada agencia suya;
- ningún envío de su red pendiente, ni devolución que deba entregar una de sus agencias;
- ninguna recarga, reembolso ni incidencia sin terminar, y todas sus salidas bancarias `conciliada` o `devuelta`.

Anular un envío y empezar la liquidación bloquean las dos la fila del master, para que no aparezca una devolución en una red que se está deteniendo.

## Invariantes
1. La suma de todos los movimientos es 0.
2. El saldo de cada cuenta es la suma de sus movimientos.
3. `envios_pendientes` es la suma de importes de envíos y retiros pendientes.
4. `por_repartir` es la comisión aún no repartida de esas mismas operaciones.
5. El efectivo de cada caja es su apertura más sus movimientos.
6. `reembolsos_reservados` de cada master es la suma de sus reembolsos y cobros en `pendiente` y `en_proceso`.
7. `salidas_reservadas` es la suma de las salidas de la central en `por_confirmar` y `por_transferir`.
8. `comision_agencia` solo baja hacia `comision_master` de **su** master, en el asiento de «devolver comisión» de una operación suya, hacia `incidencias_reservadas` de su agencia, o hacia `ingresos_send` para compensar una reclamación contra su master, y nunca recibe nada en operaciones de tipo `interno`.
9. En cada operación, lo abonado a comisiones, IVA y Send no supera la comisión cobrada.
10. Todo asiento que sale de `banco_respaldo` tiene una entrada verificada, o una transferencia devuelta confirmada, con el mismo importe. Todo el que llega tiene una salida con número y justificante, o es la anulación confirmada de una recarga aceptada.
11. `tesoreria_central` solo sube desde `ingresos_send` o `banco_respaldo`, o al anular una recarga ya aceptada del master de la empresa, y solo baja hacia el master de la empresa, `salidas_reservadas` o su inverso.
12. Un master `desactivada` tiene a cero todas sus cuentas y las de sus agencias, salvo `fondos_por_devolver`, y ninguna devolución que entregar en su red. Una incidencia abierta después de la baja tiene 0 apartado.
13. `devoluciones_pendientes` es la suma de las devoluciones de efectivo `pendiente`, y solo baja hacia la agencia que confirma la entrega.
14. `incidencias_reservadas` de cada agencia es la suma de lo apartado en sus incidencias abiertas.
15. `fondos_por_devolver` solo sube desde `banco_respaldo` o al anular una salida suya, y solo baja hacia `salidas_reservadas` para una cuenta bancaria de ese master, o hacia `ingresos_send` para compensar una reclamación contra él.
16. En cada reclamación, lo compensado es la suma de sus asientos y no pasa de su importe. `saldada` si es igual. El importe de cada una es lo que `ingresos_send` adelantó en su incidencia.

`pnpm libro:verificar` comprueba los dieciséis. Se ejecuta en las pruebas, cada noche y antes de cada despliegue. Desde la fase 04 comprueba completos el 1 y el 2, y en parte el 8, 10, 11, 12, 13 y 15, con la tabla de asientos leída por cuentas (`src/modulos/libro/flujos.ts`): cualquier movimiento de una cuenta en un asiento que no la admite es un problema. Los demás se completan en su fase (`docs/ESTADO.md`).
