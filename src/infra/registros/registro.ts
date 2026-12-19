import { AsyncLocalStorage } from 'node:async_hooks';
import type { LoggerService } from '@nestjs/common';
import { pino, type DestinationStream, type Logger } from 'pino';
import { ocultar, ocultarTexto } from './ocultar.js';

/** Sin `child`: pino no pasaría sus datos por `ocultar`. */
export type Registro = Pick<Logger, 'debug' | 'info' | 'warn' | 'error'>;

/** Datos de la petición en curso. Cada línea de registro lleva su id. */
export const contextoDePeticion = new AsyncLocalStorage<{ readonly peticion: string }>();

/**
 * Registros en JSON. Todo objeto y texto pasa por `ocultar`.
 * El mensaje debe ser un texto fijo: los datos van en el objeto, con su nombre de campo,
 * porque dentro de un texto suelto no se puede saber qué es un PIN o un código.
 */
export function crearRegistro(proceso: string, destino?: DestinationStream): Registro {
  return pino(
    {
      base: { proceso },
      messageKey: 'mensaje',
      timestamp: () => `,"hora":"${new Date().toISOString()}"`,
      formatters: {
        level: (nivel) => ({ nivel }),
      },
      mixin: () => ({ ...contextoDePeticion.getStore() }),
      hooks: {
        logMethod(argumentos, metodo) {
          const [primero, ...resto] = argumentos as unknown[];
          const limpio = primero instanceof Error ? { error: primero } : primero;
          const limpios = [limpio, ...resto].map((a) =>
            typeof a === 'string' ? ocultarTexto(a) : ocultar(a),
          );
          metodo.apply(this, limpios as Parameters<typeof metodo>);
        },
      },
    },
    destino ?? pino.destination({ sync: true }),
  );
}

/** Para que los avisos propios de NestJS salgan con el mismo formato. */
export function registroParaNest(registro: Registro): LoggerService {
  const escribir =
    (nivel: 'info' | 'warn' | 'error' | 'debug') =>
    (mensaje: unknown, ...resto: unknown[]) => {
      const origen = resto.at(-1);
      const datos = { origen: typeof origen === 'string' ? origen : undefined };
      if (typeof mensaje === 'string') registro[nivel](datos, mensaje);
      else registro[nivel]({ ...datos, error: mensaje }, 'Aviso de NestJS');
    };
  return {
    log: escribir('info'),
    warn: escribir('warn'),
    error: escribir('error'),
    debug: escribir('debug'),
  };
}
