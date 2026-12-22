# Revisión inicial

Resultado de la fase 00, hecho sobre el contrato `1.0.0-borrador.9`. Todavía no hay código: se ha comprobado el diseño, no un programa.

**Conclusión.** Pedro cerró definitivamente la fase 00 el 2026-12-19. Una revisión posterior, sobre el commit `a163f56`, encontró tres problemas graves y tres medios que este documento no recogía o daba por menores. Todos están decididos y el contrato `1.0.0` los incluye (fase 03). No queda ninguna pregunta de la fase 00. Las dudas de otras fases están en la tabla siguiente.

## Dudas para fases posteriores
La fase 00 no admite más preguntas. Una duda nueva se añade aquí con la fase en la que hay que decidirla, y se pregunta a Pedro al llegar a ella, antes de programarla.

| Duda | Fase | Mientras tanto |
|---|---|---|
| ¿Son correctos 60 segundos para recuperar una clave de idempotencia abandonada? (M15) | 04 | 60 segundos |
| ¿Son correctas 72 horas para confirmar una petición de dos personas? (M15) | 05 | 72 horas |
| ¿Basta con los límites por IP y por cuenta para los clientes, sin bloqueo automático? (M10) | 06 | Sí |
| ¿Son correctos los valores de las anulaciones y entregas sin SMS? (P24) | 07 | 3 al día y 300.000 XAF contando ambas juntas; alerta desde la segunda en 7 días |
| ¿Qué se hace con un retiro que nadie recoge? (M1) | 08 | No caduca |
| ¿El banco cobra comisión al devolver una transferencia? Entonces llegaría menos importe del que salió | 09 | Solo se admite el importe exacto |
| ¿Qué se hace con un envío que nadie cobra? (P9) | 11, antes del piloto | Alerta a los 30 días |
| ¿Se libera el teléfono de acceso de una cuenta dada de baja, conservando el histórico? (M11) | 05 | Sigue ocupado |
| ¿El titular de dos puntos, o un master o agente que quiera ser cliente, necesita dos números? (M12) | 06 | Sí: un teléfono, una cuenta |
| ¿Cuenta como relación reciente que la misma persona cambiara el rol de las dos cuentas? (M21) | 05 | No |
| ¿Ve el master el motivo de un reembolso rechazado? (M23) | 09 | No |
| ¿Cuánto tiempo guarda la agencia el comprobante firmado, y se pide en una incidencia? (M37) | 07 | Lo guarda la agencia; no se pide |
| Si ninguna agencia de la empresa está operativa y la reclamada es de otra red, ¿quién entrega el dinero de una incidencia? (M41) | 09 | Solo una agencia de la empresa |
| ¿Hacen falta dos personas para que un superadmin bloquee, dé de baja o baje de rol a otro? (M13) | 09 | Basta una |

Antes de abrir al público siguen pendientes P2, P3, P10 y P11, que no dependen del código.

## Interpretaciones de las decisiones de `borrador.9`
Cosas que las decisiones no decían y hubo que concretar. Pedro las confirmó todas el 2026-12-19.
- **Tope de recargas con una reclamación.** Suma las de todos los puntos del master y se comprueba también al aceptarlas, incluidas las creadas antes.
- **Reclamación y salidas de la central.** El bloqueo vale también para el reembolso de la liquidación y la salida de fondos por devolver. Si no, el dinero saldría antes de cobrar.
- **Reembolsos pedidos antes de la reclamación.** Siguen su curso.
- **Quién compensa.** Quien tiene `masters.gestionar`, que ya mueve el dinero del master en una liquidación.
- **Reclamación y baja.** Una abierta no impide la baja definitiva.
- **Comisión del master en una incidencia.** Incluye la que está por recoger en la agencia reclamada, porque ya es suya. No la de sus otras agencias.
- **Apartar al abrir.** También se aparta el dinero del master, para que no lo retire mientras se decide. Send solo paga al resolver.
- **Teléfono del remitente.** Se rechaza también el de una cuenta de baja, mientras siga ocupado (M11).
- **Fondos por devolver.** Los gestiona quien tiene `masters.recargar`. La cuenta nueva debe ser distinta de la que falló.
- **Reasignar una devolución.** Se añadió una ruta para pasarla a otra agencia. Sin ella, una red bloqueada con devoluciones pendientes no se podría liquidar nunca.
- **«Devoluciones de su red»** son las que debe entregar una agencia de ese master. Las ya asignadas a la empresa no impiden liquidarlo.
- **Entrega por encima del tope.** «Solo la central» se aplica como una autorización de la central para esa entrega, porque la central no maneja efectivo.
- **Incidencia.** Resolverla a favor del remitente exige una segunda persona: quita dinero a una agencia. El dinero lo entrega otra agencia, no la reclamada.
- **Salidas en espera.** Las nuevas se rechazan y las ya pedidas no avanzan. No se guardan para ejecutarlas después.
- **Suma de 24 horas.** Los reembolsos de saldo y los cobros de comisión cuentan juntos, porque van a la misma cuenta bancaria.
- **Parámetros protegidos.** Además de los topes que activan a una segunda persona, se protegen los de la espera, las devoluciones sin SMS y la liquidación.
- **PIN del cliente.** `docs/06` ya decía que lo recupera con contraseña y SMS, pero no había ruta. Se añadió.
- **Comisión de recargas y retiros.** Se redondea hacia abajo, a favor del cliente.

## Recorrido numérico
Con la tarifa inicial y masters `capital_propio`. Cada asiento suma cero, y ninguna cuenta queda en negativo salvo las que lo admiten. `A` importe, `C` comisión.

| Operación | Asiento | Caja |
|---|---|---|
| Envío de 100.000 en agencia, `C` 2.000 | agente −102.000 · envios_pendientes +100.000 · comision_agencia +700 · por_repartir +1.300 | +102.000 |
| Su pago | envios_pendientes −100.000 · agente de pago +100.000 · por_repartir −1.300 · comision_agencia +700 · iva +300 · ingresos_send +300 | −100.000 |
| Lo anula el agente | envios_pendientes −100.000 · agente +100.000 · por_repartir −1.300 · iva +300 · ingresos_send +1.000 | −100.000 |
| Lo anula la central | envios_pendientes −100.000 · devoluciones_pendientes +100.000 · por_repartir −1.300 · iva +300 · ingresos_send +1.000 | — |
| Se entrega el efectivo | devoluciones_pendientes −100.000 · agencia que entrega +100.000 | −100.000 |
| Además, devolver la comisión | comision_agencia −700 · ingresos_send −1.300 · devoluciones_pendientes +2.000 | — |
| Lo mismo, si la red solo tiene 200 | comision_master −200 · ingresos_send −1.800 · devoluciones_pendientes +2.000 | — |
| Envío de 100.000 desde la app, `C` 800 | cliente −100.800 · envios_pendientes +100.000 · por_repartir +800 | — |
| Su pago | envios_pendientes −100.000 · agente +100.000 · por_repartir −800 · comision_agencia +400 · iva +120 · ingresos_send +280 | −100.000 |
| Anularlo | envios_pendientes −100.000 · cliente +100.000 · por_repartir −800 · iva +120 · ingresos_send +680 | — |
| Recarga de 20.000, al 0 % | agente −20.000 · cliente +20.000 | +20.000 |
| La misma, con un 2 % al cliente y un 50 % al agente | agente −20.000 · cliente +19.600 · comision_agencia +200 · iva +60 · ingresos_send +140 | +20.000 |
| Anular la recarga | Ninguno: solo se anula o caduca antes de mover dinero | — |
| Retiro de 10.000, al 0 % | cliente −10.000 · envios_pendientes +10.000 | — |
| Su pago | envios_pendientes −10.000 · agente +10.000 | −10.000 |
| Anularlo | Inverso exacto de la reserva | — |
| Incidencia de 100.000; la agencia tiene 30.000 y su master, 700, 2.300 y 40.000 | agente −30.000 · comision_agencia −700 · comision_master −2.300 · master −40.000 · incidencias_reservadas +73.000 | — |
| Se resuelve a favor de quien reclama | incidencias_reservadas −73.000 · ingresos_send −27.000 · devoluciones_pendientes +100.000 | — |
| O a favor de la agencia | Inverso: cada cuenta recupera lo suyo | — |
| La misma, con el master de baja | ingresos_send −100.000 · devoluciones_pendientes +100.000 | — |
| Incidencia por la entrega de una comisión de 2.000, con saldo | agente −2.000 · incidencias_reservadas +2.000 | — |
| Se resuelve a favor del remitente | incidencias_reservadas −2.000 · devoluciones_pendientes +2.000 | — |
| Incidencia de cobro de 100.000; la agencia que pagó tiene 60.000, y su red, 700 | agente −60.000 · comision_agencia −700 · incidencias_reservadas +60.700 | — |
| Se resuelve a favor del destinatario | incidencias_reservadas −60.700 · ingresos_send −39.300 · devoluciones_pendientes +100.000 | — |
| Transferencia devuelta de 300.000 | banco_respaldo −300.000 · master +300.000 | — |
| La misma, con el master de baja | banco_respaldo −300.000 · fondos_por_devolver +300.000 | — |
| Compensar 20.000 de los 27.000 que adelantó Send | master −20.000 · ingresos_send +20.000 | — |
| Compensar 4.000 desde el saldo de un punto de venta | agente −4.000 · ingresos_send +4.000 | — |
| Declarar incobrable el resto | Ninguno: 3.000 de pérdida en el informe | — |
| Se devuelve a su titular | fondos_por_devolver −300.000 · salidas_reservadas +300.000, y al transferir salidas_reservadas −300.000 · banco_respaldo +300.000 | — |

Además:
- Los 182 casos válidos de `config/casos-comisiones.json` coinciden con la tarifa y las reglas.
- En 300.000 repartos al azar, con porcentajes válidos, la parte de los agentes más el IVA nunca supera la comisión.

## Estado del repositorio y secretos
- **Sin código anterior, no se crea `v0-anterior`** ni la rama `reescritura`: este repositorio empezó vacío de código.
- **Búsqueda de secretos** en todo el historial, hasta el commit `a163f56`, por patrones habituales: claves de AWS, identificadores y claves de Twilio, cadenas de conexión de MongoDB, claves privadas y tokens JWT. **Ninguna coincidencia.** `.env.example` no lleva valores secretos y ningún `.env` se ha subido nunca. No sustituye a la herramienta que añade la fase 01.
- Esto no cubre el repositorio del sistema anterior: sus claves se dan por comprometidas (`docs/06-seguridad.md`).

## Cruce de rutas, tablas y permisos
237 operaciones. Todas declaran permiso y aplicación, y todas tienen tablas en `docs/04`. «Libro» son `cuenta`, `asiento` y `movimiento`.

| Grupo | Rutas | Permisos | Tablas principales |
|---|---|---|---|
| Acceso e invitaciones | 13 | `publica`, `sesion` | `usuario`, `invitacion`, `codigo_verificacion`, `segundo_factor`, `codigo_recuperacion`, `dispositivo`, `intento_acceso`, `sesion`, `espera_salidas` |
| Cuenta propia | 10 | `cliente`, `sesion` | `usuario`, `sesion`, `credencial_pin`, `codigo_verificacion`, `espera_salidas` |
| Datos públicos | 4 | `publica` | `agencia`, `ciudad`, `tarifa_version`, `tarifa_tramo` |
| Monedero | 10 | `sesion` | `operacion`, `operacion_codigo`, `anulacion`, `cliente`, `producto`, libro |
| Punto de venta | 21 | `agencia` | `operacion`, `operacion_codigo`, `anulacion`, `devolucion_efectivo`, `caja_sesion`, `caja_movimiento`, `recarga_agente`, `documento`, `persona_ocasional`, libro |
| Master: su red | 26 | `red.comisiones`, `red.gestionar`, `red.saldo`, `red.ver` | `master`, `agencia`, `recarga_agente`, `recarga_master`, `reembolso_master`, `justificante`, libro |
| Central: anular, devoluciones e incidencias | 14 | `operaciones.anular`, `operaciones.ver` | `operacion`, `anulacion`, `devolucion_comision`, `devolucion_efectivo`, `devolucion_asignacion`, `incidencia`, `reclamacion_master`, libro |
| Central: esperas | 4 | `esperas.levantar` | `espera_salidas`, `levantamiento_espera` |
| Central: agencias | 10 | `agencias.gestionar`, `masters.gestionar`, `operaciones.ver` | `agencia`, `usuario_bloqueo`, `invitacion`, `credencial_pin`, `cambio_telefono`, `recarga_agente`, libro |
| Central: cambios de teléfono y de cuenta | 15 | `agencias.gestionar`, `masters.gestionar`, `usuarios.gestionar` | `cambio_telefono`, `cambio_cuenta_bancaria`, `cuenta_bancaria`, `vinculo_cuentas` |
| Central: masters, liquidación y baja | 20 | `masters.gestionar`, `masters.recargar`, `operaciones.ver` | `master`, `baja_master`, `recarga_master`, `reembolso_master`, `cambio_telefono`, `cambio_cuenta_bancaria`, libro |
| Central: recargas y reembolsos | 12 | `masters.recargar`, `operaciones.ver`, `reembolsos.reasignar` | `recarga_master`, `reembolso_master`, `reembolso_toma`, `operacion_bancaria`, libro |
| Central: banco | 11 | `banco.operar`, `banco.verificar` | `operacion_bancaria`, `numero_bancario`, `justificante`, `verificacion_bancaria`, `transferencia_devuelta`, libro |
| Central: reclamaciones | 6 | `masters.gestionar`, `operaciones.ver` | `reclamacion_master`, `peticion_reclamacion`, libro |
| Central: fondos por devolver | 6 | `masters.recargar` | `salida_fondos`, `cuenta_bancaria`, `operacion_bancaria`, libro |
| Central: tesorería e IVA | 12 | `ganancias.retirar`, `iva.pagar`, `masters.recargar`, `tesoreria.ver` | `movimiento_central`, `recarga_master`, `operacion_bancaria`, libro |
| Central: clientes | 3 | `clientes.bloquear`, `operaciones.ver` | `cliente`, `sesion` |
| Central: tarifas | 7 | `operaciones.ver`, `tarifas.aprobar`, `tarifas.proponer` | `tarifa_version`, `tarifa_tramo` |
| Central: productos y parámetros | 7 | `configuracion.cambiar`, `operaciones.ver` | `producto`, `parametro`, `cambio_parametros` |
| Central: personal | 15 | `usuarios.gestionar` | `usuario`, `usuario_rol`, `rol`, `nombramiento`, `restablecimiento_acceso`, `cambio_telefono`, `vinculo_cuentas`, `usuario_bloqueo` |
| Central: informes, alertas y auditoría | 11 | `auditoria.ver`, `banco.verificar`, `operaciones.ver` | `alerta`, `auditoria`, `mensaje_salida`, libro y las tablas que resumen |

Comprobado sobre el contrato completo:
- Todos los permisos están en `docs/02` o `docs/05`.
- Toda ruta que mueve dinero exige `Idempotency-Key`. Toda ruta con clave declara `OPERACION_EN_CURSO`.
- Toda ruta que pide sesión reforzada declara `SEGUNDO_FACTOR`, y toda la que confirma con el PIN, `PIN_INCORRECTO`.
- Todos los tipos de operación están descritos en `docs/02`.

**Acciones sin ruta:** crear y editar ciudades (M3) y gestionar varios empleados por agencia (M4). La fase 03 añadió las de reasignar una salida de la central (M30), registrar las cuentas de destino de Send (G21), reabrir una incidencia (G23) y retener un envío (D3). **Tablas sin ruta propia, a propósito:** `rol`, que es fija, y `vinculo_cuentas`, `intento_acceso` e `idempotencia`, que son internas.

## Fallos del sistema anterior
Qué los impide en el diseño. La prueba llega en la fase que indica `docs/09`.

| Id | Qué lo impide |
|---|---|
| F01 | Ninguna ruta pública crea personal. Solo el comando del servidor y dos personas crean superadmins |
| F02 | Ninguna entrada del contrato fija un saldo. Solo `libro` escribe cuentas |
| F03 | Bloqueo de la operación, clave de idempotencia y un solo asiento de cada tipo por operación |
| F04 | La agencia y el master salen de la sesión; lo ajeno responde `NO_ENCONTRADO` |
| F05 | Condición sobre el estado `pendiente` con la fila bloqueada |
| F06 | `cuenta.saldo >= 0` en la base y comprobación tras el bloqueo |
| F07 | Asiento propio de anulación. El importe espera en `devoluciones_pendientes` hasta entregarse |
| F08 | Cada uno anula solo lo suyo, y todo saldo cambia por un asiento |
| F09 | `Xaf` solo admite enteros no negativos, y el mínimo es de 1.000 |
| F10 | Sin tramo no hay comisión y no se crea nada |
| F11 | Todo ocurre en una transacción; una cuenta que falta la revierte |
| F12 | Los SMS salen después, por `mensaje_salida` |
| F13 | Los objetos de entrada rechazan campos de más, y la identidad sale de la sesión |
| F14 | Sesiones en la base, que se cierran al desactivar o bloquear |
| F15 | Esquemas de salida explícitos. El código de cobro solo llega a quien envió y a su agencia |
| F16 | Permisos `red.…` separados de los de la central |
| F16b | Dos personas para el teléfono de acceso, y `yo/telefono` solo para clientes. El PIN exige el actual, y las salidas esperan |
| F16c | Regla de los 30 días en los dos sentidos, y topes por suma |
| F17 | Vive en las aplicaciones. Aquí, ninguna respuesta lleva secretos |
| F18 | Ninguna ruta genera ni envía contraseñas o PIN |
| F19 | Vive en las aplicaciones. Las sesiones son cookies opacas |
| F20 | Regla de lint de la fase 01 |
| F21 | Los filtros se definen como texto literal |
| F22 | Solo enteros, y Send recibe el resto |
| F23 | Un estado final no cambia nunca |
| F24 | Cada error tiene su código HTTP en `docs/05` |
| F25 | Solo quien lo tomó aprueba, y un solo asiento de aprobación |
| F25b | El importe se aparta al pedirlo |
| F25c | Se toma antes de transferir, y solo quien lo tomó lo resuelve |
| F25d | Cuenta bancaria con dos personas, y revisión si cambia |
| F26 | La comisión tiene un solo dueño. `comision_agencia` solo va a su master, se revierte, o paga una incidencia o reclamación de su red |
| F27 | `tesoreria_central` solo sube desde ganancias o banco, con dos personas |
| F28 | Los roles salen de la tabla y de la sesión |
| F29 | Justificante obligatorio, verificación de otra persona y archivos en el servidor propio |

Ninguno queda sin cubrir.

## Graves

Ninguna sin decidir. G21 a G23 están pendientes de aplicar en el contrato. Resueltas en `1.0.0-borrador.5` (Pedro, 2026-12-19):

| N.º | Problema | Solución |
|---|---|---|
| G1 | El saldo de un reembolso no se reservaba | Se aparta al pedirlo en `reembolsos_reservados` |
| G2 | La doble aprobación se saltaba con una segunda cuenta propia | Regla de los 30 días en los dos sentidos y cuenta con 30 días de antigüedad |
| G3 | Cualquiera podía bloquear cuentas ajenas | Límites por IP, bloqueo temporal y dispositivos reconocidos |
| G4 | Con la reserva, el agente aún podía anular, u otra cajera rechazar o transferir, un reembolso ya transferido | Se toma antes de transferir y solo quien lo tomó lo resuelve |
| G5 | `CUENTA_BLOQUEADA` con la contraseña correcta permitía seguir adivinándola durante un bloqueo automático | Durante el bloqueo no se comprueba: siempre `DEMASIADOS_INTENTOS` |

Resueltas en `1.0.0-borrador.7` (Pedro, 2026-12-19):

| N.º | Problema | Solución |
|---|---|---|
| G6 | Anular un envío cuya comisión ya había recogido el master dejaba sin fondos la devolución | La comisión no se devuelve; lo ganado no se toca |
| G7 | Reinvertir ganancias como recarga normal permitía que una sola persona las pasara a un master cómplice | Las ganancias nunca van a un master: tesorería central con dos personas |
| G8 | Cambiar un master externo a `interno` le habría dado acceso a la tesorería | Solo recarga al master de la empresa, marcado por el servidor y fijo |
| G9 | Retirar ganancias o pagar el IVA sin apartar antes el importe repetía el fallo G1 | Se aparta al pedirlo y se transfiere después de confirmado |

Resueltas en `1.0.0-borrador.9`, tras las dos revisiones de la fase 00 (Pedro, 2026-12-19):

| N.º | Problema | Solución |
|---|---|---|
| G10 | Una devolución sin entregar subía el saldo de la agencia, y una liquidación se lo llevaba | Cuenta `devoluciones_pendientes`: el importe va a quien entrega el efectivo |
| G11 | Con el SMS de un agente o master se podía cambiar su PIN | El PIN exige el actual, y las salidas de dinero esperan 24 horas |
| G12 | Un agente podía anular y quedarse con el efectivo | Prueba del remitente, tope sin SMS, aviso e incidencias. El teléfono del remitente no puede ser de alguien de Send. El riesgo que queda está en `docs/06` |
| G13 | La parte del agente en recargas y retiros podía superar lo cobrado | Se calcula sobre la comisión y se valida |
| G14 | Con el master de baja o sin saldo, el remitente de una incidencia no cobraba, y una transferencia devuelta no tenía dónde registrarse | Send adelanta lo que falte, y cuenta `fondos_por_devolver` |

Resueltas después, sin cambiar de versión, tras la revisión del commit `8050a0e` (Pedro, 2026-12-19):

| N.º | Problema | Solución |
|---|---|---|
| G15 | En espera, un punto de venta podía vaciar su saldo con recargas de monedero | Comparten tope con los envíos |
| G16 | Una agencia podía marcar como pagado un envío que el destinatario no cobró, sin procedimiento | Incidencias de cobro y dos alertas. El riesgo que queda está en `docs/06` |
| G17 | El índice de un asiento de cada tipo por operación impedía completar una incidencia o abrir otra | Unicidad por incidencia y por devolución |
| G18 | Una incidencia sobre la entrega de una comisión se habría pagado por el importe del envío | El importe es el de la devolución reclamada |
| G19 | El master podía retirar dinero entre abrir una incidencia sin cubrir y resolverla | Bloqueo y tope desde que se abre |
| G20 | No había un orden de bloqueo común a master, agencia, operación y cuentas | Orden único en `docs/03` |

**Interpretaciones de estos cambios, confirmadas por Pedro el 2026-12-19:**
- Las incidencias de cobro valen para envíos de agencia y de la app, no para retiros.
- La devolución de un cobro se entrega al destinatario, con su documento y un SMS a su teléfono.
- El documento de quien cobró se muestra con su tipo y los últimos 4, nunca completo.
- El bloqueo por una incidencia sin cubrir incluye el reembolso de la liquidación y los fondos por devolver, igual que una reclamación.
- El pago entre agencias de la misma red avisa, pero no se impide. Vale también para la red de la empresa.
- Los números de las transferencias devueltas cuentan como entradas.

Decididas tras la revisión del commit `a163f56` (Pedro, 2026-12-19). **Pendientes de aplicar en el contrato, en la fase 03:**

| N.º | Problema | Solución |
|---|---|---|
| G21 | Antes M31. Quien pedía una salida de Send la transfería, y nadie veía a qué cuenta: podía enviarla a la suya | Cuentas de destino registradas entre dos personas, visibles al confirmar y comprobadas al conciliar. Quien pide no transfiere |
| G22 | Una incidencia de `anulacion` sobre un envío anulado por la central o desde la app podía pagar dos veces | Solo si anuló un agente. Si no, se reclama la entrega ya hecha. Lo impone la base |
| G23 | Una sola persona podía abrir una incidencia y rechazarla, y el cliente no podía volver a reclamar | Resolverla necesita siempre a otra persona, y se puede reabrir una vez |

## Medias
De la misma revisión, también decididas y pendientes de la fase 03.

| N.º | Problema | Solución |
|---|---|---|
| D1 | Quien recuperaba la cuenta de un cliente con su SIM veía el código de cobro de sus envíos pendientes | Durante la espera no se muestra, solo la referencia |
| D2 | Antes M26. Quien confirmaba una cuenta bancaria veía solo los últimos 4 | Escribe el número completo, que debe coincidir |
| D3 | Un retiro pedido antes de bloquear a un cliente se podía cobrar | Queda detenido. Un envío concreto se puede retener |

**Interpretaciones de esta revisión, confirmadas por Pedro el 2026-12-19:**
- Transfiere una salida quien la confirmó. Si pudiera hacerlo cualquiera, dos personas podrían transferirla a la vez. Ya no puede conciliarla: hacen falta tres personas.
- Los fondos por devolver siguen la misma regla: transfiere quien confirma y concilia una tercera persona (ajuste de Pedro).
- Hay una cuenta de destino vigente por uso: ganancias, IVA y capital.
- En una incidencia de cobro, quien puede pedir que se reabra es el destinatario. Los 30 días cuentan desde que se resolvió.
- La reabre quien no participó en la primera, y no la resuelve ni quien la reabre ni quien resolvió la primera.
- «Que la central lo revise» significa desbloquear al cliente o anular el retiro.
- Retener un envío lo hace una sola persona, con `operaciones.anular`.
- El mínimo de recarga vale para las tres clases de recarga. El de reembolso no se aplica a una liquidación ni a los fondos por devolver, para no impedir una baja.
- Mientras un cliente está bloqueado no se confirma ninguna recarga suya, tampoco las pedidas antes. Siguen pendientes y caducan como siempre (decisión de Pedro).

## Menores

Revisados en la fase 03, con la aprobación de Pedro del 2026-12-22. La columna «Resultado» dice qué se hizo; las decisiones de negocio pasaron a «Dudas para fases posteriores».

| N.º | Asunto | Propuesta | Resultado |
|---|---|---|---|
| M1 | Un retiro que nadie cobra no caduca: el saldo queda reservado hasta que el cliente lo anule | Tratarlo junto con P9 | Duda de la fase 08 |
| M2 | Una recarga aceptada con un importe equivocado no tiene corrección propia | Entre master y punto de venta, retirar el saldo. Del banco al master, un reembolso. Documentarlo | Documentado en `docs/02`, sin ruta nueva |
| M3 | No hay rutas para crear ni editar ciudades | Cargarlas con una migración en la versión 1 | Documentado: migración |
| M4 | `agencia_usuario` admite varios empleados por agencia, pero ninguna ruta los gestiona. Estado, teléfono e invitación son los del titular | Un usuario por agencia en la versión 1 | Documentado: uno por agencia |
| M5 | `POST /yo/contrasena` y `recuperar/completar` aceptan 10 caracteres; agentes y central necesitan 12 | Validarlo según el tipo de cuenta y decirlo en el contrato | 12 caracteres para agentes, masters y central; 10 para clientes. En el contrato |
| M6 | Faltan `PRODUCTO_INACTIVO`, `CUENTA_SIN_VERIFICAR` y `LIMITE_SUPERADO` en crear retiro; `PRODUCTO_INACTIVO` al pagar un cobro y al confirmar en el monedero; y el error de código equivocado en `acceso/totp/confirmar` y `yo/telefono/confirmar` | Completarlos en la fase 03 | Errores añadidos |
| M7 | `POST /monedero/retiros` no lleva `comisionVista`, aunque el retiro puede tener comisión | Añadirla antes de `1.0.0` | `comisionVista` en retiros |
| M8 | Un código TOTP equivocado responde `CODIGO_SMS` | Renombrar el error a uno neutro antes de `1.0.0` | `CODIGO_INCORRECTO` |
| M9 | Bloquear o desbloquear a un cliente no lleva `Idempotency-Key` ni segundo factor; a un agente, sí | Igualarlos | Clave y sesión reforzada |
| M10 | El bloqueo automático es para agentes y personal. Los clientes tienen solo los límites por IP y por cuenta e IP | Confirmar si basta | Duda de la fase 06 |
| M11 | Un teléfono de acceso de una cuenta dada de baja sigue ocupado. Quien deja la empresa no podría ser cliente con ese número, y las operadoras reasignan números | Liberarlo al dar de baja, conservando el histórico | Duda de la fase 05 |
| M12 | El titular de dos puntos de venta, o un master o agente que quiera ser cliente, necesita dos números | Confirmarlo con el negocio | Duda de la fase 06 |
| M13 | Un solo superadmin puede bloquear, dar de baja o bajar de rol a todos los demás | Exigir también dos personas | Duda de la fase 09 |
| M14 | Resuelto en `borrador.5`: alerta `cuenta_bloqueada` | — | — |
| M15 | Plazos provisionales: 72 horas para confirmar una petición y 60 segundos para recuperar una clave abandonada | Preguntarlos en las fases 05 y 04 | Dudas de las fases 04 y 05 |
| M16 | Resuelto en `borrador.9`: número único entre todas las entradas y entre todas las salidas | — | — |
| M17 | Resuelto en `borrador.6`: una sola cuenta bancaria, registrada con dos personas. Desde `borrador.7` es del master | — | — |
| M18 | Resuelto en `borrador.6`: segunda persona desde un importe, e informe de conciliación diaria | — | — |
| M19 | Resuelto en `borrador.6`: las cuentas del comando del servidor confirman desde el primer día | — | — |
| M20 | Decidido: se mantienen tres superadmins, más el comando del servidor | — | — |
| M21 | Dos cuentas a las que la misma persona cambió el rol no quedan relacionadas entre sí | Valorar contar también el autor común | Duda de la fase 05 |
| M22 | Cualquiera con `operaciones.ver` puede cerrar una alerta, también una que hable de su propia acción | Impedir cerrar las alertas propias | `alerta_propia` |
| M23 | El master ve que su reembolso se rechazó, pero no el motivo | Decidir si se le muestra | Duda de la fase 09 |
| M24 | Al reasignar un reembolso, la comprobación en el banco de quien lo recibe es una norma, no un control | Pedir una confirmación expresa, como al rechazar | `comprobadoEnBanco` |
| M25 | Resuelto en `borrador.9`: los topes y plazos protegidos se cambian con dos personas | — | — |
| M26 | Sube a media: D2 | — | — |
| M27 | El formato del número de cuenta es provisional: de 8 a 34 letras y cifras | Confirmarlo con los bancos | Sigue provisional |
| M28 | Resuelto en `borrador.8`: el tipo se deduce y no se edita | — | — |
| M29 | Resuelto en `borrador.8` y ampliado en `borrador.9`: dos personas, y Send completa lo que falte | — | — |
| M30 | Si quien confirmó una salida de la central no está disponible, nadie puede transferirla ni rechazarla | Añadir una reasignación, como en los reembolsos | Rutas `…/reasignar`, con `reembolsos.reasignar` |
| M31 | Sube a grave: G21 | — | — |
| M32 | Resuelto en `borrador.8`: liquidación y baja definitiva | — | — |
| M33 | Anular una recarga de master ya verificada deja en el banco un dinero sin registrar hasta que se registre de nuevo | Crear una alerta, o no permitir anularla ya verificada | Se permite: una persona sin verificar; dos, verificada o aceptada. Decisión 64 |
| M34 | Resuelto en `borrador.9`: los envíos pendientes impiden la baja, y la devolución se asigna a una agencia del master de la empresa | — | Prueba en el contrato |
| M35 | `/monedero/…` usa el permiso `sesion`, que vale para cualquier usuario. Quien no es cliente no tiene monedero, pero conviene que responda `SIN_PERMISO` | Usar el permiso `cliente`, como en `yo/telefono` | Permiso `cliente` |
| M36 | Una devolución de efectivo que nadie recoge no caduca ni avisa | Alerta a los 30 días, junto con P9 | Con P9, fase 11 |
| M37 | El comprobante firmado queda en papel en la agencia; la central no lo ve | Decidir cuánto tiempo se guarda y si se pide en una incidencia | Duda de la fase 07 |
| M38 | Anular desde la app no pide PIN, y en un envío el cliente pierde la comisión | Pedirlo | PIN al anular desde la app |
| M39 | El master desbloquea el PIN de un punto de venta sin introducir el suyo | Pedirlo | PIN del master |
| M40 | Bloquear a un cliente, dar de baja a alguien de la central o cambiar un producto no llevan `Idempotency-Key`. Repetirlos no duplica nada | Igualarlos con M9 | Clave en esas rutas (petición 23) |
| M41 | Si ninguna agencia de la empresa está operativa, y la reclamada es de otra red, no hay quién entregue el dinero de una incidencia | Permitir también entonces otra red, o mantener siempre dos propias | Duda de la fase 09 |
| M42 | Nada exige comprobar que el ordenante de un ingreso sea el master que lo reclama | Comprobarlo al verificar y declararlo en la petición | `ordenanteComprobado` |
| M43 | Anular puede dejar a un cliente por encima de su saldo máximo | Decidido: se permite | — |
| M44 | Recargas, retiros y reembolsos no tenían importe mínimo, y el contrato admite 0 | Decidido: 1.000 XAF, configurable | `XafPositivo` y mínimos |
| M45 | El orden de bloqueo no incluía `caja_sesion`, `operacion_bancaria`, `numero_bancario` ni `cliente` | Resuelto en `docs/03` | — |
