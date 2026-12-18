# 2. Reglas de negocio

## Roles y permisos

| Permiso | Superadmin | Gestor | Cajera central | Contable |
|---|---|---|---|---|
| Ver operaciones e informes | Sí | Sí | Sí | Sí |
| Anular operaciones | Sí | Sí | No | No |
| Recargar agentes, anular sus recargas pendientes y aprobar reembolsos | Sí | No | Sí | No |
| Crear y desactivar agentes | Sí | Sí | No | No |
| Bloquear y desbloquear agentes, y confirmar cambios de su teléfono de acceso | Sí | Sí | No | No |
| Volver a activar a un agente dado de baja | Sí | No | No | No |
| Bloquear clientes | Sí | Sí | No | No |
| Proponer comisiones | Sí | Sí | No | No |
| Aprobar comisiones | Sí | No | No | No |
| Gestionar usuarios y roles | Sí | No | No | No |

Claves usadas en el contrato (`x-permiso`), en el mismo orden: `operaciones.ver`, `operaciones.anular`, `agencias.recargar`, `agencias.gestionar`, `clientes.bloquear`, `tarifas.proponer`, `tarifas.aprobar`, `usuarios.gestionar`. Además, `configuracion.cambiar` (productos y límites) solo para superadmin, y `auditoria.ver` para superadmin y contable.

Los agentes solo ven y operan su agencia. Los clientes solo ven lo suyo.

### Acciones que necesitan a dos personas
Una persona lo pide y otra, con el mismo permiso, lo confirma. Quien confirma nunca es quien lo pidió ni la persona afectada. Hasta entonces no cambia nada. Se puede rechazar con motivo.

| Acción | Permiso de ambas |
|---|---|
| Cambiar el teléfono de acceso de un agente | `agencias.gestionar` |
| Cambiar el teléfono de acceso de alguien de la central | `usuarios.gestionar` |
| Crear un superadmin o ascender a alguien a superadmin | `usuarios.gestionar` |
| Restablecer el acceso de un superadmin | `usuarios.gestionar` |

Detalle en `docs/06-seguridad.md`.

## Teléfonos
- `telefonoPublico` de una agencia: se muestra a los clientes. Lo cambia quien tenga `agencias.gestionar`.
- `telefonoAcceso`: sirve para entrar, recuperar la cuenta y recibir avisos de seguridad. **Es único entre todas las cuentas:** central, agentes y clientes. Si ya lo usa otra, se responde `TELEFONO_EN_USO`.

## Estado de una cuenta
Vale para agentes y personal de la central.

| Estado | Significado |
|---|---|
| `invitada` | Aún no se ha activado, o se restableció su acceso |
| `activa` | Uso normal |
| `bloqueada` | No entra y sus sesiones se cierran. Sus datos y su saldo no cambian |
| `desactivada` | Baja. No entra ni puede operar. Solo la revierte un superadmin |

**Bloqueo automático:** 10 intentos fallidos seguidos de contraseña o de segundo factor. Cuentan juntos y vuelven a cero al completar una entrada. Se guarda el motivo.
**Bloqueo manual:** la central bloquea con motivo y sesión reforzada. Queda en la auditoría.
**Desbloqueo:** a un agente, quien tenga `agencias.gestionar`; al personal, quien tenga `usuarios.gestionar`. Siempre con sesión reforzada y motivo, y nunca uno mismo. Recuperar la contraseña no quita un bloqueo.

El bloqueo del PIN es distinto: solo impide confirmar operaciones y se rige por `docs/06-seguridad.md`.

## Tipos de agente
`financiado`, `capital_propio`, `interno`. El tipo determina su parte de la comisión.

## Operaciones
Tipos: `envio_agencia`, `envio_app`, `recarga_monedero`, `retiro_monedero`, `recarga_agente`, `reembolso_agente`, `cobro_comision`.

Estados de un envío, recarga o retiro. Una recarga de agente usa los mismos, y `pagada` se muestra como `aceptada`:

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

### Cobro de comisión y reembolso
El agente pasa su comisión ganada a su saldo. Puede pedir el reembolso de saldo; la central lo aprueba con el número de la transferencia.

### Anulación
- Solo en estado `pendiente`. Se devuelven importe y comisión completos.
- Las recargas de agente siguen sus propias reglas, descritas arriba.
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
- **Quien propone no puede aprobar.** Tampoco puede aprobar una cuenta que esa persona creó, ascendió o restableció en los últimos 30 días, contados hasta el momento de aprobar.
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

Son configurables. Los topes legales están pendientes de confirmar.

## SMS
- Verificación del teléfono al crear la cuenta, acceso desde un dispositivo nuevo, recuperación y cambio de teléfono.
- Activación de cuentas de agentes y personal, también tras restablecer el acceso.
- Aviso al titular cuando se usa uno de sus códigos de recuperación.
- Cambio del teléfono de acceso: código al número nuevo y aviso al anterior.
- Avisos de envío, cobro, recarga, retiro y anulación.
- **El SMS al destinatario no lleva el código de cobro.** Solo lo recibe quien envía, en pantalla, en el recibo o, si lo pide, por SMS.
- Nunca se envían contraseñas ni PIN.

## Alertas
Saldo bajo de agente, envíos sin cobrar desde hace más de 30 días, PIN bloqueados, operaciones en ráfaga, diferencia en un cierre de caja, SMS fallidos, libro descuadrado, código de recuperación usado.
