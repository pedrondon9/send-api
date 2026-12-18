# Cambios del contrato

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
