# Cambios del contrato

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
