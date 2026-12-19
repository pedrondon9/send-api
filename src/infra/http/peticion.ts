import { randomUUID } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import type { CodigoError } from '../../contratos/errores.js';
import { contextoDePeticion, type Registro } from '../registros/registro.js';

export interface DatosLocales extends Record<string, unknown> {
  peticion: string;
  codigoError?: CodigoError;
}

/**
 * Da un id a la petición, pone las cabeceras comunes y la registra al terminar.
 * El id lo genera siempre la API: uno recibido del cliente podría repetirse o falsearse.
 */
export function alRecibirPeticion(registro: Registro) {
  return (
    peticion: Request,
    respuesta: Response<unknown, DatosLocales>,
    siguiente: NextFunction,
  ): void => {
    const inicio = performance.now();
    const id = randomUUID();
    respuesta.locals.peticion = id;
    respuesta.setHeader('Cache-Control', 'no-store');
    respuesta.setHeader('X-Content-Type-Options', 'nosniff');

    contextoDePeticion.run({ peticion: id }, () => {
      respuesta.once('close', () => {
        // La plantilla de la ruta y no la URL, que puede llevar referencias, teléfonos o códigos
        const ruta = (peticion.route as { path?: string } | undefined)?.path ?? null;
        contextoDePeticion.run({ peticion: id }, () => {
          registro.info(
            {
              metodo: peticion.method,
              ruta,
              estado: respuesta.statusCode,
              codigoError: respuesta.locals.codigoError,
              interrumpida: respuesta.writableFinished ? undefined : true,
              duracionMs: Math.round(performance.now() - inicio),
            },
            'Petición',
          );
        });
      });
      siguiente();
    });
  };
}
