# Fase 05 — Personal, sesiones y permisos

**Lee:** `docs/06-seguridad.md`, `docs/02-reglas-de-negocio.md` (Roles, Teléfonos, PIN y espera, Estado de una cuenta, Masters y SMS), `docs/05-api.md` (Acceso), decisión P4, fallos F01, F12, F13, F14, F15, F16, F16b, F16c, F18 y F28.
**Depende de:** 04.

## Objetivo
Acceso del personal de la central, de los masters y de los agentes, con permisos, auditoría y SMS simulados. Los clientes y el proveedor real llegan en la fase 06.

## Haz
1. Tablas de identidad, `ciudad`, `agencia_usuario`, `alerta`, `mensaje_salida` y `auditoria`.
2. Comando de servidor para crear los primeros superadministradores y para el último recurso descrito en `docs/06`. Deja registro y alerta, y marca las cuentas que crea. Crea también el master de la empresa.
3. Alta por enlace de un solo uso con código SMS, entrada, salida, cambio y recuperación de contraseña, y lista de sesiones.
4. TOTP obligatorio para la central, con códigos de recuperación y sesión limitada hasta activarlo.
5. PIN del agente y del master: crear, cambiar con el actual, comprobar, bloquear y desbloquear. Espera de salidas de dinero, con su aviso y su final anticipado entre dos personas; cada fase posterior la aplica a sus operaciones. El contador de fallos sobrevive a la transacción revertida.
6. Guarda global: cada ruta declara `@Publica()` o su permiso. Sin declaración, la API no arranca.
7. Contexto de sesión (`usuario`, `rol`, `agencia`, `master`) como única fuente de identidad.
8. Intentos fallidos según `docs/06`: límites por IP y por cuenta e IP, dispositivos reconocidos y bloqueo automático temporal. Con la IP real detrás de Caddy.
9. Gestión de usuarios y roles según `docs/02`, con bloqueo, desbloqueo y baja. Alta de masters por la central y de puntos de venta por su master, con límite, y bloqueo en cascada.
10. Peticiones con dos personas: cambio de teléfono de acceso, alta y ascenso de superadmin, y restablecimiento de un superadmin. Con rechazo, caducidad, la regla de los 30 días en una sola función, una entrada de auditoría con ambas personas, alertas y el informe de aprobaciones. La fase 09 usa la misma función para las tarifas, las cuentas bancarias y los reembolsos grandes.
11. Interfaz `ProveedorSms` con la implementación **simulada**, que guarda mensajes consultables **solo** en local y ensayo. `mensaje_salida` se escribe en la misma transacción que el hecho y la envía el trabajador.
    `pg-boss` crea sus propias tablas, y el usuario de la aplicación no puede: créalas en el paso de migración, dale solo los permisos que necesite y arranca `pg-boss` sin que migre.
12. Plantillas de SMS de esta fase: activación, segundo factor del agente, recuperación, cambio de teléfono, cuenta bloqueada por fallos y código de recuperación usado.
13. Códigos de verificación y límites de envío por teléfono, IP y día.

## Pruebas obligatorias
- Matriz completa rol × permiso, generada desde una sola tabla.
- F01, F13, F14, F15, F16, F16b y F16c, esta última en los dos sentidos y con cada tipo de relación. Una cuenta del comando confirma el primer día, pero no con una relación reciente.
- F12 con el proveedor simulado caído, lento y rechazando. F18 con las plantillas de esta fase.
- El enlace de invitación sin el código SMS no activa la cuenta.
- Ni quien pide ni la persona afectada pueden confirmar. Dos confirmaciones a la vez: se aplica una.
- El mismo `telefonoAcceso` en dos cuentas, también creadas a la vez: solo una.
- Una sesión con código de recuperación solo alcanza las rutas de TOTP y salir.
- 10 fallos seguidos bloquean 15 minutos, y al repetirse 30, 60… hasta 24 horas. Las sesiones abiertas siguen y un dispositivo reconocido entra. Avisa una vez.
- Durante el bloqueo, la contraseña correcta, la incorrecta y una cuenta inexistente dan la misma respuesta.
- F28. Un master recibe 404 en cada recurso de otra red y 403 en cada ruta de la central, recorriendo todas las rutas.
- Bloquear y desbloquear un master devuelve a cada punto de venta su estado anterior. El master no quita un bloqueo de la central.
- Un master en liquidación no entra, ni su red. No se puede reactivar.
- Dos altas a la vez con un solo hueco en el límite: entra una.
- Con la contraseña recuperada por SMS no se puede cambiar el PIN. Recuperar, desbloquear y cambiar el teléfono empiezan la espera. Terminarla antes exige dos personas.
- `yo/telefono` y `yo/pin/recuperar` con una sesión de agente, master o central: `SIN_PERMISO`.
- El bloqueo manual no caduca y cierra las sesiones. Nadie se desbloquea a sí mismo.
- Fijación de sesión, petición con `Origin` ajeno y cookie manipulada.
- Mismo mensaje y tiempo parecido exista o no el usuario.

## Terminado cuando
Se puede crear el superadmin, dar de alta a un master, que este invite a un punto de venta, entrar con los tres, y ninguna ruta queda sin permiso.

## No hagas
Conectar con Twilio ni registrar clientes: es la fase 06.

## Contrato
Las rutas de esta fase dejan de responder 501. Si el contrato `1.0.0` no basta, propón el cambio, sigue `docs/10` para la versión y anótalo en `contrato/CAMBIOS.md`.
