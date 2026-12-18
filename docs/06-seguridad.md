# 6. Seguridad

Referencia: OWASP ASVS, nivel 2 como mínimo. La fase 10 comprueba requisito a requisito con la versión vigente.

## Acceso
- Contraseñas con argon2id. Mínimo 12 caracteres para central y agentes, 10 para clientes, y rechazo de contraseñas comunes.
- PIN de 4 cifras para el cliente y 6 para el agente, con argon2id y un secreto del servidor. Bloqueo tras 3 fallos. El cliente lo recupera con SMS y contraseña; el del agente lo desbloquea la central.
- El PIN no sustituye a la contraseña: confirma operaciones con la sesión abierta.
- Sesiones opacas guardadas como hash. Cookie `__Host-`, `HttpOnly`, `Secure`, `SameSite=Strict`.
- Caducidad por inactividad: central 30 minutos, agente 12 horas con bloqueo de pantalla a los 5 minutos, cliente 30 días con PIN al volver.
- Desactivar o bloquear a alguien cierra sus sesiones al momento.
- Segundo factor: aplicación TOTP obligatoria para la central; SMS para clientes y agentes en un dispositivo nuevo.
- Alta de agentes y personal con enlace de un solo uso que caduca en 72 horas. No se generan ni muestran contraseñas. El enlace se muestra una vez, se guarda solo su hash y cada enlace nuevo anula el anterior.
- El primer superadministrador se crea con un comando en el servidor. **No existe ninguna ruta pública que cree personal.**

## Recuperar el acceso del personal
- Un superadministrador restablece el acceso de otra persona de la central con `POST /admin/usuarios/{id}/restablecer-acceso`. Exige `usuarios.gestionar`, sesión reforzada, motivo e `Idempotency-Key`.
- **Nadie puede usarla sobre sí mismo.**
- Al momento, cierra todas las sesiones de esa persona y anula su contraseña y su segundo factor.
- Devuelve un enlace de un solo uso, mostrado una vez, que caduca en 72 horas. Con él, la persona elige una contraseña nueva y vuelve a activar el segundo factor.
- Queda en la auditoría con autor, persona afectada y motivo, nunca con el enlace.

**Último superadministrador.** Si el único superadministrador pierde también sus códigos de recuperación, nadie puede restablecerlo desde la aplicación. Se resuelve con un comando en el servidor, que exige acceso a la máquina y deja registro en la auditoría. No es una ruta de la API ni debe llegar a serlo.

Se recomienda tener **al menos dos superadministradores** activos, para que uno pueda restablecer al otro sin entrar en el servidor.

## Códigos
- Aleatorios con el generador criptográfico. Nunca `Math.random`.
- Verificación por SMS: 6 cifras, 5 minutos, 5 intentos, un solo uso, ligados a propósito y teléfono.
- Código de cobro: 10 cifras. Se guarda su HMAC para buscar y el valor cifrado para que quien envía pueda volver a verlo.
- Intentos de cobro limitados por agencia, por usuario y por código. Cada fallo se audita.

## Abuso del registro
- Solo prefijos de Guinea Ecuatorial.
- Límites de SMS por teléfono, IP, dispositivo y total diario, con corte y alerta.
- La respuesta es la misma exista o no la cuenta.

## Peticiones
- Comprobación de `Origin` en toda escritura. CORS cerrado: las aplicaciones llaman desde su propio dominio.
- Respuestas con `Cache-Control: no-store` y `nosniff`. Las demás cabeceras las pone cada aplicación.
- Tamaño máximo de cuerpo: 100 KB. No hay subida de archivos.

## Datos
- Número de documento y código de cobro cifrados (AES-256-GCM), con claves fuera de la base e identificador de clave para poder rotarlas.
- Conservación de operaciones e identificación: 10 años como valor provisional, pendiente de asesoría legal.
- Datos reales nunca en local ni en ensayo.

## Secretos
- Variables de entorno o gestor de secretos. `.env` fuera de git y fuera del alcance de Claude Code.
- Ninguna respuesta de la API contiene secretos ni configuración interna.
- **Todas las claves del sistema anterior (Twilio, MongoDB, proveedor internacional, token) se dan por comprometidas y se revocan.**

## Auditoría
Autor, acción, objeto, motivo, antes y después, IP y fecha. Solo se añade. Incluye accesos, invitaciones, restablecimientos de acceso, fallos de PIN, anulaciones, recargas, bloqueos, tarifas, productos, roles y exportaciones.
