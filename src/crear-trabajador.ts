import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { BaseDeDatos } from './infra/base-de-datos/base-de-datos.js';
import { comprobarPlazoDeBloqueo } from './infra/base-de-datos/plazo-de-bloqueo.js';
import type { Configuracion } from './infra/configuracion/configuracion.js';
import { registroParaNest, type Registro } from './infra/registros/registro.js';
import { TrabajadorModule } from './trabajador.module.js';

export type Senal = 'SIGTERM' | 'SIGINT';

/** Lo que usa el trabajador de `process` para saber cuándo parar. Las pruebas pasan uno propio. */
export interface Senales {
  once(senal: Senal, escucha: () => void): unknown;
}

export interface TrabajadorEnMarcha {
  /** Se cumple cuando, tras una señal, el trabajador ha cerrado todo. Falla si no ha podido. */
  readonly parado: Promise<undefined>;
}

/**
 * Pone en marcha el trabajador y lo para con SIGTERM o SIGINT. No usa `enableShutdownHooks`:
 * NestJS se vuelve a enviar la señal al terminar y el proceso no sale con 0.
 * En el contenedor hace falta `init: true` para que la señal llegue a Node (fase 11).
 */
export async function crearTrabajador(
  configuracion: Configuracion,
  registro: Registro,
  senales: Senales = process,
): Promise<TrabajadorEnMarcha> {
  const trabajador = await NestFactory.createApplicationContext(
    TrabajadorModule.con({ proceso: 'trabajador', base: configuracion.base, registro }),
    { logger: registroParaNest(registro), abortOnError: false },
  );
  try {
    await comprobarPlazoDeBloqueo(trabajador.get(BaseDeDatos), configuracion.base, registro);
  } catch (error) {
    await trabajador.close();
    throw error;
  }
  // Todavía no hay trabajos y nada más mantiene vivo el proceso: los primeros llegan con la
  // bandeja de salida de SMS, en la fase 05
  const latido = setInterval(() => undefined, 60_000);

  const { promise: parado, resolve, reject } = Promise.withResolvers<undefined>();
  let parando = false;
  const parar = (senal: Senal) => () => {
    if (parando) return;
    parando = true;
    clearInterval(latido);
    registro.info({ senal }, 'Parando el trabajador');
    trabajador.close().then(() => {
      registro.info({}, 'Trabajador parado');
      resolve(undefined);
    }, reject);
  };
  senales.once('SIGTERM', parar('SIGTERM'));
  senales.once('SIGINT', parar('SIGINT'));
  return { parado };
}
