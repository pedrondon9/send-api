# Send · API

API de una plataforma de envío de dinero nacional en Guinea Ecuatorial. Este repositorio es **independiente**: contiene todas las reglas de negocio y ninguna pantalla. Las aplicaciones de agente, administración y cliente están en otros repositorios y solo conocen el contrato. El nombre comercial es provisional: sale siempre de `APP_NAME`, nunca escrito en el código.

## Documentos (léelos cuando la tarea los toque, no todos a la vez)
- Alcance y pantallas: `docs/01-producto.md`
- Reglas de negocio y comisiones: `docs/02-reglas-de-negocio.md`
- Arquitectura y estructura: `docs/03-arquitectura.md`
- Tablas y asientos contables: `docs/04-datos-y-asientos.md`
- Reglas de la API: `docs/05-api.md`. Rutas y campos: `contrato/openapi.json`
- Versiones del contrato y relación con las aplicaciones: `docs/10-contrato-y-repositorios.md`
- Seguridad: `docs/06-seguridad.md`
- Decisiones cerradas y pendientes: `docs/08-decisiones.md`
- Fallos del sistema anterior, que son pruebas obligatorias: `docs/09-fallos-del-sistema-anterior.md`
- Fase en curso: `docs/ESTADO.md`

No añadas código de las aplicaciones aquí, ni supongas cómo son sus pantallas.

## Reglas que no se negocian
1. **El dinero solo se mueve con asientos.** Nadie escribe un saldo fuera del módulo `libro`. Cada transacción suma cero.
2. **Importes en XAF enteros.** `bigint` en TypeScript y en PostgreSQL, texto decimal en JSON. Nunca `number` ni `float`.
3. **Todo movimiento ocurre en una transacción de base de datos** con bloqueo de las cuentas afectadas, en orden estable de id.
4. **Toda operación que crea o mueve dinero exige `Idempotency-Key`.** La repetición devuelve el primer resultado.
5. **La identidad, el rol y la agencia salen de la sesión,** nunca del cuerpo, la ruta o una cabecera del cliente.
6. **Denegado por defecto.** Una ruta sin permiso declarado no arranca: lo comprueba una prueba.
7. **Nada financiero se borra ni se edita.** Se compensa con una operación inversa enlazada.
8. **Las llamadas externas (SMS) van por la bandeja de salida,** después de confirmar la transacción. Su fallo nunca revierte ni detiene una operación.
9. **Las operaciones guardan la versión de tarifa** con la que nacieron. Un cambio posterior no las altera.
10. **El contrato publicado no se rompe** dentro de la misma versión mayor.
11. **Nunca** en registros, errores ni respuestas: contraseñas, PIN, códigos de cobro, códigos SMS, cookies, ni números de documento completos. Única excepción: el código de cobro **sí** se devuelve en `Recibo.codigo`, al agente que lo imprime, y en `OperacionClienteDetalle.codigo`, al cliente que envió, salvo durante su espera (`docs/06-seguridad.md` y decisión 51). Nunca en registros ni errores.

## Forma de trabajar
- Antes de programar, lee lo que la fase pide y **di qué contradicciones o huecos ves**. Si una afecta al dinero, a permisos o a datos, para y pregunta.
- No inventes reglas de negocio. Una decisión pendiente usa el valor provisional de `docs/08-decisiones.md` y se deja configurable.
- Cambios pequeños. Un commit por unidad con sentido, mensaje en español e imperativo.
- No avances a la fase siguiente por tu cuenta ni añadas funciones fuera de la fase.
- No desactives una prueba para que pase. Si una prueba está mal, explica por qué antes de cambiarla.
- No afirmes que algo funciona sin haberlo ejecutado. Si no pudiste comprobarlo, dilo.
- Usa las versiones estables actuales de las dependencias. Consulta su documentación antes de usar una API que no conozcas bien.

## Código
- TypeScript estricto, sin `any` ni `@ts-ignore` sin motivo escrito.
- Dominio en español (`envio`, `agencia`, `asiento`); términos técnicos habituales en inglés.
- La lógica de dinero y comisiones es pura, vive en `src/dominio` y no importa framework ni base de datos.
- Entradas y salidas con esquemas Zod en `src/contratos`. De ellos sale el contrato.
- Las restricciones importantes están también en la base de datos: `CHECK`, `UNIQUE`, claves foráneas.
- Textos de SMS y errores en archivos de idioma.

## Comprobaciones antes de dar algo por terminado
- `pnpm comprobar` — formato, tipos, lint y pruebas unitarias
- `pnpm prueba:integracion` — pruebas con PostgreSQL real. Necesita Docker; crea sus propias bases
- `pnpm contrato:comprobar` — **desde la fase 03**: lo exportado coincide y no rompe la versión publicada
- `pnpm libro:verificar` — **desde la fase 04**: suma cero y saldos contra asientos

Otros comandos: `pnpm formato`, `pnpm compilar`, `pnpm base:local`, `pnpm migrar`, `pnpm migracion:nueva --name <nombre>`, `pnpm dev` y `pnpm dev:trabajador`. Node está en `.node-version`.

- Pruebas unitarias: `*.prueba.ts` junto al código o en `pruebas/unitarias`. Con base: `pruebas/integracion`.
- En los constructores de NestJS, usa siempre `@Inject(...)`: no se generan metadatos de tipos.
- Para mover dinero, `BaseDeDatos.transaccion`, nunca `db.transaction` de Drizzle (`docs/03`).

Las pruebas de dinero y concurrencia usan PostgreSQL real, nunca una base simulada.
