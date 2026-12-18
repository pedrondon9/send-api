# 5. Contrato de la API

Prefijo `/api/v1`. OpenAPI se genera desde los esquemas de `src/contratos`. Versiones en `docs/10-contrato-y-repositorios.md`.

## Reglas comunes
- Estados HTTP reales. El sistema anterior respondía 200 a los errores: eso se acaba.
- Importes como texto: `"100000"`.
- Escrituras de dinero: cabecera `Idempotency-Key` (UUID) obligatoria. También en las demás rutas que la declaran en el contrato.
- Listas con cursor y máximo de 100 elementos.
- Filtros de búsqueda como texto literal. Nunca expresiones regulares recibidas del cliente.
- Las respuestas usan esquemas de salida explícitos. Nunca se devuelve una fila completa.

Error:

```json
{ "codigo": "SALDO_INSUFICIENTE", "mensaje": "Saldo insuficiente", "detalle": {}, "peticion": "id" }
```

Códigos: `NO_AUTENTICADO` 401, `SIN_PERMISO` 403, `NO_ENCONTRADO` 404, `VALIDACION` 422, `ESTADO_NO_VALIDO` 409, `IDEMPOTENCIA_DISTINTA` 409, `OPERACION_EN_CURSO` 409, `SALDO_INSUFICIENTE` 409, `CAJA_CERRADA` 409, `EFECTIVO_INSUFICIENTE` 409, `CODIGO_O_IMPORTE` 404, `CIUDAD_NO_VALIDA` 409, `MISMA_AGENCIA` 409, `PIN_INCORRECTO` 403, `PIN_BLOQUEADO` 423, `LIMITE_SUPERADO` 409, `PRODUCTO_INACTIVO` 409, `CUENTA_BLOQUEADA` 403, `CUENTA_SIN_VERIFICAR` 403, `SEGUNDO_FACTOR` 403, `SEGUNDO_FACTOR_PENDIENTE` 403, `TELEFONO_EN_USO` 409, `CODIGO_SMS` 422, `ERROR_INTERNO` 500, `DEMASIADOS_INTENTOS` 429.

## Idempotencia y respuesta perdida
No hay una ruta para preguntar qué pasó. Si se pierde la respuesta, el cliente reenvía **la misma petición con la misma `Idempotency-Key`**:

| Situación | Respuesta |
|---|---|
| La primera terminó con 2xx | Su resultado, con el mismo código HTTP. No se ejecuta otra vez |
| La primera sigue en curso | 409 `OPERACION_EN_CURSO`, sin esperar. El cliente reenvía después con la misma clave |
| La misma clave, en curso o consumida, con una petición distinta | 409 `IDEMPOTENCIA_DISTINTA` |
| La primera respondió con un error | La clave quedó libre. La petición se ejecuta |

- **Solo una respuesta 2xx consume la clave.** Cualquier error la deja libre, porque no se ha movido nada: `VALIDACION`, `PIN_INCORRECTO`, `SEGUNDO_FACTOR`, `SALDO_INSUFICIENTE`, 5xx y los demás. Tras corregir el PIN o reforzar la sesión, se repite con la misma clave y se ejecuta una sola vez.
- **Un 5xx o un corte visto por el cliente no prueba que la operación fallara:** la respuesta pudo perderse después de confirmar. Se reenvía lo mismo con la misma clave, nunca con una nueva.
- La petición se compara por una huella de método, ruta y cuerpo que excluye PIN, contraseñas y códigos.
- **Las claves se recuerdan 24 horas.** Después pueden reutilizarse, y la misma petición se ejecutaría otra vez. Pasado ese plazo, el cliente no reenvía automáticamente: consulta antes si la operación existe.
- Las respuestas guardadas van cifradas y se borran a las 24 horas.

El funcionamiento interno está en `docs/03-arquitectura.md`.

**Enlaces de un solo uso.** Al repetir una petición que devuelve un enlace, la API responde con el mismo recurso, sin crear otro y sin volver a mostrar el enlace: `enlaceVisible: false` y `enlace: null`. El enlace no se guarda con el resultado de la petición. Si se perdió, se genera otro y el anterior deja de valer.

## Rutas
Están en `contrato/openapi.json`, con 117 operaciones. Extensiones propias:

| Clave | Significado |
|---|---|
| `x-apps` | Aplicaciones que la usan: `cliente`, `agente`, `admin` |
| `x-permiso` | `publica`, `sesion`, `agencia` o una clave de permiso de `docs/02` |
| `x-errores` | Errores de negocio que puede devolver |

## Notas
- `cobros/buscar` devuelve un permiso de pago de 5 minutos, ligado a agencia y usuario. `pagar` lo exige.
- `comisionVista` es la comisión que vio la persona. Si no coincide con la vigente, responde `ESTADO_NO_VALIDO` con la nueva en `detalle.comision` y no mueve dinero.
- Las acciones sensibles de administración piden una sesión reforzada en los últimos 5 minutos. Si falta, responden `SEGUNDO_FACTOR` sin consumir la `Idempotency-Key`.
- `invitacion`, en agencias y usuarios, genera otro enlace solo mientras `estadoCuenta` sea `invitada`, también tras restablecer el acceso; si no, responde `ESTADO_NO_VALIDO`. Cada enlace nuevo anula el anterior.
- Activar una cuenta tiene dos pasos: `acceso/invitacion/codigo` envía el SMS al teléfono registrado, y `acceso/invitacion/completar` exige ese código. Un enlace usado, caducado o anulado responde `NO_ENCONTRADO` en ambos.
- `restablecer-acceso` sobre uno mismo responde `SIN_PERMISO`. Si la persona es superadmin, devuelve `estado: pendiente` e `invitacion: null`; el enlace lo recibe quien confirma en `restablecimientos/{id}/confirmar`. Reglas en `docs/06-seguridad.md`.
- `acceso/segundo-factor` acepta `metodo`. Si falta, se usa el que indicó `acceso/entrar`. `recuperacion` es solo para la central.
- `SEGUNDO_FACTOR_PENDIENTE` puede darlo cualquier ruta con sesión de Administración: la sesión solo sirve para `acceso/totp/iniciar`, `acceso/totp/confirmar` y `acceso/salir`. No figura en `x-errores` de cada ruta.
- `acceso/entrar` responde `CUENTA_BLOQUEADA` solo si la contraseña es correcta. Si no, `NO_AUTENTICADO`, para no revelar qué cuentas existen.
- `TELEFONO_EN_USO` llega a un cliente solo después de demostrar con un SMS que el número es suyo. Pedir el código responde siempre igual.
- **Peticiones con dos personas.** Un superadmin nuevo, un ascenso, un cambio de teléfono de acceso y el restablecimiento de un superadmin quedan `pendiente`. Se consultan en `admin/nombramientos`, `admin/cambios-telefono/…` y `admin/restablecimientos`, y se confirman o rechazan allí.
- En un cambio de teléfono, quien lo pidió introduce en `comprobar` el código que recibió el número nuevo. Sin eso, `confirmar` responde `ESTADO_NO_VALIDO`. Si el código caduca, se pide el cambio otra vez y la petición anterior queda sustituida.
- `PATCH` de un usuario no asciende a superadmin, y `PATCH` de una agencia no cambia el teléfono de acceso.
- El campo `telefono` de `GET /agencias` es el público.
- `estadoCuenta`, `segundoFactorActivo` e `invitacionCaducaEn` de una agencia son los de su titular. El agente no usa TOTP: `segundoFactorActivo` indica que comprobó su teléfono.
- Una recarga de agente se anula **solo** en `admin/recargas/{id}/anular`, con sesión reforzada y mientras sigue `pendiente`. `admin/operaciones/{ref}/anular` la rechaza con `ESTADO_NO_VALIDO` e indica la ruta correcta en `detalle.ruta`.
- El agente no ve el número de ingreso, ni quién anuló una recarga ni el motivo: usa `RecargaAgente`, y Administración, `RecargaAdmin`.
- El número de documento completo solo viaja hacia el servidor. Las respuestas llevan los últimos 4.
- En CSV, las celdas que empiezan por `=`, `+`, `-` o `@` se neutralizan.
