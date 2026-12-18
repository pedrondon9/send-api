# Fase 05 — Personal, sesiones y permisos

**Lee:** `docs/06-seguridad.md`, `docs/02-reglas-de-negocio.md` (Roles), `docs/05-api.md` (Acceso), decisión P4, fallos F01, F13, F14, F15 y F16.
**Depende de:** 04.

## Objetivo
Acceso del personal de la central y de los agentes, con permisos y auditoría. Los clientes llegan en la fase 06.

## Haz
1. Tablas de identidad, `ciudad`, `agencia`, `agencia_usuario` y `auditoria`.
2. Comando de servidor para crear el primer superadministrador.
3. Alta por enlace de un solo uso, entrada, salida, cambio y recuperación de contraseña, y lista de sesiones.
4. TOTP obligatorio para la central, con códigos de recuperación.
5. PIN del agente: crear, comprobar, bloquear y desbloquear. El contador de fallos sobrevive a la transacción revertida.
6. Guarda global: cada ruta declara `@Publica()` o su permiso. Sin declaración, la API no arranca.
7. Contexto de sesión (`usuario`, `rol`, `agencia`) como única fuente de identidad.
8. Límite de intentos por cuenta y por IP, con la IP real detrás de Caddy.
9. Gestión de usuarios y roles según `docs/02`.

## Pruebas obligatorias
- Matriz completa rol × permiso, generada desde una sola tabla.
- F01, F13, F14, F15 y F16.
- Fijación de sesión, petición con `Origin` ajeno y cookie manipulada.
- Mismo mensaje y tiempo parecido exista o no el usuario.

## Terminado cuando
Se puede crear el superadmin, invitar a un agente y entrar con ambos, y ninguna ruta queda sin permiso.

## Contrato
Las rutas de esta fase dejan de responder 501. Si el contrato `1.0.0` no basta, propón el cambio, sigue `docs/10` para la versión y anótalo en `contrato/CAMBIOS.md`.
