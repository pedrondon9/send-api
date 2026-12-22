import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { leerComisionesIniciales } from '../../pruebas/apoyo/tarifas.js';
import { Comisiones } from './esquemas/admin-configuracion.js';
import { campoDelContrato, comisionesDesdeTarifa, validarComisiones } from './tarifa.js';

const json = (): Record<string, unknown> => {
  const resto = JSON.parse(readFileSync('config/comisiones-iniciales.json', 'utf8')) as Record<
    string,
    unknown
  >;
  delete resto['descripcion'];
  return resto;
};

/** Valor de un camino como `tramos[2].agencia` dentro de un objeto. */
function enCamino(objeto: unknown, camino: string): unknown {
  return camino
    .replace(/\[(\d+)\]/g, '.$1')
    .split('.')
    .reduce<unknown>(
      (valor, parte) => (valor as Record<string, unknown> | undefined)?.[parte],
      objeto,
    );
}

describe('Comisiones del contrato y tarifa del dominio', () => {
  it('la tarifa inicial se lee con el esquema del contrato y pasa validarTarifa sin avisos', () => {
    const resultado = validarComisiones(leerComisionesIniciales());
    expect(resultado.ok).toBe(true);
    expect(resultado.ok && resultado.valor.avisos).toEqual([]);
  });

  it('ida y vuelta: leer, validar y responder da el mismo JSON', () => {
    const resultado = validarComisiones(leerComisionesIniciales());
    if (!resultado.ok) throw new Error('debía ser válida');
    expect(z.encode(Comisiones, comisionesDesdeTarifa(resultado.valor.tarifa))).toEqual(json());
  });

  it('las cantidades llegan como bigint', () => {
    const leidas = leerComisionesIniciales();
    expect(typeof leidas.importeMinimo).toBe('bigint');
    expect(typeof leidas.tramos[0]?.agencia).toBe('bigint');
  });

  it.each([
    // eslint-disable-next-line propias/importes-sin-number -- es justo el error que se prueba
    ['un importe como número', { importeMinimo: 1000 }],
    ['un porcentaje como texto', { ivaPb: '1500' }],
    ['un porcentaje de más de 100 %', { ivaPb: 10_001 }],
    // eslint-disable-next-line propias/importes-sin-number -- el nombre antiguo, que ya no se admite
    ['un campo de más', { iva: 1500 }],
    ['un importe con decimales', { costeSmsPorEnvio: '1.5' }],
  ])('rechaza %s', (_nombre, cambio) => {
    expect(Comisiones.safeParse({ ...json(), ...cambio }).success).toBe(false);
  });

  it('los errores de validarTarifa llevan los nombres del contrato, y cada uno existe', () => {
    const leidas = leerComisionesIniciales();
    const malas = {
      ...leidas,
      appRedondeo: 0n,
      ivaPb: 6000,
      agentes: { capital_propio: { enviaPb: 3000, pagaPb: 3000 } },
      monedero: { ...leidas.monedero, recarga: { clientePb: 0, agentePb: 5000 } },
      tramos: [{ hasta: 500n, agencia: 10n, app: -1n }, ...leidas.tramos],
    } as typeof leidas;
    const resultado = validarComisiones(malas);
    expect(resultado.ok).toBe(false);
    const errores = resultado.ok ? [] : resultado.motivo;
    expect(errores.map((e) => e.campo)).toEqual([
      'appRedondeo',
      'tramos[0].app',
      'tramos[0].hasta',
      'monedero.recarga',
      'agentes.capital_propio',
      'pagoDeEnvioAppPb',
    ]);
    for (const e of errores) expect(enCamino(malas, e.campo), e.campo).toBeDefined();
  });

  it.each([
    ['tramos[3].comisionAgencia', 'tramos[3].agencia'],
    ['tramos[3].comisionApp', 'tramos[3].app'],
    ['tramos[3].hasta', 'tramos[3].hasta'],
    ['tramos[3]', 'tramos[3]'],
    ['capitalPropio.porcentajeEnvia', 'agentes.capital_propio.enviaPb'],
    ['capitalPropio.porcentajePaga', 'agentes.capital_propio.pagaPb'],
    ['monedero.retiro.porcentajeCliente', 'monedero.retiro.clientePb'],
    ['monedero.retiro.porcentajeAgente', 'monedero.retiro.agentePb'],
    ['porcentajeAppSobreAgencia', 'appSobreAgenciaPb'],
    ['porcentajeIva', 'ivaPb'],
    ['importeMinimo', 'importeMinimo'],
  ])('%s se publica como %s', (dominio, contrato) => {
    expect(campoDelContrato(dominio)).toBe(contrato);
  });

  it('los avisos también llevan los nombres del contrato', () => {
    const leidas = leerComisionesIniciales();
    const resultado = validarComisiones({ ...leidas, costeSmsPorEnvio: 100_000n } as typeof leidas);
    expect(resultado.ok && resultado.valor.avisos[0]?.campo).toMatch(
      /^tramos\[0\]\.(agencia|app)$/,
    );
  });
});
