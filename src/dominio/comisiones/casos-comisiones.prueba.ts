import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { comoValida, leerTarifaInicialSinValidar, x } from '../../../pruebas/apoyo/tarifas.js';
import { calcularEnvio, repartirEnvio, type Participantes } from './calculo.js';
import type { Canal, TipoMaster } from './tarifa.js';

interface CasoValido {
  canal: Canal;
  importe: string;
  envia?: TipoMaster;
  paga: TipoMaster;
  comision: string;
  parteEnvia?: string;
  partePaga: string;
  iva: string;
  send: string;
}

interface CasoRechazado {
  canal: Canal;
  importe: string;
  error: string;
}

const casos = JSON.parse(readFileSync('config/casos-comisiones.json', 'utf8')) as {
  validos: CasoValido[];
  rechazados: CasoRechazado[];
};
const tarifa = comoValida(leerTarifaInicialSinValidar());
// «Importe máximo desde la app», de docs/02, «Límites iniciales»
const limites = { importeMaximoApp: x(500_000n) };

function participantes(caso: CasoValido): Participantes {
  if (caso.canal === 'app') return { canal: 'app', paga: caso.paga };
  if (caso.envia === undefined) throw new Error('Un caso de agencia necesita «envia»');
  return { canal: 'agencia', envia: caso.envia, paga: caso.paga };
}

it('los casos cubren los dos canales', () => {
  expect(casos.validos.filter((c) => c.canal === 'agencia')).toHaveLength(136);
  expect(casos.validos.filter((c) => c.canal === 'app')).toHaveLength(46);
  expect(casos.rechazados).toHaveLength(5);
});

describe('casos válidos de config/casos-comisiones.json', () => {
  it.each(casos.validos.map((c) => [`${c.canal} ${c.importe} ${c.envia ?? '-'}→${c.paga}`, c]))(
    '%s',
    (_nombre, caso) => {
      const calculo = calcularEnvio(tarifa, caso.canal, x(BigInt(caso.importe)), limites);
      if (!calculo.ok) throw new Error(`Sin comisión: ${calculo.motivo}`);
      expect(calculo.valor.comision).toBe(BigInt(caso.comision));
      expect(calculo.valor.totalCliente).toBe(BigInt(caso.importe) + BigInt(caso.comision));

      expect(repartirEnvio(tarifa, calculo.valor.comision, participantes(caso))).toEqual({
        comision: BigInt(caso.comision),
        parteEnvia: BigInt(caso.parteEnvia ?? '0'),
        partePaga: BigInt(caso.partePaga),
        iva: BigInt(caso.iva),
        send: BigInt(caso.send),
      });
    },
  );
});

describe('casos rechazados de config/casos-comisiones.json', () => {
  it.each(casos.rechazados.map((c) => [`${c.canal} ${c.importe}`, c]))('%s', (_nombre, caso) => {
    expect(calcularEnvio(tarifa, caso.canal, x(BigInt(caso.importe)), limites)).toEqual({
      ok: false,
      motivo: caso.error,
    });
  });
});
