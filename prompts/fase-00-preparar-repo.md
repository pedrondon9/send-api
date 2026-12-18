# Fase 00 — Revisar y preparar el repositorio

**Lee:** todo `docs/`, `config/` y `contrato/openapi.json`.
**Depende de:** nada.

## Objetivo
Encontrar contradicciones antes de programar y dejar el repositorio listo, sin perder el código antiguo.

## Haz
1. Mira el estado de git. Si hay cambios sin guardar, para y avisa.
2. Si el repositorio contiene la API anterior: propón la etiqueta `v0-anterior` y la rama `reescritura`. Créalas **después** de que Pedro lo apruebe. En la rama, retira el código antiguo en un solo commit. No reescribas el historial.
3. Busca secretos en el historial **sin mostrar sus valores**: indica archivo, commit y tipo.
4. Recorre con números cada operación de `docs/02`: envío de 100.000 en agencia y desde la app, recarga de 20.000, retiro de 10.000 y la anulación de cada una. Escribe sus asientos y comprueba que suman cero.
5. Cruza rutas, tablas, permisos y estados. Busca acciones sin ruta, rutas sin permiso y datos sin tabla.
6. Comprueba que cada fallo de `docs/09` queda impedido por el diseño.

## Entrega
`docs/revision-inicial.md`: contradicciones, huecos, riesgos, propuesta para cada uno y preguntas para Pedro por orden de importancia.

## No hagas
Código de la aplicación, ni recuperar módulos antiguos.
