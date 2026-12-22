// Se carga antes de cada archivo de pruebas unitarias. Fija cuántos ejemplos genera cada prueba
// por propiedades: 100 en local, para que sea rápido, y los que diga la integración continua.
import * as fc from 'fast-check';

export const VARIABLE_EJEMPLOS = 'PROPIEDADES_EJEMPLOS';
export const EJEMPLOS_POR_DEFECTO = 100;

/** Un valor que no es un entero positivo falla: si no, la CI correría 100 sin avisar. */
export function ejemplosDesde(valor: string | undefined): number {
  if (valor === undefined || valor === '') return EJEMPLOS_POR_DEFECTO;
  if (!/^[1-9][0-9]*$/.test(valor)) {
    throw new Error(`${VARIABLE_EJEMPLOS} debe ser un entero positivo, no «${valor}»`);
  }
  return Number(valor);
}

fc.configureGlobal({ numRuns: ejemplosDesde(process.env[VARIABLE_EJEMPLOS]) });
