# Fase 04 — Libro de movimientos

**Lee:** `docs/04-datos-y-asientos.md` completo, `docs/03-arquitectura.md` (operación de dinero), fallo F02.
**Depende de:** 03.

## Objetivo
El único lugar por donde se mueve dinero. **Es la fase más delicada: presenta primero el diseño y espera aprobación.**

## Haz
1. Tablas `cuenta`, `asiento` y `movimiento` con todas las restricciones de `docs/04`, incluido el disparador de suma cero y la prohibición de editar o borrar.
2. `libro.registrar(tx, asiento)`: exige transacción abierta, bloquea las cuentas en orden de id, comprueba saldos, escribe movimientos y actualiza saldos.
3. `libro.invertir(tx, asientoId)`: crea el inverso una sola vez, con el caso especial de `comision_agente` descrito en `docs/04`.
4. Funciones con nombre para cada asiento de la tabla de `docs/04`. Nadie compone movimientos a mano fuera de aquí.
5. Tabla y servicio de idempotencia.
6. `pnpm libro:verificar` con los cinco invariantes. Los que dependan de tablas futuras se añaden en su fase y quedan anotados en `docs/ESTADO.md`.

## Pruebas obligatorias, con PostgreSQL real
- Cada asiento de la tabla, con números, y su inverso.
- F02: una prueba recorre el código y falla si otro módulo escribe en esas tablas.
- Insertar directamente un asiento descuadrado falla al confirmar.
- 200 transferencias simultáneas entre pocas cuentas: sin saldos negativos, sin interbloqueos sin resolver e invariantes correctos.
- Un fallo provocado en cada paso no deja rastro.
- La misma clave 20 veces a la vez produce un asiento y 20 respuestas iguales. Con otro contenido, 409.

## No hagas
Rutas HTTP ni operaciones de negocio.

## Terminado cuando
Las pruebas pasan 20 veces seguidas y el verificador detecta un descuadre introducido a propósito.
