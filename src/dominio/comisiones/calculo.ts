import {
  porcentajeHaciaAbajo,
  porcentajeRedondeado,
  type PuntosBasicos,
} from '../dinero/porcentajes.js';
import { XAF_CERO, menor, restar, sumar, type Xaf } from '../dinero/xaf.js';
import { exito, fallo, type Resultado } from '../resultado.js';
import type { Canal, Tarifa, TipoMaster, TipoMonedero } from './tarifa.js';

const SIN_PARTE = 0 as PuntosBasicos;

// ─── Envío ──────────────────────────────────────────────────────────────

/** Sin comisión no se crea el envío (F10). */
export type MotivoSinComision = 'sin_tramo' | 'supera_limite_app';

export interface LimitesDeEnvio {
  readonly importeMaximoApp: Xaf;
}

export interface ComisionDeEnvio {
  readonly comision: Xaf;
  /** Lo que paga el cliente: importe + comisión. */
  readonly totalCliente: Xaf;
}

/**
 * Comisión de un envío. El tramo es el primero cuyo `hasta` es ≥ importe. Por debajo del
 * mínimo o por encima del último tramo no hay tramo; en la app, además, hay un máximo propio.
 */
export function calcularEnvio(
  tarifa: Tarifa,
  canal: Canal,
  importe: Xaf,
  limites: LimitesDeEnvio,
): Resultado<ComisionDeEnvio, MotivoSinComision> {
  if (importe < tarifa.importeMinimo) return fallo('sin_tramo');
  if (canal === 'app' && importe > limites.importeMaximoApp) return fallo('supera_limite_app');
  const tramo = tarifa.tramos.find((t) => t.hasta >= importe);
  if (tramo === undefined) return fallo('sin_tramo');
  const comision = canal === 'agencia' ? tramo.comisionAgencia : tramo.comisionApp;
  return exito({ comision, totalCliente: sumar(importe, comision) });
}

/** Quién participa en un envío. En la app envía el cliente, que no tiene parte. */
export type Participantes =
  | { readonly canal: 'agencia'; readonly envia: TipoMaster; readonly paga: TipoMaster }
  | { readonly canal: 'app'; readonly paga: TipoMaster };

export interface RepartoDeEnvio {
  readonly comision: Xaf;
  readonly parteEnvia: Xaf;
  readonly partePaga: Xaf;
  readonly iva: Xaf;
  /** Send recibe siempre el resto, para que la suma sea exacta. */
  readonly send: Xaf;
}

function porcentajeSiCapitalPropio(tipo: TipoMaster, porcentaje: PuntosBasicos): PuntosBasicos {
  return tipo === 'capital_propio' ? porcentaje : SIN_PARTE;
}

/** Parte de quien envía en agencia, que se gana al crear el envío. */
export function parteDeQuienEnvia(tarifa: Tarifa, comision: Xaf, envia: TipoMaster): Xaf {
  return porcentajeHaciaAbajo(
    comision,
    porcentajeSiCapitalPropio(envia, tarifa.capitalPropio.porcentajeEnvia),
  );
}

/** Reparto de la comisión de un envío pagado, con los porcentajes de su versión de tarifa. */
export function repartirEnvio(
  tarifa: Tarifa,
  comision: Xaf,
  participantes: Participantes,
): RepartoDeEnvio {
  const parteEnvia =
    participantes.canal === 'agencia'
      ? parteDeQuienEnvia(tarifa, comision, participantes.envia)
      : XAF_CERO;
  const porcentajePaga =
    participantes.canal === 'agencia'
      ? tarifa.capitalPropio.porcentajePaga
      : tarifa.porcentajePagoDeEnvioApp;
  const partePaga = porcentajeHaciaAbajo(
    comision,
    porcentajeSiCapitalPropio(participantes.paga, porcentajePaga),
  );
  const iva = porcentajeRedondeado(comision, tarifa.porcentajeIva);
  const send = restar(restar(restar(comision, parteEnvia), partePaga), iva);
  return { comision, parteEnvia, partePaga, iva, send };
}

// ─── Anulación ──────────────────────────────────────────────────────────

/** Lo que tiene la red de quien envió para revertir su parte, en el orden en que se toma. */
export interface DisponibleDeLaRed {
  readonly comisionPorRecoger: Xaf;
  readonly comisionRecogidaMaster: Xaf;
  readonly saldoMaster: Xaf;
}

export type OpcionesDeAnulacion =
  | { readonly devolverComision: false }
  | { readonly devolverComision: true; readonly disponible: DisponibleDeLaRed };

export interface DevolucionDeComision {
  /** Siempre la comisión completa. */
  readonly comisionDevuelta: Xaf;
  readonly deComisionPorRecoger: Xaf;
  readonly deComisionRecogidaMaster: Xaf;
  readonly deSaldoMaster: Xaf;
  /** El resto hasta la comisión completa, también el IVA, que no se toca. */
  readonly poneSend: Xaf;
  /** La red no cubrió toda la parte de quien envió: hay que crear una alerta. */
  readonly redNoAlcanza: boolean;
}

export interface RepartoDeAnulacion {
  readonly comision: Xaf;
  /** Ya ganada al crear el envío: no se toca. */
  readonly parteEnvia: Xaf;
  readonly iva: Xaf;
  /** El resto, incluida la parte de quien iba a pagar, que nunca se ganó. */
  readonly send: Xaf;
  readonly devolucion: DevolucionDeComision | null;
}

/**
 * Reparto de un envío anulado. La comisión no se devuelve, salvo «devolver comisión»: entonces
 * la parte de quien envió se revierte hasta donde alcance la red y Send pone el resto.
 */
export function repartirAnulacion(
  reparto: RepartoDeEnvio,
  opciones: OpcionesDeAnulacion,
): RepartoDeAnulacion {
  const { comision, parteEnvia, iva } = reparto;
  const send = restar(restar(comision, parteEnvia), iva);
  if (!opciones.devolverComision) return { comision, parteEnvia, iva, send, devolucion: null };

  let pendiente = parteEnvia;
  const tomar = (disponible: Xaf): Xaf => {
    if (disponible < 0n) throw new RangeError('Lo disponible de la red no puede ser negativo');
    const tomado = menor(disponible, pendiente);
    pendiente = restar(pendiente, tomado);
    return tomado;
  };
  const { disponible } = opciones;
  const deComisionPorRecoger = tomar(disponible.comisionPorRecoger);
  const deComisionRecogidaMaster = tomar(disponible.comisionRecogidaMaster);
  const deSaldoMaster = tomar(disponible.saldoMaster);
  const tomadoDeLaRed = sumar(sumar(deComisionPorRecoger, deComisionRecogidaMaster), deSaldoMaster);
  return {
    comision,
    parteEnvia,
    iva,
    send,
    devolucion: {
      comisionDevuelta: comision,
      deComisionPorRecoger,
      deComisionRecogidaMaster,
      deSaldoMaster,
      poneSend: restar(comision, tomadoDeLaRed),
      redNoAlcanza: pendiente > 0n,
    },
  };
}

// ─── Monedero ───────────────────────────────────────────────────────────

export type MotivoMonederoNoValido = 'importe_no_valido';

interface RepartoDeMonederoComun {
  readonly comision: Xaf;
  readonly parteAgente: Xaf;
  readonly iva: Xaf;
  readonly send: Xaf;
}

export type RepartoDeMonedero =
  | (RepartoDeMonederoComun & {
      readonly tipo: 'recarga';
      /** El cliente entrega el importe y recibe el importe menos la comisión. */
      readonly recibeCliente: Xaf;
    })
  | (RepartoDeMonederoComun & {
      readonly tipo: 'retiro';
      /** Al crear el retiro se reserva el importe y su comisión. */
      readonly reservaCliente: Xaf;
    });

/**
 * Recarga o retiro del monedero. La comisión es un porcentaje del importe, redondeado hacia
 * abajo a favor del cliente; la parte del agente, un porcentaje de esa comisión. El mínimo de
 * importe es un límite y se comprueba fuera.
 */
export function calcularMonedero(
  tarifa: Tarifa,
  tipo: TipoMonedero,
  importe: Xaf,
  agente: TipoMaster,
): Resultado<RepartoDeMonedero, MotivoMonederoNoValido> {
  if (importe <= 0n) return fallo('importe_no_valido');
  const porcentajes = tarifa.monedero[tipo];
  const comision = porcentajeHaciaAbajo(importe, porcentajes.porcentajeCliente);
  const parteAgente = porcentajeHaciaAbajo(
    comision,
    porcentajeSiCapitalPropio(agente, porcentajes.porcentajeAgente),
  );
  const iva = porcentajeRedondeado(comision, tarifa.porcentajeIva);
  const comun = { comision, parteAgente, iva, send: restar(restar(comision, parteAgente), iva) };
  return exito(
    tipo === 'recarga'
      ? { ...comun, tipo, recibeCliente: restar(importe, comision) }
      : { ...comun, tipo, reservaCliente: sumar(importe, comision) },
  );
}
