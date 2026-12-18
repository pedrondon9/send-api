# 4. Datos y asientos

## Convenciones
- Ids UUID generados por el servidor. Fechas `timestamptz` en UTC; se muestran en `Africa/Malabo`.
- «Hoy», en informes y cajas, es el día civil de `Africa/Malabo`.
- Importes `bigint` en XAF. Porcentajes `integer` en puntos básicos.
- Teléfonos en formato E.164 (`+240…`).

## Tablas principales

**Identidad:** `usuario` (tipo cliente, agente o central; teléfono o usuario, hash de contraseña, estado), `rol`, `usuario_rol`, `credencial_pin` (hash, fallos, bloqueado_hasta), `segundo_factor`, `dispositivo`, `sesion` (hash del token, caducidad), `codigo_verificacion` (hash, propósito, intentos, caducidad).

**Personas:** `cliente` (usuario, nombre, verificado_en, bloqueado), `documento` (tipo, número cifrado, huella HMAC para buscar, últimos 4), `persona_ocasional` (remitentes y destinatarios sin cuenta).

**Agencias:** `ciudad`, `agencia` (nombre, ciudad, dirección, horario, tipo, estado, `master_id` opcional), `agencia_usuario`.

**Tarifas:** `tarifa_version` (estado, motivo, propuesta_por, aprobada_por, vigente_desde, porcentajes), `tarifa_tramo` (hasta, agencia, app).

**Operaciones:** `operacion` (referencia única, tipo, estado, importe, comisión, tarifa_version, agencia_origen, tipo_agente_origen, agencia_pago, ciudad_cobro, remitente, destinatario, cliente, creada_por, pagada_por, fechas), `operacion_codigo` (huella HMAC única, código cifrado, intentos), `anulacion` (motivo, autor, devolución de efectivo confirmada_en), `idempotencia` (usuario, clave, huella del contenido, respuesta).

**Libro:** `cuenta` (tipo, titular, saldo, versión), `asiento` (operación, tipo, asiento_inverso_de), `movimiento` (asiento, cuenta, importe con signo).

**Caja:** `caja_sesion` (agencia, usuario, apertura, cierre, contado, diferencia), `caja_movimiento` (importe con signo, operación, motivo).

**Resto:** `mensaje_salida`, `producto`, `parametro`, `alerta`, `auditoria`.

## Restricciones en la base
- `movimiento.importe <> 0`.
- Un disparador diferido comprueba al confirmar que cada asiento suma cero y tiene al menos dos movimientos.
- `cuenta.saldo >= 0` en cuentas de cliente, agente, envíos pendientes, por repartir y comisión de agente.
- `UPDATE` y `DELETE` denegados en `asiento`, `movimiento` y `auditoria` para el usuario de la aplicación.
- Índices únicos: `referencia`, huella del código pendiente, `(usuario, clave)` de idempotencia, ingreso bancario, un solo asiento de cada tipo por operación, una sola caja abierta por usuario, una sola tarifa vigente.
- `CHECK` de estados y de que `pagada` tenga agencia, usuario y fecha de pago.

## Cuentas del libro

| Cuenta | Titular |
|---|---|
| `banco_respaldo` | Única. Su saldo es negativo: representa el dinero que hay en el banco |
| `agente` | Una por agencia |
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
| Recarga de agente | banco_respaldo −A · agente +A | — |
| Reembolso de agente | agente −A · banco_respaldo +A | — |
| Cobro de comisión | comision_agente −A · agente +A | — |
| Anulación | inverso exacto del asiento de creación | se devuelve el efectivo cobrado |

`g` es lo que gana el agente en recargas y retiros, calculado sobre el importe. Los movimientos de importe cero no se escriben.

**Detalle de la anulación:** si la agencia ya cobró su comisión `e` y su cuenta `comision_agente` no alcanza, la diferencia se toma de su cuenta `agente`. Si tampoco alcanza, la anulación se rechaza con un motivo claro y se crea una alerta. El asiento sigue sumando cero.

## Invariantes
1. La suma de todos los movimientos es 0.
2. El saldo de cada cuenta es la suma de sus movimientos.
3. `envios_pendientes` es la suma de importes de envíos y retiros pendientes.
4. `por_repartir` es la comisión aún no repartida de esas mismas operaciones.
5. El efectivo de cada caja es su apertura más sus movimientos.

`pnpm libro:verificar` comprueba los cinco. Se ejecuta en las pruebas, cada noche y antes de cada despliegue.
