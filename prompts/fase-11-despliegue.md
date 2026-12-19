# Fase 11 — Ensayo, despliegue y piloto

**Lee:** `docs/03-arquitectura.md` (Despliegue y Base de datos externa), `docs/06-seguridad.md` (Base de datos externa), `docs/10-contrato-y-repositorios.md`, decisiones P2, P9, P10, P12, P14 y P27.
**Depende de:** 10.

## Haz
1. Imagen de producción y Compose con `api` y `trabajador`, **sin PostgreSQL**, y el volumen cifrado de justificantes. La base es externa: proveedor y ubicación, en P27. Sin cerrarla no se guardan datos reales. Las imágenes de las aplicaciones se añaden por nombre y versión, sin su código.
2. Despliegue con migración previa contra la base externa, con el usuario de migración, comprobación y vuelta atrás.
   **Requisito:** la base solo acepta conexiones desde la IP del servidor de la API, con TLS verificado. La suma de los pools cabe en su límite de conexiones.
3. Copias de seguridad. Documenta, según el proveedor: quién las hace, cada cuánto, cuánto se conservan, dónde están, si van cifradas, si permiten volver a un momento concreto y cómo se restauran paso a paso. Los justificantes se copian aparte, desde el servidor de la API. Haz un **ensayo real de restauración** de ambos en una base y una máquina distintas, con tiempo medido y cuántos datos se perderían.
4. Vigilancia: servicio caído, base inaccesible o lenta, conexiones cerca del límite, caducidad del certificado, disco, copias, cola de SMS y libro descuadrado.
5. Manuales cortos: central, caída, sospecha de fraude y cambio de claves.
6. Plan de piloto: al menos dos agencias propias, del master de la empresa, para que una pueda entregar lo que se reclame a la otra, límites bajos, monedero apagado, conciliación diaria y criterios para parar.
7. Solo si P12 dice que sí: importación en seco de datos antiguos, informe de diferencias y saldos iniciales con su asiento.

## Pruebas obligatorias
- Desplegar, fallar a propósito y volver atrás en ensayo.
- Conectar a la base desde otra IP: se rechaza. Sin TLS verificado, la API no arranca.
- Cortar la conexión con la base durante operaciones de dinero: al volver, ninguna queda duplicada ni a medias, y `libro:verificar` pasa.
- Restaurar la copia, pasar `libro:verificar` y abrir un justificante restaurado, con su SHA-256 correcto.
- Carga de diez veces las operaciones previstas.

Estos ensayos se hacen en el entorno de ensayo, con datos de ejemplo. Las pruebas automáticas siguen sin usar la base externa.

## No hagas
Desplegar en producción, crear claves reales ni encender el monedero. Eso lo hace Pedro.
