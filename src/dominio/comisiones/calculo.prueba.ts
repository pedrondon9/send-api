import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  comoValida,
  leerTarifaInicialSinValidar,
  pb,
  tarifaSinValidarAlAzar,
  tipoMasterAlAzar,
  x,
} from '../../../pruebas/apoyo/tarifas.js';
import {
  calcularEnvio,
  calcularMonedero,
  parteDeQuienEnvia,
  repartirAnulacion,
  repartirEnvio,
  type DisponibleDeLaRed,
  type RepartoDeEnvio,
} from './calculo.js';
import { porcentajeRedondeado } from '../dinero/porcentajes.js';
import type { Tarifa, TipoMaster } from './tarifa.js';

const inicial = comoValida(leerTarifaInicialSinValidar());
const limites = { importeMaximoApp: x(500_000n) };
const CAPITAL: TipoMaster = 'capital_propio';
const INTERNO: TipoMaster = 'interno';

function tarifaCon(cambios: Partial<Tarifa>): Tarifa {
  return { ...inicial, ...cambios };
}

function comisionDe(tarifa: Tarifa, canal: 'agencia' | 'app', importe: bigint) {
  const resultado = calcularEnvio(tarifa, canal, x(importe), limites);
  if (!resultado.ok) throw new Error(resultado.motivo);
  return resultado.valor.comision;
}

describe('bordes de cada tramo', () => {
  const tramos = inicial.tramos;
  const ultimo = tramos[tramos.length - 1];

  it.each(tramos.map((t, i) => [i, t]))('tramo %s: hasta y hasta + 1', (i, tramo) => {
    expect(comisionDe(inicial, 'agencia', tramo.hasta)).toBe(tramo.comisionAgencia);
    const siguiente = tramos[i + 1];
    const masUno = calcularEnvio(inicial, 'agencia', x(tramo.hasta + 1n), limites);
    if (siguiente === undefined) {
      expect(masUno).toEqual({ ok: false, motivo: 'sin_tramo' });
    } else {
      expect(masUno).toEqual({
        ok: true,
        valor: {
          comision: siguiente.comisionAgencia,
          totalCliente: tramo.hasta + 1n + siguiente.comisionAgencia,
        },
      });
    }
  });

  it('mínimo y mínimo − 1, en los dos canales', () => {
    for (const canal of ['agencia', 'app'] as const) {
      expect(calcularEnvio(inicial, canal, inicial.importeMinimo, limites).ok).toBe(true);
      expect(calcularEnvio(inicial, canal, x(inicial.importeMinimo - 1n), limites)).toEqual({
        ok: false,
        motivo: 'sin_tramo',
      });
    }
  });

  it('máximo y máximo + 1 en agencia: el último tramo', () => {
    expect(ultimo?.hasta).toBe(2_000_000n);
    expect(comisionDe(inicial, 'agencia', 2_000_000n)).toBe(22_500n);
    expect(calcularEnvio(inicial, 'agencia', x(2_000_001n), limites)).toEqual({
      ok: false,
      motivo: 'sin_tramo',
    });
  });

  it('máximo y máximo + 1 en la app: su límite propio', () => {
    expect(comisionDe(inicial, 'app', 500_000n)).toBe(2_600n);
    expect(calcularEnvio(inicial, 'app', x(500_001n), limites)).toEqual({
      ok: false,
      motivo: 'supera_limite_app',
    });
    // Un límite de la app por encima del último tramo no inventa comisión
    const sinLimite = { importeMaximoApp: x(10_000_000n) };
    expect(calcularEnvio(inicial, 'app', x(2_000_001n), sinLimite)).toEqual({
      ok: false,
      motivo: 'sin_tramo',
    });
  });
});

describe('F10: sin tramo aplicable no hay comisión ni envío', () => {
  it.each([0n, -1n, -100_000n, 999n, 2_000_001n])('importe %s', (importe) => {
    expect(calcularEnvio(inicial, 'agencia', x(importe), limites)).toEqual({
      ok: false,
      motivo: 'sin_tramo',
    });
  });

  it('una tarifa sin tramos no cobra 0: no da comisión', () => {
    const sinTramos = tarifaCon({ tramos: [] });
    expect(calcularEnvio(sinTramos, 'agencia', x(5_000n), limites)).toEqual({
      ok: false,
      motivo: 'sin_tramo',
    });
    expect(calcularEnvio(sinTramos, 'app', x(5_000n), limites)).toEqual({
      ok: false,
      motivo: 'sin_tramo',
    });
  });
});

describe('F22: reparto entero y suma exacta en todos los tramos', () => {
  const combinaciones = [
    [CAPITAL, CAPITAL],
    [CAPITAL, INTERNO],
    [INTERNO, CAPITAL],
    [INTERNO, INTERNO],
  ] as const;

  it.each(inicial.tramos.map((t) => [t.hasta, t]))('tramo hasta %s', (_hasta, tramo) => {
    for (const [envia, paga] of combinaciones) {
      const agencia = repartirEnvio(inicial, tramo.comisionAgencia, {
        canal: 'agencia',
        envia,
        paga,
      });
      expect(sumaDe(agencia)).toBe(tramo.comisionAgencia);
      expect(partes(agencia).every((p) => typeof p === 'bigint' && p >= 0n)).toBe(true);
    }
    for (const paga of [CAPITAL, INTERNO]) {
      const app = repartirEnvio(inicial, tramo.comisionApp, { canal: 'app', paga });
      expect(sumaDe(app)).toBe(tramo.comisionApp);
      expect(app.parteEnvia).toBe(0n);
    }
  });

  it('350 XAF: el IVA de 52,5 se redondea a 53 y las partes de 122,5 a 122', () => {
    expect(
      repartirEnvio(inicial, x(350n), { canal: 'agencia', envia: CAPITAL, paga: CAPITAL }),
    ).toEqual({
      comision: 350n,
      parteEnvia: 122n,
      partePaga: 122n,
      iva: 53n,
      send: 53n,
    });
  });
});

function partes(r: RepartoDeEnvio): bigint[] {
  return [r.parteEnvia, r.partePaga, r.iva, r.send];
}

function sumaDe(r: RepartoDeEnvio): bigint {
  return partes(r).reduce((a, b) => a + b, 0n);
}

describe('ejemplos de docs/02', () => {
  it('envío de 100.000 en agencia, los dos capital_propio', () => {
    const comision = comisionDe(inicial, 'agencia', 100_000n);
    expect(
      repartirEnvio(inicial, comision, { canal: 'agencia', envia: CAPITAL, paga: CAPITAL }),
    ).toEqual({
      comision: 2_000n,
      parteEnvia: 700n,
      partePaga: 700n,
      iva: 300n,
      send: 300n,
    });
    expect(parteDeQuienEnvia(inicial, comision, CAPITAL)).toBe(700n);
    expect(parteDeQuienEnvia(inicial, comision, INTERNO)).toBe(0n);
  });

  it('el mismo, anulado: envía 700, IVA 300, Send 1.000', () => {
    const reparto = repartirEnvio(inicial, x(2_000n), {
      canal: 'agencia',
      envia: CAPITAL,
      paga: CAPITAL,
    });
    expect(repartirAnulacion(reparto, { devolverComision: false })).toEqual({
      comision: 2_000n,
      parteEnvia: 700n,
      iva: 300n,
      send: 1_000n,
      devolucion: null,
    });
  });

  it('100.000 desde la app, paga un capital_propio', () => {
    const comision = comisionDe(inicial, 'app', 100_000n);
    expect(repartirEnvio(inicial, comision, { canal: 'app', paga: CAPITAL })).toEqual({
      comision: 800n,
      parteEnvia: 0n,
      partePaga: 400n,
      iva: 120n,
      send: 280n,
    });
  });

  it('recarga de 20.000 con un 2 % al cliente y un 50 % al agente', () => {
    const tarifa = tarifaCon({
      monedero: {
        ...inicial.monedero,
        recarga: { porcentajeCliente: pb(200), porcentajeAgente: pb(5_000) },
      },
    });
    expect(calcularMonedero(tarifa, 'recarga', x(20_000n), CAPITAL)).toEqual({
      ok: true,
      valor: {
        tipo: 'recarga',
        comision: 400n,
        parteAgente: 200n,
        iva: 60n,
        send: 140n,
        recibeCliente: 19_600n,
      },
    });
  });
});

describe('anulación', () => {
  const agencia = repartirEnvio(inicial, x(2_000n), {
    canal: 'agencia',
    envia: CAPITAL,
    paga: CAPITAL,
  });
  const disponible = (porRecoger: bigint, recogida: bigint, saldo: bigint): DisponibleDeLaRed => ({
    comisionPorRecoger: x(porRecoger),
    comisionRecogidaMaster: x(recogida),
    saldoMaster: x(saldo),
  });

  it('devolver comisión con la parte aún por recoger: red −700, Send −1.300', () => {
    const anulacion = repartirAnulacion(agencia, {
      devolverComision: true,
      disponible: disponible(5_000n, 0n, 0n),
    });
    expect(anulacion.send).toBe(1_000n);
    expect(anulacion.devolucion).toEqual({
      comisionDevuelta: 2_000n,
      deComisionPorRecoger: 700n,
      deComisionRecogidaMaster: 0n,
      deSaldoMaster: 0n,
      poneSend: 1_300n,
      redNoAlcanza: false,
    });
  });

  it('toma en orden: por recoger, recogida del master y saldo del master', () => {
    const anulacion = repartirAnulacion(agencia, {
      devolverComision: true,
      disponible: disponible(100n, 250n, 10_000n),
    });
    expect(anulacion.devolucion).toEqual({
      comisionDevuelta: 2_000n,
      deComisionPorRecoger: 100n,
      deComisionRecogidaMaster: 250n,
      deSaldoMaster: 350n,
      poneSend: 1_300n,
      redNoAlcanza: false,
    });
  });

  it('si la comisión por recoger alcanza, no toca la recogida del master ni su saldo', () => {
    const anulacion = repartirAnulacion(agencia, {
      devolverComision: true,
      disponible: disponible(5_000n, 5_000n, 5_000n),
    });
    expect(anulacion.devolucion).toMatchObject({
      deComisionPorRecoger: 700n,
      deComisionRecogidaMaster: 0n,
      deSaldoMaster: 0n,
    });
  });

  it('si la recogida del master alcanza, no toca su saldo', () => {
    const anulacion = repartirAnulacion(agencia, {
      devolverComision: true,
      disponible: disponible(100n, 5_000n, 5_000n),
    });
    expect(anulacion.devolucion).toMatchObject({
      deComisionPorRecoger: 100n,
      deComisionRecogidaMaster: 600n,
      deSaldoMaster: 0n,
    });
  });

  it('si la red solo tiene 200, Send pone 1.800 y hay alerta', () => {
    const anulacion = repartirAnulacion(agencia, {
      devolverComision: true,
      disponible: disponible(0n, 200n, 0n),
    });
    expect(anulacion.devolucion).toEqual({
      comisionDevuelta: 2_000n,
      deComisionPorRecoger: 0n,
      deComisionRecogidaMaster: 200n,
      deSaldoMaster: 0n,
      poneSend: 1_800n,
      redNoAlcanza: true,
    });
    expect(anulacion.iva).toBe(300n);
  });

  it('si la red no tiene nada, Send pone toda la comisión', () => {
    const anulacion = repartirAnulacion(agencia, {
      devolverComision: true,
      disponible: disponible(0n, 0n, 0n),
    });
    expect(anulacion.devolucion?.poneSend).toBe(2_000n);
    expect(anulacion.devolucion?.redNoAlcanza).toBe(true);
  });

  it('con un master interno que envió no hay nada que revertir ni alerta', () => {
    const interno = repartirEnvio(inicial, x(2_000n), {
      canal: 'agencia',
      envia: INTERNO,
      paga: CAPITAL,
    });
    const anulacion = repartirAnulacion(interno, {
      devolverComision: true,
      disponible: disponible(0n, 0n, 0n),
    });
    expect(anulacion).toMatchObject({ parteEnvia: 0n, iva: 300n, send: 1_700n });
    expect(anulacion.devolucion).toMatchObject({ poneSend: 2_000n, redNoAlcanza: false });
  });

  it('desde la app: IVA 120, Send 680; al devolver, Send pone 800', () => {
    const app = repartirEnvio(inicial, x(800n), { canal: 'app', paga: CAPITAL });
    expect(repartirAnulacion(app, { devolverComision: false })).toEqual({
      comision: 800n,
      parteEnvia: 0n,
      iva: 120n,
      send: 680n,
      devolucion: null,
    });
    const devuelta = repartirAnulacion(app, {
      devolverComision: true,
      disponible: disponible(1_000n, 1_000n, 1_000n),
    });
    expect(devuelta.devolucion).toMatchObject({
      deComisionPorRecoger: 0n,
      poneSend: 800n,
      redNoAlcanza: false,
    });
  });

  it('rechaza un disponible negativo', () => {
    expect(() =>
      repartirAnulacion(agencia, { devolverComision: true, disponible: disponible(-1n, 0n, 0n) }),
    ).toThrow(RangeError);
  });
});

describe('monedero', () => {
  const conPorcentajes = (cliente: number, agente: number) =>
    tarifaCon({
      monedero: {
        recarga: { porcentajeCliente: pb(cliente), porcentajeAgente: pb(agente) },
        retiro: { porcentajeCliente: pb(cliente), porcentajeAgente: pb(agente) },
      },
    });

  it('con la tarifa inicial, al 0 %, nadie gana nada', () => {
    expect(calcularMonedero(inicial, 'recarga', x(20_000n), CAPITAL)).toEqual({
      ok: true,
      valor: {
        tipo: 'recarga',
        comision: 0n,
        parteAgente: 0n,
        iva: 0n,
        send: 0n,
        recibeCliente: 20_000n,
      },
    });
    expect(calcularMonedero(inicial, 'retiro', x(10_000n), CAPITAL)).toEqual({
      ok: true,
      valor: {
        tipo: 'retiro',
        comision: 0n,
        parteAgente: 0n,
        iva: 0n,
        send: 0n,
        reservaCliente: 10_000n,
      },
    });
  });

  it('retiro: se reserva el importe y su comisión; la parte del agente sale de la comisión', () => {
    expect(calcularMonedero(conPorcentajes(100, 5_000), 'retiro', x(10_000n), CAPITAL)).toEqual({
      ok: true,
      valor: {
        tipo: 'retiro',
        comision: 100n,
        parteAgente: 50n,
        iva: 15n,
        send: 35n,
        reservaCliente: 10_100n,
      },
    });
  });

  it.each(['recarga', 'retiro'] as const)(
    '%s: el IVA de 52,5 se redondea a 53 y la parte del agente de 122,5 a 122',
    (tipo) => {
      const r = calcularMonedero(conPorcentajes(100, 3_500), tipo, x(35_000n), CAPITAL);
      expect(r.ok && r.valor).toMatchObject({
        comision: 350n,
        parteAgente: 122n,
        iva: 53n,
        send: 175n,
      });
    },
  );

  it('la comisión se redondea hacia abajo, a favor del cliente', () => {
    const r = calcularMonedero(conPorcentajes(200, 5_000), 'recarga', x(1_049n), CAPITAL);
    expect(r.ok && r.valor.comision).toBe(20n); // 20,98
  });

  it('con comisión 0 el agente gana 0, aunque su porcentaje sea 100 %', () => {
    const r = calcularMonedero(conPorcentajes(1, 10_000), 'recarga', x(9_999n), CAPITAL);
    expect(r.ok && r.valor).toMatchObject({ comision: 0n, parteAgente: 0n, iva: 0n });
  });

  it('con un master interno el agente gana 0', () => {
    const r = calcularMonedero(conPorcentajes(200, 5_000), 'recarga', x(20_000n), INTERNO);
    expect(r.ok && r.valor).toMatchObject({
      comision: 400n,
      parteAgente: 0n,
      iva: 60n,
      send: 340n,
    });
  });

  it.each([0n, -1n])('rechaza el importe %s', (importe) => {
    expect(calcularMonedero(inicial, 'retiro', x(importe), CAPITAL)).toEqual({
      ok: false,
      motivo: 'importe_no_valido',
    });
  });
});

describe('propiedades con tarifas válidas al azar', () => {
  it('envío: el reparto suma la comisión, nada es negativo y un interno gana 0', async () => {
    await fc.assert(
      fc.property(
        tarifaSinValidarAlAzar,
        fc.bigInt({ min: 1n, max: 300_000_000n }),
        fc.constantFrom('agencia' as const, 'app' as const),
        tipoMasterAlAzar,
        tipoMasterAlAzar,
        (sinValidar, importe, canal, envia, paga) => {
          const tarifa = comoValida(sinValidar);
          const calculo = calcularEnvio(tarifa, canal, x(importe), {
            importeMaximoApp: x(300_000_000n),
          });
          if (!calculo.ok) {
            const ultimo = tarifa.tramos[tarifa.tramos.length - 1]?.hasta ?? 0n;
            expect(importe < tarifa.importeMinimo || importe > ultimo).toBe(true);
            return;
          }
          const { comision } = calculo.valor;
          const participantes =
            canal === 'agencia' ? { canal, envia, paga } : ({ canal, paga } as const);
          const reparto = repartirEnvio(tarifa, comision, participantes);
          expect(sumaDe(reparto)).toBe(comision);
          expect(partes(reparto).every((p) => p >= 0n)).toBe(true);
          if (canal === 'app' || envia === 'interno') expect(reparto.parteEnvia).toBe(0n);
          if (paga === 'interno') expect(reparto.partePaga).toBe(0n);

          const sinDevolver = repartirAnulacion(reparto, { devolverComision: false });
          expect(sinDevolver.parteEnvia + sinDevolver.iva + sinDevolver.send).toBe(comision);
          expect(sinDevolver.send).toBeGreaterThanOrEqual(0n);
        },
      ),
    );
  });

  it('anulación con devolución: suma la comisión y nunca toma más de lo disponible', async () => {
    await fc.assert(
      fc.property(
        tarifaSinValidarAlAzar,
        fc.bigInt({ min: 0n, max: 10_000_000n }),
        tipoMasterAlAzar,
        fc.bigInt({ min: 0n, max: 5_000_000n }),
        fc.bigInt({ min: 0n, max: 5_000_000n }),
        fc.bigInt({ min: 0n, max: 5_000_000n }),
        (sinValidar, comision, envia, porRecoger, recogida, saldo) => {
          const tarifa = comoValida(sinValidar);
          const reparto = repartirEnvio(tarifa, x(comision), {
            canal: 'agencia',
            envia,
            paga: 'capital_propio',
          });
          const anulacion = repartirAnulacion(reparto, {
            devolverComision: true,
            disponible: {
              comisionPorRecoger: x(porRecoger),
              comisionRecogidaMaster: x(recogida),
              saldoMaster: x(saldo),
            },
          });
          const d = anulacion.devolucion;
          if (d === null) throw new Error('Falta la devolución');
          const tomado = d.deComisionPorRecoger + d.deComisionRecogidaMaster + d.deSaldoMaster;
          expect(tomado + d.poneSend).toBe(comision);
          expect(tomado).toBeLessThanOrEqual(reparto.parteEnvia);
          expect(d.deComisionPorRecoger).toBeLessThanOrEqual(porRecoger);
          expect(d.deComisionRecogidaMaster).toBeLessThanOrEqual(recogida);
          expect(d.deSaldoMaster).toBeLessThanOrEqual(saldo);
          // Cada fuente se usa solo si las anteriores se agotaron
          if (d.deComisionRecogidaMaster > 0n) expect(d.deComisionPorRecoger).toBe(porRecoger);
          if (d.deSaldoMaster > 0n) {
            expect(d.deComisionPorRecoger).toBe(porRecoger);
            expect(d.deComisionRecogidaMaster).toBe(recogida);
          }
          expect(d.poneSend).toBeGreaterThanOrEqual(reparto.iva);
          expect(d.redNoAlcanza).toBe(tomado < reparto.parteEnvia);
          expect(d.redNoAlcanza).toBe(porRecoger + recogida + saldo < reparto.parteEnvia);
        },
      ),
    );
  });

  it('monedero: el agente más el IVA nunca superan la comisión', async () => {
    await fc.assert(
      fc.property(
        tarifaSinValidarAlAzar,
        fc.constantFrom('recarga' as const, 'retiro' as const),
        fc.bigInt({ min: 1n, max: 1_000_000_000n }),
        tipoMasterAlAzar,
        (sinValidar, tipo, importe, agente) => {
          const tarifa = comoValida(sinValidar);
          const resultado = calcularMonedero(tarifa, tipo, x(importe), agente);
          if (!resultado.ok) throw new Error(resultado.motivo);
          const r = resultado.valor;
          expect(r.iva).toBe(porcentajeRedondeado(r.comision, tarifa.porcentajeIva));
          expect(r.parteAgente + r.iva).toBeLessThanOrEqual(r.comision);
          expect(r.parteAgente + r.iva + r.send).toBe(r.comision);
          expect(r.parteAgente).toBeGreaterThanOrEqual(0n);
          expect(r.comision).toBeLessThanOrEqual(importe);
          if (r.comision === 0n || agente === 'interno') expect(r.parteAgente).toBe(0n);
          if (r.tipo === 'recarga') expect(r.recibeCliente + r.comision).toBe(importe);
          else expect(r.reservaCliente - r.comision).toBe(importe);
        },
      ),
    );
  });
});
