import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { EJEMPLOS_POR_DEFECTO, VARIABLE_EJEMPLOS, ejemplosDesde } from '../apoyo/propiedades.js';

describe('ejemplos de las pruebas por propiedades', () => {
  it('sin la variable, 100', () => {
    expect(ejemplosDesde(undefined)).toBe(EJEMPLOS_POR_DEFECTO);
    expect(ejemplosDesde('')).toBe(EJEMPLOS_POR_DEFECTO);
    expect(EJEMPLOS_POR_DEFECTO).toBe(100);
  });

  it('con la variable, su valor', () => {
    expect(ejemplosDesde('10000')).toBe(10_000);
  });

  it.each(['0', '-5', '1.5', '1e4', ' 100', 'muchos'])('rechaza «%s»', (valor) => {
    expect(() => ejemplosDesde(valor)).toThrow(VARIABLE_EJEMPLOS);
  });

  it('fast-check usa el valor de la variable', () => {
    expect(fc.readConfigureGlobal().numRuns).toBe(ejemplosDesde(process.env[VARIABLE_EJEMPLOS]));
  });
});
