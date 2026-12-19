# Fase 11 — Ensayo, despliegue y piloto

**Lee:** `docs/03-arquitectura.md` (Despliegue), `docs/10-contrato-y-repositorios.md`, decisiones P2, P9, P10, P12 y P14.
**Depende de:** 10.

## Haz
1. Imagen de producción y Compose con `api`, `trabajador` y `postgres`, y el volumen cifrado de justificantes. Las imágenes de las aplicaciones se añaden por nombre y versión, sin su código.
2. Despliegue con migración previa, comprobación y vuelta atrás.
3. Copias cifradas fuera del servidor, WAL, justificantes y un **ensayo real de restauración** en otra máquina, con tiempo medido.
4. Vigilancia: servicio caído, disco, copias, cola de SMS y libro descuadrado.
5. Manuales cortos: central, caída, sospecha de fraude y cambio de claves.
6. Plan de piloto: al menos dos agencias propias, del master de la empresa, para que una pueda entregar lo que se reclame a la otra, límites bajos, monedero apagado, conciliación diaria y criterios para parar.
7. Solo si P12 dice que sí: importación en seco de datos antiguos, informe de diferencias y saldos iniciales con su asiento.

## Pruebas obligatorias
- Desplegar, fallar a propósito y volver atrás en ensayo.
- Restaurar la copia, pasar `libro:verificar` y abrir un justificante restaurado, con su SHA-256 correcto.
- Carga de diez veces las operaciones previstas.

## No hagas
Desplegar en producción, crear claves reales ni encender el monedero. Eso lo hace Pedro.
