# Estado

Claude Code actualiza este archivo al terminar cada fase.

**Fase en curso:** ninguna. La 03 está terminada y fusionada en `main`; la siguiente es la 04, que no empieza sin que Pedro lo pida
**Versión del contrato:** 1.0.0

| Fase | Estado | Fecha | Notas |
|---|---|---|---|
| 00 Revisar y preparar el repositorio | Terminada | 2026-12-19 | Cerrada definitivamente por Pedro. Resultado en `docs/revision-inicial.md`. Solo diseño: aún no hay código ni comandos `pnpm` |
| 01 Base | Terminada | 2026-12-22 | Fusionada en `main`. Arranca, se prueba y se compila, sin negocio. Revisada y corregida; integración continua en verde |
| 02 Dinero y comisiones | Terminada | 2026-12-22 | Fusionada en `main`. `src/dominio`: `Xaf`, puntos básicos, validación de tarifa, cálculo y reparto de envíos, anulaciones y monedero, y estados de una operación. Cobertura completa obligatoria en `pnpm prueba`. Decisiones 62 y 63 |
| 03 Contrato publicado | Terminada | 2026-12-23 | Fusionada en `main`. Revisada y corregida; integración continua en verde. Contrato `1.0.0` desde los esquemas Zod de `src/contratos`, con 256 rutas que responden 501 `NO_IMPLEMENTADO`. `pnpm contrato:comprobar` y `contrato:publicar`. Tarifa del contrato a `validarTarifa`. Respuestas abiertas y copias `…Entrada` estrictas de `Destinatario`, `Comisiones` y `Tramo`. Decisiones 64 a 66 |
| 04 Libro de movimientos | Pendiente | | |
| 05 Personal, sesiones y permisos | Pendiente | | |
| 06 Clientes y SMS | Pendiente | | |
| 07 Envíos en agencia y caja | Pendiente | | |
| 08 Monedero | Pendiente | | |
| 09 Administración en la API | Pendiente | | |
| 10 Revisión de seguridad | Pendiente | | |
| 11 Ensayo, despliegue y piloto | Pendiente | | |

## Contrato
Publicado `1.0.0` el 2026-12-22 y rehecho el 2026-12-23, tras la revisión y antes de que ninguna app lo copiara: respuestas sin `additionalProperties: false`, copias `…Entrada` estrictas de los esquemas compartidos y `NumeroDeCuenta`. Se publicó con las decisiones 48 a 56, los asuntos menores de `docs/revision-inicial.md` y las peticiones de las apps. Copia guardada en `contrato/publicado/openapi.json` y etiqueta `contrato-1.0.0`, subida a GitHub. Cambios para las apps en `contrato/CAMBIOS.md`. Todas las rutas responden 501 hasta que su fase las construya.

## Deuda conocida
- **Fase 04:** `BD_ESPERA_TRANSACCION_MS` más `BD_ESPERA_CONEXION_MS` no puede superar el plazo de 60 s para recuperar una clave de idempotencia abandonada: hoy cada una se valida por separado y juntas pueden pasarlo. La configuración debe rechazar la suma, y el plazo de la clave dejar de ser fijo.
- **Fase 05:** crear las tablas de `pg-boss` en el paso de migración, y la comprobación de `Origin`. Leer `ORIGEN_ADMIN` y `ORIGEN_AGENTE` en la configuración para construir los enlaces de invitación y restablecimiento.
- **Fases 04 a 09:** cada ruta que se construye sale de `moduloDeRutasSinNegocio` (`src/infra/http/rutas-del-contrato.ts`) y se sirve desde su módulo, con su permiso y sus esquemas. Las respuestas reales se validan en las pruebas con los esquemas estrictos del contrato, como ya se hace con las 501.
- **Fase 07:** `repartirAnulacion` recibe un `RepartoDeEnvio`, que exige un `paga` aunque un envío pendiente no tenga agencia que pague. No cambia el dinero, porque no usa `partePaga`. Cambiar la firma a `repartirAnulacion(tarifa, comision, envia, opciones)` antes de que haya código que la llame.
- **Fase 09:** en `PATCH /admin/parametros`, `cambios[].valor` es texto libre en el contrato, sin formato ni longitud máxima. Validar cada valor según su clave antes de guardarlo o de crear la petición de dos personas: los importes (`importe_minimo_recarga`, `importe_minimo_retiro` y los límites) con `XafPositivo`, los plazos y contadores como enteros en su rango, y una clave desconocida con `VALIDACION`.
- **Fase 11:** la imagen de producción necesita los certificados de CA del sistema si no se indica `BD_CA_ARCHIVO`.
- **Fase 11:** los contenedores de la API y del trabajador llevan `init: true` (o un init equivalente como PID 1), para que SIGTERM llegue a Node y el trabajador se cierre limpio.
- La regla de lint de importes los reconoce por su nombre fuera del dominio. Dentro, el tipo `Xaf` y la regla que prohíbe `Number()`, `parseInt`, `parseFloat` y `Math` en `src/dominio` lo cubren.
- TypeScript se queda en la 6.0: `typescript-eslint` aún no admite la 7.

## Dudas
La fase 00 no admite más preguntas. Al empezar una fase se miran las suyas en «Dudas para fases posteriores» de `docs/revision-inicial.md` y se preguntan a Pedro. Las nuevas se anotan allí con su fase.
