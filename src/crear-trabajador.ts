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
/** Entre dos intentos de arrancar pg-boss, si la base no contesta. */
const PAUSA_DE_COLA_MS = 5000;

/** Repite `trabajo`, con una pausa entre vueltas, hasta que devuelve `true` o se para. */
function repetir(
  trabajo: () => Promise<boolean>,
  pausaMs: number,
  alFallar: (error: unknown) => void,
  primeraMs = pausaMs,
) {
  let parado = false;
  let reloj: NodeJS.Timeout | undefined;
  let vuelta: Promise<void> = Promise.resolve();
  const programar = (esperaMs: number): void => {
    if (parado) return;
    reloj = setTimeout(() => {
      vuelta = trabajo()
        .catch((error: unknown) => {
          alFallar(error);
          return false;
        })
        .then((terminado) => {
          if (!terminado) programar(pausaMs);
        });
    }, esperaMs);
  };
  programar(primeraMs);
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
  let cola: ReturnType<typeof crearCola> | undefined;
  let pararBandeja: () => Promise<void>;
  try {
    if (configuracion.cifrado === undefined) throw new Error('Falta la clave de cifrado');
    const cifrador = new Cifrador(configuracion.cifrado);
    const cartero = new Cartero(base, cifrador, crearProveedor(configuracion, base), registro);
    pararBandeja = repetir(
      async () => {
        await cartero.repartir();
        return false;
      },
      PAUSA_DE_BANDEJA_MS,
      (error) => {
        registro.error({ error }, 'Fallo al repartir la bandeja de SMS');
      },
    );
  } catch (error) {
    await trabajador.close();
    throw error;
  }

  // Sin esperarla: el trabajador arranca aunque la base no conteste (decisión 61)
  const arrancarCola = async (): Promise<boolean> => {
    const nueva = crearCola((texto, valores) => base.ejecutarTexto(texto, valores), 'trabajador');
    nueva.on('error', (error) => {
      registro.error({ error }, 'Error de pg-boss');
    });
    try {
      await nueva.start();
      await nueva.work(COLAS.limpieza, () => limpiar(base));
      await nueva.schedule(COLAS.limpieza, '7 * * * *');
    } catch (error) {
      await nueva.stop({ graceful: false }).catch(() => undefined);
      throw error;
    }
    cola = nueva;
    return true;
  };
  const pararArranqueDeCola = repetir(
    arrancarCola,
    PAUSA_DE_COLA_MS,
    (error) => {
      registro.error({ error }, 'pg-boss no ha podido arrancar: se vuelve a intentar');
    },
    0,
  );

  const { promise: parado, resolve, reject } = Promise.withResolvers<undefined>();
  let parando = false;
  const parar = (senal: Senal) => () => {
    if (parando) return;
    parando = true;
    registro.info({ senal }, 'Parando el trabajador');
    const cerrar = async (): Promise<void> => {
      // Primero lo que está a medias; la base, la última
      await Promise.all([pararBandeja(), pararArranqueDeCola()]);
      await cola?.stop({ graceful: true, timeout: 5000 });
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
