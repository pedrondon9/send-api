import type { PuntosBasicos } from '../dinero/porcentajes.js';
import type { Xaf } from '../dinero/xaf.js';

/** Solo el master de la empresa es `interno`, y su parte es siempre 0 (decisiones 7 y 20). */
export type TipoMaster = 'interno' | 'capital_propio';

export type Canal = 'agencia' | 'app';

export type TipoMonedero = 'recarga' | 'retiro';

/** Comisión de los importes hasta `hasta`, incluido. */
export interface Tramo<C = Xaf> {
  readonly hasta: C;
  readonly comisionAgencia: C;
  readonly comisionApp: C;
}

export interface PorcentajesDeMonedero<P = PuntosBasicos> {
  /** Sobre el importe. */
  readonly porcentajeCliente: P;
  /** Sobre la comisión, nunca sobre el importe. */
  readonly porcentajeAgente: P;
}

/**
 * Una versión de tarifa. `C` es el tipo de las cantidades y `P` el de los porcentajes:
 * sin validar son `bigint` y `number`, y validada, `Xaf` y `PuntosBasicos`.
 */
export interface Tarifa<C = Xaf, P = PuntosBasicos> {
  /** Importe mínimo de envío. El máximo en agencia es el `hasta` del último tramo. */
  readonly importeMinimo: C;
  readonly tramos: readonly Tramo<C>[];
  /** Para sugerir la tarifa de la app en Administración (fase 09). */
  readonly porcentajeAppSobreAgencia: P;
  readonly redondeoApp: C;
  readonly porcentajeIva: P;
  /** Parte de quien paga un envío de la app, si su master es `capital_propio`. */
  readonly porcentajePagoDeEnvioApp: P;
  /** Partes de un master `capital_propio` en un envío en agencia. */
  readonly capitalPropio: { readonly porcentajeEnvia: P; readonly porcentajePaga: P };
  readonly monedero: {
    readonly recarga: PorcentajesDeMonedero<P>;
    readonly retiro: PorcentajesDeMonedero<P>;
  };
  readonly costeSmsPorEnvio: C;
}

/** Tarifa tal como llega de la base o de Administración, antes de validarla. */
export type TarifaSinValidar = Tarifa<bigint, number>;
