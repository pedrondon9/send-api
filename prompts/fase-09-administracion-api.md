# Fase 09 — Administración en la API

**Lee:** `docs/02-reglas-de-negocio.md` (Versiones, Recarga de un agente, Cobro de comisión, Reembolso de un agente, Alertas), `docs/05-api.md` (Administración), decisiones P5 y P6, fallos F03, F04, F16c, F21, F25, F25b, F25c y F25d.
**Depende de:** 08.

## Objetivo
Todo lo que la central necesita.

## Haz
1. Agencias: crear, editar, cambiar tipo, desactivar.
2. Recarga de agente con aceptación, cobro de comisión y reembolso: cuenta bancaria de la agencia, pedir, tomar, confirmar desde el límite, revisar tras un cambio de cuenta, reasignar, aprobar, rechazar y anular. Añade a `libro:verificar` el invariante 6.
3. Tarifas: borrador, simulación con `dominio`, propuesta, aprobación por otra persona, entrada en vigor programada, rechazo e historial con diferencias.
4. Productos, parámetros y límites, con auditoría.
5. Buscador de operaciones con filtros y detalle con asientos.
6. Alertas con reglas y cierre manual, sin duplicar una alerta que ya está abierta.
7. Informes calculados **desde el libro**, no estimados: importes, comisión por beneficiario, ciudades, canales, y CSV. Además, el informe diario de reembolsos para la contable.
8. Tarea nocturna: verificar el libro, caducar recargas y revisar envíos sin cobrar. Los reembolsos con más de 48 horas en proceso se revisan cada hora.

## Pruebas obligatorias
- F03, F04, F16c, F21, F25, F25b, F25c y F25d.
- Un reembolso de 48 horas en proceso crea una sola alerta y no se libera. Reasignarlo no reinicia el plazo ni permite a un superadmin volver a quedárselo.
- Quien propone una tarifa no puede aprobarla, tampoco con otra sesión ni con una cuenta con relación reciente, en ningún sentido. Dos aprobaciones a la vez dejan una vigente.
- Una tarifa programada entra a su hora de `Africa/Malabo`, con el trabajador parado y arrancado después.
- Los informes coinciden con la suma del libro en un conjunto de datos conocido, también alrededor de medianoche.
- CSV con una celda que empieza por `=`.
- El total aprobado del informe de reembolsos coincide con los movimientos de `reembolsos_reservados` a `banco_respaldo` del mismo periodo.

## Contrato
Las rutas de esta fase dejan de responder 501. Si el contrato `1.0.0` no basta, propón el cambio, sigue `docs/10` para la versión y anótalo en `contrato/CAMBIOS.md`.
