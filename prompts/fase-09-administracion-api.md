# Fase 09 — Administración en la API

**Lee:** `docs/02-reglas-de-negocio.md` (Versiones, Recarga de un agente, Cobro y reembolso, Alertas), `docs/05-api.md` (Administración), decisiones P5 y P6, fallos F03, F04, F21 y F25.
**Depende de:** 08.

## Objetivo
Todo lo que la central necesita.

## Haz
1. Agencias: crear, editar, cambiar tipo, desactivar.
2. Recarga de agente con aceptación, cobro de comisión y reembolso con aprobación.
3. Tarifas: borrador, simulación con `dominio`, propuesta, aprobación por otra persona, entrada en vigor programada, rechazo e historial con diferencias.
4. Productos, parámetros y límites, con auditoría.
5. Buscador de operaciones con filtros y detalle con asientos.
6. Alertas con reglas y cierre manual, sin duplicar una alerta que ya está abierta.
7. Informes calculados **desde el libro**, no estimados: importes, comisión por beneficiario, ciudades, canales, y CSV.
8. Tarea nocturna: verificar el libro, caducar recargas y revisar envíos sin cobrar.

## Pruebas obligatorias
- F03, F04, F21 y F25.
- Quien propone una tarifa no puede aprobarla, tampoco con otra sesión ni con una cuenta que creó, ascendió o restableció en los últimos 30 días. Dos aprobaciones a la vez dejan una vigente.
- Una tarifa programada entra a su hora de `Africa/Malabo`, con el trabajador parado y arrancado después.
- Los informes coinciden con la suma del libro en un conjunto de datos conocido, también alrededor de medianoche.
- CSV con una celda que empieza por `=`.

## Contrato
Las rutas de esta fase dejan de responder 501. Si el contrato `1.0.0` no basta, propón el cambio, sigue `docs/10` para la versión y anótalo en `contrato/CAMBIOS.md`.
