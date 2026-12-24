import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { BaseDeDatos } from './infra/base-de-datos/base-de-datos.js';
import { COLAS, crearCola } from './infra/base-de-datos/cola.js';
import { Cifrador } from './infra/cifrado/cifrado.js';
import type { Configuracion } from './infra/configuracion/configuracion.js';
import { limpiar } from './infra/limpieza.js';
import { registroParaNest, type Registro } from './infra/registros/registro.js';
import { Cartero, crearProveedor } from './modulos/mensajes/index.js';
import { TrabajadorModule } from './trabajador.module.js';

export type Senal = 'SIGTERM' | 'SIGINT';

/** Lo que usa el trabajador de `process` para saber cuándo parar. Las pruebas pasan uno propio. */
export interface Senales {
  once(senal: Senal, escucha: () => void): unknown;
}

export interface TrabajadorEnMarcha {
  /** Se cumple cuando, tras una señal, el trabajador ha cerrado todo. Falla si no ha podido. */
  readonly parado: Promise<undefined>;
  /** Para lo que el programa comprueba al arrancar (`trabajador.ts`). */
  readonly base: BaseDeDatos;
}

/** Entre dos repasos de la bandeja de SMS. Un código se espera con el teléfono en la mano. */
const PAUSA_DE_BANDEJA_MS = 1000;

/** Repite `trabajo` con una pausa entre el fin de una vuelta y la siguiente. */
function repetir(trabajo: () => Promise<unknown>, pausaMs: number, registro: Registro) {
  let parado = false;
  let reloj: NodeJS.Timeout | undefined;
  let vuelta: Promise<void> = Promise.resolve();
  const siguiente = (): void => {
    if (parado) return;
    reloj = setTimeout(() => {
      vuelta = trabajo()
        .catch((error: unknown) => {
          registro.error({ error }, 'Fallo al repartir la bandeja de SMS');
        })
        .then(siguiente);
    }, pausaMs);
  };
  siguiente();
  return async (): Promise<void> => {
    parado = true;
    clearTimeout(reloj);
    await vuelta;
  };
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
  const base = trabajador.get(BaseDeDatos);
  const cola = crearCola((texto, valores) => base.ejecutarTexto(texto, valores), 'trabajador');
  let pararBandeja: () => Promise<void>;
  try {
    if (configuracion.cifrado === undefined) throw new Error('Falta la clave de cifrado');
    const cifrador = new Cifrador(configuracion.cifrado);
    const proveedor = crearProveedor(configuracion, base);
    const cartero = new Cartero(base, cifrador, proveedor, registro);
    cola.on('error', (error) => {
      registro.error({ error }, 'Error de pg-boss');
    });
    await cola.start();
    await cola.work(COLAS.limpieza, () => limpiar(base));
    await cola.schedule(COLAS.limpieza, '7 * * * *');
    pararBandeja = repetir(() => cartero.repartir(), PAUSA_DE_BANDEJA_MS, registro);
  } catch (error) {
    await cola.stop({ graceful: false }).catch(() => undefined);
    await trabajador.close();
    throw error;
  }

  const { promise: parado, resolve, reject } = Promise.withResolvers<undefined>();
  let parando = false;
  const parar = (senal: Senal) => () => {
    if (parando) return;
    parando = true;
    registro.info({ senal }, 'Parando el trabajador');
    const cerrar = async (): Promise<void> => {
      // Primero lo que está a medias; la base, la última
      await Promise.all([pararBandeja(), cola.stop({ graceful: true, timeout: 5000 })]);
      await trabajador.close();
    };
    cerrar().then(() => {
      registro.info({}, 'Trabajador parado');
      resolve(undefined);
    }, reject);
  };
  senales.once('SIGTERM', parar('SIGTERM'));
  senales.once('SIGINT', parar('SIGINT'));
  return { parado, base };
}
