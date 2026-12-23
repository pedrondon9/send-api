import type { z } from 'zod';
import type { Tarifa, TarifaSinValidar } from '../dominio/comisiones/tarifa.js';
import {
  validarTarifa,
  type AvisoDeTarifa,
  type ErrorDeTarifa,
  type TarifaValidada,
} from '../dominio/comisiones/validacion.js';
import { exito, fallo, type Resultado } from '../dominio/resultado.js';
import type { Comisiones } from './esquemas/admin-configuracion.js';

/** Unas comisiones ya leídas del JSON: las cantidades son `Xaf`, no texto. */
export type ComisionesLeidas = z.output<typeof Comisiones>;

/** De la forma del contrato a la del dominio, sin validar todavía. */
export function tarifaSinValidarDesdeComisiones(c: ComisionesLeidas): TarifaSinValidar {
  return {
    importeMinimo: c.importeMinimo,
    tramos: c.tramos.map((t) => ({
      hasta: t.hasta,
      comisionAgencia: t.agencia,
      comisionApp: t.app,
    })),
    porcentajeAppSobreAgencia: c.appSobreAgenciaPb,
    redondeoApp: c.appRedondeo,
    porcentajeIva: c.ivaPb,
    porcentajePagoDeEnvioApp: c.pagoDeEnvioAppPb,
    capitalPropio: {
      porcentajeEnvia: c.agentes.capital_propio.enviaPb,
      porcentajePaga: c.agentes.capital_propio.pagaPb,
    },
    monedero: {
      recarga: {
        porcentajeCliente: c.monedero.recarga.clientePb,
        porcentajeAgente: c.monedero.recarga.agentePb,
      },
      retiro: {
        porcentajeCliente: c.monedero.retiro.clientePb,
        porcentajeAgente: c.monedero.retiro.agentePb,
      },
    },
    costeSmsPorEnvio: c.costeSmsPorEnvio,
  };
}

/** De una tarifa validada a la forma del contrato, para responderla con `z.encode`. */
export function comisionesDesdeTarifa(t: Tarifa): ComisionesLeidas {
  return {
    importeMinimo: t.importeMinimo,
    tramos: t.tramos.map((tramo) => ({
      hasta: tramo.hasta,
      agencia: tramo.comisionAgencia,
      app: tramo.comisionApp,
    })),
    ivaPb: t.porcentajeIva,
    pagoDeEnvioAppPb: t.porcentajePagoDeEnvioApp,
    agentes: {
      capital_propio: {
        enviaPb: t.capitalPropio.porcentajeEnvia,
        pagaPb: t.capitalPropio.porcentajePaga,
      },
    },
    monedero: {
      recarga: {
        clientePb: t.monedero.recarga.porcentajeCliente,
        agentePb: t.monedero.recarga.porcentajeAgente,
      },
      retiro: {
        clientePb: t.monedero.retiro.porcentajeCliente,
        agentePb: t.monedero.retiro.porcentajeAgente,
      },
    },
    appSobreAgenciaPb: t.porcentajeAppSobreAgencia,
    appRedondeo: t.redondeoApp,
    costeSmsPorEnvio: t.costeSmsPorEnvio,
  };
}

/** Nombres del dominio y del contrato, del más largo al más corto. */
const CAMPOS: readonly (readonly [RegExp, string])[] = [
  [/^tramos\[(\d+)\]\.comisionAgencia$/, 'tramos[$1].agencia'],
  [/^tramos\[(\d+)\]\.comisionApp$/, 'tramos[$1].app'],
  [/^capitalPropio\.porcentajeEnvia$/, 'agentes.capital_propio.enviaPb'],
  [/^capitalPropio\.porcentajePaga$/, 'agentes.capital_propio.pagaPb'],
  [/^capitalPropio$/, 'agentes.capital_propio'],
  [/^monedero\.(recarga|retiro)\.porcentajeCliente$/, 'monedero.$1.clientePb'],
  [/^monedero\.(recarga|retiro)\.porcentajeAgente$/, 'monedero.$1.agentePb'],
  [/^porcentajeAppSobreAgencia$/, 'appSobreAgenciaPb'],
  [/^redondeoApp$/, 'appRedondeo'],
  [/^porcentajeIva$/, 'ivaPb'],
  [/^porcentajePagoDeEnvioApp$/, 'pagoDeEnvioAppPb'],
];

/** El campo de un error del dominio, con el nombre que tiene en el contrato. */
export function campoDelContrato(campo: string): string {
  for (const [patron, nombre] of CAMPOS) {
    if (patron.test(campo)) return campo.replace(patron, nombre);
  }
  return campo;
}

export interface TarifaDeComisiones {
  readonly tarifa: Tarifa;
  readonly avisos: readonly AvisoDeTarifa[];
}

/**
 * Valida unas comisiones del contrato con `validarTarifa`. Los campos de los errores y avisos
 * llevan los nombres del contrato.
 */
export function validarComisiones(
  comisiones: ComisionesLeidas,
): Resultado<TarifaDeComisiones, readonly ErrorDeTarifa[]> {
  const resultado = validarTarifa(tarifaSinValidarDesdeComisiones(comisiones));
  if (!resultado.ok) {
    return fallo(resultado.motivo.map((e) => ({ ...e, campo: campoDelContrato(e.campo) })));
  }
  const { tarifa, avisos }: TarifaValidada = resultado.valor;
  return exito({ tarifa, avisos: avisos.map((a) => ({ ...a, campo: campoDelContrato(a.campo) })) });
}
