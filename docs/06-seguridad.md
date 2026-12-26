# 6. Seguridad

Referencia: OWASP ASVS, nivel 2 como mínimo. La fase 10 comprueba requisito a requisito con la versión vigente.

## Acceso
- Contraseñas con argon2id. Mínimo 12 caracteres para central, masters y agentes, 10 para clientes, y rechazo de contraseñas comunes.
- PIN de 4 cifras para el cliente y 6 para el agente y el master, con argon2id y un secreto del servidor. Bloqueo tras 3 fallos. Cambiarlo exige el actual. El cliente lo recupera con SMS y contraseña; el del agente lo desbloquea su master o la central; el del master, la central. La central, siempre con segundo factor.
- El PIN no sustituye a la contraseña: confirma operaciones con la sesión abierta.
- Sesiones opacas guardadas como hash. Cookie `__Host-`, `HttpOnly`, `Secure`, `SameSite=Strict`.
- Caducidad por inactividad: central y master 30 minutos, agente 12 horas con bloqueo de pantalla a los 5 minutos, cliente 30 días con PIN al volver. El bloqueo de pantalla lo hace la app; la API comprueba la contraseña en `yo/desbloquear`.
- Duración máxima, aunque haya actividad: central y master 12 horas, agente 16 horas.
- Un intento solo cuenta si falla la credencial. Si no se llegó a comprobar, por ejemplo con `NO_DISPONIBLE` porque hay demasiadas entradas a la vez, no cuenta para ninguna espera ni bloqueo, tampoco el del PIN.
- Cambiar, recuperar o restablecer la contraseña anula también las entradas a medias: quien puso la anterior no puede terminar con el segundo factor. Lo que se comprobó antes de escribir (contraseña, sesión y TOTP) se repite con la cuenta bloqueada en la base.
- Desactivar o bloquear a mano a alguien cierra sus sesiones al momento. El bloqueo automático, no. Estados en `docs/02-reglas-de-negocio.md`.
- Segundo factor: aplicación TOTP obligatoria para la central; SMS para clientes, agentes y masters en un dispositivo nuevo. El master confirma con su PIN toda acción con dinero.
- Alta de masters, agentes y personal con enlace de un solo uso que caduca en 72 horas. No se generan ni muestran contraseñas. El enlace se muestra una vez, se guarda solo su hash y cada enlace nuevo anula el anterior.
- Los primeros superadministradores se crean con un comando en el servidor, que pide también su teléfono. **No existe ninguna ruta pública que cree personal.**

## Si alguien se hace con el teléfono
Un duplicado de la SIM permite recuperar la contraseña y pasar el segundo factor por SMS. Para que no baste para mover dinero:
- El PIN no se puede cambiar sin el actual. Solo lo desbloquea otra persona, salvo el del cliente.
- Tras recuperar la contraseña, desbloquear el PIN o cambiar el teléfono, las salidas de dinero esperan 24 horas y se avisa por SMS. Reglas en `docs/02-reglas-de-negocio.md`.

**Riesgo que queda.** El aviso llega al mismo número, que quizá ya controla otro. Un punto de venta puede perder hasta el tope de la espera, que suma envíos y recargas de monedero. Al cliente solo lo protege la espera, porque él mismo recupera su PIN con SMS.

**Envíos pendientes del cliente.** Quien entra con una SIM duplicada vería el código de cobro y el importe, y podría cobrarlos en una agencia con un documento falso. Por eso, durante la espera la app no muestra el código, solo la referencia. Queda el riesgo de que el titular no se entere en 24 horas: después, el código vuelve a verse.

## Intentos fallidos
Valores iniciales, configurables. Los límites se aplican en este orden:

| Límite | Valor provisional | A quién |
|---|---|---|
| Por IP | Desde 30 fallos en 15 minutos, espera creciente | Todos |
| Por cuenta e IP | Desde 3 fallos seguidos, espera de 1 segundo que se duplica, hasta 15 minutos | Todos |
| Bloqueo automático de la cuenta | 10 fallos seguidos: 15 minutos, que se duplican hasta 24 horas | Masters, agentes y personal |

- Solo cuentan los fallos, porque muchos teléfonos comparten IP en las redes móviles.
- Durante una espera o un bloqueo no se comprueba la contraseña ni el código: la respuesta es la misma acierte o no, y exista o no la cuenta. Así, el bloqueo no sirve para confirmar contraseñas.
- **Dispositivo reconocido:** aquel en el que la cuenta completó una entrada con segundo factor y eligió recordarlo. Se guarda el hash de un identificador aleatorio en una cookie `HttpOnly`, vale 90 días (provisional) y solo para esa cuenta. Los fallos desde otros dispositivos o IP no le afectan; los suyos se cuentan aparte.
- En la central, recordar un dispositivo **no** evita el TOTP: solo evita que un tercero le impida entrar.
- Un bloqueo manual, restablecer el acceso o cambiar el teléfono de acceso olvidan todos los dispositivos reconocidos.
- La duración vuelve a 15 minutos tras 24 horas sin fallos, contadas desde el fin del último bloqueo.
- Los fallos al reforzar la sesión, y los de la contraseña actual con la sesión abierta, cuentan para ese dispositivo o, si no es reconocido, para esa sesión: quien ataca desde fuera no impide trabajar a quien ya entró. Con el bloqueo, la sesión sigue abierta pero no puede reforzarse: una sesión robada no sirve para adivinar el TOTP.
- El bloqueo automático avisa por SMS al titular y crea una alerta `cuenta_bloqueada`, una vez por bloqueo.

## Acciones de dos personas
La lista, los permisos y la regla de los 30 días están en `docs/02-reglas-de-negocio.md`. Impiden que una sola persona complete una acción con una segunda cuenta que acaba de crear o de controlar.

**Riesgo que queda.** Ningún control técnico lo elimina:
- **Dos personas de acuerdo pueden saltarse cualquiera de estos controles.**
- Una sola persona que prepare una segunda cuenta y espere más de 30 días también.
- Quien tiene acceso a la máquina puede usar el comando del servidor, y las cuentas que crea confirman sin esperar 30 días. Por eso cada uso crea una alerta.

Se mitiga con la auditoría, que no se puede editar y guarda a ambas personas; con alertas en cada acción aprobada y en cada intento rechazado por relación reciente; y con la **auditoría externa**, que revisa el informe de aprobaciones, las altas y los cambios de rol, y comprueba que cada cuenta corresponde a una persona real.

## Masters
- Los permisos `red.…` son solo del rol `master` y no existen para la central. Cada consulta filtra por el master de la sesión, en la base de datos, no solo en la ruta.
- El teléfono, el límite y la cuenta bancaria de un master solo los cambia la central.
- En una liquidación, la central mueve todo el dinero del master sin su PIN. Por eso se le avisa en cada paso y, si su cuenta bancaria es reciente, el reembolso espera 72 horas.
- La tesorería solo recarga al master de la empresa. La marca la pone el comando del servidor y no se puede cambiar. De ella sale también el tipo, así que ninguna ruta puede convertir a un master en otro.
- Un master ve la actividad de su red sin datos personales de los clientes.

## Justificantes bancarios
- JPG, PNG o PDF, hasta 10 MB y 5 por operación. Se comprueba el tipo real por su contenido, no por la extensión ni la cabecera.
- Las imágenes se decodifican y se vuelven a codificar: desaparecen los metadatos, incluida la ubicación, y cualquier contenido añadido. Con límite de dimensiones, para evitar imágenes que agoten la memoria.
- Un PDF no se puede volver a codificar sin alterarlo: se rechaza si lleva contraseña, JavaScript o archivos incrustados, y siempre se entrega como descarga, nunca dentro de la página.
- Se guardan en un volumen privado y cifrado del propio servidor, con nombre aleatorio. **Nunca en un servicio externo ni en una carpeta pública.**
- Solo los sirve la API, con el permiso de su operación, `Cache-Control: no-store` y `nosniff`. Cada descarga queda en la auditoría.
- Se guardan el SHA-256 del archivo recibido, tamaño, autor y fecha. Una huella repetida en otra operación crea la alerta `justificante_repetido`.
- No se borran ni se sustituyen. Entran en las copias de seguridad.

## Verificación bancaria
Quien registra, toma o transfiere no verifica. Ningún saldo sube por un ingreso que nadie vio en el banco, y toda salida se contrasta después. **Sigue dependiendo de que quien verifica mire de verdad el extracto:** la auditoría externa lo contrasta por muestreo.

## Activar una cuenta
Vale para masters, agentes y personal, tanto en el alta como al restablecer el acceso.
- El enlace no basta: hace falta también un código SMS enviado al teléfono registrado de esa persona. Quien ve el enlace no puede usarlo.
- La pantalla de activación no muestra el teléfono ni permite cambiarlo.
- El código sigue las reglas de verificación por SMS de este documento. Sus envíos cuentan para los límites de SMS.

## Códigos de recuperación
- Se entregan 10 al activar el segundo factor, se muestran una vez y se guardan como hash. Valen cuando se confirma la activación. Activarlo de nuevo anula los anteriores.
- Formato: dos grupos de 5 letras y cifras sin caracteres confusos, como `ABCDE-FGH23`.
- Cada uno se usa una sola vez, para terminar la entrada o para reforzar la sesión. Los fallos cuentan para el bloqueo de la cuenta.
- **Una sesión iniciada con un código de recuperación solo puede configurar un TOTP nuevo o salir.** Cualquier otra ruta responde `SEGUNDO_FACTOR_PENDIENTE` hasta activarlo. Lo mismo vale para el personal que aún no ha activado su TOTP.
- Cambiar un TOTP que ya está activo exige sesión reforzada, salvo en esa sesión de recuperación. Así, una sesión robada no basta para sustituirlo.
- Al usarlo, se avisa por SMS al titular y se crea una alerta `codigo_recuperacion`. Queda en la auditoría, sin el código.

## Cambiar el teléfono de acceso
Vale para masters, agentes y personal de la central. Quien controla ese número puede recuperar la cuenta, así que el cambio exige:
1. Sesión reforzada y motivo de quien lo pide.
2. El código SMS enviado al número nuevo, que introduce quien lo pidió.
3. La confirmación, con sesión reforzada, de otra persona con el mismo permiso que cumpla las reglas de las acciones de dos personas.

Al aplicarlo, el número anterior recibe un aviso por SMS y todo queda en la auditoría. Hasta entonces sigue valiendo el anterior. Una petición sin confirmar caduca a las 72 horas (valor provisional).

## Crear o ascender a un superadministrador
- Lo confirma otro superadministrador, con sesión reforzada, que cumpla las reglas de las acciones de dos personas.
- En un alta, la cuenta y su enlace no existen hasta la confirmación. El enlace lo recibe quien confirma.
- El teléfono de acceso es único entre todas las cuentas, para que nadie tenga dos con el mismo número.
- **Master de la empresa.** También lo crea el comando del servidor, una sola vez.
- **Arranque.** El primer superadministrador no tiene quién le confirme otros. Por eso, el comando del servidor crea los iniciales, hasta llegar a los tres recomendados. Esas altas no cuentan como hechas por ninguno de ellos y pueden confirmar desde el primer día, sin esperar a los 30 días. La regla de relación reciente sí se les aplica.

## Recuperar el acceso del personal
- Un superadministrador restablece el acceso de otra persona de la central con `POST /admin/usuarios/{id}/restablecer-acceso`. Exige `usuarios.gestionar`, sesión reforzada, motivo e `Idempotency-Key`.
- **Nadie puede usarla sobre sí mismo.**
- Cierra todas las sesiones de esa persona y anula su contraseña y su segundo factor.
- Devuelve un enlace de un solo uso, mostrado una vez, que caduca en 72 horas. Con él y con el código SMS, la persona elige una contraseña nueva y vuelve a activar el segundo factor.
- Queda en la auditoría con autor, persona afectada y motivo, nunca con el enlace.

**Si la persona es superadministrador,** debe confirmarlo otro superadministrador, con sesión reforzada, que cumpla las reglas de las acciones de dos personas. Hasta entonces no se genera el enlace ni cambia nada en su cuenta: sus sesiones siguen abiertas, para que nadie pueda expulsarlo por sí solo con esta ruta. Al confirmar se aplica todo a la vez y el enlace lo recibe quien confirma. Una petición sin confirmar caduca a las 72 horas (valor provisional). Se puede rechazar con motivo; también puede hacerlo la persona afectada, que conserva su acceso.

**Cuántos superadministradores.** Se recomiendan **al menos tres**, con el comando del servidor como último recurso. Con dos, si uno pierde el acceso no queda nadie que pueda confirmar, y hay que usar el comando del servidor. También puede hacer falta con tres, si dos necesitan ayuda en los mismos 30 días: quienes ayudaron al primero quedan relacionados con él.

**Comando del servidor.** Resuelve el caso en que no quedan superadministradores suficientes, por ejemplo en el arranque, si el último pierde también sus códigos de recuperación o si todos quedan bloqueados. Exige acceso a la máquina, deja registro en la auditoría, crea una alerta `comando_servidor` y no necesita la confirmación de otro superadministrador. `restablecer` quita también los bloqueos de esa cuenta, manuales y automáticos. No es una ruta de la API ni debe llegar a serlo.

## Códigos
- Aleatorios con el generador criptográfico. Nunca `Math.random`.
- Verificación por SMS: 6 cifras, 5 minutos, 5 intentos, un solo uso, ligados a propósito y teléfono.
- Códigos al remitente, para anular, y a quien recibe una devolución: las mismas reglas, ligados a la operación y a la agencia.
- Código de cobro: 10 cifras. Se guarda su HMAC para buscar y el valor cifrado para que quien envía pueda volver a verlo.
- Intentos de cobro limitados por agencia, por usuario y por código. Cada fallo se audita.

## Efectivo devuelto por una agencia
El agente conoce el código de cobro, porque lo imprime. Por eso solo vale para anular si el SMS no llega, con el documento del remitente, un comprobante firmado y un tope diario. Las entregas de devoluciones sin SMS siguen la misma regla.

**Riesgo que queda.** Dentro de ese tope, un agente que espere un minuto puede anular o entregar sin el remitente. No puede escribir como teléfono del remitente el de acceso de nadie de Send, pero sí otro número suyo o de un conocido. Se detecta con la alerta por teléfono repetido, el informe, la alerta por anulaciones sin SMS, el comprobante que falta y la reclamación del remitente. La pérdida la cubren la agencia y su master, y Send solo si no alcanza.

## Cobro por quien no es el destinatario
La agencia de origen conoce el código de cobro y el importe. Con otra agencia de la ciudad de cobro podría marcar el envío como pagado sin entregarlo. Se limita así:
- La agencia que creó el envío no puede pagarlo, y el pago registra un documento.
- Alerta si ambas son de la misma red, y si una agencia acumula 2 o más incidencias de cobro en 30 días.
- El destinatario puede reclamar durante 30 días, y pedir que se reabra una vez. Responden la agencia que pagó, su master y, si no alcanza, Send.

**Riesgo que queda.** El documento registrado al pagar lo escribe el agente y puede ser inventado. Dos agencias de redes distintas de acuerdo no crean la primera alerta. También puede reclamar de mala fe quien sí cobró: por eso decide otra persona, con los documentos a la vista.

## Teléfonos de personal de Send
`TELEFONO_NO_VALIDO` permite a un agente saber que un número es de alguien de Send, pero no de quién. Solo se responde después de comprobar el PIN, y cada caso se audita.

## Abuso del registro
- Solo prefijos de Guinea Ecuatorial.
- Límites de SMS por teléfono (1 por minuto para cada tipo de código, y 5 por hora y 10 al día; los de recuperar la contraseña se cuentan aparte, con sus propios 5 y 10, para que nadie deje a otra persona sin códigos para entrar), IP (20 por hora), dispositivo y total diario, con corte y alerta. Cuentan igual exista o no la cuenta, salvo el total diario, que solo cuenta los SMS que se envían.
- El total diario son dos máximos entre todas las cuentas, 500 cada uno y configurables: uno para los códigos de entrada, que exigen la contraseña correcta, y otro para los de recuperar la contraseña y activar la cuenta. Agotar uno no corta el otro. Cada uno crea una alerta al llegar al 80 % y otra al agotarse, como mucho una vez al día.
- Al entrar, si el código enviado hace menos de un minuto sigue vigente, vale ese y no se envía otro SMS. Uno ya usado, anulado o con sus 5 intentos gastados no se reutiliza. Si el último ya se usó bien, se envía otro sin esperar el minuto, y cuenta para los topes de la hora y del día; en los demás casos hay que esperar a que pase.
- La respuesta es la misma exista o no la cuenta.

## Peticiones
- Comprobación de `Origin` en toda escritura: debe estar y ser el de una app; con sesión, el de la app en la que se abrió. CORS cerrado: las aplicaciones llaman desde su propio dominio.
- Respuestas con `Cache-Control: no-store` y `nosniff`. Las demás cabeceras las pone cada aplicación.
- Tamaño máximo de cuerpo: 100 KB, salvo en las dos rutas de justificantes, con 10 MB por archivo. No hay ninguna otra subida de archivos.

## Datos
- Número de documento, número de cuenta bancaria, código de cobro y respuestas guardadas de idempotencia cifrados (AES-256-GCM), con claves fuera de la base e identificador de clave para poder rotarlas.
- El número de cuenta bancaria no aparece en registros, errores, auditoría, informes ni SMS: solo los últimos 4. Completo, únicamente para quien tiene tomado un reembolso de ese master. El de una cuenta de destino de Send, o el de una salida de fondos por devolver, para quien puede confirmar la salida, la transfiere o la concilia. Quien confirma una cuenta nueva no lo ve: lo escribe. Cada vez que se muestra queda en la auditoría.
- Las respuestas de idempotencia pueden contener códigos de cobro y números de cuenta: se borran a las 24 horas y solo se devuelven al mismo usuario, con su sesión.
- Conservación de operaciones e identificación: 10 años como valor provisional, pendiente de asesoría legal.
- Datos reales nunca en local ni en ensayo.
- Los SMS simulados se leen en `/simulado/sms`: en ensayo, solo con una clave propia o desde una IP permitida, y si no, 404. En producción la ruta no existe.

## Base de datos externa
Los datos viajan por la red y los guarda un servidor que no es el de la API.
- **Requisito de despliegue:** la base solo acepta conexiones desde la IP del servidor de la API. Las migraciones salen de ese mismo servidor. Se comprueba desde otra IP antes de abrir.
- TLS con `sslmode=verify-full`. Sin él, en ensayo y producción no arranca nada.
- Usuario de la aplicación sin permisos de esquema. Las credenciales de migración no llegan a `api` ni a `trabajador`.
- Las URL de conexión llevan contraseña: nunca en registros ni errores.
- El disco y las copias de la base van cifrados. Las claves de cifrado de datos nunca se guardan en ella.

**Riesgo que queda.** Quien administra la base, también el proveedor, puede leer lo que no va cifrado por la API, como nombres, teléfonos e importes, y saltarse las restricciones. `libro:verificar` detecta descuadres, no toda manipulación. Dónde pueden estar los datos está pendiente en P27.

## Secretos
- Variables de entorno o gestor de secretos. `.env` fuera de git y fuera del alcance de Claude Code.
- Ninguna respuesta de la API contiene secretos ni configuración interna.
- **Todas las claves del sistema anterior (Twilio, MongoDB, proveedor internacional, token) se dan por comprometidas y se revocan.**

## Auditoría
Autor, acción, objeto, motivo, antes y después, IP y fecha. Solo se añade. En las acciones de dos personas, una sola entrada con ambas. Incluye accesos, invitaciones, restablecimientos de acceso y su confirmación, códigos de recuperación usados, cambios de teléfono de acceso, nombramientos, desbloqueos, fallos de PIN, anulaciones, recargas, reembolsos (pedir, tomar, confirmar, revisar, reasignar, aprobar, rechazar y anular), cuentas bancarias, cuentas de destino de Send, retenciones de envíos, comando del servidor, masters, recogidas de comisión, recargas y retiradas en una red, tesorería, justificantes (subir, añadir y descargar), verificaciones bancarias, transferencias devueltas, liquidaciones y bajas, esperas, devoluciones de efectivo y su prueba, incidencias, reclamaciones, sus compensaciones y cierres, fondos por devolver, parámetros, bloqueos, tarifas, productos, roles y exportaciones.
