# 8. Decisiones

## Cerradas
1. Tres aplicaciones PWA sobre una API, cada una en su repositorio independiente. La app del cliente va en uno propio.
2. SMS se mantienen. Código SMS al crear la cuenta.
3. Usuario público con monedero.
4. El agente atiende también a clientes sin cuenta, en un quiosco que maneja él.
5. El agente ve la comisión que genera cada operación. Pertenece a su master (Pedro, 2026-12-19).
6. La app pública cobra mucho menos que la agencia.
7. Las comisiones se configuran en Administración, salvo la del tipo `interno`, que es siempre 0 % (Pedro, 2026-12-19).
8. Se conserva el diseño del prototipo, con sus azules (afecta a las aplicaciones).
9. Se eliminan los envíos internacionales y las demás conexiones externas.

10. Nadie actúa solo sobre el acceso de un superadmin ni sobre un teléfono de acceso: hacen falta dos personas (Pedro, 2026-12-18).
11. El teléfono de acceso es único entre central, masters, agentes y clientes (Pedro, 2026-12-18).
12. `desactivada` es la baja y `bloqueada`, un bloqueo automático o manual (Pedro, 2026-12-18). El automático es temporal, de 15 minutos a 24 horas, y no cierra sesiones (Pedro, 2026-12-19).
13. El saldo de un reembolso se reserva al pedirlo. La central lo toma antes de transferir, y solo quien lo tomó lo resuelve (Pedro, 2026-12-19).
14. En las acciones de dos personas, no puede haber relación entre ambas en 30 días, y la segunda cuenta tiene al menos 30 días (Pedro, 2026-12-19).
15. Las cuentas creadas con el comando del servidor confirman sin esperar 30 días; la regla de relación reciente sí se les aplica (Pedro, 2026-12-19).
16. Tres superadmins como mínimo recomendado, más el comando del servidor como último recurso (Pedro, 2026-12-19).
17. Los reembolsos se pagan solo por transferencia a la única cuenta bancaria registrada del master, que se registra y cambia con dos personas (Pedro, 2026-12-19).
18. Un reembolso grande necesita otra persona antes de transferirlo. La contable concilia todos a diario (Pedro, 2026-12-19).
19. **Los masters entran en la versión 1.** Anula P6. Cada punto de venta pertenece a un único master para siempre. Los masters no fijan comisiones (Pedro, 2026-12-19).
20. Solo hay dos tipos de master: `interno` y `capital_propio`. Desaparece `financiado`. El tipo se deduce de la marca del servidor y no se edita: solo el master de la empresa es `interno`. Como nadie recibe saldo adelantado, no hay deudas de masters con Send (Pedro, 2026-12-19).
21. La comisión de un punto de venta es de su master, que la recoge cuando quiere. Los puntos de venta no la cobran ni piden reembolsos (Pedro, 2026-12-19).
22. **Al anular un envío, la comisión no se devuelve.** La parte de quien iba a pagar queda para Send. Si el error es de Send, la central puede devolverla entera, entre dos personas: la parte de quien envía se revierte hasta donde alcance y el resto lo pone Send. También sirve para envíos anulados en los últimos 30 días. Un retiro anulado devuelve todo. Es lo que hacía el sistema anterior (`cancellTransfer.js`), salvo el destino de la parte de quien paga (Pedro, 2026-12-19).
23. Las ganancias de Send nunca van a un master: se retiran al banco o se reinvierten en la tesorería central. Esta solo recarga al master de la empresa (Pedro, 2026-12-19).
24. Toda operación con el banco lleva justificante, guardado en el servidor propio, y la verifica otra persona (Pedro, 2026-12-19).
25. Un master se da de baja en dos pasos, liquidación y baja definitiva, cada uno con dos personas. La baja exige todas sus cuentas a cero y ningún envío pendiente de su red (Pedro, 2026-12-19).
26. La fase 09 se entrega en dos partes (Pedro, 2026-12-19).
27. Si un envío de un master en liquidación sigue sin cobrar, la central puede anularlo y asignar la devolución del efectivo a una agencia del master de la empresa, con el documento del remitente. La alerta de 30 días es grave en ese caso. En el contrato desde `borrador.9` (Pedro, 2026-12-19).
28. Al anular la central un envío en agencia, el importe queda en `devoluciones_pendientes` hasta que una agencia entrega el efectivo, y va a su saldo. No se liquida ni se da de baja a un master con devoluciones pendientes en su red (Pedro, 2026-12-19).
29. Cambiar el PIN exige el actual. Tras recuperar la contraseña, desbloquear el PIN o cambiar el teléfono de acceso, las salidas de dinero esperan 24 horas; un punto de venta puede enviar hasta 200.000 XAF (Pedro, 2026-12-19).
30. Para anular o entregar una devolución, la agencia necesita un código SMS del remitente. Si no llega, vale otra prueba con documento, comprobante firmado y tope diario. Si el remitente reclama, la agencia responde con su saldo (Pedro, 2026-12-19).
31. En recargas y retiros, la comisión es un porcentaje del importe, y la parte del agente, un porcentaje de esa comisión (Pedro, 2026-12-19).
32. La liquidación avisa al master en cada paso, y su reembolso espera 72 horas si la cuenta bancaria tiene menos de 30 días. La baja exige las transferencias conciliadas (Pedro, 2026-12-19).
33. Una transferencia devuelta por el banco se registra entre dos personas y vuelve a su cuenta de origen (Pedro, 2026-12-19).
34. Los topes de dos personas se miden por la suma de 24 horas, y cambiar cualquiera de esos topes o plazos necesita también a dos personas (Pedro, 2026-12-19).
35. El teléfono del remitente de un envío en agencia no puede ser el de acceso de un agente, master o miembro de la central. Alerta si se repite en 3 o más anulaciones de la misma agencia en 30 días. Cierra P23 (Pedro, 2026-12-19).
36. Una incidencia la pagan la agencia, la comisión y el saldo de su master y, si no alcanza o el master está de baja, Send, que lo registra como reclamación contra el master. El cliente no espera. Cierra P22 (Pedro, 2026-12-19).
37. Lo que el banco devuelve de un master de baja va a `fondos_por_devolver`, y solo sale hacia una cuenta bancaria nueva de su titular, con dos personas. Cierra P21. Matizada por la 39 (Pedro, 2026-12-19).
38. Confirmadas las interpretaciones de `borrador.9`: reasignar devoluciones, autorizar entregas una a una, segunda persona y 30 días en las incidencias, sumar juntos reembolsos y cobros de comisión, detener lo ya pedido durante la espera, y recuperar el PIN del cliente con contraseña y SMS. También las de incidencias, teléfonos y fondos por devolver (Pedro, 2026-12-19).
39. Con una reclamación abierta, un master no puede pedir reembolsos ni cobros de comisión, pero sigue operando. Se cobra por compensación desde su saldo, su comisión recogida o sus fondos por devolver, o se declara incobrable; siempre con dos personas. Cierra P25 (Pedro, 2026-12-19).
40. La compensación puede tomar también el saldo y la comisión por recoger de los puntos de venta de ese master. Mientras haya una reclamación abierta, sus recargas a puntos tienen un tope diario de 500.000 XAF, provisional y configurable con dos personas (Pedro, 2026-12-19).
41. Contra el master de la empresa no se crean reclamaciones, ni hay bloqueo ni tope: lo que falte en una incidencia de sus agencias es una pérdida de Send. Cierra P26 (Pedro, 2026-12-19).
42. Durante la espera de un punto de venta, sus envíos y sus recargas de monedero comparten el tope de 200.000 XAF. Amplía la 29 (Pedro, 2026-12-19).
43. Se admiten incidencias sobre envíos pagados, durante 30 días desde el pago. Responden la agencia que pagó, su master y, si no alcanza o es el de la empresa, Send, con las reglas de reclamación. Alertas si origen y pago son de la misma red, y con 2 o más incidencias de cobro en 30 días en una agencia. La incidencia muestra el documento registrado al pagar. Amplía la 36 (Pedro, 2026-12-19).
44. El número de operación bancaria es único entre todas las entradas, y entre todas las salidas (Pedro, 2026-12-19).
45. El bloqueo de reembolsos y el tope de recargas de un master empiezan al abrirse una incidencia sin cubrir, no solo con la reclamación. Amplía la 39 y la 40 (Pedro, 2026-12-19).
46. Si la única agencia operativa de la empresa es la reclamada en una incidencia, entrega otra agencia operativa de otra red, con dos personas. El piloto exige al menos dos agencias propias (Pedro, 2026-12-19).
47. La espera de 24 horas de un master no afecta al reembolso que la central pide en su liquidación (Pedro, 2026-12-19).
48. Las salidas de Send (ganancias, IVA y capital) van a cuentas de destino registradas entre dos personas, visibles completas para quien confirma y comprobadas al conciliar. Quien pide la salida no la transfiere (Pedro, 2026-12-19).
49. Una incidencia de `anulacion` solo existe si anuló un agente. Si anuló la central, se reclama la entrega, ya hecha. Matiza la 36 (Pedro, 2026-12-19).
50. Resolver una incidencia necesita a otra persona también a favor de la agencia. Quien reclama puede pedir que se reabra una vez, en 30 días, y la gestiona otra persona. Amplía la 38 (Pedro, 2026-12-19).
51. Durante la espera de un cliente, la app no muestra el código de cobro de sus envíos pendientes. Amplía la 29 (Pedro, 2026-12-19).
52. Quien confirma una cuenta bancaria escribe el número completo. Amplía la 17 (Pedro, 2026-12-19).
53. Al bloquear a un cliente se detienen sus retiros pendientes hasta que la central lo revise. Sus envíos se siguen cobrando, salvo que la central retenga uno concreto con motivo (Pedro, 2026-12-19).
54. Importe mínimo de 1.000 XAF, configurable, en recargas, retiros y reembolsos. Una anulación puede superar el saldo máximo del cliente (Pedro, 2026-12-19).
55. Los fondos por devolver siguen la regla de las salidas de Send: transfiere quien confirma y concilia una tercera persona. Amplía la 37 y la 48 (Pedro, 2026-12-19).
56. Mientras un cliente está bloqueado no se confirma ninguna de sus recargas, tampoco las pedidas antes: siguen pendientes y caducan como siempre. Amplía la 53 (Pedro, 2026-12-19).
57. Confirmadas todas las interpretaciones de `docs/revision-inicial.md`. La fase 00 queda cerrada definitivamente: las dudas nuevas se anotan allí con su fase y se preguntan al llegar a ella (Pedro, 2026-12-19).
58. La base de datos de ensayo y producción es un PostgreSQL externo, con TLS verificado y acceso solo desde la IP del servidor de la API. El local y el de las pruebas siguen en Docker (Pedro, 2026-12-19).
59. La base debe ser PostgreSQL 17 o posterior, por `transaction_timeout`; la 18 en local y pruebas. Una transacción dura como mucho `BD_ESPERA_TRANSACCION_MS`, 30 segundos, y la API no arranca si llega a 60, el plazo para recuperar una clave de idempotencia (Pedro, 2026-12-19).
60. Dos códigos de error nuevos: `NO_DISPONIBLE` 503, si la base no responde a tiempo, y `CUERPO_DEMASIADO_GRANDE` 413. La fase 03 los añade al contrato (Pedro, 2026-12-19).
61. `/listo` usa una conexión propia y no falla si la base tiene migraciones más nuevas. La API arranca aunque la base esté caída. Las URL de base solo admiten el parámetro `sslmode` (Pedro, 2026-12-19).
62. La tarifa manda en el importe mínimo de envío y en el máximo en agencia, que es el `hasta` de su último tramo. El máximo desde la app es un límite aparte (Pedro, 2026-12-22).
63. Cálculo del dominio (fase 02). Al devolver la comisión, la parte de quien envió se toma hasta donde alcance, de la comisión por recoger, la comisión recogida del master y el saldo del master, y Send pone el resto, IVA incluido. Los plazos y el «una sola vez» se comprueban fuera del dominio. El mínimo de recargas y retiros lo comprueba quien lee los límites. `caducada` solo vale para recargas de monedero y a puntos de venta; que un retiro caduque depende de M1 (fase 08). La sugerencia de tarifa de la app del 40 % va en la fase 09 (Pedro, 2026-12-22).
64. Anular una recarga de master sigue siendo posible en todos sus estados (M33). Registrada y sin verificar, la anula una persona con `masters.recargar`, motivo y sesión reforzada, sin mover dinero. Verificada sin aceptar, la confirman dos personas y se libera el número del ingreso. Aceptada, dos personas y el asiento inverso (master −A · banco_respaldo +A); si el master ya no tiene ese saldo, confirmar responde `SALDO_INSUFICIENTE`, no mueve nada y crea una alerta (Pedro, 2026-12-22).
65. Contrato 1.0.0 (fase 03). Las rutas sin negocio responden 501 `NO_IMPLEMENTADO`, un error global que no figura en `x-errores`. Lleva `Idempotency-Key` toda escritura que crea algo o tiene efectos, con las excepciones escritas en `docs/05` (petición 23); `yo/contrasena` la lleva. Las peticiones de dos personas dicen si quien mira puede confirmarlas (`puedeConfirmar` y `motivoNoConfirmar`, petición 24). `rol` se admite en el cuerpo de `POST` y `PATCH /admin/usuarios`, como excepción escrita a la regla 5. Los porcentajes de la tarifa llevan el sufijo `Pb`. Ninguna entrada de dinero admite 0, salvo `comisionVista`, el efectivo de la caja y los valores de una tarifa. Los enlaces de invitación y restablecimiento tienen la forma `https://<origen>/activar#t=<token>` (Pedro, 2026-12-22).
66. Asuntos menores de la revisión inicial (M5 a M42), como dice su columna «Resultado» en `docs/revision-inicial.md`. Las contraseñas tienen 12 caracteres como mínimo para agentes, masters y central, y 10 para clientes. Las decisiones de negocio pendientes (M11, M12, M13, M21, M23, M37 y M41) pasan a la tabla de dudas, con su fase (Pedro, 2026-12-22).

67. Libro (fase 04). El saldo de una cuenta lo actualiza la base al insertar cada movimiento, con un disparador: nadie, ni la aplicación ni un administrador sin apagar disparadores, escribe un saldo directamente, y una cuenta nace a cero. Las cuentas de un master y de una agencia se crean solas al crearlos; la de un cliente, con `crearCuentaDeCliente`. Un asiento solo recibe movimientos en la transacción que lo crea (Pedro, 2026-12-23).
68. Orden de bloqueo (fase 04). Todo `FOR UPDATE` pasa por `bloquear()` de `src/infra/base-de-datos/bloqueos.ts`, que anota lo ya bloqueado en cada transacción: no repite una fila, y pedir un grupo anterior de `docs/03` o, en la misma tabla, un id menor que otro ya bloqueado falla sin bloquear (`ErrorDeOrdenDeBloqueo`). Una prueba impide `FOR UPDATE` en otro archivo. El libro bloquea él mismo la fila del master cuando la necesita, y tiene funciones combinadas para anular con «devolver comisión» y para completar y resolver una incidencia, que bloquean todas sus cuentas de una vez (Pedro, 2026-12-23).
69. Fase 04, huecos H1 a H8. `operacion` nace mínima y la completa la fase 07. Las claves foráneas aún sin tabla (`asiento.devolucion_id` e `incidencia_id`, fase 07; `cuenta.cliente_id`, fase 06; `idempotencia.usuario_id`, fase 05) se anotan en `docs/ESTADO.md` y una prueba falla si aparece otra. Veinte peticiones a la vez con la misma clave producen un asiento; las que llegan mientras la primera sigue en curso reciben `OPERACION_EN_CURSO`, y al repetir, todas la misma respuesta. `invertir` solo admite los asientos con «inverso exacto» en `docs/04` (reserva de retiro, petición de reembolso o de salida, recarga de master por banco o tesorería). Un interbloqueo o un conflicto de serialización repite la operación entera, incluida la reserva de la clave, hasta 3 veces y nunca tras un `COMMIT` dudoso. Las alertas que pide el libro las crea quien llama, con el indicador que devuelve. La respuesta guardada se cifra con AES-256-GCM y la clave se identifica con `CLAVE_CIFRADO_ID`; las anteriores, en `CLAVE_CIFRADO_ANTERIORES`, siguen descifrando lo suyo (Pedro, 2026-12-23).
70. Se confirman 60 segundos para recuperar una clave de idempotencia abandonada (M15), configurables con `IDEMPOTENCIA_PLAZO_ABANDONO_MS`. `BD_ESPERA_TRANSACCION_MS` más `BD_ESPERA_CONEXION_MS` deben quedar por debajo; si no, ningún proceso arranca. Matiza la 59 (Pedro, 2026-12-23).
71. Cierres del libro (fase 04, revisión). Al pagar, anular, devolver la comisión, entregar o llevar una incidencia, el libro no recibe de quien llama la cuenta, el cliente, la agencia de origen, la comisión ni la parte de quien envía: los lee de los asientos ya escritos. Solo recibe la operación, quién actúa y lo que no se puede deducir. Si algo no encaja, `estado_no_valido` y no escribe nada. El tipo de la operación fija de qué cuenta sale cada salida. El verificador comprueba las dos cosas (Pedro, 2026-12-23).
72. Acceso (fase 05). `CONTRASENA_INCORRECTA` 403 es el error de una contraseña actual equivocada con la sesión abierta. `NO_AUTENTICADO` queda para la sesión que no existe o caducó y para `acceso/entrar`, donde aún no hay sesión y no revela si la cuenta existe. Los fallos de la contraseña actual cuentan como los de reforzar la sesión (Pedro, 2026-12-23).
73. La `Idempotency-Key` es de cada usuario: desde otra sesión de la misma persona devuelve el primer resultado; con otra persona es una petición nueva y se ejecuta. La API la mira después de la sesión y el permiso, y antes que los datos, la sesión reforzada, la contraseña, el PIN y el estado. Una contraseña o un PIN **nuevos** cuentan en la huella, con un HMAC: repetir la clave con otro valor responde `IDEMPOTENCIA_DISTINTA` (Pedro, 2026-12-23).
74. Permisos por rol, límites de intentos, 90 días de dispositivo reconocido y 72 horas para confirmar: los de `docs/02` y `docs/06`. La duración de un bloqueo automático vuelve a 15 minutos tras 24 horas sin fallos **contadas desde el fin del último bloqueo**. Cierra P4, P17 y M15 (Pedro, 2026-12-23).
75. El teléfono de acceso de una cuenta de baja queda libre para otra; la cuenta de baja conserva el suyo como histórico. Reactivarla exige que siga libre: si no, `TELEFONO_EN_USO`. Matiza la 11 y cierra M11 (Pedro, 2026-12-23).
76. Que la misma persona cambiara el rol de dos cuentas no las relaciona entre sí. Cierra M21 (Pedro, 2026-12-23).
77. Una sesión dura como mucho 12 horas en la central y en un master, y 16 horas en un punto de venta, aunque haya actividad. La de inactividad no cambia (Pedro, 2026-12-23).
78. Códigos por SMS: 1 por minuto, 5 por hora y 10 al día por teléfono, y 20 por hora por IP. Configurables (Pedro, 2026-12-23).
79. Ciudades iniciales, cada una con su región, creadas por migración y ampliables: Bata, Ebebiyín, Mongomo, Evinayong, Aconibe, Añisok, Mbini, Kogo, Niefang, Nsork, Mikomeseng y Ciudad de la Paz, en la Región Continental; Malabo, Luba, Baney, Riaba y San Antonio de Palé, en la Región Insular (Pedro, 2026-12-23).
80. Un punto de venta de baja no cuenta para el límite de su master. Al reactivarlo se comprueba el límite (Pedro, 2026-12-23).
81. Siempre queda al menos un superadmin activo: quitar el rol o dar de baja al último responde `ESTADO_NO_VALIDO`, también con dos cambios a la vez. Cierra la petición 19 (Pedro, 2026-12-23).
82. Interpretaciones de la fase 05: el bloqueo de pantalla del punto de venta a los 5 minutos lo hace la app; activar la cuenta y recuperar la contraseña no abren sesión; un código TOTP vale una sola vez; `admin/alertas` se construye en la fase 09 y hasta entonces las alertas solo se crean. La fase 05 se entrega en dos partes, acceso y gestión (Pedro, 2026-12-23).
83. El límite de 1 SMS por minuto se cuenta por teléfono y por tipo de código (activación, entrada, recuperación…). Los de la hora y el día siguen siendo por teléfono, sumando todos los tipos. Excepción: si el último código de entrada ya se usó bien, se envía uno nuevo sin esperar el minuto; los topes por hora y día siguen contando. Matiza la 78 (Pedro, 2026-12-25; excepción, 2026-12-26).
84. `pnpm servidor restablecer` quita también los bloqueos de ese superadministrador, manuales y automáticos (Pedro, 2026-12-25).
85. El master de la empresa nace con un límite de 50 puntos de venta. El límite de cualquier master, incluido el de la empresa, lo cambia una sola persona de la central con `PATCH /admin/masters/{id}`, con motivo, registro en la auditoría y una alerta (Pedro, 2026-12-25).
86. En ensayo, `/simulado/sms` exige la clave `SMS_SIMULADO_CLAVE` en la cabecera `X-Sms-Simulado-Clave` o una IP de `SMS_SIMULADO_IPS`. Sin ninguna de las dos responde 404, como si no existiera. En producción la ruta no existe; en local está abierta (Pedro, 2026-12-25).
87. La alerta por cambiar el límite de un master se guarda con el tipo `limite_master`. El tipo se publica en la versión del contrato de la fase 09, junto con las demás peticiones pendientes; hasta entonces `admin/alertas` responde 501 y ninguna app lo ve (Pedro, 2026-12-25).
88. Recuperar la contraseña tiene sus propios topes de SMS por teléfono, 5 por hora y 10 al día, configurables y separados de los de entrar y activar: quien pide recuperaciones con el teléfono de otra persona no la deja sin códigos para entrar. El límite por IP sigue siendo común; el máximo diario total, según la 90. Matiza la 78 y la 83 (Pedro, 2026-12-25).
89. Al entrar, un código enviado hace menos de un minuto que siga vigente se reutiliza sin enviar otro SMS (Pedro, 2026-12-25).
90. El máximo diario de códigos por SMS entre todas las cuentas se separa en dos, configurables: uno para los de entrar, que exigen la contraseña correcta (`SMS_MAXIMO_DIARIO_ENTRADA`), y otro para los de recuperar la contraseña y activar la cuenta (`SMS_MAXIMO_DIARIO_RECUPERACION`). Así, nadie deja a todos sin entrar pidiendo recuperaciones. Cuando cualquiera llega al 80 % se crea una alerta, y otra al agotarse, con el tipo `sms_fallido` del contrato (Pedro, 2026-12-26). Por defecto, 500 para entrar y 200 para recuperar y activar (Pedro, 2026-12-26).

## Pendientes
Claude Code usa el valor provisional y lo deja configurable. No las cierra por su cuenta.

| N.º | Pregunta | Valor provisional | Bloquea |
|---|---|---|---|
| P1 | ¿Nombre final? «Send» y «MoneySend» coinciden con marcas de Mastercard | `APP_NAME=Send` | Dominio, iconos, remitente SMS |
| P2 | ¿Licencia propia o acuerdo con una entidad autorizada? | Monedero apagado en producción | **Apertura al público** |
| P3 | ¿Topes legales de saldo e importe? | Los de `docs/02` | Apertura del monedero |
| P5 | ¿Doble aprobación de comisiones? | Sí | Fase 09 |
| P7 | ¿Los masters ganan por recargas y retiros? | 0 % | Nada |
| P8 | ¿Plazo para anular un agente? | 30 minutos | Nada |
| P9 | ¿Qué pasa con un envío que nadie cobra? | Alerta a los 30 días, sin devolución automática | Antes del piloto |
| P10 | ¿El IVA del 15 % es correcto y va incluido en la comisión? | Sí, incluido | **Contable, antes del piloto** |
| P11 | ¿Recibo o factura fiscal? | Recibo | Contable |
| P12 | ¿Se conservan datos del sistema anterior? | No | Fase 11 |
| P13 | ¿Proveedor de SMS y precio real? | Twilio tras una interfaz; simulado fuera de producción | Fase 06 |
| P14 | ¿Dónde se aloja? | VPS con Docker Compose para `api` y `trabajador`. La base, en P27 | Fase 11 |
| P15 | ¿Impresoras de las agencias? | Impresión del navegador a 80 mm | Apps |
| P16 | ¿Segundo idioma? | Francés | Apps |
| P18 | ¿Desde qué importe confirma otra persona un reembolso? | 1.000.000 XAF | Fase 09 |
| P19 | ¿Desde qué importe confirma otra persona una recarga de la tesorería? | 5.000.000 XAF | Fase 09 |
| P20 | ¿Plazo para conciliar una salida bancaria? | 3 días | Fase 09 |
| P24 | ¿Son correctos los valores de anulaciones y entregas sin SMS? | 3 al día y 300.000 XAF, contando ambas juntas; alerta desde la segunda en 7 días | Fase 07 |
| P27 | ¿Qué proveedor y en qué ubicación para la base de datos? Antes hay que comprobar, con asesoría legal, si la normativa BEAC/COBAC exige que los datos estén en la región | Ninguno elegido. Requisitos: PostgreSQL 17 o posterior (decisión 59), TLS con `verify-full` y lo demás de `docs/03`. Si pone un intermediario de conexiones, como PgBouncer, comprobar que respeta los tiempos de espera | Fase 11, antes de guardar datos reales |

Al cerrar una, muévela arriba con fecha y autor, y actualiza el documento afectado en el mismo commit.
