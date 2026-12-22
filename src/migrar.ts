import { arrancar } from './infra/arrancar.js';
import { migrar } from './infra/base-de-datos/migraciones.js';

await arrancar('migracion', (configuracion, registro) => migrar(configuracion.base, registro));
