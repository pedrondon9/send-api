import { readFileSync } from 'node:fs';
import * as fc from 'fast-check';
import type { Tarifa, TarifaSinValidar } from '../../src/dominio/comisiones/tarifa.js';
import type { PuntosBasicos } from '../../src/dominio/dinero/porcentajes.js';
import type { Xaf } from '../../src/dominio/dinero/xaf.js';
import { validarTarifa } from '../../src/dominio/comisiones/validacion.js';

interface TarifaEnJson {
  importeMinimo: string;
  tramos: { hasta: string; agencia: string; app: string }[];
  appPorcentajeSobreAgencia: number;
  appRedondeo: string;
  // eslint-disable-next-line propias/importes-sin-number -- en el JSON de config, «iva» son puntos básicos
  iva: number;
  pagoDeEnvioApp: number;
  agentes: { capital_propio: { envia: number; paga: number } };
  monedero: Record<'recarga' | 'retiro', { cliente: number; agente: number }>;
  costeSmsPorEnvio: string;
}

/** Convierte una tarifa con la forma de `config/comisiones-iniciales.json`. */
export function tarifaDesdeJson(json: TarifaEnJson): TarifaSinValidar {
  return {
    importeMinimo: BigInt(json.importeMinimo),
    tramos: json.tramos.map((t) => ({
      hasta: BigInt(t.hasta),
      comisionAgencia: BigInt(t.agencia),
      comisionApp: BigInt(t.app),
    })),
    porcentajeAppSobreAgencia: json.appPorcentajeSobreAgencia,
    redondeoApp: BigInt(json.appRedondeo),
    porcentajeIva: json.iva,
    porcentajePagoDeEnvioApp: json.pagoDeEnvioApp,
    capitalPropio: {
      porcentajeEnvia: json.agentes.capital_propio.envia,
      porcentajePaga: json.agentes.capital_propio.paga,
    },
    monedero: {
      recarga: {
        porcentajeCliente: json.monedero.recarga.cliente,
        porcentajeAgente: json.monedero.recarga.agente,
      },
      retiro: {
        porcentajeCliente: json.monedero.retiro.cliente,
        porcentajeAgente: json.monedero.retiro.agente,
      },
    },
    costeSmsPorEnvio: BigInt(json.costeSmsPorEnvio),
  };
}

export function leerTarifaInicialSinValidar(): TarifaSinValidar {
  return tarifaDesdeJson(
    JSON.parse(readFileSync('config/comisiones-iniciales.json', 'utf8')) as TarifaEnJson,
  );
}

/** Solo para pruebas de cálculo: da por buena una tarifa sin validarla. */
export function comoValida(tarifa: TarifaSinValidar): Tarifa {
  return tarifa as unknown as Tarifa;
}

export function x(valor: bigint): Xaf {
  return valor as Xaf;
}

export function pb(valor: number): PuntosBasicos {
  return valor as PuntosBasicos;
}

const porcentaje = (maximo: number) => fc.integer({ min: 0, max: maximo });

/** Tarifas que cumplen todas las reglas de `docs/02`, «Versiones». */
export const tarifaSinValidarAlAzar: fc.Arbitrary<TarifaSinValidar> = fc
  .record({
    importeMinimo: fc.bigInt({ min: 1n, max: 1_000_000n }),
    saltos: fc.array(fc.bigInt({ min: 1n, max: 10_000_000n }), { minLength: 1, maxLength: 20 }),
    holguraPrimerTramo: fc.bigInt({ min: 0n, max: 100_000n }),
    comisiones: fc.array(
      fc.record({
        agencia: fc.bigInt({ min: 0n, max: 10_000_000n }),
        app: fc.bigInt({ min: 0n, max: 10_000_000n }),
      }),
      { minLength: 20, maxLength: 20 },
    ),
    porcentajeAppSobreAgencia: porcentaje(10_000),
    redondeoApp: fc.bigInt({ min: 1n, max: 1_000n }),
    porcentajeIva: porcentaje(10_000),
    // Se escalan después para que cada suma quede en 100 % o menos
    envia: porcentaje(10_000),
    paga: porcentaje(10_000),
    pagoApp: porcentaje(10_000),
    clienteRecarga: porcentaje(10_000),
    agenteRecarga: porcentaje(10_000),
    clienteRetiro: porcentaje(10_000),
    agenteRetiro: porcentaje(10_000),
    costeSmsPorEnvio: fc.bigInt({ min: 0n, max: 1_000n }),
  })
  .map((r): TarifaSinValidar => {
    const resto = 10_000 - r.porcentajeIva;
    const escalar = (valor: number, maximo: number) => Math.floor((valor * maximo) / 10_000);
    const porcentajeEnvia = escalar(r.envia, resto);
    let hasta = r.importeMinimo + r.holguraPrimerTramo;
    const tramos = r.saltos.map((salto, i) => {
      if (i > 0) hasta += salto;
      const comisiones = r.comisiones[i] ?? { agencia: 0n, app: 0n };
      return { hasta, comisionAgencia: comisiones.agencia, comisionApp: comisiones.app };
    });
    return {
      importeMinimo: r.importeMinimo,
      tramos,
      porcentajeAppSobreAgencia: r.porcentajeAppSobreAgencia,
      redondeoApp: r.redondeoApp,
      porcentajeIva: r.porcentajeIva,
      porcentajePagoDeEnvioApp: escalar(r.pagoApp, resto),
      capitalPropio: { porcentajeEnvia, porcentajePaga: escalar(r.paga, resto - porcentajeEnvia) },
      monedero: {
        recarga: {
          porcentajeCliente: r.clienteRecarga,
          porcentajeAgente: escalar(r.agenteRecarga, resto),
        },
        retiro: {
          porcentajeCliente: r.clienteRetiro,
          porcentajeAgente: escalar(r.agenteRetiro, resto),
        },
      },
      costeSmsPorEnvio: r.costeSmsPorEnvio,
    };
  });

export const tipoMasterAlAzar = fc.constantFrom('interno' as const, 'capital_propio' as const);

/** La tarifa de `config/comisiones-iniciales.json`, validada como en producción. */
export function leerTarifaInicial(): Tarifa {
  const resultado = validarTarifa(leerTarifaInicialSinValidar());
  if (!resultado.ok) throw new Error('La tarifa inicial no es válida');
  return resultado.valor.tarifa;
}
