import { crearTrabajador } from './crear-trabajador.js';
import { arrancar } from './infra/arrancar.js';

await arrancar('trabajador', async (configuracion, registro) => {
  const { parado } = await crearTrabajador(configuracion, registro);
  registro.info({ entorno: configuracion.entorno }, 'Trabajador en marcha');
  parado.catch((error: unknown) => {
    registro.error({ error }, 'El trabajador no se ha cerrado bien');
    process.exit(1);
  });
});
