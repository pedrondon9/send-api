import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  XAF_CERO,
  XAF_MAXIMO,
  XAF_MINIMO,
  comparar,
  formatear,
  importeDesdeTexto,
  menor,
  restar,
  sumar,
  xaf,
  xafDesdeTexto,
  xafNoNegativoDesdeTexto,
  type Xaf,
} from './xaf.js';

function x(valor: bigint): Xaf {
  const resultado = xaf(valor);
  if (!resultado.ok) throw new Error(`No es XAF: ${valor.toString()}`);
  return resultado.valor;
}

describe('crear desde texto', () => {
  it.each(['0', '1', '-1', '100000', '9223372036854775807', '-9223372036854775808'])(
    'acepta %s',
    (texto) => {
      expect(xafDesdeTexto(texto)).toEqual({ ok: true, valor: BigInt(texto) });
    },
  );

  it.each(['', ' 1', '1 ', '+1', '-0', '01', '1.000', '1,5', '1.5', '1e3', '0x10', 'abc', '١٢'])(
    'rechaza «%s» porque no es un entero decimal',
    (texto) => {
      expect(xafDesdeTexto(texto)).toEqual({ ok: false, motivo: 'no_es_entero' });
    },
  );

  it.each(['9223372036854775808', '-9223372036854775809', '1'.repeat(21)])(
    'rechaza %s por rango',
    (texto) => {
      expect(xafDesdeTexto(texto)).toEqual({ ok: false, motivo: 'fuera_de_rango' });
    },
  );

  it('rechaza un texto enorme sin convertirlo', () => {
    expect(xafDesdeTexto('9'.repeat(100_000))).toEqual({ ok: false, motivo: 'fuera_de_rango' });
  });

  it('rechaza un texto largo que no es un entero sin convertirlo', () => {
    expect(xafDesdeTexto(`${'1'.repeat(30)}x`)).toEqual({ ok: false, motivo: 'no_es_entero' });
  });

  it('no negativo: acepta 0 y rechaza negativos', () => {
    expect(xafNoNegativoDesdeTexto('0')).toEqual({ ok: true, valor: 0n });
    expect(xafNoNegativoDesdeTexto('-5')).toEqual({ ok: false, motivo: 'negativo' });
    expect(xafNoNegativoDesdeTexto('5,0')).toEqual({ ok: false, motivo: 'no_es_entero' });
  });

  it('importe: rechaza 0, negativos y decimales', () => {
    expect(importeDesdeTexto('1000')).toEqual({ ok: true, valor: 1000n });
    expect(importeDesdeTexto('0')).toEqual({ ok: false, motivo: 'cero' });
    expect(importeDesdeTexto('-1000')).toEqual({ ok: false, motivo: 'negativo' });
    expect(importeDesdeTexto('1000.5')).toEqual({ ok: false, motivo: 'no_es_entero' });
  });

  it('el texto de cualquier entero en rango vuelve al mismo valor', async () => {
    await fc.assert(
      fc.property(fc.bigInt({ min: XAF_MINIMO, max: XAF_MAXIMO }), (valor) => {
        expect(xafDesdeTexto(valor.toString())).toEqual({ ok: true, valor });
      }),
    );
  });
});

describe('crear desde bigint', () => {
  it('respeta el rango de PostgreSQL', () => {
    expect(xaf(XAF_MAXIMO).ok).toBe(true);
    expect(xaf(XAF_MINIMO).ok).toBe(true);
    expect(xaf(XAF_MAXIMO + 1n)).toEqual({ ok: false, motivo: 'fuera_de_rango' });
    expect(xaf(XAF_MINIMO - 1n)).toEqual({ ok: false, motivo: 'fuera_de_rango' });
  });
});

describe('aritmética', () => {
  it('suma y resta', () => {
    expect(sumar(x(100_000n), x(2_000n))).toBe(102_000n);
    expect(restar(x(100n), x(300n))).toBe(-200n);
    expect(sumar(XAF_CERO, x(5n))).toBe(5n);
  });

  it('lanza si el resultado sale del rango', () => {
    expect(() => sumar(x(XAF_MAXIMO), x(1n))).toThrow(RangeError);
    expect(() => restar(x(XAF_MINIMO), x(1n))).toThrow(RangeError);
  });

  it('compara y toma el menor', () => {
    expect(comparar(x(1n), x(2n))).toBe(-1);
    expect(comparar(x(2n), x(2n))).toBe(0);
    expect(comparar(x(3n), x(2n))).toBe(1);
    expect(menor(x(1n), x(2n))).toBe(1n);
    expect(menor(x(5n), x(2n))).toBe(2n);
  });
});

describe('formato', () => {
  it.each([
    [0n, '0 XAF'],
    [999n, '999 XAF'],
    [1_000n, '1.000 XAF'],
    [100_000n, '100.000 XAF'],
    [2_000_000n, '2.000.000 XAF'],
    [-1_500n, '-1.500 XAF'],
    [-100n, '-100 XAF'],
  ])('%s se escribe %s', (valor, texto) => {
    expect(formatear(x(valor))).toBe(texto);
  });
});
