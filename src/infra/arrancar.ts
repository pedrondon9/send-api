import {
  leerConfiguracion,
  type Configuracion,
  type Proceso,
} from './configuracion/configuracion.js';
import { ErrorDeConfiguracion } from './configuracion/error-de-configuracion.js';
import { crearRegistro, type Registro } from './registros/registro.js';

/** Lee la configuración y ejecuta el proceso. Si algo falla al arrancar, lo dice y sale con 1. */
export async function arrancar(
  proceso: Proceso,
  ejecutar: (configuracion: Configuracion, registro: Registro) => Promise<void>,
): Promise<void> {
  const registro = crearRegistro(proceso);
  try {
    await ejecutar(leerConfiguracion(proceso, process.env), registro);
  } catch (error) {
    if (error instanceof ErrorDeConfiguracion) {
      registro.error({ problemas: error.problemas }, 'Configuración no válida: no se arranca');
    } else {
      registro.error({ error }, 'No se ha podido arrancar');
    }
    process.exit(1);
  }
}
