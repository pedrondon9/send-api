# 4. Datos y asientos

## Convenciones
- Ids UUID generados por el servidor. Fechas `timestamptz` en UTC; se muestran en `Africa/Malabo`.
- «Hoy», en informes y cajas, es el día civil de `Africa/Malabo`.
- Importes `bigint` en XAF. Porcentajes `integer` en puntos básicos.
- Teléfonos en formato E.164 (`+240…`).

## Tablas principales

**Identidad:** `usuario` (tipo cliente, agente, master o central; `telefono_acceso`; nombre de usuario en la central; hash de contraseña, estado, fallos seguidos, creado_por, creado_con_comando), `rol`, `usuario_rol`, `credencial_pin` (hash, fallos, bloqueado_hasta), `segundo_factor`, `codigo_recuperacion` (hash, usado_en), `invitacion` (usuario, hash del enlace, caducidad, usada_en, anulada_en), `restablecimiento_acceso`, `nombramiento` (alta o ascenso a superadmin) y `cambio_telefono` (número anterior y nuevo, comprobado_en), las tres con persona afectada, motivo, estado, solicitado_por, confirmado_por, rechazado_por, motivo de rechazo y caducidad, `vinculo_cuentas` (autor, cuenta afectada, tipo: creación, cambio de rol, restablecimiento o teléfono, fecha; solo se añade), `usuario_bloqueo` (origen: automático, master o central; motivo, autor, desde, hasta, dispositivo si solo afecta a uno), `intento_acceso` (contadores por IP, por cuenta e IP y por dispositivo), `dispositivo` (usuario, hash de su identificador, reconocido_hasta), `sesion` (hash del token, caducidad), `codigo_verificacion` (hash, propósito, intentos, caducidad).

**Personas:** `cliente` (usuario, nombre, verificado_en, bloqueado), `documento` (tipo, número cifrado, huella HMAC para buscar, últimos 4), `persona_ocasional` (remitentes y destinatarios sin cuenta).

**Masters y agencias:** `master` (nombre, titular, usuario, `limite_puntos`, `es_empresa`, estado; sin columna de tipo: `interno` si `es_empresa`, si no `capital_propio`), `baja_master` (master, tipo: liquidación o baja, motivo, estado, solicitado_por, confirmado_por, rechazado_por, caducidad), `ciudad`, `agencia` (**`master_id` obligatorio e inmutable**, nombre, ciudad, dirección, horario, `telefono_publico`, estado; sin tipo: se lee del master), `agencia_usuario`, `cuenta_bancaria` (master, banco, titular, número cifrado, últimos 4, vigente; no se edita, se añade otra), `cambio_cuenta_bancaria` (master, cuenta nueva, motivo, estado, solicitado_por, confirmado_por, rechazado_por, caducidad).

**Tarifas:** `tarifa_version` (estado, motivo, propuesta_por, aprobada_por, vigente_desde, porcentajes; el tipo interno no tiene porcentaje), `tarifa_tramo` (hasta, agencia, app).

**Operaciones:** `operacion` (referencia única, tipo, estado, importe, comisión, tarifa_version, agencia_origen, tipo_master_origen, agencia_pago, tipo_master_pago, ciudad_cobro, remitente, destinatario, cliente, creada_por, pagada_por, fechas), `operacion_codigo` (huella HMAC única, código cifrado, intentos), `anulacion` (motivo, autor, comisión devuelta, devolución de efectivo confirmada_en), `recarga_agente` (operación, master, agencia, aceptada_en, anulada_en, anulada_por, motivo de anulación), `reembolso_master` (operación, master, origen: saldo o comisión, estado, tomado_por, tomado_en, cuenta_bancaria de destino, en_revision, requiere_confirmacion, confirmado_por, confirmado_en, transferencia, sin_transferencia, motivo de rechazo, resuelto_por, resuelto_en), `reembolso_toma` (reembolso, persona, asignado_por, motivo, fecha; solo se añade), `idempotencia` (usuario, clave, huella, estado `en_curso` o `completada`, intento, código HTTP, respuesta cifrada, reservada_en, caduca_en).

**Devolver comisión:** `devolucion_comision` (operación, motivo, estado, solicitado_por, confirmado_por, rechazado_por, caducidad, y lo tomado de cada cuenta).

**Banco y tesorería:** `recarga_master` (operación, master, origen: banco o tesorería, estado, número de ingreso, creada_por, confirmada_por, aceptada_en, cierre), `movimiento_central` (tipo, importe, estado, motivo, solicitado_por, confirmado_por, rechazado_por, caducidad), `operacion_bancaria` (tipo, sentido, importe, número, estado, registrada_por, vence, operación de origen), `verificacion_bancaria` (operación bancaria, persona, encontrada, fecha valor, importe visto, nota, fecha; solo se añade), `justificante` (operación bancaria, ruta, tipo real, tamaño, SHA-256 del archivo recibido y del guardado, subido_por, subido_en, motivo; solo se añade).

**Libro:** `cuenta` (tipo, titular, saldo, versión), `asiento` (operación, tipo, asiento_inverso_de), `movimiento` (asiento, cuenta, importe con signo).

**Caja:** `caja_sesion` (agencia, usuario, apertura, cierre, contado, diferencia), `caja_movimiento` (importe con signo, operación, motivo).

**Resto:** `mensaje_salida`, `producto`, `parametro`, `alerta`, `auditoria` (con `segunda_persona` en las acciones de dos personas).

**Respuestas de idempotencia.** Pueden contener códigos de cobro y números de cuenta. Se guardan cifradas con la clave de datos, nunca incluyen un enlace de invitación y un trabajo periódico las borra, junto con su clave, a las 24 horas.

## Restricciones en la base
- `movimiento.importe <> 0`.
- Un disparador diferido comprueba al confirmar que cada asiento suma cero y tiene al menos dos movimientos.
- `cuenta.saldo >= 0` en todas las cuentas, salvo `banco_respaldo` e `ingresos_send`.
- **`agencia.master_id`:** obligatorio, sin permiso de `UPDATE` y con un disparador que rechaza cualquier cambio.
- `master`: un solo `es_empresa`; un disparador impide cambiar la marca en cualquier master, y con ella el tipo.
- `master`: de `en_liquidacion` solo se pasa a `desactivada`, y de `desactivada` a nada. El de la empresa no admite ninguno de los dos. Lo impone un disparador.
- `CHECK` en `baja_master` y `devolucion_comision`: quien confirma es distinto de quien pide. Una sola petición pendiente por master y por operación.
- `CHECK` en `reembolso_master`: quien lo toma es distinto de quien lo pidió.
- `UPDATE` y `DELETE` denegados en `asiento`, `movimiento`, `auditoria`, `justificante`, `verificacion_bancaria` para el usuario de la aplicación.
- Índices únicos: `referencia`, huella del código pendiente, `(usuario, clave)` de idempotencia, un solo asiento de cada tipo por operación, una sola caja abierta por usuario, una sola tarifa vigente.
- Número de ingreso: índice único parcial en `operacion_bancaria`, solo entradas que no estén `no_encontrada` ni `anulada`. Una solicitud aún sin registrar lo comprueba también al crearse.
- `CHECK` en `verificacion_bancaria` y `movimiento_central`: quien verifica o confirma es distinto de quien registró o pidió.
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
| `salidas_reservadas` | Única: retiradas, pagos de IVA y devoluciones pedidas y sin transferir |
| `cliente` | Una por cliente |
| `envios_pendientes` | Única |
| `por_repartir` | Única: comisión cobrada y aún no repartida |
| `iva_por_pagar` | Única |
| `ingresos_send` | Única; puede ser negativa |

**El efectivo no está en el libro.** Se lleva en `caja_movimiento`.

## Asientos
`A` importe, `C` comisión, `e` parte de quien envía, `p` parte de quien paga, `v` IVA. Con un master `interno`, `e`, `p` y `g` son 0 y lo que falta va a `ingresos_send`.

| Operación | Movimientos | Caja |
|---|---|---|
| Envío en agencia | agente −(A+C) · envios_pendientes +A · comision_agencia origen +e · por_repartir +(C−e) | origen +(A+C) |
| Pago de envío en agencia | envios_pendientes −A · agente pago +A · por_repartir −(C−e) · comision_agencia pago +p · iva +v · ingresos_send +(C−e−p−v) | pago −A |
| Envío desde la app | cliente −(A+C) · envios_pendientes +A · por_repartir +C | — |
| Pago de envío de la app | envios_pendientes −A · agente pago +A · por_repartir −C · comision_agencia pago +p · iva +v · ingresos_send +(C−p−v) | pago −A |
| Recarga de monedero | agente −A · cliente +(A−C) · comision_agencia +g · iva +v · ingresos_send +(C−g−v) | +A |
| Retiro: reserva | cliente −(A+C) · envios_pendientes +A · por_repartir +C | — |
| Retiro: pago | envios_pendientes −A · agente +A · por_repartir −C · comision_agencia +g · iva +v · ingresos_send +(C−g−v) | −A |
| **Anular un envío en agencia** | envios_pendientes −A · agente origen +A · por_repartir −(C−e) · iva +v · ingresos_send +(C−e−v) | origen −A |
| **Anular un envío de la app** | envios_pendientes −A · cliente +A · por_repartir −C · iva +v · ingresos_send +(C−v) | — |
| Además, con «devolver comisión», en agencia | comision_agencia origen −e1 · comision_master −e2 · master −e3 · ingresos_send −(C−e) · agente origen +C | origen −C |
| Además, con «devolver comisión», en la app | ingresos_send −C · cliente +C | — |
| Anular un retiro | Inverso exacto de la reserva | — |
| Recarga de master: solicitar, registrar, verificar, anular o rechazar | Ninguno | — |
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
| Reinversión, al confirmarla | ingresos_send −A · tesoreria_central +A | — |
| Aportación de capital, al verificarla | banco_respaldo −A · tesoreria_central +A | — |
| Salida de la central: al pedirla | ingresos_send, iva_por_pagar o tesoreria_central −A · salidas_reservadas +A | — |
| Salida de la central: al registrar la transferencia | salidas_reservadas −A · banco_respaldo +A | — |
| Salida de la central: al rechazarla o caducar | Inverso exacto de la petición | — |

Ejemplo, envío de 100.000 con los dos masters `capital_propio`: `C` 2.000, `e` 700, `p` 700, `v` 300, Send 300. Anulado: por_repartir −1.300 · iva +300 · ingresos_send +1.000, y `comision_agencia` conserva los 700.

`g` es lo que gana el agente en recargas y retiros, calculado sobre el importe. Los movimientos de importe cero no se escriben.

**Anulación de un envío.** No es un inverso: es un asiento propio, enlazado con el de creación, que devuelve el importe y reparte la comisión. Nunca toca `comision_agencia` ni `comision_master`, así que no puede fallar porque el master ya la recogiera.

**Devolver comisión.** Es un segundo asiento, en la misma transacción que la anulación. `e1 + e2 + e3 = e`: se toma primero de `comision_agencia` de la agencia de origen, después de `comision_master` y por último de `master`, cada una hasta su saldo. Lo apartado en `reembolsos_reservados` no se toca. Si no llegan a `e`, se revierte toda la transacción, también la anulación, y la alerta se crea en otra. Las cuentas se bloquean antes de repartir, en orden de id. En un envío de la app `e` es 0. Entre los dos asientos, `ingresos_send` queda en `−v`: Send pone el IVA, que no se toca, y la cuenta puede quedar en negativo.

Ejemplo con 100.000: el cliente recibe 102.000; 700 salen de la red de quien envió y 1.300 de Send, que acababa de recibir 1.000. Send pierde los 300 del IVA.

**Ganancias.** Reinvertir o retirar solo se permite hasta el saldo de `ingresos_send`, aunque la cuenta admita negativos por otras causas. Se comprueba con la cuenta bloqueada.

**Recargas y recogidas.** Anular una recarga pendiente solo cambia su estado: aún no hay asiento que invertir. Una vez aceptada ya no se anula. Al aceptarla se comprueba de nuevo el saldo de origen.

**Reembolsos.** La reserva es siempre del mismo master que pide. Aprobar nunca falla por saldo: el importe ya está apartado. Cada reembolso tiene el asiento de petición y, como mucho, uno más: el de aprobación o el inverso. Una restricción única lo garantiza. Confirmar y revisar no mueven dinero.

Pedir, tomar y cambiar la cuenta bancaria bloquean primero la fila del master. Así, ningún reembolso se toma con una cuenta que se está cambiando.

**Liquidación de un master.** No tiene asientos propios. Concentrar usa, con la central como autora, los de «recarga de master» (solo las ya verificadas), «retirada de saldo», «recoger comisión» y «comisión a saldo»; devolver usa los de «reembolso». La baja definitiva bloquea la fila del master, las de sus agencias y todas sus cuentas, y comprueba que están a cero:
- `master`, `comision_master` y `reembolsos_reservados` del master;
- `agente` y `comision_agencia` de cada agencia suya;
- ninguna recarga ni reembolso sin terminar.

## Invariantes
1. La suma de todos los movimientos es 0.
2. El saldo de cada cuenta es la suma de sus movimientos.
3. `envios_pendientes` es la suma de importes de envíos y retiros pendientes.
4. `por_repartir` es la comisión aún no repartida de esas mismas operaciones.
5. El efectivo de cada caja es su apertura más sus movimientos.
6. `reembolsos_reservados` de cada master es la suma de sus reembolsos y cobros en `pendiente` y `en_proceso`.
7. `salidas_reservadas` es la suma de las salidas de la central en `por_confirmar` y `por_transferir`.
8. `comision_agencia` solo baja hacia `comision_master` de **su** master, o en el asiento de «devolver comisión» de una operación suya, y nunca recibe nada en operaciones de tipo `interno`.
9. En cada operación, lo abonado a comisiones, IVA y Send no supera la comisión cobrada.
10. Todo asiento que sale de `banco_respaldo` tiene una entrada verificada con el mismo importe. Todo el que llega tiene una salida con número y justificante.
11. `tesoreria_central` solo sube desde `ingresos_send` o `banco_respaldo`, y solo baja hacia el master de la empresa, `salidas_reservadas` o su inverso.
12. Un master `desactivada` tiene a cero todas sus cuentas y las de sus agencias.

`pnpm libro:verificar` comprueba los doce. Se ejecuta en las pruebas, cada noche y antes de cada despliegue.
