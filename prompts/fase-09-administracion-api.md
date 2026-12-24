# Fase 09 — Administración en la API

**Lee:** `docs/02-reglas-de-negocio.md` (Versiones, Masters, Baja de un master, Recarga de un master, Tesorería, Justificantes, Verificación bancaria, Reembolso de un master, Reclamaciones contra un master, Alertas), `docs/06-seguridad.md` (Justificantes), `docs/05-api.md` (Administración), decisiones P5, P18, P19, P20, 39, 40, 41, 48, 52, 54 y 55, fallos F03, F04, F16c, F21, F25, F25b, F25c, F25d, F26, F27 y F29.
**Depende de:** 08.

## Objetivo
Todo lo que la central y los masters necesitan. **Se hace en dos entregas.** Al terminar la primera, para y espera aprobación.
- **Entrega A:** puntos 1 y 2, con las tareas nocturnas y alertas que necesitan.
- **Entrega B:** puntos 3 a 10.

## Haz
1. Masters y su red, con las rutas `/master/…`: recargar y retirar saldo, recoger comisión, pasarla a saldo, operaciones, movimientos e informe por punto de venta.
2. Banco: justificantes en el volumen cifrado, recarga de master (solicitar, registrar, verificar, aceptar y anular), verificación, bandeja e informe de conciliación.
   Reembolsos y cobros de comisión: cuenta bancaria, pedir, tomar, confirmar desde el límite, revisar tras un cambio de cuenta, reasignar, aprobar con justificante, rechazar, anular y conciliar.
   Tesorería: reinversión, aportación, devolución, retirada de ganancias, pago de IVA y recarga al master de la empresa, con las cuentas de destino de Send (tablas `cuenta_destino_send` y `cambio_cuenta_destino`). Completa en `libro:verificar` los invariantes 6 a 12, 15 y 16. Transferencias devueltas y fondos por devolver.
   Reclamaciones contra un master: bloqueo de reembolsos, tope diario de recargas a puntos, compensación, cierre como incobrable e informe, con tablas `peticion_reclamacion` y `salida_fondos`.
   Liquidación y baja de un master: empezar, concentrar, reembolsar y baja definitiva.
3. Tarifas: borrador, simulación con `dominio`, propuesta, aprobación por otra persona, entrada en vigor programada, rechazo e historial con diferencias.
4. Productos, parámetros y límites, con auditoría. Los protegidos, con dos personas.
5. Buscador de operaciones con filtros y detalle con asientos.
6. Alertas con reglas y cierre manual, sin duplicar una alerta que ya está abierta.
7. Informes calculados **desde el libro**, no estimados: importes, comisión por beneficiario, ciudades, canales, y CSV. Además, el informe diario de reembolsos para la contable.
8. Tarea nocturna: verificar el libro, caducar recargas y revisar envíos sin cobrar. Los reembolsos con más de 48 horas en proceso se revisan cada hora.
9. Peticiones de la app de administración que siguen abiertas (`contrato/PETICIONES.md` de su repositorio):
   - **11.** Control de cambios simultáneos en borradores de tarifa, parámetros y agencias: un campo `version` que se devuelve al guardar y, si ya cambió, `ESTADO_NO_VALIDO`.
   - **13.** Saber qué es el objeto de una alerta y adónde lleva. `Alerta.objeto` es texto, y convertirlo en un objeto rompería el contrato: va en un campo nuevo con `{ tipo, id }`. La tabla `alerta` guarda los dos desde la fase 05.
   - **20.** Escribir en el contrato que JSON o CSV se elige con la cabecera `Accept`.
   - **32.** Candidatos para reasignar un reembolso o una salida, para quien tiene `reembolsos.reasignar` y no `usuarios.gestionar`.
10. `GET /admin/alertas` y resolverlas (decisión 82): la fase 05 solo las crea.

## Pruebas obligatorias
- F03, F04, F16c, F21, F25, F25b, F25c, F25d, F26, F27 y F29.
- Ningún camino lleva dinero de `ingresos_send` o `tesoreria_central` a un master que no sea el de la empresa.
- Baja de un master: con un franco en cualquiera de sus cuentas, una recarga o un reembolso pendiente, se rechaza, también si aparece entre la petición y la confirmación. Concentrar dos veces a la vez mueve el dinero una. Un envío pendiente de su red se cobra en otra agencia e impide la baja.
- Liquidación con una devolución pendiente en la red: se rechaza. Concentrar no toca `devoluciones_pendientes`. Con una cuenta bancaria de 29 días, el reembolso no se toma hasta las 72 horas.
- La baja con una salida sin conciliar se rechaza. Transferencia devuelta antes y después de conciliar, y dos veces a la vez: un asiento.
- Transferencia devuelta con el master de baja: sigue de baja y la alerta no se puede cerrar. La salida exige una cuenta nueva del mismo titular y otra persona. Dos salidas a la vez: una. Si el banco la devuelve, el dinero vuelve a `fondos_por_devolver`.
- Con una reclamación abierta: pedir un reembolso o un cobro de comisión, reembolsar en la liquidación y sacar fondos por devolver dan `RECLAMACION_ABIERTA`. Recargar puntos, recoger comisión y operar siguen funcionando. Al cerrarse, vuelve a poder pedir.
- Incidencia sin cubrir: desde que se abre, el master recibe `RECLAMACION_ABIERTA` y el tope de recargas, también si pide el reembolso a la vez. Cubierta del todo, no. Al resolverla a favor de la agencia, terminan.
- El mismo número bancario en dos entradas o en dos salidas de tipos distintos, también a la vez: una se rechaza. Entre una entrada y una salida, se admite. Tras rechazar una entrada, se puede usar otra vez.
- Compensar desde cada origen, en varias veces, por más de lo pendiente y sin saldo al confirmar. Dos confirmaciones a la vez: un asiento. Quien la pidió no la confirma. El SMS sale una vez.
- Compensar desde un punto de venta: avisa por SMS a los dos, no cambia su caja, y con un punto de otra red se rechaza.
- Tope de recargas a puntos: 20 recargas creadas o aceptadas a la vez no lo superan, tampoco las creadas antes de la reclamación. Se reinicia a medianoche de `Africa/Malabo` y desaparece al cerrarla. Un superadmin solo no lo cambia.
- Incidencia sin cubrir en una agencia del master de la empresa: paga Send, figura como pérdida en el informe de incidencias, y no hay reclamación, bloqueo ni tope.
- Compensar y declarar incobrable a la vez: una sola petición pendiente. Incobrable no crea asiento, y el informe cuadra: importe = compensado + pendiente + pérdida.
- Diez reembolsos pequeños que juntos alcanzan el tope: el que lo alcanza necesita a otra persona, también si se toman a la vez. Saldo y comisión suman juntos.
- Un superadmin solo no cambia un parámetro protegido, ni mezclándolo con otros.
- Durante la espera de un master: ni pide ni se le toma un reembolso, y sus recargas a puntos de venta no se aceptan. El reembolso que la central pide en su liquidación sí se toma.
- Verificar, aceptar y anular a la vez una recarga: un solo resultado. Quien la registró no puede verificarla.
- Salida de Send, y de fondos por devolver: sin cuenta de destino registrada, o con una que dejó de estar vigente, no avanza. Quien la pidió no la transfiere. Ni quien la pidió ni quien la transfirió la concilia. Solo ven el número completo quienes indica `docs/02`.
- Confirmar una cuenta bancaria, de un master o de Send, con otro número que acaba en los mismos 4: no cambia nada.
- Reembolso por debajo del mínimo: se rechaza. El de una liquidación con un resto de 1 XAF, no.
- Dos retiradas de ganancias a la vez que juntas superan el saldo: una se rechaza.
- Archivos: extensión falsa, imagen con ubicación, imagen gigante, PDF con JavaScript, más de 10 MB, sexto archivo, archivo repetido y descarga desde otra red.
- Una salida sin conciliar en plazo crea una sola alerta y no se deshace.
- Un reembolso de 48 horas en proceso crea una sola alerta y no se libera. Reasignarlo no reinicia el plazo ni permite a un superadmin volver a quedárselo.
- Quien propone una tarifa no puede aprobarla, tampoco con otra sesión ni con una cuenta con relación reciente, en ningún sentido. Dos aprobaciones a la vez dejan una vigente.
- Una tarifa programada entra a su hora de `Africa/Malabo`, con el trabajador parado y arrancado después.
- Los informes coinciden con la suma del libro en un conjunto de datos conocido, también alrededor de medianoche.
- CSV con una celda que empieza por `=`.
- El total aprobado del informe de reembolsos coincide con los movimientos de `reembolsos_reservados` a `banco_respaldo` del mismo periodo.

## Contrato
Las rutas de esta fase dejan de responder 501. Si el contrato `1.0.0` no basta, propón el cambio, sigue `docs/10` para la versión y anótalo en `contrato/CAMBIOS.md`.
