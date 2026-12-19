# 2. Reglas de negocio

## Roles y permisos

| Permiso | Superadmin | Gestor | Cajera central | Contable |
|---|---|---|---|---|
| Ver operaciones e informes | Sí | Sí | Sí | Sí |
| Anular operaciones | Sí | Sí | No | No |
| Recargar agentes, anular sus recargas pendientes y tomar, confirmar, revisar, aprobar o rechazar reembolsos | Sí | No | Sí | No |
| Reasignar un reembolso en proceso | Sí | No | No | No |
| Crear y desactivar agentes | Sí | Sí | No | No |
| Pedir y confirmar la cuenta bancaria de un agente | Sí | Sí | No | No |
| Bloquear y desbloquear agentes, y confirmar cambios de su teléfono de acceso | Sí | Sí | No | No |
| Volver a activar a un agente dado de baja | Sí | No | No | No |
| Bloquear clientes | Sí | Sí | No | No |
| Proponer comisiones | Sí | Sí | No | No |
| Aprobar comisiones | Sí | No | No | No |
| Gestionar usuarios y roles | Sí | No | No | No |

Claves usadas en el contrato (`x-permiso`), en el mismo orden: `operaciones.ver`, `operaciones.anular`, `agencias.recargar`, `agencias.gestionar`, `clientes.bloquear`, `tarifas.proponer`, `tarifas.aprobar`, `usuarios.gestionar`. Además, `configuracion.cambiar` (productos y límites) y `reembolsos.reasignar` solo para superadmin, y `auditoria.ver` para superadmin y contable.

Los agentes solo ven y operan su agencia. Los clientes solo ven lo suyo.

### Acciones que necesitan a dos personas
Una persona lo pide y otra, con el permiso indicado, lo confirma. Hasta entonces no cambia nada. Se puede rechazar con motivo.

| Acción | Permiso de quien pide | Permiso de quien confirma |
|---|---|---|
| Proponer y aprobar una tarifa | `tarifas.proponer` | `tarifas.aprobar` |
| Cambiar el teléfono de acceso de un agente | `agencias.gestionar` | `agencias.gestionar` |
| Registrar o cambiar la cuenta bancaria de una agencia | `agencias.gestionar` | `agencias.gestionar` |
| Transferir un reembolso grande (quien pide es quien lo tomó) | `agencias.recargar` | `agencias.recargar` |
| Cambiar el teléfono de acceso de alguien de la central | `usuarios.gestionar` | `usuarios.gestionar` |
| Crear un superadmin o ascender a alguien a superadmin | `usuarios.gestionar` | `usuarios.gestionar` |
| Restablecer el acceso de un superadmin | `usuarios.gestionar` | `usuarios.gestionar` |

**Quién puede confirmar.** Se comprueba en el momento de confirmar, dentro de la transacción:
1. Es distinta de quien lo pidió y de la persona afectada.
2. Ninguna de las dos creó, ascendió, restableció ni cambió el teléfono de la otra en los últimos 30 días, en cualquier sentido.
3. Su cuenta tiene al menos 30 días, salvo las que creó el comando del servidor. A estas sí se les aplica la regla 2.

Si fallan la 2 o la 3, se responde `SIN_PERMISO` con `detalle.motivo = "relacion_reciente"`.

- Cambiar el rol de alguien cuenta como ascenderlo.
- Si ese cambio previo también necesitó a dos personas, cuentan las dos.
- Rechazar no exige las reglas 2 y 3: no cambia nada.
- Cada acción resuelta deja **una** entrada de auditoría con ambas personas y aparece en el informe de aprobaciones. Cada una aprobada, y cada intento rechazado por `relacion_reciente`, crea una alerta.

En la apertura pueden confirmar los superadmins creados con el comando del servidor. Las demás cuentas, al cumplir 30 días.

Detalle y riesgo que queda en `docs/06-seguridad.md`.

## Teléfonos
- `telefonoPublico` de una agencia: se muestra a los clientes. Lo cambia quien tenga `agencias.gestionar`.
- `telefonoAcceso`: sirve para entrar, recuperar la cuenta y recibir avisos de seguridad. **Es único entre todas las cuentas:** central, agentes y clientes. Si ya lo usa otra, se responde `TELEFONO_EN_USO`.

## Estado de una cuenta
Vale para agentes y personal de la central.

| Estado | Significado |
|---|---|
| `invitada` | Aún no se ha activado, o se restableció su acceso |
| `activa` | Uso normal |
| `bloqueada` | No puede entrar por un tiempo (automático) o hasta que la central lo quite (manual). Sus datos y su saldo no cambian |
| `desactivada` | Baja. No entra ni puede operar. Solo la revierte un superadmin |

| | Automático | Manual |
|---|---|---|
| Quién lo pone | El sistema, tras 10 fallos seguidos | Una persona, con motivo y sesión reforzada |
| Duración | 15 minutos. Se duplica en cada repetición, hasta 24 horas. Nunca es indefinido | Sin plazo, hasta que alguien lo quite |
| Sesiones abiertas | Siguen abiertas | Se cierran |
| Dispositivos reconocidos de la cuenta | Pueden seguir entrando | Tampoco entran |
| Aviso | SMS al titular y alerta | Auditoría |

- Cuentan juntos los fallos de contraseña y de segundo factor. Vuelven a cero al completar una entrada.
- Los fallos desde un dispositivo reconocido se cuentan aparte y solo bloquean ese dispositivo, con las mismas duraciones.
- La duración vuelve a 15 minutos tras 24 horas sin fallos (valor provisional).
- Un bloqueo manual sustituye al automático. El automático termina solo.
- El bloqueo automático es para agentes y personal. Los límites de intentos por IP, para todos.

**Desbloqueo a mano:** a un agente, quien tenga `agencias.gestionar`; al personal, quien tenga `usuarios.gestionar`. Siempre con sesión reforzada y motivo, y nunca uno mismo. Recuperar la contraseña no quita un bloqueo.

El bloqueo del PIN es distinto: solo impide confirmar operaciones y se rige por `docs/06-seguridad.md`.

## Tipos de agente
`financiado`, `capital_propio`, `interno`. El tipo determina su parte de la comisión.

## Operaciones
Tipos: `envio_agencia`, `envio_app`, `recarga_monedero`, `retiro_monedero`, `recarga_agente`, `reembolso_agente`, `cobro_comision`.

Estados de un envío, recarga o retiro. Una recarga de agente usa los mismos, y `pagada` se muestra como `aceptada`. Los del reembolso se describen en su apartado:

```
pendiente ──> pagada
    ├───────> anulada
    └───────> caducada   (solo recargas: no han movido dinero)
```

Un estado final no cambia nunca. Las transiciones se hacen con una condición sobre el estado actual dentro de la transacción.

### Envío en agencia
1. El agente registra remitente (teléfono, nombre, documento), destinatario (teléfono, nombre, ciudad) e importe.
2. Paga el cliente en efectivo: importe + comisión.
3. Requisitos: agencia activa, producto activo, caja abierta, saldo del agente ≥ importe + comisión, PIN correcto.
4. Se genera una **referencia** pública y un **código de cobro** secreto.

### Pago de un envío
1. Requiere código de cobro **e** importe. El error no dice cuál falla.
2. Solo en una agencia de la ciudad de cobro.
3. **La agencia que creó el envío no puede pagarlo.**
4. El agente comprueba y registra el documento, confirma que coincide, entrega el efectivo e introduce su PIN.
5. Requiere caja abierta con efectivo suficiente.

### Envío desde la app
Igual, pero se paga con saldo del monedero y PIN del cliente. Requiere cuenta verificada.

### Recarga del monedero
El cliente genera un código sin mover dinero. La agencia verifica el documento, recibe el efectivo y confirma: baja el saldo del agente y sube el del cliente. La primera recarga verifica la cuenta. Caduca a las 24 horas.

### Retiro del monedero
Al crear el código se **reserva** el importe y su comisión. La agencia paga y recupera saldo. Si se anula, vuelve todo al cliente.

### Recarga de un agente
La central registra importe y número del ingreso bancario (único). El agente **acepta** en su app; solo entonces sube su saldo. Se acepta una sola vez.

**Anular una recarga de agente.** Solo mientras el agente no la ha aceptado. La anula quien tiene el permiso `agencias.recargar`, con motivo y sesión reforzada, y únicamente desde la ruta de recargas: la anulación general de operaciones la rechaza. No mueve dinero, porque el saldo aún no había subido. Si el agente la acepta a la vez, gana la primera que bloquee la operación y la otra recibe `ESTADO_NO_VALIDO`.

El número de ingreso es único entre las recargas no anuladas. Al anular una, puede usarse de nuevo, por ejemplo para corregir el importe. La recarga anulada y la auditoría conservan el historial.

### Cobro de comisión
El agente pasa su comisión ganada a su saldo.

### Reembolso de un agente
El agente cambia saldo por una **transferencia bancaria**. No se paga en efectivo ni por otro medio.

**Cuenta bancaria.** Cada agencia tiene una sola: banco, titular y número.
- Registrarla o cambiarla necesita a dos personas. Al aplicarse, avisa por SMS al agente, con los últimos 4.
- Todos ven solo los últimos 4 del número, salvo quien tiene tomado un reembolso suyo.
- Los reembolsos solo se transfieren a esa cuenta. Sin ella no se pueden pedir: `SIN_CUENTA_BANCARIA`.

```
pendiente ──> en_proceso ──> aprobado
    │              └───────> rechazado
    ├───────> rechazado
    └───────> anulado   (por el agente)
```

1. **Pedir.** El importe sale del saldo del agente y queda reservado. Si no alcanza, `SALDO_INSUFICIENTE` y no se crea nada.
2. **Tomar.** Quien va a transferir lo toma **antes** de ir al banco, con sesión reforzada, y recibe la cuenta de destino completa. Solo una persona puede tomarlo. Desde ese momento el agente ya no puede anularlo.
3. **Confirmar, si es grande.** Si el importe es igual o mayor que el parámetro `reembolso_confirmacion_desde` (provisional: 1.000.000 XAF), otra persona lo confirma **antes** de transferir, con las reglas de dos personas. El límite se fija al tomarlo: cambiar el parámetro después no le afecta. Si no lo ve correcto, no lo confirma y quien lo tomó lo rechaza.
4. **Aprobar.** Solo quien lo tomó, con el número de la transferencia y confirmando que fue a la cuenta de destino. No puede fallar por saldo.
5. **Rechazar.** Con motivo; el importe vuelve al saldo del agente. Si está `pendiente`, cualquiera con `agencias.recargar`. Si está `en_proceso`, solo quien lo tomó y confirmando expresamente que no transfirió el dinero.
6. **Anular.** El agente, solo mientras está `pendiente`. El importe vuelve a su saldo.

**Reasignar.** Si quien lo tomó no está disponible, un superadmin se lo asigna a otra persona activa con `agencias.recargar`, con motivo y sesión reforzada. Nunca a sí mismo si fue quien lo pidió o lo tomó en algún momento. **Antes de transferir, la persona nueva comprueba en el banco que no se hizo ya.** Si el importe necesita confirmación, hace falta otra nueva.

**Si cambia la cuenta bancaria** con reembolsos en `pendiente` o `en_proceso`, quedan bloqueados para la central. Solo se pueden reasignar, o anular por el agente si siguen en `pendiente`. Alguien con `agencias.recargar` lo comprueba en el banco y los desbloquea, con motivo y sesión reforzada:
- `pendiente`, o `en_proceso` sin transferir: el destino pasa a ser la cuenta nueva. Si el importe necesita confirmación, hace falta otra nueva.
- `en_proceso` ya transferido: conserva la cuenta anterior como destino y se aprueba con ella.

**Conciliación diaria.** La contable tiene un informe con todos los reembolsos del periodo, su cuenta de destino con los últimos 4, quién los tomó, confirmó y resolvió, y el total aprobado, para compararlo con el extracto del banco.

**48 horas en `en_proceso`** sin resolver crean una alerta. No se libera solo, porque la transferencia podría estar hecha. Reasignarlo no reinicia el plazo.

Aprobar, rechazar, anular y reasignar a la vez: gana la primera que bloquee la operación, y la otra recibe `ESTADO_NO_VALIDO` o `SIN_PERMISO`. La anulación general de operaciones rechaza los reembolsos.

### Anulación
- Solo en estado `pendiente`. Se devuelven importe y comisión completos.
- Las recargas y los reembolsos de agente siguen sus propias reglas, descritas arriba.
- Cliente: sus propias operaciones. Agente: envíos de su agencia durante 30 minutos. Después, gestor o superadmin con motivo.
- En un envío en agencia, el efectivo lo devuelve la agencia de origen. Si anula la central, queda una tarea de devolución pendiente para esa agencia, y el efectivo no sale de la caja hasta que la confirme.

## Comisiones
Valores iniciales: `config/comisiones-iniciales.json`. Casos de prueba: `config/casos-comisiones.json`.

**Configurable en Administración, sin publicar código:** tramos (hasta, tarifa de agencia, tarifa de app), porcentaje para calcular la app, parte del agente por tipo al enviar y al pagar, parte de quien paga un envío de la app, porcentajes de recarga y retiro, IVA y coste de SMS.

### Cálculo
- El tramo es el primero cuyo `hasta` sea ≥ importe. Importe mínimo: 1.000 XAF. El último tramo es el máximo en agencia.
- Valores iniciales de la app: 40 % de la tarifa de agencia, redondeado a 50 XAF. Cada tramo puede ajustarse a mano.
- Parte del agente: `floor(comisión × porcentaje)`.
- IVA: `round(comisión × IVA)`, con la mitad hacia arriba.
- **Send recibe siempre el resto**, para que la suma sea exacta.
- Todo con enteros; los porcentajes se guardan en puntos básicos (30 % = 3000).

Ejemplo, envío de 100.000 en agencia, ambos financiados: comisión 2.000 → envía 600, paga 600, IVA 300, Send 500.
Ejemplo, 100.000 desde la app: comisión 800 → paga 400, IVA 120, Send 280.

El tipo del agente que **envía** se fija al crear. El del que **paga**, al pagar, con los porcentajes de la versión guardada en la operación.

### Versiones
- Estados: `borrador` → `propuesta` → `aprobada` → `vigente` → `sustituida`. También `rechazada`.
- Requiere motivo y fecha de entrada en vigor.
- **Quien propone no puede aprobar.** Es una acción de dos personas, con las reglas de «Roles y permisos».
- Validaciones: tramos crecientes y sin huecos, importes enteros no negativos, porcentajes de 0 a 100, y la suma del mayor porcentaje de envío, el mayor de pago y el IVA ≤ 100 %. Lo mismo para la app.
- Aviso, sin bloquear, si lo que queda para Send no cubre los SMS.

## Límites iniciales

| Límite | Valor |
|---|---|
| Importe mínimo de envío | 1.000 XAF |
| Importe máximo en agencia | 2.000.000 XAF |
| Importe máximo desde la app | 500.000 XAF |
| Saldo máximo del cliente | 500.000 XAF |
| Aviso de saldo bajo del cliente | 10.000 XAF |
| Aviso de saldo bajo del agente | 100.000 XAF |
| Reembolso que necesita confirmación, desde | 1.000.000 XAF |

Son configurables. Los topes legales están pendientes de confirmar.

## SMS
- Verificación del teléfono al crear la cuenta, acceso desde un dispositivo nuevo, recuperación y cambio de teléfono.
- Activación de cuentas de agentes y personal, también tras restablecer el acceso.
- Aviso al titular cuando se usa uno de sus códigos de recuperación y cuando su cuenta se bloquea sola.
- Aviso al agente al registrar o cambiar su cuenta bancaria.
- Cambio del teléfono de acceso: código al número nuevo y aviso al anterior.
- Avisos de envío, cobro, recarga, retiro y anulación.
- **El SMS al destinatario no lleva el código de cobro.** Solo lo recibe quien envía, en pantalla, en el recibo o, si lo pide, por SMS.
- Nunca se envían contraseñas ni PIN.

## Alertas
Saldo bajo de agente, envíos sin cobrar desde hace más de 30 días, PIN bloqueados, operaciones en ráfaga, diferencia en un cierre de caja, SMS fallidos, libro descuadrado, código de recuperación usado, cuenta bloqueada por fallos, reembolso con más de 48 horas en proceso o bloqueado por un cambio de cuenta bancaria, uso del comando del servidor, y acción de dos personas aprobada o intentada con una relación reciente.
