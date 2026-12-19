# Fase 10 — Revisión de seguridad

**Lee:** `docs/06-seguridad.md`, `docs/09-fallos-del-sistema-anterior.md`. Empieza en una sesión nueva.
**Depende de:** 09.

## Objetivo
Intentar romper la propia API, en local, y corregir lo que aparezca.

## Haz
1. Inventario de rutas con permiso, propiedad del recurso y límites.
2. OWASP ASVS nivel 2, versión vigente. Para cada requisito aplicable: cumple, no cumple o no aplica, con la prueba o archivo que lo demuestra.
3. Verifica que F01 a F29, con sus variantes, tienen prueba, y que cada una falla si se quita la protección. F17 y F19 se prueban en los repositorios de las apps; aquí comprueba que ninguna respuesta entrega secretos y que la entrada funciona sin estado previo.
4. Pruebas de abuso en local: recursos ajenos, adivinar códigos, carreras, reintentos, importes extremos, desbordes de SMS, cabeceras falsas de IP y `Origin` ajeno, acceso entre redes de masters y archivos maliciosos.
5. Secretos en código e historial. Dependencias vulnerables: actualiza o justifica.

## Entrega
`docs/informe-seguridad.md`: hallazgo, gravedad, reproducción, corrección y prueba, y lo que **no** se pudo comprobar.

## No hagas
Atacar nada fuera del entorno local.

## Terminado cuando
No queda ningún hallazgo alto o crítico abierto. **No sustituye** a la auditoría externa previa a guardar saldos de clientes.
