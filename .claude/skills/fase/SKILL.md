---
name: fase
description: Ejecuta una fase del plan de este repositorio. Uso - /fase 03
disable-model-invocation: true
---

Trabaja en la fase **$ARGUMENTS** del proyecto.

1. Lee `docs/ESTADO.md` y el archivo de `prompts/` que empieza por `fase-$ARGUMENTS`. Si una fase de la que depende no está terminada, dilo y para.
2. Lee los documentos que cita la fase. No cargues el resto.
3. Presenta, sin programar: contradicciones o huecos, plan por pasos, archivos principales, pruebas y riesgos. **Espera la aprobación de Pedro.**
4. Crea la rama `fase-$ARGUMENTS`. Escribe las pruebas obligatorias junto al código o antes, y haz un commit por unidad.
5. Ejecuta las comprobaciones de `CLAUDE.md` y corrige hasta que pasen.
6. Actualiza `docs/ESTADO.md` y los documentos que hayan cambiado.
7. Termina con un informe corto en español:
   - Qué quedó hecho.
   - Comprobaciones ejecutadas, con su resultado.
   - Decisiones tomadas que no estaban escritas.
   - Qué no se pudo comprobar.
   - Deuda o riesgos, y lo que Pedro debe probar a mano.

No fusiones la rama ni empieces la fase siguiente.
