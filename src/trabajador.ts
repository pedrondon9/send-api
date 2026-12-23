import { crearTrabajador } from './crear-trabajador.js';
import { arrancar } from './infra/arrancar.js';
import { comprobarPlazoDeBloqueo } from './infra/base-de-datos/plazo-de-bloqueo.js';

await arrancar('trabajador', async (configuracion, registro) => {
  const { parado, base } = await crearTrabajador(configuracion, registro);
  await comprobarPlazoDeBloqueo(base, configuracion.base, registro);
  registro.info({ entorno: configuracion.entorno }, 'Trabajador en marcha');
  parado.catch((error: unknown) => {
    registro.error({ error }, 'El trabajador no se ha cerrado bien');
    process.exit(1);
  });
});
