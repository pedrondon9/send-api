import { readFileSync } from 'node:fs';
import * as fc from 'fast-check';
import { z } from 'zod';
import { Comisiones } from '../../src/contratos/esquemas/admin-configuracion.js';
import {
  tarifaSinValidarDesdeComisiones,
  type ComisionesLeidas,
} from '../../src/contratos/tarifa.js';
import type { Tarifa, TarifaSinValidar } from '../../src/dominio/comisiones/tarifa.js';
import type { PuntosBasicos } from '../../src/dominio/dinero/porcentajes.js';
import type { Xaf } from '../../src/dominio/dinero/xaf.js';
import { validarTarifa } from '../../src/dominio/comisiones/validacion.js';

/** Lee `config/comisiones-iniciales.json` con el esquema del contrato, como llegaría a la API. */
export function leerComisionesIniciales(): ComisionesLeidas {
  const comisiones = JSON.parse(readFileSync('config/comisiones-iniciales.json', 'utf8')) as Record<
    string,
    unknown
  >;
  // Solo documenta el archivo
  delete comisiones['descripcion'];
  return z.decode(Comisiones, comisiones as z.input<typeof Comisiones>);
}

export function leerTarifaInicialSinValidar(): TarifaSinValidar {
  return tarifaSinValidarDesdeComisiones(leerComisionesIniciales());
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
