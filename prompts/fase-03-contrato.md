# Fase 03 — Contrato publicado

**Lee:** `docs/05-api.md`, `docs/10-contrato-y-repositorios.md`, `contrato/openapi.json`, `docs/revision-inicial.md`.
**Depende de:** 02.

## Objetivo
Contrato `1.0.0` exportado desde el código, para que las aplicaciones avancen sin esperar a las fases siguientes.

## Haz
1. Revisa el borrador contra `docs/02`, `docs/04` y `docs/06`, y resuelve los asuntos menores de `docs/revision-inicial.md`. Presenta los cambios que propones **antes** de aplicarlos.
   Incluye las decisiones 48 a 54: aplica todo el apartado «Decidido y pendiente de entrar en el contrato» de `docs/05-api.md` y, al terminar, pasa ese texto a sus notas y bórralo. Confirma antes con Pedro las interpretaciones sin confirmar.
2. Escribe los esquemas Zod de entrada y salida y las rutas. Las que aún no tienen negocio responden 501 con el formato de error común.
3. `pnpm contrato:exportar` genera los cuatro archivos, filtrados por `x-apps`.
4. Comprobación de compatibilidad con la última versión publicada.
5. `contrato/CAMBIOS.md` y `contrato/ENSAYO.md`. Publica la versión `1.0.0`.

## Pruebas obligatorias
- Cada respuesta real se valida contra su esquema de salida; un campo de más hace fallar la prueba.
- Quitar un campo sin subir la versión mayor falla.
- `openapi.cliente.json` no contiene ninguna ruta de agente ni de administración.
- Los campos de identidad (`usuarioId`, `agenciaId`, `rol`, `saldo`) no existen en ninguna entrada, salvo los ids de ruta de administración.

- Ninguna entrada de dinero admite `"0"`.
- El número completo de una cuenta solo está en las salidas que indica `docs/02`.

## Terminado cuando
Pedro puede copiar cada archivo a su repositorio y los tipos se generan sin errores.
