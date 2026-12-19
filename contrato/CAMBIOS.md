# Cambios del contrato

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
