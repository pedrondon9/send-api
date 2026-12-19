# 4. Datos y asientos

## Convenciones
- Ids UUID generados por el servidor. Fechas `timestamptz` en UTC; se muestran en `Africa/Malabo`.
- «Hoy», en informes y cajas, es el día civil de `Africa/Malabo`.
- Importes `bigint` en XAF. Porcentajes `integer` en puntos básicos.
- Teléfonos en formato E.164 (`+240…`).

## Tablas principales

**Identidad:** `usuario` (tipo cliente, agente o central; `telefono_acceso`; nombre de usuario en la central; hash de contraseña, estado, fallos seguidos, creado_por, creado_con_comando), `rol`, `usuario_rol`, `credencial_pin` (hash, fallos, bloqueado_hasta), `segundo_factor`, `codigo_recuperacion` (hash, usado_en), `invitacion` (usuario, hash del enlace, caducidad, usada_en, anulada_en), `restablecimiento_acceso`, `nombramiento` (alta o ascenso a superadmin) y `cambio_telefono` (número anterior y nuevo, comprobado_en), las tres con persona afectada, motivo, estado, solicitado_por, confirmado_por, rechazado_por, motivo de rechazo y caducidad, `vinculo_cuentas` (autor, cuenta afectada, tipo: creación, cambio de rol, restablecimiento o teléfono, fecha; solo se añade), `usuario_bloqueo` (origen, motivo, autor, desde, hasta, dispositivo si solo afecta a uno), `intento_acceso` (contadores por IP, por cuenta e IP y por dispositivo), `dispositivo` (usuario, hash de su identificador, reconocido_hasta), `sesion` (hash del token, caducidad), `codigo_verificacion` (hash, propósito, intentos, caducidad).

**Personas:** `cliente` (usuario, nombre, verificado_en, bloqueado), `documento` (tipo, número cifrado, huella HMAC para buscar, últimos 4), `persona_ocasional` (remitentes y destinatarios sin cuenta).

**Agencias:** `ciudad`, `agencia` (nombre, ciudad, dirección, horario, `telefono_publico`, tipo, estado, `master_id` opcional), `agencia_usuario`, `cuenta_bancaria` (agencia, banco, titular, número cifrado, últimos 4, vigente; no se edita, se añade otra), `cambio_cuenta_bancaria` (agencia, cuenta nueva, motivo, estado, solicitado_por, confirmado_por, rechazado_por, caducidad).

**Tarifas:** `tarifa_version` (estado, motivo, propuesta_por, aprobada_por, vigente_desde, porcentajes), `tarifa_tramo` (hasta, agencia, app).

**Operaciones:** `operacion` (referencia única, tipo, estado, importe, comisión, tarifa_version, agencia_origen, tipo_agente_origen, agencia_pago, ciudad_cobro, remitente, destinatario, cliente, creada_por, pagada_por, fechas), `operacion_codigo` (huella HMAC única, código cifrado, intentos), `anulacion` (motivo, autor, devolución de efectivo confirmada_en), `recarga_agente` (operación, número de ingreso, aceptada_en, anulada_en, anulada_por, motivo de anulación), `reembolso_agente` (operación, estado, tomado_por, tomado_en, cuenta_bancaria de destino, en_revision, requiere_confirmacion, confirmado_por, confirmado_en, transferencia, sin_transferencia, motivo de rechazo, resuelto_por, resuelto_en), `reembolso_toma` (reembolso, persona, asignado_por, motivo, fecha; solo se añade), `idempotencia` (usuario, clave, huella, estado `en_curso` o `completada`, intento, código HTTP, respuesta cifrada, reservada_en, caduca_en).

**Libro:** `cuenta` (tipo, titular, saldo, versión), `asiento` (operación, tipo, asiento_inverso_de), `movimiento` (asiento, cuenta, importe con signo).

**Caja:** `caja_sesion` (agencia, usuario, apertura, cierre, contado, diferencia), `caja_movimiento` (importe con signo, operación, motivo).

**Resto:** `mensaje_salida`, `producto`, `parametro`, `alerta`, `auditoria` (con `segunda_persona` en las acciones de dos personas).

**Respuestas de idempotencia.** Pueden contener códigos de cobro. Se guardan cifradas con la clave de datos, nunca incluyen un enlace de invitación y un trabajo periódico las borra, junto con su clave, a las 24 horas.

## Restricciones en la base
- `movimiento.importe <> 0`.
- Un disparador diferido comprueba al confirmar que cada asiento suma cero y tiene al menos dos movimientos.
- `cuenta.saldo >= 0` en cuentas de cliente, agente, reembolsos reservados, envíos pendientes, por repartir y comisión de agente.
- `UPDATE` y `DELETE` denegados en `asiento`, `movimiento` y `auditoria` para el usuario de la aplicación.
- Índices únicos: `referencia`, huella del código pendiente, `(usuario, clave)` de idempotencia, un solo asiento de cada tipo por operación, una sola caja abierta por usuario, una sola tarifa vigente.
- Número de ingreso: índice único parcial en `recarga_agente`, solo donde `anulada_en` es nulo.
- `telefono_acceso`: índice único en `usuario`, común a central, agentes y clientes.
- Una sola invitación vigente, un solo bloqueo abierto y una sola petición pendiente de cada tipo por usuario.
- `CHECK` en `restablecimiento_acceso`, `nombramiento` y `cambio_telefono`: quien lo pide y quien lo confirma son distintos entre sí y distintos de la persona afectada.
- Una sola `cuenta_bancaria` vigente por agencia.
- `CHECK` en `cambio_cuenta_bancaria` y `reembolso_agente`: quien pide o toma y quien confirma son distintos.
- `CHECK` en `reembolso_agente`: un `aprobado` no está en revisión, y si requiere confirmación tiene `confirmado_por`.
- `CHECK` en `reembolso_agente`: `en_proceso` y `aprobado` tienen `tomado_por`; `aprobado` tiene transferencia; un rechazo tras tomarlo tiene `sin_transferencia` en verdadero.
- `CHECK` en `usuario_bloqueo`: uno automático tiene siempre `hasta`, 24 horas después como máximo.
- `CHECK` de estados y de que `pagada` tenga agencia, usuario y fecha de pago.

## Cuentas del libro

| Cuenta | Titular |
|---|---|
| `banco_respaldo` | Única. Su saldo es negativo: representa el dinero que hay en el banco |
| `agente` | Una por agencia |
| `reembolsos_reservados` | Una por agencia: saldo apartado para reembolsos sin resolver |
| `cliente` | Una por cliente |
| `envios_pendientes` | Única |
| `por_repartir` | Única: comisión cobrada y aún no repartida |
| `comision_agente` | Una por agencia |
| `iva_por_pagar` | Única |
| `ingresos_send` | Única; puede ser negativa |

**El efectivo no está en el libro.** Se lleva en `caja_movimiento`.

## Asientos
`A` importe, `C` comisión, `e` parte de quien envía, `p` parte de quien paga, `v` IVA.

| Operación | Movimientos | Caja |
|---|---|---|
| Envío en agencia | agente −(A+C) · envios_pendientes +A · comision_agente origen +e · por_repartir +(C−e) | origen +(A+C) |
| Pago de envío en agencia | envios_pendientes −A · agente pago +A · por_repartir −(C−e) · comision_agente pago +p · iva +v · ingresos_send +(C−e−p−v) | pago −A |
| Envío desde la app | cliente −(A+C) · envios_pendientes +A · por_repartir +C | — |
| Pago de envío de la app | envios_pendientes −A · agente pago +A · por_repartir −C · comision_agente pago +p · iva +v · ingresos_send +(C−p−v) | pago −A |
| Recarga de monedero | agente −A · cliente +(A−C) · comision_agente +g · iva +v · ingresos_send +(C−g−v) | +A |
| Retiro: reserva | cliente −(A+C) · envios_pendientes +A · por_repartir +C | — |
| Retiro: pago | envios_pendientes −A · agente +A · por_repartir −C · comision_agente +g · iva +v · ingresos_send +(C−g−v) | −A |
| Recarga de agente, al crearla | Ninguno: aún no mueve dinero | — |
| Recarga de agente, al aceptarla | banco_respaldo −A · agente +A | — |
| Recarga de agente, al anularla pendiente | Ninguno: no hay asiento que invertir | — |
| Reembolso: al pedirlo | agente −A · reembolsos_reservados +A | — |
| Reembolso: al tomarlo o reasignarlo | Ninguno: solo cambia quién lo tiene | — |
| Reembolso: al aprobarlo | reembolsos_reservados −A · banco_respaldo +A | — |
| Reembolso: al rechazarlo o anularlo | reembolsos_reservados −A · agente +A, enlazado como inverso del primero | — |
| Cobro de comisión | comision_agente −A · agente +A | — |
| Anulación de envío o retiro | inverso exacto del asiento de creación | se devuelve el efectivo cobrado |

`g` es lo que gana el agente en recargas y retiros, calculado sobre el importe. Los movimientos de importe cero no se escriben.

**Detalle de la anulación:** si la agencia ya cobró su comisión `e` y su cuenta `comision_agente` no alcanza, la diferencia se toma de su cuenta `agente`. Si tampoco alcanza, la anulación se rechaza con un motivo claro y se crea una alerta. El asiento sigue sumando cero.

**Anular una recarga de agente** solo cambia su estado y guarda motivo, autor y fecha. Escribir un asiento inverso restaría al agente un saldo que nunca recibió. Una vez aceptada ya no se anula.

**Reembolsos.** La reserva es siempre de la misma agencia que pide. Aprobar nunca falla por saldo: el importe ya está apartado. Cada reembolso tiene el asiento de petición y, como mucho, uno más: el de aprobación o el inverso. Una restricción única lo garantiza. Confirmar y revisar no mueven dinero.

Pedir, tomar y cambiar la cuenta bancaria bloquean primero la fila de la agencia. Así, ningún reembolso se toma con una cuenta que se está cambiando.

## Invariantes
1. La suma de todos los movimientos es 0.
2. El saldo de cada cuenta es la suma de sus movimientos.
3. `envios_pendientes` es la suma de importes de envíos y retiros pendientes.
4. `por_repartir` es la comisión aún no repartida de esas mismas operaciones.
5. El efectivo de cada caja es su apertura más sus movimientos.
6. `reembolsos_reservados` de cada agencia es la suma de sus reembolsos en `pendiente` y `en_proceso`.

`pnpm libro:verificar` comprueba los seis. Se ejecuta en las pruebas, cada noche y antes de cada despliegue.
