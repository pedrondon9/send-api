import { crearApi } from './crear-api.js';
import { arrancar } from './infra/arrancar.js';
import { BaseDeDatos } from './infra/base-de-datos/base-de-datos.js';
import { comprobarPlazoDeBloqueo } from './infra/base-de-datos/plazo-de-bloqueo.js';

await arrancar('api', async (configuracion, registro) => {
  const api = await crearApi(configuracion, registro);
  await comprobarPlazoDeBloqueo(api.get(BaseDeDatos), configuracion.base, registro);
  await api.listen(configuracion.puerto);
  registro.info({ entorno: configuracion.entorno, puerto: configuracion.puerto }, 'API en marcha');
});
