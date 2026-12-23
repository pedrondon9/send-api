# 10. Contrato y repositorios

El proyecto son repositorios **independientes**. Este es la API.

| Repositorio | Contenido | Archivo del contrato |
|---|---|---|
| **API** (este) | Reglas, dinero, permisos, SMS e informes | `contrato/openapi.json`, completo |
| Punto de venta | App del agente | `contrato/openapi.agente.json` |
| Administración | Panel de la central | `contrato/openapi.admin.json` |
| Cliente | App pública | `contrato/openapi.cliente.json` |

## Responsabilidad
- Aquí están **todas** las reglas de negocio. Ninguna aplicación calcula comisiones, reparte dinero ni decide permisos.
- La API no supone nada de una interfaz: valida todo, aunque la pantalla ya lo haya hecho.
- No se añade código de las aplicaciones a este repositorio.

## Publicar una versión
1. El código es la fuente. `pnpm contrato:exportar` genera los cuatro archivos desde los esquemas.
2. Una prueba falla si lo exportado no coincide con `contrato/`, así que todo cambio del contrato se ve en la revisión.
3. Versión semántica:
   - **Parche:** textos y ejemplos.
   - **Menor:** rutas, campos opcionales o valores nuevos.
   - **Mayor:** todo lo demás. Exige mantener la anterior hasta que las tres apps hayan migrado.
4. `pnpm contrato:comprobar`, también en la integración continua, compara con la última versión publicada, guardada en `contrato/publicado/openapi.json`, y rechaza una versión que no sube lo que exigen los cambios. En las entradas rompe lo que estrecha; en las salidas, lo que quita o ensancha. `pnpm contrato:publicar` hace la misma comprobación y, si pasa, guarda la versión actual como publicada.
5. Cada versión lleva etiqueta de git, los archivos adjuntos y una entrada en `contrato/CAMBIOS.md` escrita para quien programa las apps.

## Entorno para las aplicaciones
Se publica una imagen Docker de ensayo con datos de ejemplo, SMS simulados y cuentas conocidas para cada rol. `contrato/ENSAYO.md` explica cómo arrancarla. Esa imagen no puede arrancar con `ENTORNO=produccion`.

## Peticiones de las aplicaciones
Pedro las trae desde el archivo `contrato/PETICIONES.md` de cada repositorio. Se aceptan si la regla de negocio lo permite, no solo porque una pantalla lo necesite.

## Despliegue
Cada aplicación tiene su imagen y su dominio, y pasa `/api` a esta API. Las cookies son propias de cada dominio: entrar en una app no abre sesión en otra. La API acepta solo los `Origin` de su lista.
