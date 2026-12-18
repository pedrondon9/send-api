# 8. Decisiones

## Cerradas
1. Tres aplicaciones PWA sobre una API, cada una en su repositorio independiente. La app del cliente va en uno propio.
2. SMS se mantienen. Código SMS al crear la cuenta.
3. Usuario público con monedero.
4. El agente atiende también a clientes sin cuenta, en un quiosco que maneja él.
5. El agente ve su comisión en cada operación.
6. La app pública cobra mucho menos que la agencia.
7. Todas las comisiones se configuran en Administración.
8. Se conserva el diseño del prototipo, con sus azules (afecta a las aplicaciones).
9. Se eliminan los envíos internacionales y las demás conexiones externas.

10. Nadie actúa solo sobre el acceso de un superadmin ni sobre un teléfono de acceso: hacen falta dos personas (Pedro, 2026-12-18).
11. El teléfono de acceso es único entre central, agentes y clientes (Pedro, 2026-12-18).
12. Una cuenta se bloquea tras 10 fallos seguidos o a mano; `desactivada` es la baja (Pedro, 2026-12-18).

## Pendientes
Claude Code usa el valor provisional y lo deja configurable. No las cierra por su cuenta.

| N.º | Pregunta | Valor provisional | Bloquea |
|---|---|---|---|
| P1 | ¿Nombre final? «Send» y «MoneySend» coinciden con marcas de Mastercard | `APP_NAME=Send` | Dominio, iconos, remitente SMS |
| P2 | ¿Licencia propia o acuerdo con una entidad autorizada? | Monedero apagado en producción | **Apertura al público** |
| P3 | ¿Topes legales de saldo e importe? | Los de `docs/02` | Apertura del monedero |
| P4 | ¿Permisos por rol correctos? | Los de `docs/02` | Fase 05 |
| P5 | ¿Doble aprobación de comisiones? | Sí | Fase 09 |
| P6 | ¿Los masters siguen existiendo y fijan comisiones? | No en la versión 1; `master_id` queda preparado | Fase 09 |
| P7 | ¿El agente gana por recargas y retiros? | 0 % | Nada |
| P8 | ¿Plazo para anular un agente? | 30 minutos | Nada |
| P9 | ¿Qué pasa con un envío que nadie cobra? | Alerta a los 30 días, sin devolución automática | Antes del piloto |
| P10 | ¿El IVA del 15 % es correcto y va incluido en la comisión? | Sí, incluido | **Contable, antes del piloto** |
| P11 | ¿Recibo o factura fiscal? | Recibo | Contable |
| P12 | ¿Se conservan datos del sistema anterior? | No | Fase 11 |
| P13 | ¿Proveedor de SMS y precio real? | Twilio tras una interfaz; simulado fuera de producción | Fase 06 |
| P14 | ¿Dónde se aloja? | VPS con Docker Compose | Fase 11 |
| P15 | ¿Impresoras de las agencias? | Impresión del navegador a 80 mm | Apps |
| P16 | ¿Segundo idioma? | Francés | Apps |

Al cerrar una, muévela arriba con fecha y autor, y actualiza el documento afectado en el mismo commit.
