import { arrancar } from './infra/arrancar.js';
import { BaseDeDatos } from './infra/base-de-datos/base-de-datos.js';
import { verificarLibro } from './modulos/libro/index.js';

// `pnpm libro:verificar`: comprueba los invariantes de docs/04 contra la base de BD_URL_APLICACION.
// Sale con 0 si cuadra y con 1 si encuentra algún problema; cada uno queda en el registro.
await arrancar('verificador', async (configuracion, registro) => {
  const base = new BaseDeDatos({ proceso: 'verificador', base: configuracion.base, registro });
  try {
    const problemas = await verificarLibro(base.consultas);
    for (const problema of problemas) {
      registro.error(
        { invariante: problema.invariante, detalle: problema.detalle },
        problema.descripcion,
      );
    }
    if (problemas.length > 0) {
      registro.error({ problemas: problemas.length }, 'El libro no cuadra');
      process.exitCode = 1;
    } else {
      registro.info('El libro cuadra');
    }
  } finally {
    await base.onApplicationShutdown();
  }
});
