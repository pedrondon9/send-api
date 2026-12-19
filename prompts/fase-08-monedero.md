# Fase 08 — Monedero

**Lee:** `docs/02-reglas-de-negocio.md` (recarga, retiro, envío desde la app), `docs/04-datos-y-asientos.md`, `docs/05-api.md` (Cliente), decisiones P2, P3 y P7.
**Depende de:** 07.

## Objetivo
Saldo del cliente: recargar, enviar, retirar y anular.

## Haz
1. Producto `monedero`, en la tabla `producto` de la fase 07, comprobado en cada operación. `monedero` apagado por defecto en producción.
2. Recarga con caducidad de 24 horas, verificación del documento en la primera y límite de saldo comprobado **al confirmar**.
3. Retiro con reserva. Envío desde la app con PIN y tarifa de app.
4. Pago en agencia de envíos de la app, con el reparto correspondiente.
5. Anulación por el cliente.
6. Historial, destinatarios recientes y cálculo de comisión con el ahorro frente a la agencia.
7. Bloqueo de un cliente: corta sesiones y operaciones nuevas. Lo pendiente sigue visible para la central.

## Pruebas obligatorias
- Cuenta sin verificar, bloqueada y con monedero apagado.
- Dos recargas a la vez que juntas superan el saldo máximo: una se rechaza **sin** mover dinero.
- Envío y retiro simultáneos con saldo para uno.
- Anular un envío devuelve solo el importe; anular un retiro, todo.
- Recarga caducada. Anular mientras la agencia paga.
- Recarga y retiro con comisión configurada distinta de 0: la parte del agente sale de la comisión.
- Durante la espera, ni enviar ni retirar, tampoco pagar un retiro pedido antes. Anular sí.
- Durante la espera de un punto de venta, 20 envíos y recargas mezclados a la vez no superan juntos el tope. Pagar retiros sigue funcionando.
- Un cliente no puede ver ni anular lo de otro.

## Contrato
Las rutas de esta fase dejan de responder 501. Si el contrato `1.0.0` no basta, propón el cambio, sigue `docs/10` para la versión y anótalo en `contrato/CAMBIOS.md`.
