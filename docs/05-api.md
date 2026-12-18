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

Códigos: `NO_AUTENTICADO` 401, `SIN_PERMISO` 403, `NO_ENCONTRADO` 404, `VALIDACION` 422, `ESTADO_NO_VALIDO` 409, `IDEMPOTENCIA_DISTINTA` 409, `OPERACION_EN_CURSO` 409, `SALDO_INSUFICIENTE` 409, `CAJA_CERRADA` 409, `EFECTIVO_INSUFICIENTE` 409, `CODIGO_O_IMPORTE` 404, `CIUDAD_NO_VALIDA` 409, `MISMA_AGENCIA` 409, `PIN_INCORRECTO` 403, `PIN_BLOQUEADO` 423, `LIMITE_SUPERADO` 409, `PRODUCTO_INACTIVO` 409, `CUENTA_BLOQUEADA` 403, `CUENTA_SIN_VERIFICAR` 403, `SEGUNDO_FACTOR` 403, `CODIGO_SMS` 422, `ERROR_INTERNO` 500, `DEMASIADOS_INTENTOS` 429.

## Idempotencia y respuesta perdida
No hay una ruta para preguntar qué pasó. Si se pierde la respuesta, el cliente reenvía **la misma petición con la misma `Idempotency-Key`**:

| Situación | Respuesta |
|---|---|
| La primera terminó | Su resultado, con el mismo código HTTP. No se ejecuta otra vez |
| La primera sigue en curso | 409 `OPERACION_EN_CURSO`. El cliente espera y reenvía con la misma clave |
| La misma clave con un cuerpo distinto | 409 `IDEMPOTENCIA_DISTINTA` |
| La primera respondió `SEGUNDO_FACTOR` | La clave no se consumió. El cliente refuerza la sesión y repite la misma petición con la misma clave: se ejecuta una sola vez |

**Enlaces de un solo uso.** Al repetir una petición que devuelve un enlace, la API responde con el mismo recurso, sin crear otro y sin volver a mostrar el enlace: `enlaceVisible: false` y `enlace: null`. El enlace no se guarda con el resultado de la petición. Si se perdió, se genera otro y el anterior deja de valer.

## Rutas
Están en `contrato/openapi.json`, con 95 operaciones. Extensiones propias:

| Clave | Significado |
|---|---|
| `x-apps` | Aplicaciones que la usan: `cliente`, `agente`, `admin` |
| `x-permiso` | `publica`, `sesion`, `agencia` o una clave de permiso de `docs/02` |
| `x-errores` | Errores de negocio que puede devolver |

## Notas
- `cobros/buscar` devuelve un permiso de pago de 5 minutos, ligado a agencia y usuario. `pagar` lo exige.
- `comisionVista` es la comisión que vio la persona. Si no coincide con la vigente, responde `ESTADO_NO_VALIDO` con la nueva en `detalle.comision` y no mueve dinero.
- Las acciones sensibles de administración piden una sesión reforzada en los últimos 5 minutos. Si falta, responden `SEGUNDO_FACTOR` sin consumir la `Idempotency-Key`.
- `invitacion`, en agencias y usuarios, genera otro enlace solo mientras la cuenta no se haya activado; después responde `ESTADO_NO_VALIDO`. Cada enlace nuevo anula el anterior.
- `restablecer-acceso` es para personal que ya activó su cuenta. Reglas en `docs/06-seguridad.md`. Sobre uno mismo responde `SIN_PERMISO`.
- Una recarga de agente se anula solo mientras sigue `pendiente`; si ya se aceptó o anuló, responde `ESTADO_NO_VALIDO`. No mueve dinero, porque el saldo solo sube al aceptarla.
- El número de documento completo solo viaja hacia el servidor. Las respuestas llevan los últimos 4.
- En CSV, las celdas que empiezan por `=`, `+`, `-` o `@` se neutralizan.
