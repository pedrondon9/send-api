import { menor, restar, sumar, XAF_CERO, type Xaf } from './xaf.js';

export interface Toma {
  /** Lo tomado de cada origen, en el mismo orden. */
  readonly tomado: readonly Xaf[];
  readonly total: Xaf;
  /** Lo que no alcanzaron a cubrir: lo pone otro, como Send. */
  readonly falta: Xaf;
}

/**
 * Toma `objetivo` de los `disponibles`, en orden, cada uno hasta lo que tiene. Es la regla de
 * «devolver comisión» y de las incidencias (docs/04): nunca toma más de lo que hay ni del total.
 */
export function tomarEnOrden(disponibles: readonly Xaf[], objetivo: Xaf): Toma {
  if (objetivo < 0n) throw new RangeError('No se puede tomar una cantidad negativa');
  let pendiente = objetivo;
  const tomado = disponibles.map((disponible) => {
    if (disponible < 0n) throw new RangeError('Lo disponible no puede ser negativo');
    const toma = menor(disponible, pendiente);
    pendiente = restar(pendiente, toma);
    return toma;
  });
  return { tomado, total: tomado.reduce(sumar, XAF_CERO), falta: pendiente };
}
