# API: paquete para Claude Code

Reglas, documentos, fases y prompts de **este** repositorio. Es la fuente de las reglas de negocio y del contrato que usan las aplicaciones.

## Empezar
1. Copia el contenido de esta carpeta en la raíz del repositorio de la API, incluida la carpeta oculta `.claude`. Si ya existen `CLAUDE.md`, `.gitignore` o `.env.example`, únelos a mano.
2. Haz un commit.
3. Abre Claude Code ahí, entra en modo plan con `Shift+Tab` y escribe `/fase 00`.

## Ciclo
Sesión nueva → `/fase NN` → lees y apruebas el plan → programa y entrega su informe → otra sesión nueva con `/revisar NN` → pruebas tú → fusionas.

## Fases
| Fase | Resultado |
|---|---|
| 00 | Revisar y preparar el repositorio |
| 01 | Base |
| 02 | Dinero y comisiones |
| 03 | Contrato publicado |
| 04 | Libro de movimientos |
| 05 | Personal, sesiones y permisos |
| 06 | Clientes y SMS |
| 07 | Envíos en agencia y caja |
| 08 | Monedero |
| 09 | Administración en la API |
| 10 | Revisión de seguridad |
| 11 | Ensayo, despliegue y piloto |

**Haz pronto la 03:** publica el contrato `1.0.0` para las aplicaciones.
**La 04 es la más delicada:** lee bien su plan antes de aprobarlo.

## Antes de abrir al público
Decisiones de `docs/08-decisiones.md` que el código no puede resolver: licencia o entidad asociada (P2), topes legales (P3), IVA y factura (P10 y P11), y auditoría externa antes de encender el monedero.
