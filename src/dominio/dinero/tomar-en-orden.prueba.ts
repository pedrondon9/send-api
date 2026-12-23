import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { tomarEnOrden } from './tomar-en-orden.js';
import type { Xaf } from './xaf.js';

const x = (n: bigint): Xaf => n as Xaf;

describe('tomarEnOrden', () => {
  it('el ejemplo de la incidencia de docs/04: aparta 73.000 y faltan 27.000', () => {
    const toma = tomarEnOrden([x(30_000n), x(700n), x(2_300n), x(40_000n)], x(100_000n));
    expect(toma).toEqual({
      tomado: [30_000n, 700n, 2_300n, 40_000n],
      total: 73_000n,
      falta: 27_000n,
    });
  });

  it('toma en orden y para al llegar al objetivo', () => {
    expect(tomarEnOrden([x(200n), x(1_000n), x(5n)], x(700n))).toEqual({
      tomado: [200n, 500n, 0n],
      total: 700n,
      falta: 0n,
    });
    expect(tomarEnOrden([], x(10n))).toEqual({ tomado: [], total: 0n, falta: 10n });
  });

  it('rechaza cantidades negativas', () => {
    expect(() => tomarEnOrden([x(1n)], x(-1n))).toThrow(RangeError);
    expect(() => tomarEnOrden([x(-1n)], x(1n))).toThrow(RangeError);
  });

  it('nunca toma más de lo que hay ni del objetivo, y lo tomado más lo que falta es el objetivo', async () => {
    const cantidad = fc.bigInt({ min: 0n, max: 10n ** 12n });
    await fc.assert(
      fc.property(fc.array(cantidad, { maxLength: 6 }), cantidad, (disponibles, objetivo) => {
        const toma = tomarEnOrden(disponibles.map(x), x(objetivo));
        expect(toma.total + toma.falta).toBe(objetivo);
        toma.tomado.forEach((t, i) => {
          expect(t >= 0n && t <= (disponibles[i] ?? 0n)).toBe(true);
        });
      }),
    );
  });
});
