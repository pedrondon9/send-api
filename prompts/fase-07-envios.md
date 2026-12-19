# Fase 07 — Envíos en agencia y caja

**Lee:** `docs/02-reglas-de-negocio.md` (Operaciones), `docs/04-datos-y-asientos.md`, `docs/05-api.md` (Agente), fallos F05 a F11, F15, F21 y F23.
**Depende de:** 06.

## Objetivo
Crear, buscar, pagar, consultar y anular envíos en agencia, con la caja del agente.

## Haz
1. Carga de la tarifa inicial desde `config/comisiones-iniciales.json` como versión vigente.
2. Tablas `operacion`, `operacion_codigo`, `anulacion`, `persona_ocasional`, `documento`, `caja_sesion` y `caja_movimiento`.
3. Abrir y cerrar caja, con efectivo contado y diferencia.
4. Crear envío, buscar cobro (permiso de 5 minutos), pagar, consultar por referencia, anular por el agente dentro de plazo y por la central, y confirmar la devolución de efectivo.
5. Resumen y movimientos de la agencia, con su comisión en cada operación.
6. Recibo como datos (sin comisión del agente) y reenvío por SMS a quien envió.
7. Añade a `libro:verificar` los invariantes 3, 4 y 5.

## Pruebas obligatorias
- F05, F06, F07, F08, F09, F10, F11, F15, F21 y F23.
- Anular un envío no devuelve la comisión; con «devolver comisión», sí, entre dos personas. También con la comisión ya recogida. Sin saldo del master no se anula y la alerta queda creada.
- El tipo del master se guarda en la operación al crear y al pagar.
- Pagar un envío y confirmar a la vez su devolución con comisión: gana una.
- Pagar y anular a la vez la misma operación: gana una.
- Ciudad equivocada, misma agencia, caja cerrada, efectivo insuficiente, producto inactivo, y agencia desactivada o master bloqueado a mitad del proceso. Un envío pendiente de una red bloqueada se cobra en otra.
- Cambiar la tarifa con un envío pendiente: al pagarlo se usa la suya.
- El código de cobro no aparece en registros, auditoría, SMS al destinatario ni respuestas a otras agencias.
- Tras 500 operaciones aleatorias, todos los invariantes activos se cumplen.

## No hagas
Monedero.

## Contrato
Las rutas de esta fase dejan de responder 501. Si el contrato `1.0.0` no basta, propón el cambio, sigue `docs/10` para la versión y anótalo en `contrato/CAMBIOS.md`.
