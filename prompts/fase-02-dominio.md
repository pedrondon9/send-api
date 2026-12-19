# Fase 02 — Dinero y comisiones

**Lee:** `docs/02-reglas-de-negocio.md` (Comisiones y Límites), `config/*.json`, fallos F10 y F22.
**Depende de:** 01.

## Objetivo
`src/dominio`: cálculo puro y probado, usado después por toda la API y por el simulador.

## Haz
1. Tipo `Xaf` sobre `bigint`: crear desde texto, sumar, restar, comparar, dar formato `100.000 XAF`. Rechaza decimales, negativos donde no proceden y texto no numérico.
2. Porcentajes en puntos básicos con `floor` y redondeo con la mitad hacia arriba, solo con enteros.
3. Validación de una versión de tarifa, con todos los errores a la vez y no solo el primero.
4. `calcularEnvio`, `repartirEnvio`, `repartirAnulacion`, `calcularMonedero`: devuelven comisión y reparto, o un motivo tipado si no hay tramo.
5. Estados y transiciones de una operación.

## Pruebas obligatorias
- Todos los casos de `config/casos-comisiones.json`.
- F10 y F22.
- Pruebas por propiedades con importes y tarifas válidas al azar: el reparto suma siempre la comisión y ninguna parte de agente es negativa. Con un master `interno`, su parte es siempre 0.
- Reparto de un envío anulado, con y sin devolver la comisión, también si la red de quien envió no alcanza.
- Recargas y retiros: la parte del agente sale de la comisión. Con comisión 0 gana 0, y con el IVA nunca la supera.
- Bordes de cada tramo: `hasta`, `hasta + 1`, mínimo, mínimo − 1, máximo y máximo + 1.

## No hagas
Base de datos, HTTP ni fechas del sistema dentro de `dominio`.

## Terminado cuando
Cobertura de ramas completa en `dominio` y ninguna operación con `number` sobre importes.
