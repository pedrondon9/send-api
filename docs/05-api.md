# 5. Contrato de la API

Prefijo `/api/v1`. OpenAPI se genera desde los esquemas de `src/contratos`. Versiones en `docs/10-contrato-y-repositorios.md`.

## Reglas comunes
- Estados HTTP reales. El sistema anterior respondía 200 a los errores: eso se acaba.
- Importes como texto: `"100000"`.
- Escrituras de dinero: cabecera `Idempotency-Key` (UUID) obligatoria.
- Listas con cursor y máximo de 100 elementos.
- Filtros de búsqueda como texto literal. Nunca expresiones regulares recibidas del cliente.
- Las respuestas usan esquemas de salida explícitos. Nunca se devuelve una fila completa.

Error:

```json
{ "codigo": "SALDO_INSUFICIENTE", "mensaje": "Saldo insuficiente", "detalle": {}, "peticion": "id" }
```

Códigos: `NO_AUTENTICADO` 401, `SIN_PERMISO` 403, `NO_ENCONTRADO` 404, `VALIDACION` 422, `ESTADO_NO_VALIDO` 409, `IDEMPOTENCIA_DISTINTA` 409, `SALDO_INSUFICIENTE` 409, `CAJA_CERRADA` 409, `EFECTIVO_INSUFICIENTE` 409, `CODIGO_O_IMPORTE` 404, `CIUDAD_NO_VALIDA` 409, `MISMA_AGENCIA` 409, `PIN_INCORRECTO` 403, `PIN_BLOQUEADO` 423, `LIMITE_SUPERADO` 409, `PRODUCTO_INACTIVO` 409, `CUENTA_BLOQUEADA` 403, `CUENTA_SIN_VERIFICAR` 403, `SEGUNDO_FACTOR` 403, `CODIGO_SMS` 422, `ERROR_INTERNO` 500, `DEMASIADOS_INTENTOS` 429.

## Rutas
Están en `contrato/openapi.json`, con 90 operaciones. Extensiones propias:

| Clave | Significado |
|---|---|
| `x-apps` | Aplicaciones que la usan: `cliente`, `agente`, `admin` |
| `x-permiso` | `publica`, `sesion`, `agencia` o una clave de permiso de `docs/02` |
| `x-errores` | Errores de negocio que puede devolver |

## Notas
- `cobros/buscar` devuelve un permiso de pago de 5 minutos, ligado a agencia y usuario. `pagar` lo exige.
- `comisionVista` es la comisión que vio la persona. Si no coincide con la vigente, responde `ESTADO_NO_VALIDO` con la nueva en `detalle.comision` y no mueve dinero.
- Las acciones sensibles de administración piden una sesión reforzada en los últimos 5 minutos. Si falta, responden `SEGUNDO_FACTOR` sin consumir la clave de idempotencia.
- El número de documento completo solo viaja hacia el servidor. Las respuestas llevan los últimos 4.
- En CSV, las celdas que empiezan por `=`, `+`, `-` o `@` se neutralizan.
