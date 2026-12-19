# Fase 07 — Envíos en agencia y caja

**Lee:** `docs/02-reglas-de-negocio.md` (Operaciones), `docs/04-datos-y-asientos.md`, `docs/05-api.md` (Agente), fallos F05 a F11, F15, F21 y F23.
**Depende de:** 06.

## Objetivo
Crear, buscar, pagar, consultar y anular envíos en agencia, con la caja del agente.

## Haz
1. Carga de la tarifa inicial desde `config/comisiones-iniciales.json` como versión vigente.
2. Tablas `operacion`, `operacion_codigo`, `anulacion` (con su origen), `devolucion_efectivo`, `devolucion_asignacion`, `devolucion_comision`, `incidencia`, `reclamacion_master`, `persona_ocasional`, `documento`, `producto`, `caja_sesion` y `caja_movimiento`. Cada operación comprueba que su producto está activo.
3. Abrir y cerrar caja, con efectivo contado y diferencia.
4. Crear envío, buscar cobro (permiso de 5 minutos), pagar, consultar por referencia, anular por el agente dentro de plazo con la prueba del remitente, y por la central. Devoluciones de efectivo: asignar, autorizar y entregar. Incidencias e informe de efectivo devuelto.
5. Resumen y movimientos de la agencia, con su comisión en cada operación.
6. Recibo como datos (sin comisión del agente) y reenvío por SMS a quien envió.
7. Añade a `libro:verificar` los invariantes 3, 4, 5, 13 y 14.

## Pruebas obligatorias
- F05, F06, F07, F08, F09, F10, F11, F15, F21 y F23.
- Anular un envío no devuelve la comisión; con «devolver comisión», sí, entre dos personas. También con la comisión ya recogida, sin saldo del master (lo completa Send, con alerta) y con un envío anulado hace 29 días; a los 31, no.
- Anular sin prueba, con la prueba sin SMS antes de un minuto, con otro documento o por encima del tope: no mueve nada. 20 anulaciones sin SMS a la vez no superan el tope.
- Anular desde la central no sube el saldo de ninguna agencia. Entregar dos veces a la vez: una. Asignar y entregar a la vez: gana una.
- Con la agencia de origen no operativa, anular sin asignar otra se rechaza.
- Incidencia con saldo, con saldo parcial y sin saldo, y con el master en liquidación o de baja: el remitente siempre cobra todo. Lo que pone Send coincide con la reclamación y la alerta; con el master de la empresa hay alerta y pérdida, pero no reclamación. Quien la abrió no la resuelve, ni a favor del remitente ni de la agencia.
- Incidencia de `anulacion` sobre un envío anulado por la central: se rechaza, también insertándola con SQL directo. La de su entrega se rechaza antes de entregar y se admite después. El cliente nunca cobra dos veces.
- Reabrir una incidencia resuelta a favor de la agencia: a los 30 días sí, a los 31 no, y una sola vez, también con dos a la vez. No la reabre quien abrió o resolvió la primera, ni la resuelve quien resolvió la primera.
- Incidencia de cobro sobre un envío pagado, de agencia y de la app: responden la agencia que pagó y su master, nunca los de origen. El envío sigue `pagada`. A los 31 días del pago, o con una ya abierta, se rechaza. Muestra los últimos 4 del documento y nunca el número completo. Se entrega al destinatario.
- Pagar un envío de la misma red crea una alerta y no impide el pago. La segunda incidencia de cobro en 30 días en la agencia que pagó crea otra; a los 31 días, no.
- Incidencia con la única agencia operativa de la empresa reclamada: entrega otra red. Con otra de la empresa operativa, elegir otra red se rechaza.
- Crear un envío con el teléfono de acceso de un agente, un master o alguien de la central, también de baja o con otro formato del mismo número: `TELEFONO_NO_VALIDO`, con la misma respuesta en todos los casos y sin mover nada.
- La tercera anulación con el mismo teléfono en 30 días crea una alerta; en otra agencia, o a los 31 días, no.
- Durante la espera, 20 envíos a la vez no superan el tope. Pagar sigue funcionando.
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
