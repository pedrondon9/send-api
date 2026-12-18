---
name: revisar
description: Revisa una fase terminada sin modificar código. Uso - /revisar 03
disable-model-invocation: true
---

Revisa la fase **$ARGUMENTS** siguiendo `prompts/revision.md`. No cambies el código de la rama. Entrega los hallazgos ordenados por gravedad y termina con una conclusión: se puede fusionar, o qué falta para poder hacerlo.
