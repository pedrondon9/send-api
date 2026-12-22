import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  esPuntosBasicos,
  porcentajeHaciaAbajo,
  porcentajeRedondeado,
  puntosBasicos,
} from './porcentajes.js';
import type { Xaf } from './xaf.js';

const x = (valor: bigint) => valor as Xaf;

describe('puntos básicos', () => {
  it.each([0, 1, 3500, 10_000])('acepta %s', (valor) => {
    expect(esPuntosBasicos(valor)).toBe(true);
    expect(puntosBasicos(valor)).toBe(valor);
  });

  it.each([-1, 10_001, 0.5, Number.NaN, Number.POSITIVE_INFINITY, '3000', 3000n, null])(
    'rechaza %s',
    (valor) => {
      expect(esPuntosBasicos(valor)).toBe(false);
    },
  );

  it('lanza con un valor fijo que no es válido', () => {
    expect(() => puntosBasicos(10_001)).toThrow(RangeError);
  });
});

describe('floor', () => {
  it.each([
    [350n, 3500, 122n], // 122,5
    [2_000n, 3500, 700n],
    [150n, 5000, 75n],
    [400n, 5000, 200n],
    [20_000n, 200, 400n],
    [1n, 9999, 0n],
    [0n, 10_000, 0n],
    [7n, 10_000, 7n],
  ])('floor(%s × %s pb) = %s', (base, pb, esperado) => {
    expect(porcentajeHaciaAbajo(x(base), puntosBasicos(pb))).toBe(esperado);
  });
});

describe('redondeo con la mitad hacia arriba', () => {
  it.each([
    [350n, 1500, 53n], // 52,5
    [150n, 1500, 23n], // 22,5
    [2_000n, 1500, 300n],
    [400n, 1500, 60n],
    [1n, 4999, 0n], // 0,4999
    [1n, 5000, 1n], // 0,5
    [3n, 5000, 2n], // 1,5
    [0n, 5000, 0n],
  ])('round(%s × %s pb) = %s', (base, pb, esperado) => {
    expect(porcentajeRedondeado(x(base), puntosBasicos(pb))).toBe(esperado);
  });
});

it('ninguno acepta una base negativa', () => {
  expect(() => porcentajeHaciaAbajo(x(-1n), puntosBasicos(100))).toThrow(RangeError);
  expect(() => porcentajeRedondeado(x(-1n), puntosBasicos(100))).toThrow(RangeError);
});

it('coinciden con la definición exacta para cualquier base y porcentaje', async () => {
  await fc.assert(
    fc.property(
      fc.bigInt({ min: 0n, max: 10n ** 15n }),
      fc.integer({ min: 0, max: 10_000 }),
      (base, pb) => {
        const abajo = porcentajeHaciaAbajo(x(base), puntosBasicos(pb));
        const redondeado = porcentajeRedondeado(x(base), puntosBasicos(pb));
        const producto = base * BigInt(pb); // valor exacto × 10.000
        expect(abajo * 10_000n <= producto && producto < (abajo + 1n) * 10_000n).toBe(true);
        // round: el entero más cercano, y en el empate el mayor
        const doble = 2n * producto;
        expect(redondeado * 20_000n - 10_000n <= doble).toBe(true);
        expect(doble < redondeado * 20_000n + 10_000n).toBe(true);
        expect(redondeado - abajo === 0n || redondeado - abajo === 1n).toBe(true);
      },
    ),
  );
});
