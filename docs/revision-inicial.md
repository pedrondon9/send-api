# Revisión inicial

Anotaciones hechas al preparar el contrato, antes de la fase 00. **No sustituyen la revisión de la fase 00**, que completará este archivo con el recorrido numérico de las operaciones y el cruce de rutas, tablas y permisos.

## Graves

Ninguna abierta. Resueltas en `1.0.0-borrador.5` (Pedro, 2026-12-19):

| N.º | Problema | Solución |
|---|---|---|
| G1 | El saldo de un reembolso no se reservaba | Se aparta al pedirlo en `reembolsos_reservados` |
| G2 | La doble aprobación se saltaba con una segunda cuenta propia | Regla de los 30 días en los dos sentidos y cuenta con 30 días de antigüedad |
| G3 | Cualquiera podía bloquear cuentas ajenas | Límites por IP, bloqueo temporal y dispositivos reconocidos |
| G4 | Con la reserva, el agente aún podía anular, u otra cajera rechazar o transferir, un reembolso ya transferido | Se toma antes de transferir y solo quien lo tomó lo resuelve |
| G5 | `CUENTA_BLOQUEADA` con la contraseña correcta permitía seguir adivinándola durante un bloqueo automático | Durante el bloqueo no se comprueba: siempre `DEMASIADOS_INTENTOS` |

Resueltas en `1.0.0-borrador.7` (Pedro, 2026-12-19):

| N.º | Problema | Solución |
|---|---|---|
| G6 | Anular un envío cuya comisión ya había recogido el master dejaba sin fondos la devolución | La comisión no se devuelve; lo ganado no se toca |
| G7 | Reinvertir ganancias como recarga normal permitía que una sola persona las pasara a un master cómplice | Las ganancias nunca van a un master: tesorería central con dos personas |
| G8 | Cambiar un master externo a `interno` le habría dado acceso a la tesorería | Solo recarga al master de la empresa, marcado por el servidor y fijo |
| G9 | Retirar ganancias o pagar el IVA sin apartar antes el importe repetía el fallo G1 | Se aparta al pedirlo y se transfiere después de confirmado |

## Menores

Se resuelven en la fase 03.

| N.º | Asunto | Propuesta |
|---|---|---|
| M1 | Un retiro que nadie cobra no caduca: el saldo queda reservado hasta que el cliente lo anule | Tratarlo junto con P9 |
| M2 | Una recarga aceptada con un importe equivocado no tiene corrección propia | Entre master y punto de venta, retirar el saldo. Del banco al master, un reembolso. Documentarlo |
| M3 | No hay rutas para crear ni editar ciudades | Cargarlas con una migración en la versión 1 |
| M4 | `agencia_usuario` admite varios empleados por agencia, pero ninguna ruta los gestiona. Estado, teléfono e invitación son los del titular | Un usuario por agencia en la versión 1 |
| M5 | `POST /yo/contrasena` y `recuperar/completar` aceptan 10 caracteres; agentes y central necesitan 12 | Validarlo según el tipo de cuenta y decirlo en el contrato |
| M6 | Faltan errores en `x-errores`: `PIN_INCORRECTO` y `PIN_BLOQUEADO` en confirmar devolución; `PRODUCTO_INACTIVO`, `CUENTA_SIN_VERIFICAR` y `LIMITE_SUPERADO` en crear retiro | Completarlos en la fase 03 |
| M7 | `POST /monedero/retiros` no lleva `comisionVista`, aunque el retiro puede tener comisión | Añadirla antes de `1.0.0` |
| M8 | Un código TOTP equivocado responde `CODIGO_SMS` | Renombrar el error a uno neutro antes de `1.0.0` |
| M9 | Bloquear o desbloquear a un cliente no lleva `Idempotency-Key` ni segundo factor; a un agente, sí | Igualarlos |
| M10 | El bloqueo automático es para agentes y personal. Los clientes tienen solo los límites por IP y por cuenta e IP | Confirmar si basta |
| M11 | Un teléfono de acceso de una cuenta dada de baja sigue ocupado. Quien deja la empresa no podría ser cliente con ese número, y las operadoras reasignan números | Liberarlo al dar de baja, conservando el histórico |
| M12 | El titular de dos puntos de venta, o un master o agente que quiera ser cliente, necesita dos números | Confirmarlo con el negocio |
| M13 | Un solo superadmin puede bloquear, dar de baja o bajar de rol a todos los demás | Exigir también dos personas |
| M14 | Resuelto en `borrador.5`: alerta `cuenta_bloqueada` | — |
| M15 | Plazos provisionales elegidos sin confirmar: 72 horas para confirmar una petición y 60 segundos para recuperar una clave abandonada | Confirmarlos |
| M16 | El número de transferencia de un reembolso no es único: podría registrarse el mismo en dos | Índice único, como en el número de ingreso |
| M17 | Resuelto en `borrador.6`: una sola cuenta bancaria, registrada con dos personas. Desde `borrador.7` es del master | — |
| M18 | Resuelto en `borrador.6`: segunda persona desde un importe, e informe de conciliación diaria | — |
| M19 | Resuelto en `borrador.6`: las cuentas del comando del servidor confirman desde el primer día | — |
| M20 | Decidido: se mantienen tres superadmins, más el comando del servidor | — |
| M21 | Dos cuentas a las que la misma persona cambió el rol no quedan relacionadas entre sí | Valorar contar también el autor común |
| M22 | Cualquiera con `operaciones.ver` puede cerrar una alerta, también una que hable de su propia acción | Impedir cerrar las alertas propias |
| M23 | El master ve que su reembolso se rechazó, pero no el motivo | Decidir si se le muestra |
| M24 | Al reasignar un reembolso, la comprobación en el banco de quien lo recibe es una norma, no un control | Pedir una confirmación expresa, como al rechazar |
| M25 | El límite de los reembolsos grandes es un parámetro que cambia un solo superadmin. Podría subirlo, tomar un reembolso y aprobarlo solo | Cambiar ese parámetro con dos personas |
| M26 | Quien confirma una cuenta bancaria ve solo los últimos 4, así que no puede detectar un error en el resto | Que escriba el número completo y deba coincidir |
| M27 | El formato del número de cuenta es provisional: de 8 a 34 letras y cifras | Confirmarlo con los bancos |
| M28 | Resuelto en `borrador.8`: el tipo se deduce y no se edita | — |
| M29 | Resuelto en `borrador.8`: dos personas, y la parte de quien envía se revierte | — |
| M30 | Si quien pidió una salida de la central ya confirmada no está disponible, nadie puede transferirla ni rechazarla | Añadir una reasignación, como en los reembolsos |
| M31 | Una retirada de ganancias, un pago de IVA o una devolución de capital no guardan la cuenta bancaria de destino | Registrar las cuentas de destino de Send con dos personas |
| M32 | Resuelto en `borrador.8`: liquidación y baja definitiva | — |
| M33 | Anular una recarga de master ya verificada deja en el banco un dinero sin registrar hasta que se registre de nuevo | Crear una alerta, o no permitir anularla ya verificada |
| M34 | Decidido, para la fase 03 (Pedro, 2026-12-19): un envío pendiente impide la baja definitiva de su master. La central puede anularlo y asignar la devolución a una agencia del master de la empresa | Llevarlo al contrato: agencia de devolución al anular y al devolver la comisión, documento del remitente al confirmar la devolución, gravedad de la alerta, y `Liquidacion`, que aún dice que los envíos no impiden la baja. En `docs/04`: el abono va al `agente` de la agencia asignada, y la baja comprueba también los envíos. Añadir las pruebas a las fases 07 y 09 |
