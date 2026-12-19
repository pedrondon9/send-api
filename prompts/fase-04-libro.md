# Fase 04 — Libro de movimientos

**Lee:** `docs/04-datos-y-asientos.md` completo, `docs/03-arquitectura.md` (operación de dinero), `docs/02-reglas-de-negocio.md` (Masters, Comisiones, Anulación y Tesorería), fallos F02, F26 y F27.
**Depende de:** 03.

## Objetivo
El único lugar por donde se mueve dinero. **Es la fase más delicada: presenta primero el diseño y espera aprobación.**

## Haz
1. Tablas `master`, `agencia` (con `master_id` inmutable), `cuenta`, `asiento` y `movimiento` con todas las restricciones de `docs/04`, incluido el disparador de suma cero y la prohibición de editar o borrar.
2. `libro.registrar(tx, asiento)`: exige transacción abierta, bloquea las cuentas en orden de id y después de las demás filas (orden de `docs/03`), comprueba saldos, escribe movimientos y actualiza saldos.
3. `libro.invertir(tx, asientoId)`: crea el inverso una sola vez. Anular un envío **no** es un inverso: tiene su propio asiento, y otro «devolver comisión».
4. Funciones con nombre para cada asiento de la tabla de `docs/04`. Nadie compone movimientos a mano fuera de aquí.
5. Tabla y servicio de idempotencia.
6. `pnpm libro:verificar` con los dieciséis invariantes de `docs/04`. Los que dependan de tablas futuras se añaden en su fase y quedan anotados en `docs/ESTADO.md`.

## Pruebas obligatorias, con PostgreSQL real
- Cada asiento de la tabla, con números, y su inverso.
- F26 y F27.
- Cambiar el master de una agencia falla también con SQL directo.
- Anular un envío después de recoger y cobrar su comisión: cuadra y no falla.
- Devolver comisión tomando la parte de quien envía de una, dos y las tres cuentas, y sin saldo suficiente: Send pone lo que falta.
- `devoluciones_pendientes` solo llega a la agencia que entrega. Una incidencia, en sus dos finales, tomando de una, varias y ninguna cuenta: Send pone lo que falta y, si se rechaza, cada cuenta recupera lo suyo.
- Dos incidencias del mismo envío, y abrir, completar y resolver cada una: ningún índice lo impide, y repetir un paso sí falla. La de una entrega usa el importe de la devolución: `A`, `A + C` o `C`.
- Una incidencia reabierta aparta y resuelve otra vez, con sus propios asientos: ningún índice lo impide.
- Transferencia devuelta a cada cuenta de origen, una sola vez, y a `fondos_por_devolver` con el master de baja. De ahí solo sale hacia el banco o para compensar una reclamación de ese master.
- Compensación desde cada origen, también el saldo y la comisión de un punto de venta de la red y nunca de otra, parcial y total, y sin saldo suficiente: no cambia nada.
- Cambiar `es_empresa` falla también con SQL directo.
- F02: una prueba recorre el código y falla si otro módulo escribe en esas tablas.
- Insertar directamente un asiento descuadrado falla al confirmar.
- 200 transferencias simultáneas entre pocas cuentas: sin saldos negativos, sin interbloqueos sin resolver e invariantes correctos.
- Un fallo provocado en cada paso no deja rastro.
- La misma clave 20 veces a la vez produce un asiento y 20 respuestas iguales. Con otro contenido, 409.

## No hagas
Rutas HTTP ni operaciones de negocio.

## Terminado cuando
Las pruebas pasan 20 veces seguidas y el verificador detecta un descuadre introducido a propósito.
