import type { Xaf } from './xaf.js';

declare const marcaPuntosBasicos: unique symbol;

/** Porcentaje en puntos básicos: entero de 0 a 10.000 (30 % = 3000). */
export type PuntosBasicos = number & { readonly [marcaPuntosBasicos]: true };

export const PUNTOS_BASICOS_TOTAL = 10_000;
const DIVISOR = 10_000n;

export function esPuntosBasicos(valor: unknown): valor is PuntosBasicos {
  return (
    typeof valor === 'number' &&
    Number.isInteger(valor) &&
    valor >= 0 &&
    valor <= PUNTOS_BASICOS_TOTAL
  );
}

/** Para valores fijos del código y de las pruebas. Lanza si no son puntos básicos. */
export function puntosBasicos(valor: number): PuntosBasicos {
  if (!esPuntosBasicos(valor)) throw new RangeError('Los puntos básicos van de 0 a 10.000');
  return valor;
}

function exigirNoNegativa(base: Xaf): bigint {
  if (base < 0n) throw new RangeError('El porcentaje solo se aplica a cantidades no negativas');
  return base;
}

/** `floor(base × porcentaje)`, solo con enteros. */
export function porcentajeHaciaAbajo(base: Xaf, porcentaje: PuntosBasicos): Xaf {
  // Con números no negativos, la división de bigint trunca, que es floor
  return ((exigirNoNegativa(base) * BigInt(porcentaje)) / DIVISOR) as Xaf;
}

/** `round(base × porcentaje)`, con la mitad hacia arriba, solo con enteros. */
export function porcentajeRedondeado(base: Xaf, porcentaje: PuntosBasicos): Xaf {
  return ((exigirNoNegativa(base) * BigInt(porcentaje) + DIVISOR / 2n) / DIVISOR) as Xaf;
}
