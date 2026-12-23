import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  leerTarifaInicialSinValidar,
  tarifaSinValidarAlAzar,
} from '../../../pruebas/apoyo/tarifas.js';
import { XAF_MAXIMO } from '../dinero/xaf.js';
import type { TarifaSinValidar } from './tarifa.js';
import { validarTarifa } from './validacion.js';

const inicial = leerTarifaInicialSinValidar();

function con(cambios: Partial<TarifaSinValidar>): TarifaSinValidar {
  return { ...inicial, ...cambios };
}

function errores(tarifa: TarifaSinValidar) {
  const resultado = validarTarifa(tarifa);
  return resultado.ok ? [] : resultado.motivo;
}

it('la tarifa inicial es válida y sin avisos', () => {
  const resultado = validarTarifa(inicial);
  expect(resultado.ok).toBe(true);
  expect(resultado.ok && resultado.valor.avisos).toEqual([]);
  expect(resultado.ok && resultado.valor.tarifa).toEqual(inicial);
});

it('devuelve una copia congelada, sin referencias a la tarifa recibida', () => {
  const recibida = structuredClone(inicial);
  const resultado = validarTarifa(recibida);
  if (!resultado.ok) throw new Error('debía ser válida');
  const { tarifa } = resultado.valor;
  expect(tarifa).not.toBe(recibida);
  expect(tarifa.tramos).not.toBe(recibida.tramos);
  for (const parte of [
    tarifa,
    tarifa.tramos,
    tarifa.tramos[0],
    tarifa.capitalPropio,
    tarifa.monedero,
    tarifa.monedero.recarga,
    tarifa.monedero.retiro,
  ]) {
    expect(Object.isFrozen(parte)).toBe(true);
  }
  (recibida.tramos as unknown as unknown[])[0] = { hasta: 1n };
  expect(tarifa.tramos[0]?.hasta).toBe(inicial.tramos[0]?.hasta);
});

it('rechaza un tramo cuyo importe más su comisión no cabe en el rango', () => {
  const ultimo = { hasta: XAF_MAXIMO - 10n, comisionAgencia: 11n, comisionApp: 5n };
  expect(errores(con({ tramos: [...inicial.tramos, ultimo] }))).toEqual([
    { campo: `tramos[${String(inicial.tramos.length)}]`, motivo: 'suma_fuera_de_rango' },
  ]);
  const conApp = { hasta: XAF_MAXIMO - 10n, comisionAgencia: 5n, comisionApp: 11n };
  expect(errores(con({ tramos: [...inicial.tramos, conApp] }))).toHaveLength(1);
  const justo = { hasta: XAF_MAXIMO - 10n, comisionAgencia: 10n, comisionApp: 10n };
  expect(errores(con({ tramos: [...inicial.tramos, justo] }))).toEqual([]);
});

it('toda tarifa que cumple las reglas es válida', async () => {
  await fc.assert(
    fc.property(tarifaSinValidarAlAzar, (tarifa) => {
      expect(errores(tarifa)).toEqual([]);
    }),
  );
});

it('devuelve todos los errores a la vez, no solo el primero', () => {
  const mala = con({
    importeMinimo: 0n,
    redondeoApp: -5n,
    costeSmsPorEnvio: -1n,
    tramos: [
      { hasta: 500n, comisionAgencia: -1n, comisionApp: XAF_MAXIMO + 1n },
      { hasta: 500n, comisionAgencia: 10n, comisionApp: 5n },
      { hasta: -1n, comisionAgencia: 10n, comisionApp: 5n },
    ],
    porcentajeAppSobreAgencia: 10_001,
    porcentajeIva: 1.5,
    porcentajePagoDeEnvioApp: -1,
    capitalPropio: { porcentajeEnvia: 6_000, porcentajePaga: 6_000 },
    monedero: {
      recarga: { porcentajeCliente: Number.NaN, porcentajeAgente: 1_000 },
      retiro: { porcentajeCliente: 200, porcentajeAgente: 20_000 },
    },
  });
  expect(errores(mala)).toEqual([
    { campo: 'importeMinimo', motivo: 'no_positivo' },
    { campo: 'redondeoApp', motivo: 'no_positivo' },
    { campo: 'costeSmsPorEnvio', motivo: 'negativo' },
    { campo: 'tramos[0].comisionAgencia', motivo: 'negativo' },
    { campo: 'tramos[0].comisionApp', motivo: 'fuera_de_rango' },
    { campo: 'tramos[1].hasta', motivo: 'tramos_no_crecientes' },
    { campo: 'tramos[2].hasta', motivo: 'negativo' },
    { campo: 'tramos[2].hasta', motivo: 'tramos_no_crecientes' },
    { campo: 'porcentajeAppSobreAgencia', motivo: 'porcentaje_no_valido' },
    { campo: 'porcentajeIva', motivo: 'porcentaje_no_valido' },
    { campo: 'porcentajePagoDeEnvioApp', motivo: 'porcentaje_no_valido' },
    { campo: 'monedero.recarga.porcentajeCliente', motivo: 'porcentaje_no_valido' },
    { campo: 'monedero.retiro.porcentajeAgente', motivo: 'porcentaje_no_valido' },
  ]);
});

describe('tramos', () => {
  it('sin tramos', () => {
    expect(errores(con({ tramos: [] }))).toEqual([{ campo: 'tramos', motivo: 'sin_tramos' }]);
  });

  it('el primer tramo debe llegar al mínimo', () => {
    const tramo = { hasta: 999n, comisionAgencia: 100n, comisionApp: 50n };
    const tramos = [tramo];
    expect(errores(con({ tramos }))).toEqual([
      { campo: 'tramos[0].hasta', motivo: 'primer_tramo_bajo_minimo' },
    ]);
    expect(errores(con({ tramos: [{ ...tramo, hasta: 1_000n }] }))).toEqual([]);
  });

  it('decrecientes o repetidos', () => {
    const tramos = [
      { hasta: 5_000n, comisionAgencia: 100n, comisionApp: 50n },
      { hasta: 4_000n, comisionAgencia: 100n, comisionApp: 50n },
    ];
    expect(errores(con({ tramos }))).toEqual([
      { campo: 'tramos[1].hasta', motivo: 'tramos_no_crecientes' },
    ]);
  });

  it('una comisión de 0 en un tramo se admite', () => {
    const tramos = [{ hasta: 5_000n, comisionAgencia: 0n, comisionApp: 0n }];
    expect(errores(con({ tramos }))).toEqual([]);
  });
});

describe('suma de porcentajes', () => {
  it('envío en agencia: envía + paga + IVA ≤ 100 %', () => {
    expect(
      errores(con({ capitalPropio: { porcentajeEnvia: 4_250, porcentajePaga: 4_250 } })),
    ).toEqual([]);
    expect(
      errores(con({ capitalPropio: { porcentajeEnvia: 4_251, porcentajePaga: 4_250 } })),
    ).toEqual([{ campo: 'capitalPropio', motivo: 'porcentajes_superan_100' }]);
  });

  it('envío desde la app: paga + IVA ≤ 100 %', () => {
    expect(errores(con({ porcentajePagoDeEnvioApp: 8_500 }))).toEqual([]);
    expect(errores(con({ porcentajePagoDeEnvioApp: 8_501 }))).toEqual([
      { campo: 'porcentajePagoDeEnvioApp', motivo: 'porcentajes_superan_100' },
    ]);
  });

  it.each(['recarga', 'retiro'] as const)('%s: agente + IVA ≤ 100 %%', (tipo) => {
    const monedero = (agente: number) => ({
      ...inicial.monedero,
      [tipo]: { porcentajeCliente: 10_000, porcentajeAgente: agente },
    });
    expect(errores(con({ monedero: monedero(8_500) }))).toEqual([]);
    expect(errores(con({ monedero: monedero(8_501) }))).toEqual([
      { campo: `monedero.${tipo}`, motivo: 'porcentajes_superan_100' },
    ]);
  });

  it('un IVA no válido da un solo error, no uno por cada suma', () => {
    expect(errores(con({ porcentajeIva: 10_001 }))).toEqual([
      { campo: 'porcentajeIva', motivo: 'porcentaje_no_valido' },
    ]);
  });
});

describe('aviso si lo que queda para Send no cubre el SMS', () => {
  it('avisa por tramo y canal, sin bloquear', () => {
    // Primer tramo: agencia 350 → Send 53; app 150 → Send 52
    const resultado = validarTarifa(con({ costeSmsPorEnvio: 53n }));
    if (!resultado.ok) throw new Error('Debería ser válida');
    expect(resultado.valor.avisos).toEqual([
      { campo: 'tramos[0].comisionApp', motivo: 'send_no_cubre_sms' },
    ]);
  });

  it('con un SMS más caro avisa también en agencia', () => {
    const resultado = validarTarifa(con({ costeSmsPorEnvio: 54n }));
    expect(resultado.ok && resultado.valor.avisos.slice(0, 2)).toEqual([
      { campo: 'tramos[0].comisionAgencia', motivo: 'send_no_cubre_sms' },
      { campo: 'tramos[0].comisionApp', motivo: 'send_no_cubre_sms' },
    ]);
  });
});
