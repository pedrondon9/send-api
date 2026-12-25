import type { NextFunction, Request, Response } from 'express';
import { ErrorDeAplicacion } from '../errores/error-de-aplicacion.js';

/** El cuerpo más hondo del contrato tiene 4 niveles. */
const NIVELES_MAXIMOS = 20;

const contenedores = (valores: readonly unknown[]): object[] =>
  valores.filter((valor): valor is object => typeof valor === 'object' && valor !== null);

/** Sin recursión: un cuerpo de 100 KB puede traer 50.000 niveles y agotaría la pila. */
function esDemasiadoHondo(cuerpo: unknown): boolean {
  let nivel = contenedores([cuerpo]);
  for (let n = 0; n < NIVELES_MAXIMOS && nivel.length > 0; n++) {
    nivel = nivel.flatMap((valor) => contenedores(Object.values(valor)));
  }
  return nivel.length > 0;
}

/** Va justo después de leer el cuerpo: nadie más llega a recorrer uno así. */
export function limitarProfundidad(peticion: Request, _: Response, seguir: NextFunction): void {
  seguir(esDemasiadoHondo(peticion.body) ? new ErrorDeAplicacion('VALIDACION') : undefined);
}
