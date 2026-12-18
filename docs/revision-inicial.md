# Revisión inicial

Anotaciones hechas al preparar el contrato, antes de la fase 00. **No sustituyen la revisión de la fase 00**, que completará este archivo con el recorrido numérico de las operaciones y el cruce de rutas, tablas y permisos.

## Graves, pendientes de decisión

| N.º | Problema | Propuesta |
|---|---|---|
| G1 | El saldo de un reembolso de agente no se reserva al pedirlo. La central hace la transferencia y, si el agente ya gastó el saldo, la aprobación falla con el dinero fuera | Reservarlo al pedirlo, en una cuenta propia del libro, y devolverlo si se rechaza |
| G2 | Un superadmin puede crear un gestor con un segundo número suyo, proponer una tarifa con él y aprobarla con su cuenta. La regla de 30 días solo mira las cuentas que creó quien **propone**. El mismo gestor le sirve para confirmar el cambio de teléfono de un agente | Aplicar la regla en los dos sentidos, y a toda acción que exija dos personas |
| G3 | 10 contraseñas falsas bloquean una cuenta y cierran sus sesiones. Cualquiera que conozca el teléfono o usuario puede dejar fuera a un agente, o a todos los superadmins | Limitar por IP y dispositivo antes de contar, no cerrar las sesiones ya abiertas en un bloqueo automático y no bloquear desde un dispositivo reconocido por fallos ajenos |

## Menores

| N.º | Asunto | Propuesta |
|---|---|---|
| M1 | Un retiro que nadie cobra no caduca: el saldo queda reservado hasta que el cliente lo anule | Tratarlo junto con P9 |
| M2 | Una recarga de agente aceptada con un importe equivocado no tiene corrección | Usar un reembolso y documentarlo |
| M3 | No hay rutas para crear ni editar ciudades | Cargarlas con una migración en la versión 1 |
| M4 | `agencia_usuario` admite varios empleados por agencia, pero ninguna ruta los gestiona. Estado, teléfono e invitación son los del titular | Un usuario por agencia en la versión 1 |
| M5 | `POST /yo/contrasena` y `recuperar/completar` aceptan 10 caracteres; agentes y central necesitan 12 | Validarlo según el tipo de cuenta y decirlo en el contrato |
| M6 | Faltan errores en `x-errores`: `PIN_BLOQUEADO` en aceptar recarga, cobrar comisión y pedir reembolso; `PIN_INCORRECTO` y `PIN_BLOQUEADO` en confirmar devolución; `PRODUCTO_INACTIVO`, `CUENTA_SIN_VERIFICAR` y `LIMITE_SUPERADO` en crear retiro | Completarlos en la fase 03 |
| M7 | `POST /monedero/retiros` no lleva `comisionVista`, aunque el retiro puede tener comisión | Añadirla antes de `1.0.0` |
| M8 | Un código TOTP equivocado responde `CODIGO_SMS` | Renombrar el error a uno neutro antes de `1.0.0` |
| M9 | Bloquear o desbloquear a un cliente no lleva `Idempotency-Key` ni segundo factor; a un agente, sí | Igualarlos |
| M10 | El bloqueo automático se definió para agentes y personal, no para clientes | Decidir si los clientes siguen solo con límite de intentos |
| M11 | Un teléfono de acceso de una cuenta dada de baja sigue ocupado. Quien deja la empresa no podría ser cliente con ese número, y las operadoras reasignan números | Liberarlo al dar de baja, conservando el histórico |
| M12 | El titular de dos agencias, o un agente que quiera ser cliente, necesita dos números | Confirmarlo con el negocio |
| M13 | Un solo superadmin puede bloquear, dar de baja o bajar de rol a todos los demás | Exigir también dos personas |
| M14 | Un bloqueo automático no crea alerta | Añadir el tipo `cuenta_bloqueada` |
| M15 | Plazos provisionales elegidos sin confirmar: 72 horas para confirmar una petición y 60 segundos para recuperar una clave abandonada | Confirmarlos |
