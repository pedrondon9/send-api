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
12. `desactivada` es la baja y `bloqueada`, un bloqueo automático o manual (Pedro, 2026-12-18). El automático es temporal, de 15 minutos a 24 horas, y no cierra sesiones (Pedro, 2026-12-19).
13. El saldo de un reembolso se reserva al pedirlo. La central lo toma antes de transferir, y solo quien lo tomó lo resuelve (Pedro, 2026-12-19).
14. En las acciones de dos personas, no puede haber relación entre ambas en 30 días, y la segunda cuenta tiene al menos 30 días (Pedro, 2026-12-19).
15. Las cuentas creadas con el comando del servidor confirman sin esperar 30 días; la regla de relación reciente sí se les aplica (Pedro, 2026-12-19).
16. Tres superadmins como mínimo recomendado, más el comando del servidor como último recurso (Pedro, 2026-12-19).
17. Los reembolsos se pagan solo por transferencia a la única cuenta bancaria registrada de la agencia, que se registra y cambia con dos personas (Pedro, 2026-12-19).
18. Un reembolso grande necesita otra persona antes de transferirlo. La contable concilia todos a diario (Pedro, 2026-12-19).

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
| P17 | ¿Límites por IP, duración de un dispositivo reconocido y cuándo vuelve el bloqueo a 15 minutos? | Los de `docs/06`: 30 fallos por IP, 90 días y 24 horas sin fallos | Fase 05 |
| P18 | ¿Desde qué importe confirma otra persona un reembolso? | 1.000.000 XAF | Fase 09 |

Al cerrar una, muévela arriba con fecha y autor, y actualiza el documento afectado en el mismo commit.
