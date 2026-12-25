# Ensayo para las aplicaciones

Cómo probar una aplicación contra la API mientras se construye. Contrato `1.1.0`.

## Qué hay hoy
**Todavía no hay imagen de ensayo.** La imagen con datos de ejemplo, SMS simulados y una cuenta conocida para cada rol llega en la fase 11 (`docs/10-contrato-y-repositorios.md`). Hasta entonces:

- Funcionan de verdad la entrada, la sesión, el segundo factor, la activación, la recuperación, `/yo` y el PIN de la central, los masters y los puntos de venta (fase 05, entrega A). El registro y las rutas propias del cliente llegan en la fase 06.
- Las demás rutas del contrato existen y responden **501 `NO_IMPLEMENTADO`**, con el formato de error común. Cada fase sustituye las suyas por las reales sin cambiar el contrato.
- **Desde `1.1.0`, una ruta sin construir comprueba antes `Origin`, sesión y permiso.** Sin `Origin` de una app, una escritura responde 403 `SIN_PERMISO`; sin sesión, 401 `NO_AUTENTICADO`; con un rol que no puede usarla, 403 `SIN_PERMISO`. Solo después, 501. Para ver el 501 hay que entrar.
- Una ruta o un método que no están en el contrato responden 404 `NO_ENCONTRADO`.
- Sirve para comprobar que la app llama a las rutas correctas, trata el formato de error y genera sus tipos. Para las pantallas, usa datos simulados con los esquemas del archivo de tu app.

```json
{ "codigo": "NO_IMPLEMENTADO", "mensaje": "Esta función todavía no está disponible", "detalle": {}, "peticion": "…" }
```

## Arrancar la API en local
Hace falta el repositorio de la API, Node 26, pnpm 12 y Docker.

```
pnpm install
cp .env.example .env
pnpm base:local
pnpm migrar
pnpm dev              # http://localhost:3000
```

Las rutas van bajo `http://localhost:3000/api/v1`. En producción, cada app pasa `/api` a la API desde su propio dominio (`docs/10`). Para probar en local, configura en tu servidor de desarrollo un proxy de `/api` a `http://localhost:3000`. La API no activa CORS.

La cookie de sesión es `__Host-sesion`, con `Secure`. Chrome y Firefox la aceptan en `http://localhost`; Safari no. El proxy debe dejar pasar la cabecera `Origin` del navegador sin cambiarla: la API la compara con `ORIGEN_CLIENTE`, `ORIGEN_AGENTE` u `ORIGEN_ADMIN`.

Para tener con qué entrar, crea la primera cuenta con `pnpm servidor` (README) y abre el enlace que muestra. Los SMS son simulados: con el trabajador en marcha (`pnpm dev:trabajador`), se leen en `http://localhost:3000/simulado/sms?telefono=%2B240222000001`.

En ensayo esa dirección responde 404 salvo a quien envía la cabecera `X-Sms-Simulado-Clave` con el valor de `SMS_SIMULADO_CLAVE`, o llama desde una IP de `SMS_SIMULADO_IPS`. No pongas esa clave en el código de una app: es para las personas y las pruebas automáticas. En producción la dirección no existe.

## Generar los tipos
Copia sin editarlo el archivo de tu app desde `contrato/`. La API comprueba en sus pruebas que los tipos se generan y compilan en modo estricto con [openapi-typescript](https://openapi-ts.dev):

```
npx openapi-typescript openapi.agente.json -o src/api/tipos.ts
```

Los importes son texto (`Xaf: string`): no los conviertas a `number`.

## Lo que todavía no se puede probar
Dar de alta masters, puntos de venta y personal desde la aplicación (entrega B de la fase 05), el registro de clientes, el dinero y los SMS reales. Llegan en las fases 05 a 09; `CAMBIOS.md` dirá qué rutas responden de verdad en cada versión.
