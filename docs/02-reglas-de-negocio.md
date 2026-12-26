# 2. Reglas de negocio

## Roles y permisos

| Permiso | Superadmin | Gestor | Cajera central | Contable |
|---|---|---|---|---|
| Ver operaciones e informes | Sí | Sí | Sí | Sí |
| Anular operaciones, retener envíos de un cliente bloqueado, asignar y autorizar devoluciones de efectivo, y llevar incidencias | Sí | Sí | No | No |
| Registrar, anular y rechazar recargas de masters, y tomar, confirmar, revisar, aprobar o rechazar reembolsos. Devolver fondos a un master de baja | Sí | No | Sí | No |
| Reasignar un reembolso en proceso, o quién transfiere una salida confirmada de la central o de fondos por devolver | Sí | No | No | No |
| Crear y editar masters: límite, bloqueo, teléfono y cuenta bancaria. Recoger su comisión. Compensar reclamaciones o declararlas incobrables. Liquidarlos y darlos de baja | Sí | Sí | No | No |
| Puntos de venta: bloquear por encima del master, dar de baja y cambiar su teléfono de acceso | Sí | Sí | No | No |
| Volver a activar a un punto de venta dado de baja | Sí | No | No | No |
| Subir y ver justificantes, y registrar transferencias devueltas, de las operaciones a las que se tiene acceso | Sí | No | Sí | Sí |
| Verificar operaciones en el banco y confirmar transferencias devueltas | Sí | No | No | Sí |
| Ver la tesorería | Sí | No | No | Sí |
| Retirar o reinvertir ganancias, y aportar o devolver capital | Sí | No | No | Sí |
| Pagar el IVA | Sí | No | No | Sí |
| Bloquear clientes | Sí | Sí | No | No |
| Terminar antes de tiempo una espera tras recuperar el acceso | Sí | Sí | No | No |
| Proponer comisiones | Sí | Sí | No | No |
| Aprobar comisiones | Sí | No | No | No |
| Gestionar usuarios y roles | Sí | No | No | No |

Claves usadas en el contrato (`x-permiso`), en el mismo orden: `operaciones.ver`, `operaciones.anular`, `masters.recargar`, `reembolsos.reasignar`, `masters.gestionar`, `agencias.gestionar` (esta y la reactivación, que además exige ser superadmin), `banco.operar`, `banco.verificar`, `tesoreria.ver`, `ganancias.retirar`, `iva.pagar`, `clientes.bloquear`, `esperas.levantar`, `tarifas.proponer`, `tarifas.aprobar`, `usuarios.gestionar`. Además, `configuracion.cambiar` (productos, límites y plazos) solo para superadmin, y `auditoria.ver` para superadmin y contable.

**Rol `master`.** Trabaja en la app de administración con permisos propios: `red.ver`, `red.gestionar`, `red.saldo` y `red.comisiones`. Nunca dan acceso a otra red ni a funciones de la central, y ningún rol de la central los tiene. El master sale siempre de la sesión. Lo de otra red responde `NO_ENCONTRADO`.

Los puntos de venta solo ven y operan lo suyo. Los clientes, también.

### Acciones que necesitan a dos personas
Una persona lo pide y otra, con el permiso indicado, lo confirma. Hasta entonces no cambia nada. Se puede rechazar con motivo.

| Acción | Permiso de quien pide | Permiso de quien confirma |
|---|---|---|
| Proponer y aprobar una tarifa | `tarifas.proponer` | `tarifas.aprobar` |
| Cambiar el teléfono de acceso de un punto de venta | `agencias.gestionar` | `agencias.gestionar` |
| Cambiar el teléfono de acceso de un master | `masters.gestionar` | `masters.gestionar` |
| Registrar o cambiar la cuenta bancaria de un master | `masters.gestionar` | `masters.gestionar` |
| Devolver la comisión de un envío | `operaciones.anular` | `operaciones.anular` |
| Resolver una incidencia, a favor de quien reclama o de la agencia (quien pide es quien la abrió) | `operaciones.anular` | `operaciones.anular` |
| Registrar una transferencia devuelta por el banco | `banco.operar` | `banco.verificar` |
| Cobrar por compensación una reclamación contra un master, o declararla incobrable | `masters.gestionar` | `masters.gestionar` |
| Devolver fondos a un master de baja | `masters.recargar` | `masters.recargar` |
| Terminar antes de tiempo una espera tras recuperar el acceso | `esperas.levantar` | `esperas.levantar` |
| Cambiar un parámetro protegido (ver «Límites iniciales») | `configuracion.cambiar` | `configuracion.cambiar` |
| Empezar la liquidación de un master | `masters.gestionar` | `masters.gestionar` |
| Dar la baja definitiva a un master | `masters.gestionar` | `masters.gestionar` |
| Transferir un reembolso grande (quien pide es quien lo tomó) | `masters.recargar` | `masters.recargar` |
| Recarga grande de la tesorería al master de la empresa | `masters.recargar` | `masters.recargar` |
| Anular una recarga de master ya verificada o aceptada | `masters.recargar` | `masters.recargar` |
| Reinvertir o retirar ganancias, y aportar o devolver capital | `ganancias.retirar` | `ganancias.retirar` |
| Pagar el IVA | `iva.pagar` | `iva.pagar` |
| Registrar o cambiar una cuenta de destino de Send | `ganancias.retirar`, o `iva.pagar` si es la del IVA | El mismo |
| Verificar una operación en el banco (quien pide es quien la registró, tomó o transfirió) | El de la operación | `banco.verificar` |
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

Las verificaciones bancarias usan las mismas reglas, pero van al informe de conciliación en vez de al de aprobaciones, y no crean una alerta por cada una.

**Alertas propias.** Nadie cierra una alerta que habla de una acción suya: la cierra otra persona con `operaciones.ver` (M22).

En la apertura pueden confirmar los superadmins creados con el comando del servidor. Las demás cuentas, al cumplir 30 días.

Detalle y riesgo que queda en `docs/06-seguridad.md`.

**Los topes se miden por suma.** Para saber si una operación necesita a otra persona, se suman las del mismo tipo hacia el mismo destino en las últimas 24 horas (`dos_personas_ventana_horas`), incluida ella y sin contar las rechazadas ni anuladas. Dividir un importe no evita el control. Si la suma alcanza el tope, la necesita la operación que lo alcanza y las siguientes.
- Reembolsos: lo tomado para ese master. Los de saldo y los cobros de comisión **cuentan juntos**, porque van a la misma cuenta bancaria.
- Recargas de la tesorería: las creadas hacia el master de la empresa.

La suma se calcula con la fila del master bloqueada.

## Teléfonos
- `telefonoPublico` de un punto de venta: se muestra a los clientes. Lo cambia su master o quien tenga `agencias.gestionar`.
- `telefonoAcceso`: sirve para entrar, recuperar la cuenta y recibir avisos de seguridad. **Es único entre todas las cuentas:** central, masters, puntos de venta y clientes. Si ya lo usa otra, se responde `TELEFONO_EN_USO`. El de una cuenta de baja queda libre; para reactivarla tiene que seguir libre.

## PIN y espera tras recuperar el acceso
**Cambiar el PIN exige el PIN actual** y la contraseña. Si se olvidó o está bloqueado:

| De quién | Quién lo desbloquea |
|---|---|
| Punto de venta | Su master, con su propio PIN, o la central con segundo factor |
| Master | La central, con segundo factor |
| Cliente | Él mismo, con su contraseña y un código SMS |

Desbloquear borra el PIN: después se crea uno nuevo.

**Espera.** Tras recuperar la contraseña, desbloquear el PIN o cambiar el teléfono de acceso, las salidas de dinero de esa cuenta quedan en espera 24 horas (`espera_salidas_horas`). Así, quien se haga con el teléfono no puede vaciarla antes de que el titular lo note.

| Cuenta | Qué espera | Qué sigue funcionando |
|---|---|---|
| Master | Reembolsos, cobros de comisión y recargas a puntos de venta | Lo demás |
| Punto de venta | Crear envíos y confirmar recargas de monedero por encima de un total de 200.000 XAF durante la espera, sumando ambos (`espera_envios_tope`), sin contar la comisión | Pagar cobros, sin límite, y lo demás |
| Cliente | Envíos y retiros, por completo. Tampoco se muestra el código de cobro de sus envíos pendientes, solo la referencia | Recargar y anular. Sus envíos pendientes se siguen cobrando |

- No se puede crear una salida nueva, y las ya pedidas no avanzan: un reembolso `pendiente` no se toma, una recarga a un punto de venta no se acepta y un retiro no se paga. Responden `SALIDA_EN_ESPERA`. Un reembolso `en_proceso` sigue su curso, porque la transferencia puede estar hecha.
- Cada uno de esos hechos empieza otra vez las 24 horas. El total de envíos y recargas cuenta desde el primero, y se comprueba con la fila de la agencia bloqueada.
- Se avisa por SMS y en la pantalla de hasta cuándo dura y, en un punto de venta, de cuánto queda.
- La central puede terminarla antes, con motivo y dos personas, si comprueba que fue el titular.
- La espera de un master no afecta al reembolso que pide la central en su liquidación: se puede pedir y tomar. Ese reembolso tiene su propia espera de 72 horas si la cuenta bancaria es reciente.

## Estado de una cuenta
Vale para masters, puntos de venta y personal de la central.

| Estado | Significado |
|---|---|
| `invitada` | Aún no se ha activado, o se restableció su acceso |
| `activa` | Uso normal |
| `bloqueada` | No puede entrar por un tiempo (automático) o hasta que alguien lo quite (manual). Sus datos y su saldo no cambian |
| `en_liquidacion` | Solo un master. No entra ni opera, y toda su red queda bloqueada mientras la central le devuelve su dinero |
| `desactivada` | Baja. No entra ni puede operar. Solo la revierte un superadmin. La de un master es definitiva |

| | Automático | Manual |
|---|---|---|
| Quién lo pone | El sistema, tras 10 fallos seguidos | Una persona, con motivo y sesión reforzada |
| Duración | 15 minutos. Se duplica en cada repetición, hasta 24 horas. Nunca es indefinido | Sin plazo, hasta que alguien lo quite |
| Sesiones abiertas | Siguen abiertas | Se cierran |
| Dispositivos reconocidos de la cuenta | Pueden seguir entrando | Tampoco entran |
| Aviso | SMS al titular y alerta | Auditoría |

- Cuentan juntos los fallos de contraseña y de segundo factor. Vuelven a cero al completar una entrada.
- Los fallos desde un dispositivo reconocido se cuentan aparte y solo bloquean ese dispositivo, con las mismas duraciones.
- La duración vuelve a 15 minutos tras 24 horas sin fallos, contadas desde el fin del último bloqueo.
- Un bloqueo manual sustituye al automático. El automático termina solo.
- El bloqueo automático es para masters, puntos de venta y personal. El de un master no detiene su red. Los límites de intentos por IP, para todos.

**Red de un master.**
- Su master y la central pueden bloquear un punto de venta. Son dos bloqueos distintos: cada uno quita el suyo, y con cualquiera de ellos el punto no opera. El master no puede quitar el de la central.
- **Bloquear a un master a mano detiene toda su red**, sin cambiar el estado propio de cada punto de venta. Al desbloquearlo, cada uno vuelve al suyo. La liquidación y la baja también detienen toda la red, sin vuelta atrás.
- Una red detenida no entra, no opera y sus sesiones se cierran. Sus envíos pendientes se pueden cobrar en otras agencias.

**Desbloqueo a mano:** a un punto de venta, su master o quien tenga `agencias.gestionar`; a un master, quien tenga `masters.gestionar`; al personal, quien tenga `usuarios.gestionar`. Siempre con motivo y nunca uno mismo. Nunca se queda la central sin un superadmin activo. En la central, además, con sesión reforzada. Recuperar la contraseña no quita un bloqueo.

El bloqueo del PIN es distinto: solo impide confirmar operaciones y se rige por `docs/06-seguridad.md`.

## Masters y puntos de venta
Un **master** tiene nombre, titular, teléfono de acceso, límite de puntos de venta, estado y una cuenta bancaria. Gestiona su red: no hace envíos ni toca efectivo.

**Tipos:** `interno` y `capital_propio`. **El tipo no se elige ni se edita:** se deduce de la marca del servidor. El master de la empresa es siempre `interno`; todos los demás, siempre `capital_propio`. El tipo determina su parte de la comisión. La del `interno` es siempre 0 % y no se configura.

- Cada master crea sus puntos de venta, hasta su límite, con invitación y código SMS. Los que están de baja no cuentan; reactivar uno exige que quepa.
- El límite de cualquier master, también el de la empresa, lo cambia una sola persona de la central, con motivo. Queda en la auditoría y crea una alerta.
- **Todo punto de venta pertenece a un único master desde que se crea y nunca cambia.** No hay ruta ni operación para hacerlo, y la base de datos lo impide.
- Un punto de venta no tiene tipo propio: es el de su master.
- El tipo se fija en la operación, con la versión de tarifa: el de quien envía, al crearla; el de quien paga, al pagarla.
- **Master de la empresa.** Hay uno, de tipo `interno`, creado por el comando del servidor. De él cuelgan las agencias propias. Lo gestiona la central y funciona como los demás, salvo que es el único que recibe saldo de la tesorería y no se puede dar de baja. Nace con un límite de 50 puntos de venta.
- Nadie recibe saldo adelantado. Un master solo puede deber a Send lo que este adelantó en una incidencia, y queda como reclamación, fuera del libro.

**Dinero del master**

| Acción | De | A | Cuándo se mueve |
|---|---|---|---|
| Recargar un punto de venta | Su saldo | Punto de venta | Al aceptarla el punto. Antes, el master puede anularla. Si al aceptarla ya no hay saldo, `SALDO_INSUFICIENTE` |
| Retirar saldo de un punto de venta | Punto de venta | Su saldo | Al momento, con motivo y SMS al punto. También si está bloqueado o de baja |
| Recoger comisión, de uno o de todos | Comisión del punto | Comisión del master | Al momento. La central también puede, con motivo |
| Pasar comisión a saldo | Comisión del master | Su saldo | Al momento |
| Cobrar comisión o pedir reembolso de saldo | Comisión o saldo | Su banco | Con el proceso de reembolso |

Pasar saldo entre puntos de venta se hace a través del master. Toda acción con dinero lleva su PIN de 6 cifras e `Idempotency-Key`.

### Baja de un master
```
activa o bloqueada ──> en_liquidacion ──> desactivada (definitiva)
```

1. **Empezar.** Dos personas, con motivo y sesión reforzada. No es posible si alguna agencia de su red tiene devoluciones de efectivo pendientes: antes se entregan o se asignan a otra. El master deja de entrar y de operar, y toda su red queda bloqueada. Se anulan sus recargas a puntos de venta sin aceptar, que no habían movido dinero. Sus envíos pendientes se siguen cobrando en otras agencias.
2. **Concentrar.** La central, con motivo, lleva todo al saldo del master: abona las recargas bancarias ya verificadas, que él ya no puede aceptar; retira el saldo de cada punto de venta; recoge las comisiones, y pasa la comisión del master a su saldo. Nunca toca las devoluciones pendientes ni lo apartado por incidencias. Se puede repetir si después entra algo más.
3. **Devolver.** La central pide el reembolso de todo el saldo a su cuenta bancaria registrada. Sigue el proceso normal, con justificante y verificación bancaria, y no lo puede tomar quien lo pidió. Sin cuenta registrada, antes hay que registrarla. Con una reclamación abierta, antes se compensa o se declara incobrable; con una incidencia sin cubrir, antes se resuelve. Si la cuenta se registró o cambió hace menos de 30 días (`liquidacion_cuenta_reciente_dias`), no se puede tomar hasta 72 horas después de pedirlo (`liquidacion_espera_horas`). Se vuelve a calcular si la cuenta cambia.
4. **Baja definitiva.** Dos personas. Solo con todas sus cuentas y las de sus agencias a cero, sin envíos de su red, devoluciones, incidencias, recargas ni reembolsos pendientes, y con **todas las transferencias que se le hicieron conciliadas**. Una devuelta por el banco cuenta como resuelta cuando su importe ya volvió al master y se transfirió de nuevo. Se comprueba al pedirla y otra vez al confirmarla. Después aún puede abrirse una incidencia o llegar una transferencia devuelta: no reactivan al master. Ver «Incidencia» y «Transferencia devuelta».

**Avisos al master por SMS:** al pedir la liquidación, al confirmarla y al pedir el reembolso.

**Envíos pendientes de una red en liquidación.** Impiden la baja definitiva hasta que se cobren o se anulen. Si uno sigue sin cobrar, la central puede anularlo con las reglas de «Anulación» y asignar la entrega del efectivo a una agencia del master de la empresa. Un envío de más de 30 días sin cobrar ya crea una alerta; si su master está en liquidación, es grave.

## Operaciones
Con clientes: `envio_agencia`, `envio_app`, `recarga_monedero`, `retiro_monedero`.
De la red: `recarga_master`, `recarga_interna`, `recarga_agente`, `retirada_agente`, `recogida_comision`, `comision_a_saldo`, `reembolso_master`, `comision_efectivo`.
De la central: `reinversion`, `aportacion_capital`, `devolucion_capital`, `retirada_ganancias`, `pago_iva`, `devolucion_fondos`, `compensacion_reclamacion`.

Estados de un envío, recarga o retiro. Una recarga a un punto de venta usa los mismos, y `pagada` se muestra como `aceptada`. Los demás se describen en su apartado:

```
pendiente ──> pagada
    ├───────> anulada
    └───────> caducada   (solo recargas: no han movido dinero)
```

Un estado final no cambia nunca. Las transiciones se hacen con una condición sobre el estado actual dentro de la transacción.

### Envío en agencia
1. El agente registra remitente (teléfono, nombre, documento), destinatario (teléfono, nombre, ciudad) e importe.
   - **El teléfono del remitente no puede ser el de acceso de ningún punto de venta, master ni miembro de la central**, en cualquier estado de su cuenta. Se responde `TELEFONO_NO_VALIDO`, sin decir de quién es. Así, el código SMS para anular no llega a quien trabaja en Send. Vale también cuando esa persona envía dinero propio: debe dar otro número.
2. Paga el cliente en efectivo: importe + comisión.
3. Requisitos: agencia activa, producto activo, caja abierta, saldo del agente ≥ importe + comisión, PIN correcto.
4. Se genera una **referencia** pública y un **código de cobro** secreto.

### Pago de un envío
1. Requiere código de cobro **e** importe. El error no dice cuál falla.
2. Solo en una agencia de la ciudad de cobro.
3. **La agencia que creó el envío no puede pagarlo.**
4. El agente comprueba y registra el documento, confirma que coincide, entrega el efectivo e introduce su PIN.
5. Requiere caja abierta con efectivo suficiente.
6. Si la agencia de origen y la que paga son del mismo master, el pago se hace y se crea una alerta: quien envió conoce el código de cobro.

Si el destinatario dice que no cobró un envío pagado, la central abre una incidencia. Ver «Incidencia».

### Envío desde la app
Igual, pero se paga con saldo del monedero y PIN del cliente. Requiere cuenta verificada.

### Recarga del monedero
El cliente genera un código sin mover dinero. La agencia verifica el documento, recibe el efectivo y confirma: baja el saldo del agente y sube el del cliente. La primera recarga verifica la cuenta. Caduca a las 24 horas.

### Retiro del monedero
Al crear el código se **reserva** el importe y su comisión. La agencia paga y recupera saldo. Si se anula antes de pagarse, vuelve todo al cliente: su comisión solo se gana al pagar.

La comisión de recargas y retiros está en «Cálculo».

### Recarga de un master
Sube el saldo del master con un ingreso que hizo en el banco de Send.

```
solicitada ──> registrada ──> verificada ──> aceptada
    └─> rechazada     └─> rechazada (no aparece en el banco)
                  registrada o verificada ──> anulada
```

1. **Solicitar** (opcional): el master indica importe y número de ingreso, y sube el justificante.
2. **Registrar:** la cajera registra el ingreso, o la solicitud del master tal como la envió. Sin justificante no se puede.
3. **Verificar:** otra persona comprueba el ingreso en el banco. Ver «Verificación bancaria».
4. **Aceptar:** el master, con su PIN. **Solo entonces sube el saldo**, una sola vez.

**Anular.** Solo desde la ruta de recargas, con `masters.recargar`, motivo y sesión reforzada. Depende del momento (M33, Pedro, 2026-12-22):
- **Solicitada o registrada, aún sin verificar:** la anula una persona. No mueve dinero.
- **Verificada, sin aceptar:** dos personas. No mueve dinero, pero libera el número del ingreso.
- **Ya aceptada:** dos personas, y se revierte su asiento: `master −A · banco_respaldo +A`. Si el master ya no tiene ese saldo, confirmar responde `SALDO_INSUFICIENTE`, no mueve nada y crea una alerta para que la central lo resuelva.
- Una recarga de la tesorería no pasa por el banco: sin aceptar la anula una persona, y ya aceptada se revierte con dos, hacia `tesoreria_central`.

Si el master la acepta a la vez que se anula, gana la primera que bloquee la operación.

El número de ingreso es único. Ver «Número de operación bancaria». El historial se conserva.

### Tesorería central
Dinero de Send disponible para su propia red. Las ganancias de Send nunca van directamente a ningún master.

| Movimiento | De | A | Condiciones |
|---|---|---|---|
| Reinversión | Ganancias de Send | Tesorería | Dos personas. Hasta el saldo de las ganancias. No pasa por el banco |
| Aportación de capital | Banco | Tesorería | Dos personas, número de ingreso, justificante y verificación |
| Recarga al master de la empresa | Tesorería | Master de la empresa | La acepta. Dos personas si la suma de 24 horas alcanza `recarga_interna_confirmacion_desde` (provisional: 5.000.000 XAF) |
| Devolución de capital | Tesorería | Banco | Salida bancaria |
| Retirada de ganancias | Ganancias de Send | Banco | Salida bancaria. Hasta el saldo de las ganancias |
| Pago de IVA | IVA por pagar | Banco | Salida bancaria |

**A ningún otro master se le recarga desde la tesorería:** solo con su propio ingreso bancario.

**Salida bancaria**, siempre en este orden, para que el dinero no salga sin estar apartado ni confirmado:
1. Una persona la pide. El importe queda apartado.
2. Otra la confirma, viendo completa la cuenta de destino. Hasta entonces no se transfiere. Sin confirmar, caduca a las 72 horas y se devuelve lo apartado.
3. **Transfiere quien la confirmó, nunca quien la pidió**, y registra el número y el justificante. Así hay un solo responsable y no se transfiere dos veces.
4. Otra persona, que no la pidió ni la transfirió, la concilia con el banco y comprueba que fue a la cuenta de destino.

Se puede rechazar antes de transferir. Ya confirmada, solo quien la confirmó y declarando que no transfirió.

**Cuentas de destino de Send.** Una retirada de ganancias, un pago de IVA o una devolución de capital solo van a una cuenta registrada antes para ese fin: banco, titular y número.
- Registrarla o cambiarla es una acción de dos personas. Quien confirma escribe el número completo, como en «Cuenta bancaria» de un master.
- La salida guarda su cuenta al pedirla. Si esa cuenta deja de estar vigente antes de confirmarla, no se puede confirmar: se rechaza y se pide otra.
- El número completo lo ven solo quien puede confirmar la salida, quien la transfiere y quien la concilia. Los demás, los últimos 4.

### Justificantes
Toda entrada o salida con el banco exige su número y **al menos un justificante**: recarga de master, aportación, reembolso, cobro de comisión, retirada de ganancias, pago de IVA y devolución de capital. Sin él no se registra ni se aprueba.

- JPG, PNG o PDF, hasta 10 MB y 5 por operación.
- No se borran ni se sustituyen. Se puede añadir otro, con motivo.
- Si el mismo archivo aparece en otra operación, se crea una alerta y quien verifica lo ve.

### Número de operación bancaria
- **Entradas:** único entre todas, sean recargas de master, aportaciones o transferencias devueltas. Una rechazada, anulada, caducada o que no aparece en el banco lo deja libre.
- **Salidas:** único entre todas, sean reembolsos, cobros de comisión, retiradas, pagos de IVA, devoluciones de capital o de fondos. Nunca queda libre, tampoco si el banco la devuelve.
- Una entrada y una salida sí pueden coincidir.
- Se compara sin espacios y en mayúsculas. Si se repite, `VALIDACION` con `detalle.motivo = "numero_repetido"`, sin decir de quién es.

### Verificación bancaria
Toda operación con el banco la comprueba **otra persona**, con `banco.verificar` y las reglas de dos personas respecto a quien la registró, tomó o transfirió. Mira el extracto o la banca en línea y guarda la fecha valor, el importe visto y una nota.

| | Entradas | Salidas |
|---|---|---|
| Cuándo | Antes de mover saldo | Después de transferir |
| Si aparece, con el mismo importe | `verificada`: la recarga puede aceptarse y la aportación sube la tesorería | `conciliada` |
| Si no aparece | Se rechaza y crea una alerta grave. No hay asiento | `no_encontrada` y alerta grave. Nada se deshace solo; puede conciliarse después |
| Si nadie la mira | Sigue esperando | Alerta grave a los 3 días (`conciliacion_plazo_dias`) |

La segunda persona que confirmó una aportación puede ser quien la verifique. En una salida, no la verifica ni quien la pidió ni quien la transfirió.

### Transferencia devuelta
Cuando el banco devuelve una salida ya transferida, sea cual sea: reembolso, cobro de comisión, retirada de ganancias, pago de IVA, devolución de capital o devolución de fondos.

1. Una persona la registra, con el número y la fecha del abono, motivo y justificante. El importe debe ser el mismo de la salida. No mueve dinero.
2. Otra lo ve en el banco y lo confirma, o lo rechaza con motivo. Sin confirmar, caduca a las 72 horas.
3. Al confirmarlo, el importe vuelve a la cuenta de la que salió: el saldo o la comisión del master, las ganancias, el IVA, la tesorería o los fondos por devolver.

- Vale para una salida `por_verificar`, `conciliada` o `no_encontrada`, una sola vez. La salida queda `devuelta` y no cambia más. El reembolso sigue `aprobado`: para pagarlo hace falta otro.
- Si el master está en liquidación, sigue en ese estado: se concentra si hace falta y se pide otro reembolso.
- Si el master ya está de baja definitiva, sigue de baja y el importe va a `fondos_por_devolver`.

**Fondos por devolver.** Es dinero del titular, no de Send: nunca pasa a la tesorería, a otro master ni a otra cuenta. La única excepción es compensar una reclamación abierta contra ese mismo master.
Con una reclamación abierta no se puede pedir su salida: `RECLAMACION_ABIERTA`. Antes se compensa o se declara incobrable. Lo mismo con una incidencia sin cubrir, que antes se resuelve.

1. Se registra una cuenta bancaria nueva, posterior a la devolución, distinta de la que falló y a nombre del mismo titular. Con dos personas, como cualquier otra.
2. Una persona pide la salida, siempre de todo el saldo, que queda apartado. Es una «Salida bancaria»: otra la confirma antes de transferir, sea cual sea el importe; quien la confirmó la transfiere, con su justificante, y una tercera persona la concilia.
3. Con una salida sin terminar no se puede cambiar la cuenta bancaria ni pedir otra.

Mientras quede saldo, o una salida sin transferir, hay una alerta grave que no se puede cerrar a mano. Si el banco devuelve también esa salida, el importe vuelve a `fondos_por_devolver`.

### Reembolso de un master
El master cambia saldo o comisión recogida por una **transferencia bancaria**. Es también la forma de «cobrar la comisión en efectivo». Los puntos de venta no piden reembolsos. No se paga en efectivo ni por otro medio.

**Cuenta bancaria.** Cada master tiene una sola: banco, titular y número.
- Registrarla o cambiarla necesita a dos personas. **Quien confirma escribe el número completo**, obtenido del master y no de quien lo pidió. Si no coincide, no cambia nada y se responde `VALIDACION` con `detalle.motivo = "numero_no_coincide"`. Al aplicarse, avisa por SMS al master, con los últimos 4.
- Todos ven solo los últimos 4 del número, salvo quien tiene tomado un reembolso suyo.
- Los reembolsos solo se transfieren a esa cuenta. Sin ella no se pueden pedir: `SIN_CUENTA_BANCARIA`.

```
pendiente ──> en_proceso ──> aprobado
    │              └───────> rechazado
    ├───────> rechazado
    └───────> anulado   (por el master)
```

1. **Pedir.** El importe sale del saldo o de la comisión recogida, según elija, y queda reservado. Si no alcanza, `SALDO_INSUFICIENTE` y no se crea nada. Con una reclamación abierta o una incidencia sin cubrir, `RECLAMACION_ABIERTA`.
2. **Tomar.** Quien va a transferir, nunca quien lo pidió, lo toma **antes** de ir al banco, con sesión reforzada, y recibe la cuenta de destino completa. Solo una persona puede tomarlo. Desde ese momento el master ya no puede anularlo.
3. **Confirmar, si es grande.** Si la suma de 24 horas es igual o mayor que el parámetro `reembolso_confirmacion_desde` (provisional: 1.000.000 XAF), otra persona lo confirma **antes** de transferir, con las reglas de dos personas. Se decide al tomarlo: cambiar el parámetro después no le afecta. Si no lo ve correcto, no lo confirma y quien lo tomó lo rechaza.
4. **Aprobar.** Solo quien lo tomó, con el número de la transferencia, su justificante y confirmando que fue a la cuenta de destino. No puede fallar por saldo. Queda pendiente de que otra persona lo concilie.
5. **Rechazar.** Con motivo; el importe vuelve a su origen. Si está `pendiente`, cualquiera con `masters.recargar`. Si está `en_proceso`, solo quien lo tomó y confirmando expresamente que no transfirió el dinero.
6. **Anular.** El master, solo mientras está `pendiente`. El importe vuelve a su origen.

**Reasignar.** Si quien lo tomó no está disponible, un superadmin se lo asigna a otra persona activa con `masters.recargar`, con motivo y sesión reforzada. Nunca a sí mismo si fue quien lo pidió o lo tomó en algún momento. **Antes de transferir, la persona nueva comprueba en el banco que no se hizo ya.** Si el importe necesita confirmación, hace falta otra nueva.

**Si cambia la cuenta bancaria** con reembolsos en `pendiente` o `en_proceso`, quedan bloqueados para la central. Solo se pueden reasignar, o anular por el master si siguen en `pendiente`. Alguien con `masters.recargar` lo comprueba en el banco y los desbloquea, con motivo y sesión reforzada:
- `pendiente`, o `en_proceso` sin transferir: el destino pasa a ser la cuenta nueva. Si el importe necesita confirmación, hace falta otra nueva.
- `en_proceso` ya transferido: conserva la cuenta anterior como destino y se aprueba con ella.

**Conciliación diaria.** La contable tiene un informe con todos los reembolsos del periodo, su cuenta de destino con los últimos 4, quién los tomó, confirmó y resolvió, y el total aprobado, para compararlo con el extracto del banco.

**48 horas en `en_proceso`** sin resolver crean una alerta. No se libera solo, porque la transferencia podría estar hecha. Reasignarlo no reinicia el plazo.

Aprobar, rechazar, anular y reasignar a la vez: gana la primera que bloquee la operación, y la otra recibe `ESTADO_NO_VALIDO` o `SIN_PERMISO`. La anulación general de operaciones rechaza los reembolsos.

### Anulación
- Solo en estado `pendiente`.
- **Al anular un envío, la comisión no se devuelve.** El cliente recupera solo el importe, en agencia y en la app. La app lo avisa antes de enviar y antes de anular, y anular desde la app exige el PIN del cliente.
  - La parte de quien envía ya está ganada desde que se crea el envío y no se toca, aunque el master la haya recogido o cobrado.
  - El IVA se mantiene.
  - La parte de quien iba a pagar, que nunca se ganó, queda para Send.
- **Excepción: «devolver comisión».** Si el error es de Send, la central puede devolver también la comisión completa. Exige **dos personas**, motivo y sesión reforzada, y aparece en el informe de aprobaciones.
  - Con un envío pendiente, lo anula y devuelve importe y comisión. Hasta que se confirma no cambia nada, y se puede seguir cobrando.
  - Con un envío ya anulado, devuelve solo la comisión, si se pide en los 30 días siguientes a la anulación (`devolver_comision_dias`). Una sola vez por envío.
  - La parte de quien envía se revierte. Se toma, en este orden y hasta donde alcance cada una: de la comisión por recoger de ese punto de venta, de la comisión recogida de su master y del saldo de su master.
  - Lo que falte hasta la comisión completa lo pone Send, **también si la red no alcanza a cubrir su parte**. En ese caso se crea una alerta. El IVA no se toca.
- **Un retiro del monedero anulado devuelve todo**, importe y comisión.
- Las recargas, los reembolsos y los movimientos de la central siguen sus propias reglas, descritas arriba.
- Cliente: sus propias operaciones. Agente: envíos de su agencia durante 30 minutos y con una prueba del remitente. Después, gestor o superadmin con motivo.
- En un envío en agencia, quién entrega el efectivo depende de quién anula. Ver «Devolución del efectivo».

### Devolución del efectivo
Vale para los envíos en agencia. En la app el dinero vuelve al monedero al momento.

**Si anula el agente,** entrega el efectivo en ese momento. El importe vuelve a su saldo.

**Si anula la central,** el efectivo aún no se ha entregado. El importe **no vuelve al saldo de la agencia**: queda en `devoluciones_pendientes` y pasa al saldo de la agencia que lo entrega, cuando lo confirma.
- Lo entrega la agencia de origen. Si no está operativa (ella o su master están bloqueados, en liquidación o de baja), la anulación **exige** asignar una agencia del master de la empresa.
- Si la agencia deja de estar operativa después, la central asigna la devolución a una del master de la empresa.
- Una agencia con devoluciones pendientes o incidencias abiertas no se puede dar de baja.
- «Devoluciones de su red» son las que debe entregar una agencia de ese master.

**Prueba del remitente.** El agente no puede anular ni confirmar una entrega solo con su PIN:

| | Primero, siempre | Si el SMS no llega |
|---|---|---|
| Anular | Código SMS al teléfono del remitente | Código de cobro del recibo, más su documento |
| Entregar una devolución | Su documento y el código SMS | Solo su documento |

- «No llega» significa que ha pasado un minuto desde el primer envío o que el envío falló. Antes no se acepta la otra prueba.
- El documento debe coincidir con el del envío.
- Sin código SMS, se imprime un comprobante que firma el remitente.
- El error no dice si falló el código de cobro o el documento. Cada intento cuenta: tras 5 fallos en la misma operación, solo la central.
- **Tope sin SMS, por agencia:** 3 al día y 300.000 XAF (provisionales, `sin_sms_por_dia` y `sin_sms_importe_dia`). Anulaciones y entregas cuentan juntas, por día civil. Por encima, `LIMITE_SUPERADO`: la anulación la hace la central, y la entrega la autoriza la central una a una.
- Cada una aparece en el informe de efectivo devuelto. Desde la segunda en 7 días en la misma agencia, crea una alerta (provisional).
- Si un mismo teléfono de remitente aparece en 3 o más anulaciones de la misma agencia en 30 días (`alerta_telefono_anulaciones`, `alerta_telefono_dias`), se crea una alerta. Cuentan los envíos creados en esa agencia, los anule quien los anule y con cualquier prueba.

**Aviso.** Tras toda anulación o entrega, el remitente recibe un SMS con el importe devuelto y el teléfono de soporte. Si no se puede enviar, se reintenta, y el informe lo muestra como `fallido`.

**Incidencia.** Alguien reclama que no recibió el dinero. Hay tres tipos:

| Tipo | Quién reclama | Agencia reclamada | Importe |
|---|---|---|---|
| `anulacion` | El remitente, solo si anuló un agente | La que anuló | El del envío |
| `entrega` | Quien debía recibir una devolución que consta como entregada | La que la entregó | El de esa devolución, con comisión si la incluía |
| `cobro` | El destinatario de un envío pagado, de agencia o de la app | La que pagó | El del envío |

1. La central la abre, con motivo y sesión reforzada, en los 30 días siguientes a la anulación, la entrega o el pago. También si el master está bloqueado, en liquidación o de baja. El importe reclamado queda apartado.
2. **A favor de quien reclama:** lo decide otra persona. Se crea una devolución pendiente por **todo el importe reclamado** en una agencia operativa del master de la empresa, distinta de la reclamada. El cliente no espera por falta de saldo.
   - Si la única agencia operativa de la empresa es la reclamada, la entrega otra agencia operativa de otra red. Son las mismas dos personas: quien la abrió y quien la resuelve.
3. **A favor de la agencia:** lo apartado vuelve a las cuentas de las que salió. También lo decide otra persona, nunca quien la abrió.

**Si anuló la central,** el efectivo aún no se ha entregado: no hay incidencia de `anulacion`. Se reclama la entrega, y solo cuando ya esté hecha. Un envío de la app anulado tampoco la admite: el dinero volvió al monedero. En esos casos, `ESTADO_NO_VALIDO`.

**Reabrir.** Si se resolvió a favor de la agencia, quien reclama puede pedir que se reabra, **una sola vez** y en los 30 días siguientes a la resolución.
- Es una incidencia nueva, enlazada con la primera, que aparta el dinero otra vez.
- La reabre una persona que no abrió ni resolvió la primera. La resuelve otra, que no sea quien la reabre ni quien resolvió la primera.
- No cuenta como otra incidencia para la alerta de cobros repetidos.

**Quién paga,** en este orden y hasta donde alcance cada uno:
1. El saldo de la agencia.
2. La comisión de su master: primero la que está por recoger en esa agencia y después la recogida.
3. El saldo de su master.
4. Send, desde sus ganancias, que pueden quedar en negativo.

Los tres primeros se apartan al abrirla, para que no se retiren mientras se decide, y se vuelve a intentar completar al resolverla. Send solo pone dinero al resolverla a favor de quien reclama. Si el master está de baja, sus cuentas están a cero y paga Send.

**Incidencia de un cobro.** Además de lo anterior:
- El envío sigue `pagada`: un estado final no cambia. Quien pagó conserva su comisión, salvo la que se aparte.
- La incidencia muestra el tipo y los últimos 4 del documento registrado al pagar, para compararlo con el de quien reclama.
- La devolución se entrega al destinatario, con su documento y un código SMS a su teléfono, y las mismas reglas y topes que las demás. Como el envío no guarda su documento, el agente comprueba el nombre y lo registra.
- Dos o más en 30 días en la misma agencia que pagó crean una alerta (`alerta_incidencias_cobro`, `alerta_incidencias_cobro_dias`). Cuentan todas las abiertas, también las ya resueltas.
- Los retiros del monedero no entran: el titular es quien los pide.

**Incidencia sin cubrir.** Si al abrirla lo apartado no llega al importe, el master de la agencia reclamada tiene desde ese momento las mismas limitaciones que con una reclamación abierta: sin reembolsos ni cobros de comisión, y con el tope de recargas. Así no retira lo que entre mientras se decide. Terminan al resolverla, salvo que quede una reclamación. No se aplica al master de la empresa.

**Reclamación.** Lo que adelanta Send crea una alerta y queda como reclamación contra ese master en un informe. Crearla no mueve dinero. Ver «Reclamaciones contra un master».

**Agencias del master de la empresa.** No se crea reclamación: sería de Send contra sí mismo. Lo que no cubran el saldo de la agencia y el del master lo paga Send desde sus ganancias, con la misma alerta, y queda como pérdida en el informe de incidencias. No hay bloqueo de reembolsos ni tope de recargas.

Una sola incidencia por anulación, entrega o cobro, más una reapertura. Una abierta impide la baja definitiva del master.

### Reclamaciones contra un master
Nunca contra el de la empresa.

```
abierta ──> saldada       (compensada por completo)
   └──────> incobrable    (dos personas, con motivo)
```

**Mientras tenga una abierta, o una incidencia sin cubrir,** el master no puede pedir reembolsos de saldo ni cobros de comisión: `RECLAMACION_ABIERTA`. Puede seguir operando su red, y ve en su resumen cuánto debe. Lo que pidió antes sigue su curso. Tampoco la central puede pedir el reembolso de su liquidación ni la salida de sus fondos por devolver.

**Tope de recargas.** Mientras tenga una abierta, o una incidencia sin cubrir, sus recargas a puntos de venta no pueden pasar de 500.000 XAF al día entre todas (`reclamacion_recargas_tope_dia`, provisional y protegido). Así no puede repartir su saldo antes de que la central lo compense.
- Se comprueba al crear la recarga, sumando las aceptadas ese día y las que esperan, y otra vez al aceptarla, sumando las aceptadas. Vale también para las creadas antes de la reclamación. Se responde `LIMITE_SUPERADO`; la recarga sigue pendiente.
- El día es el civil de `Africa/Malabo`. El tope termina al cerrarse la última reclamación y resolverse la última incidencia sin cubrir.

**Cobrarla por compensación.** Dos personas, con motivo y sesión reforzada.
1. Una elige de dónde sale el dinero (el saldo del master, su comisión recogida, sus fondos por devolver, o el saldo o la comisión por recoger de un punto de venta de su red) y el importe, sin pasar de lo pendiente. No aparta nada.
2. Otra lo confirma. El dinero pasa a las ganancias de Send y se avisa por SMS al master y, si sale de un punto de venta, también a este. Si ya no alcanza, `SALDO_INSUFICIENTE` y la petición sigue pendiente.

Se puede hacer en varias veces y desde varios orígenes: cada compensación tiene un solo origen y, si es un punto de venta, uno solo. No cambia el efectivo de su caja. Vale también si el punto está bloqueado o de baja.

**Cerrarla.** Queda `saldada` al compensar todo. Si no se puede cobrar, dos personas la declaran `incobrable`, con motivo: no mueve dinero, porque Send ya lo había puesto, y lo pendiente queda como pérdida en el informe. Una cerrada no se reabre.

Solo puede haber una petición pendiente por reclamación. Una reclamación abierta no impide la baja definitiva, que exige las cuentas a cero: queda abierta y se puede compensar si llegan fondos por devolver.

## Cliente bloqueado
- No entra ni crea operaciones, y sus sesiones se cierran.
- **Sus retiros pendientes quedan detenidos.** Buscarlos o confirmarlos responde `CUENTA_BLOQUEADA` hasta que la central lo revise: lo desbloquea, y vuelven a poder cobrarse, o los anula, y el dinero vuelve a su saldo.
- **Ninguna recarga suya se confirma,** tampoco las pedidas antes: `CUENTA_BLOQUEADA` al buscarla o confirmarla. Sigue pendiente y caduca a las 24 horas, como siempre.
- **Sus envíos a otras personas se siguen pudiendo cobrar**, salvo que la central retenga uno concreto, con `operaciones.anular`, motivo y sesión reforzada. Uno retenido sigue `pendiente` y responde `ESTADO_NO_VALIDO` con `detalle.motivo = "retenido"` al buscarlo, con el código correcto, o al pagarlo.
- La retención no mueve dinero. Termina cuando la central la quita, con motivo, o anula el envío. Desbloquear al cliente no la quita.

## Comisiones
Valores iniciales: `config/comisiones-iniciales.json`. Casos de prueba: `config/casos-comisiones.json`.

**Configurable en Administración, sin publicar código:** tramos (hasta, tarifa de agencia, tarifa de app), porcentaje para calcular la app, parte del master `capital_propio` al enviar y al pagar, parte de quien paga un envío de la app, porcentajes de recarga y retiro, IVA y coste de SMS. La parte del tipo `interno` es siempre 0 % y no se configura.

**De quién es cada franco.** Cada franco de comisión tiene un solo dueño en cada momento.
1. La parte de agente de una operación se abona en la comisión del punto de venta que la generó. Pertenece a su master.
2. El punto de venta solo la ve: no puede cobrarla, pasarla a saldo ni pedirla en efectivo.
3. El master la recoge cuando quiere. Solo entonces puede usarla. Un punto de venta bloqueado o de baja no la pierde.
4. El IVA va a su cuenta y Send recibe siempre el resto.
5. Con un master `interno`, toda la comisión menos el IVA es de Send.

El master tiene un informe por punto de venta: generada, recogida y por recoger.

### Cálculo
- El tramo es el primero cuyo `hasta` sea ≥ importe. Importe mínimo: 1.000 XAF. El último tramo es el máximo en agencia.
- Valores iniciales de la app: 40 % de la tarifa de agencia, redondeado a 50 XAF. Cada tramo puede ajustarse a mano.
- Valores iniciales de `capital_propio`: envía 35 % y paga 35 %. Quien paga un envío de la app, 50 %. IVA, 15 %.
- Parte de agente: `floor(comisión × porcentaje)`. Con un master `interno`, 0 en todos los casos.
- **Recargas y retiros.** Comisión al cliente: `floor(importe × porcentaje del cliente)`. Parte del agente: `floor(comisión × porcentaje del agente)`, **sobre la comisión y nunca sobre el importe**. Si la comisión es 0, el agente gana 0.
- IVA: `round(comisión × IVA)`, con la mitad hacia arriba.
- **Send recibe siempre el resto**, para que la suma sea exacta.
- Todo con enteros; los porcentajes se guardan en puntos básicos (30 % = 3000).

Ejemplo, envío de 100.000 en agencia, los dos masters `capital_propio`: comisión 2.000 → envía 700, paga 700, IVA 300, Send 300.
El mismo, anulado: el cliente recupera 100.000; envía 700, IVA 300, Send 1.000.
Ejemplo, 100.000 desde la app, paga un `capital_propio`: comisión 800 → paga 400, IVA 120, Send 280.
Ejemplo, recarga de 20.000 con un 2 % al cliente y un 50 % al agente: comisión 400 → agente 200, IVA 60, Send 140. El cliente recibe 19.600.

Al pagar se usan los porcentajes de la versión guardada en la operación.

### Versiones
- Estados: `borrador` → `propuesta` → `aprobada` → `vigente` → `sustituida`. También `rechazada`.
- Requiere motivo y fecha de entrada en vigor.
- **Quien propone no puede aprobar.** Es una acción de dos personas, con las reglas de «Roles y permisos».
- Validaciones: tramos crecientes y sin huecos, importes enteros no negativos, porcentajes de 0 a 100, y la suma del porcentaje de envío, el de pago y el IVA ≤ 100 %. Lo mismo para la app, las recargas y los retiros: la parte del agente más el IVA nunca superan la comisión cobrada.
- Aviso, sin bloquear, si lo que queda para Send no cubre los SMS.

## Límites iniciales

| Límite | Valor |
|---|---|
| Importe mínimo de envío | El `importeMinimo` de la tarifa vigente (inicial: 1.000 XAF) |
| Importe mínimo de recarga, retiro y reembolso | 1.000 XAF cada uno |
| Importe máximo en agencia | El `hasta` del último tramo de la tarifa vigente (inicial: 2.000.000 XAF) |
| Importe máximo desde la app | 500.000 XAF |
| Saldo máximo del cliente | 500.000 XAF |
| Aviso de saldo bajo del cliente | 10.000 XAF |
| Aviso de saldo bajo del agente | 100.000 XAF |
| Reembolso que necesita confirmación, desde (suma) | 1.000.000 XAF · protegido |
| Recarga de la tesorería que necesita confirmación, desde (suma) | 5.000.000 XAF · protegido |
| Periodo en que se suma | 24 horas · protegido |
| Relación reciente y antigüedad de una cuenta para confirmar | 30 días · protegido |
| Plazo para confirmar una petición de dos personas | 72 horas · protegido |
| Espera tras recuperar el acceso | 24 horas · protegido |
| Envíos y recargas de monedero de un punto de venta durante la espera, sumados | 200.000 XAF · protegido |
| Anulaciones y entregas sin SMS, por agencia y día | 3 y 300.000 XAF · protegido |
| Cuenta bancaria reciente en una liquidación, y su espera | 30 días y 72 horas · protegido |
| Pedir «devolver comisión» o abrir una incidencia | 30 días · protegido |
| Recargas de un master a sus puntos con una reclamación abierta o una incidencia sin cubrir, por día | 500.000 XAF · protegido |
| Plazo para conciliar una salida bancaria | 3 días |
| Anulaciones con el mismo teléfono de remitente en una agencia, para avisar | 3 en 30 días |
| Incidencias de cobro en una misma agencia, para avisar | 2 en 30 días |

**Protegido:** cambiarlo, en cualquier sentido, es una acción de dos personas. Son los topes y plazos que deciden cuándo interviene otra persona o la central.

**Mínimos.** `importe_minimo_recarga`, `importe_minimo_retiro` e `importe_minimo_reembolso`. Por debajo, `VALIDACION`. El de recarga vale para las de monedero, de master y a puntos de venta. El de reembolso no se aplica al de una liquidación ni a los fondos por devolver: si no, un resto pequeño impediría la baja. Ninguna operación de dinero admite un importe de 0.

**Saldo máximo del cliente.** Se comprueba al confirmar una recarga. Una anulación puede superarlo y nunca falla por eso. Mientras lo supere, no puede recargar.

**Mínimo y máximo de envío.** Los fija la tarifa, no esta tabla, para que no haya importes sin tramo ni tramos que no se usen: fuera de ellos no hay comisión (`sin_tramo`). El máximo desde la app es un límite propio, y por encima responde `supera_limite_app` aunque haya tramo.

Son configurables. Los topes legales están pendientes de confirmar.

## SMS
- Verificación del teléfono al crear la cuenta, acceso desde un dispositivo nuevo, recuperación y cambio de teléfono.
- Activación de cuentas de masters, puntos de venta y personal, también tras restablecer el acceso.
- Aviso al titular cuando se usa uno de sus códigos de recuperación y cuando su cuenta se bloquea sola.
- Aviso al master al registrar o cambiar su cuenta bancaria, al pedir y al confirmar su liquidación, y al pedir el reembolso de esta. También al compensar una reclamación.
- Aviso al titular cuando empieza una espera tras recuperar el acceso, y cuando la central la termina.
- Código al remitente para anular en agencia, y a quien recibe una devolución (el remitente o, tras una incidencia de cobro, el destinatario), y aviso con el importe y el teléfono de soporte después.
- Aviso al punto de venta cuando su master le retira saldo, y cuando la central compensa con su dinero una reclamación.
- Cambio del teléfono de acceso: código al número nuevo y aviso al anterior.
- Avisos de envío, cobro, recarga, retiro y anulación.
- **El SMS al destinatario no lleva el código de cobro.** Solo lo recibe quien envía, en pantalla, en el recibo o, si lo pide, por SMS.
- Nunca se envían contraseñas ni PIN.

## Alertas
Saldo bajo de un punto de venta o de un master, envíos sin cobrar desde hace más de 30 días, PIN bloqueados, operaciones en ráfaga, diferencia en un cierre de caja, SMS fallidos, códigos por SMS al 80 % de un máximo diario o con él agotado, libro descuadrado, código de recuperación usado, cuenta bloqueada por fallos, reembolso con más de 48 horas en proceso o bloqueado por un cambio de cuenta bancaria, uso del comando del servidor, cambio del límite de puntos de venta de un master, operación que no aparece en el banco, salida sin conciliar en plazo, justificante repetido, devolución de comisión que Send tuvo que completar, anulaciones o entregas sin SMS repetidas en una agencia, un mismo teléfono de remitente en 3 o más anulaciones de la misma agencia en 30 días, incidencia que Send tuvo que cubrir, envío pagado por una agencia de la misma red que lo creó, 2 o más incidencias de cobro en 30 días en la misma agencia, fondos por devolver a un master de baja (grave mientras queden), y acción de dos personas aprobada o intentada con una relación reciente.
