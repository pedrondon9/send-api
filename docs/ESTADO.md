# Estado

Claude Code actualiza este archivo al terminar cada fase.

**Fase en curso:** 02, terminada en la rama `fase-02` y pendiente de que Pedro la revise y la fusione
**Versión del contrato:** 1.0.0-borrador.9

| Fase | Estado | Fecha | Notas |
|---|---|---|---|
| 00 Revisar y preparar el repositorio | Terminada | 2026-12-19 | Cerrada definitivamente por Pedro. Resultado en `docs/revision-inicial.md`. Solo diseño: aún no hay código ni comandos `pnpm` |
| 01 Base | Terminada | 2026-12-22 | Fusionada en `main`. Arranca, se prueba y se compila, sin negocio. Revisada y corregida; integración continua en verde |
| 02 Dinero y comisiones | Terminada, sin fusionar | 2026-12-22 | Rama `fase-02`. `src/dominio`: `Xaf`, puntos básicos, validación de tarifa, cálculo y reparto de envíos, anulaciones y monedero, y estados de una operación. Cobertura completa obligatoria en `pnpm prueba`. Decisiones 62 y 63 |
| 03 Contrato publicado | Pendiente | | |
| 04 Libro de movimientos | Pendiente | | |
| 05 Personal, sesiones y permisos | Pendiente | | |
| 06 Clientes y SMS | Pendiente | | |
| 07 Envíos en agencia y caja | Pendiente | | |
| 08 Monedero | Pendiente | | |
| 09 Administración en la API | Pendiente | | |
| 10 Revisión de seguridad | Pendiente | | |
| 11 Ensayo, despliegue y piloto | Pendiente | | |

## Contrato
Último borrador: `1.0.0-borrador.9`, con las decisiones de la revisión de la fase 00 y las correcciones posteriores (decisiones 42 a 47). Las decisiones 48 a 56 **aún no están en el contrato**. La fase 03 las aplica, resuelve los asuntos menores de `docs/revision-inicial.md` y publica `1.0.0`.

## Deuda conocida
- **Fase 03:** añadir al contrato los códigos de la decisión 60 y decidir el de las respuestas 501.
- **Fase 03:** el esquema Zod de una tarifa debe dar el `TarifaSinValidar` del dominio (cantidades como texto decimal a `bigint`) y pasar por `validarTarifa`. En `config/comisiones-iniciales.json` los porcentajes se llaman `iva`, `envia`, `paga`...: en el contrato conviene un nombre que diga que son puntos básicos, porque la regla de importes marca `iva` como dinero. Hoy solo lo lee `pruebas/apoyo/tarifas.ts`, con una excepción de lint escrita.
- **Fase 04:** `BD_ESPERA_TRANSACCION_MS` más `BD_ESPERA_CONEXION_MS` no puede superar el plazo de 60 s para recuperar una clave de idempotencia abandonada: hoy cada una se valida por separado y juntas pueden pasarlo. La configuración debe rechazar la suma, y el plazo de la clave dejar de ser fijo.
- **Fase 05:** crear las tablas de `pg-boss` en el paso de migración, y la comprobación de `Origin`.
- **Fase 11:** la imagen de producción necesita los certificados de CA del sistema si no se indica `BD_CA_ARCHIVO`.
- **Fase 11:** los contenedores de la API y del trabajador llevan `init: true` (o un init equivalente como PID 1), para que SIGTERM llegue a Node y el trabajador se cierre limpio.
- La regla de lint de importes los reconoce por su nombre fuera del dominio. Dentro, el tipo `Xaf` y la regla que prohíbe `Number()`, `parseInt`, `parseFloat` y `Math` en `src/dominio` lo cubren.
- TypeScript se queda en la 6.0: `typescript-eslint` aún no admite la 7.

## Dudas
La fase 00 no admite más preguntas. Al empezar una fase se miran las suyas en «Dudas para fases posteriores» de `docs/revision-inicial.md` y se preguntan a Pedro. Las nuevas se anotan allí con su fase.
