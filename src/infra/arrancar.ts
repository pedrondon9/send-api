import {
  leerConfiguracion,
  type Configuracion,
  type Proceso,
} from './configuracion/configuracion.js';
import { ErrorDeConfiguracion } from './configuracion/error-de-configuracion.js';
import { crearRegistro, type Registro } from './registros/registro.js';

/** Lo que usa `vigilarErroresSinCapturar` de `process`. Las pruebas pasan uno propio. */
export interface ProcesoVigilado {
  on(evento: 'uncaughtException' | 'unhandledRejection', escucha: (error: unknown) => void): void;
  exit(codigo: number): void;
}

/**
 * Un error que nadie captura se registra como los demás, con los datos ocultos, y el proceso
 * sale con 1. Sin esto, Node lo imprime entero en stderr: un error de Drizzle lleva los
 * parámetros de la consulta, como un teléfono o un hash.
 */
export function vigilarErroresSinCapturar(
  registro: Registro,
  proceso: ProcesoVigilado = process,
): void {
  const parar = (mensaje: string) => (error: unknown) => {
    try {
      registro.error({ error }, mensaje);
    } finally {
      proceso.exit(1);
    }
  };
  proceso.on('uncaughtException', parar('Error sin capturar: se para el proceso'));
  proceso.on('unhandledRejection', parar('Promesa rechazada sin capturar: se para el proceso'));
}

/** Lee la configuración y ejecuta el proceso. Si algo falla al arrancar, lo dice y sale con 1. */
export async function arrancar(
  proceso: Proceso,
  ejecutar: (configuracion: Configuracion, registro: Registro) => Promise<void>,
): Promise<void> {
  const registro = crearRegistro(proceso);
  vigilarErroresSinCapturar(registro);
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
