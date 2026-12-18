# Fase 06 — Clientes y SMS

**Lee:** `docs/02-reglas-de-negocio.md` (SMS), `docs/06-seguridad.md` (Códigos y Abuso), decisión P13, fallos F12 y F18.
**Depende de:** 05.

## Objetivo
Registro público con verificación del teléfono y envío de SMS que nunca pone en riesgo una operación.

## Haz
1. Interfaz `ProveedorSms` con dos implementaciones: Twilio y simulado. El simulado guarda mensajes consultables **solo** en local y ensayo.
2. `mensaje_salida` escrita en la misma transacción que el hecho. El trabajador envía, reintenta con espera creciente y se rinde con una alerta. Un mensaje no se envía dos veces por un reintento del trabajador; si el proveedor no permite garantizarlo, explica el caso restante.
3. Plantillas en español y francés con variables tipadas. Longitud medida en segmentos.
4. Registro en tres pasos, entrada, segundo factor en dispositivo nuevo, recuperación, cambio de teléfono, PIN del cliente.
5. Cuenta del libro del cliente, creada al completar el registro.
6. Límites de envío por teléfono, IP, dispositivo y día.

## Pruebas obligatorias
- F12: con el proveedor caído, lento o rechazando, la API responde y el proceso sigue vivo.
- F18: ninguna plantilla acepta contraseña ni PIN.
- Código caducado, usado, equivocado 5 veces y de otro propósito.
- Números de otros países rechazados. Dos registros simultáneos del mismo teléfono: uno.

## Terminado cuando
Un registro completo funciona con el proveedor simulado y el corte diario de SMS se dispara en una prueba.

## Contrato
Las rutas de esta fase dejan de responder 501. Si el contrato `1.0.0` no basta, propón el cambio, sigue `docs/10` para la versión y anótalo en `contrato/CAMBIOS.md`.
