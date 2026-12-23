import { sql } from 'drizzle-orm';
import { tomarEnOrden } from '../../dominio/dinero/tomar-en-orden.js';
import type { Xaf } from '../../dominio/dinero/xaf.js';
import { exito, fallo } from '../../dominio/resultado.js';
import type { Consultas } from '../../infra/base-de-datos/base-de-datos.js';
import {
  asientosDe,
  bloquearCuentas,
  cuentaDe,
  ErrorDelLibro,
  idsDeCuentas,
  invertir,
  registrar,
  type Asiento,
  type AsientoLeido,
  type MovimientoLeido,
  type ResultadoDelLibro,
} from './nucleo.js';
import { ORIGEN_DE_SALIDA } from './flujos.js';
import { bloquearMaster, masterDeLaEmpresa, redDeAgencia } from './red.js';
import { CLASE_DE_ASIENTO, type TipoDeAsiento, type TipoDeCuenta } from './tablas.js';

// Funciones con nombre para cada asiento de la tabla de docs/04. Nadie compone movimientos a mano
// fuera de aquí. Al abrir una operación, los importes los calcula quien llama con el dominio
// (repartirEnvio, calcularMonedero). Al cerrarla o anularla, el libro solo recibe la operación,
// quién actúa y lo que no se puede deducir (la parte de quien paga y el IVA, que dependen de la
// tarifa): el importe, la comisión y las cuentas los lee de su apertura. Si algo de lo que recibe
// no encaja con ella, responde `estado_no_valido` y no escribe nada.

// ─── Comprobaciones ───────────────────────────────────────────────────────────────────────

function positivo(valor: bigint, nombre: string): void {
  if (valor <= 0n) throw new ErrorDelLibro(`${nombre} debe ser mayor que 0`);
}

function noNegativo(valores: Readonly<Record<string, bigint>>): void {
  for (const [nombre, valor] of Object.entries(valores)) {
    if (valor < 0n) throw new ErrorDelLibro(`${nombre} no puede ser negativo`);
  }
}

function noSuperaLaComision(comision: bigint, partes: readonly bigint[]): void {
  if (partes.reduce((s, p) => s + p, 0n) > comision) {
    throw new ErrorDelLibro('Lo abonado a comisiones e IVA supera la comisión cobrada');
  }
}

/** Con un master `interno`, la parte del agente es siempre 0 (F26 e invariante 8). */
function sinComisionSiInterno(esEmpresa: boolean, parte: bigint): void {
  if (esEmpresa && parte !== 0n) {
    throw new ErrorDelLibro('Una agencia del master de la empresa no recibe comisión');
  }
}

/** El asiento existe siempre que el importe sea mayor que 0. */
async function escribir(tx: Consultas, asiento: Asiento): Promise<ResultadoDelLibro<string>> {
  const resultado = await registrar(tx, asiento);
  if (!resultado.ok) return resultado;
  if (resultado.valor === null) throw new ErrorDelLibro(`El asiento ${asiento.tipo} está vacío`);
  return exito(resultado.valor);
}

function unAsiento(
  asientos: readonly AsientoLeido[],
  tipos: readonly TipoDeAsiento[],
): AsientoLeido | undefined {
  return asientos.find((a) => tipos.includes(a.tipo));
}

function importeEn(asiento: AsientoLeido, tipoCuenta: string): bigint {
  return asiento.movimientos
    .filter((m) => m.tipoCuenta === tipoCuenta)
    .reduce((s, m) => s + m.importe, 0n);
}

interface Apertura {
  readonly asientos: readonly AsientoLeido[];
  /** A: lo que espera en `envios_pendientes`. */
  readonly importe: Xaf;
  /** C: lo que se cobró de más sobre A. */
  readonly comision: Xaf;
  /** e: la parte de quien envió, ya en su `comision_agencia`. */
  readonly parteEnvia: Xaf;
  /** Quien puso el dinero: la agencia de origen, o el cliente en la app. */
  readonly pagador: MovimientoLeido;
}

/** Lo que un cierre necesita de su operación, tal como se escribió al abrirla. */
async function leerApertura(
  tx: Consultas,
  operacionId: string,
  tipo: 'envio_agencia' | 'envio_app' | 'retiro_reserva',
): Promise<Apertura> {
  const asientos = await asientosDe(tx, { operacionId });
  const apertura = unAsiento(asientos, [tipo]);
  const pagador = apertura?.movimientos.find((m) => m.importe < 0n);
  if (apertura === undefined || pagador === undefined) {
    throw new ErrorDelLibro('La operación no tiene su apertura');
  }
  const importe = importeEn(apertura, 'envios_pendientes');
  return {
    asientos,
    importe: importe as Xaf,
    comision: (-pagador.importe - importe) as Xaf,
    parteEnvia: importeEn(apertura, 'comision_agencia') as Xaf,
    pagador,
  };
}

/** La operación ya se pagó, se anuló o se invirtió. */
function cerrada(asientos: readonly AsientoLeido[]): boolean {
  return asientos.some((a) => a.tipo === 'inverso' || CLASE_DE_ASIENTO[a.tipo] === 'cierre');
}

function agenciaDe(movimiento: MovimientoLeido): string {
  if (movimiento.agenciaId === null) throw new ErrorDelLibro('La cuenta no es de una agencia');
  return movimiento.agenciaId;
}

/** Lo que se reparte al cerrar no cabe en la comisión que quedó por repartir. */
function noCabe(apertura: Apertura, partes: readonly bigint[]): boolean {
  return partes.reduce<bigint>((s, p) => s + p, apertura.parteEnvia) > apertura.comision;
}

// ─── Envíos ───────────────────────────────────────────────────────────────────────────────

export interface DatosEnvioAgencia {
  readonly operacionId: string;
  readonly agenciaId: string;
  readonly importe: Xaf;
  readonly comision: Xaf;
  readonly parteEnvia: Xaf;
}

/** agente −(A+C) · envios_pendientes +A · comision_agencia +e · por_repartir +(C−e) */
export async function envioAgencia(
  tx: Consultas,
  d: DatosEnvioAgencia,
): Promise<ResultadoDelLibro<string>> {
  positivo(d.importe, 'El importe');
  noNegativo({ comision: d.comision, parteEnvia: d.parteEnvia });
  noSuperaLaComision(d.comision, [d.parteEnvia]);
  const red = await redDeAgencia(tx, d.agenciaId);
  sinComisionSiInterno(red.esEmpresa, d.parteEnvia);
  const ids = await idsDeCuentas(tx, {
    unicas: ['envios_pendientes', 'por_repartir'],
    deAgencia: [
      [d.agenciaId, 'agente'],
      [d.agenciaId, 'comision_agencia'],
    ],
  });
  return escribir(tx, {
    operacionId: d.operacionId,
    tipo: 'envio_agencia',
    movimientos: [
      { cuentaId: cuentaDe(ids, `agente:${d.agenciaId}`), importe: -(d.importe + d.comision) },
      { cuentaId: cuentaDe(ids, 'envios_pendientes'), importe: d.importe },
      { cuentaId: cuentaDe(ids, `comision_agencia:${d.agenciaId}`), importe: d.parteEnvia },
      { cuentaId: cuentaDe(ids, 'por_repartir'), importe: d.comision - d.parteEnvia },
    ],
  });
}

export interface DatosPagoEnvio {
  readonly operacionId: string;
  /** La que paga: la de la sesión. */
  readonly agenciaPagoId: string;
  readonly partePaga: Xaf;
  readonly iva: Xaf;
}

/**
 * envios_pendientes −A · agente pago +A · por_repartir −(C−e) · comision_agencia pago +p ·
 * iva +v · ingresos_send +(C−e−p−v)
 */
export async function pagoEnvioAgencia(
  tx: Consultas,
  d: DatosPagoEnvio,
): Promise<ResultadoDelLibro<string>> {
  noNegativo({ partePaga: d.partePaga, iva: d.iva });
  const apertura = await leerApertura(tx, d.operacionId, 'envio_agencia');
  if (cerrada(apertura.asientos) || noCabe(apertura, [d.partePaga, d.iva])) {
    return fallo('estado_no_valido');
  }
  const { importe, comision, parteEnvia } = apertura;
  const red = await redDeAgencia(tx, d.agenciaPagoId);
  sinComisionSiInterno(red.esEmpresa, d.partePaga);
  const ids = await idsDeCuentas(tx, {
    unicas: ['envios_pendientes', 'por_repartir', 'iva_por_pagar', 'ingresos_send'],
    deAgencia: [
      [d.agenciaPagoId, 'agente'],
      [d.agenciaPagoId, 'comision_agencia'],
    ],
  });
  return escribir(tx, {
    operacionId: d.operacionId,
    tipo: 'pago_envio_agencia',
    movimientos: [
      { cuentaId: cuentaDe(ids, 'envios_pendientes'), importe: 0n - importe },
      { cuentaId: cuentaDe(ids, `agente:${d.agenciaPagoId}`), importe },
      { cuentaId: cuentaDe(ids, 'por_repartir'), importe: -(comision - parteEnvia) },
      { cuentaId: cuentaDe(ids, `comision_agencia:${d.agenciaPagoId}`), importe: d.partePaga },
      { cuentaId: cuentaDe(ids, 'iva_por_pagar'), importe: d.iva },
      {
        cuentaId: cuentaDe(ids, 'ingresos_send'),
        importe: comision - parteEnvia - d.partePaga - d.iva,
      },
    ],
  });
}

export interface DatosEnvioApp {
  readonly operacionId: string;
  readonly clienteId: string;
  readonly importe: Xaf;
  readonly comision: Xaf;
}

/** cliente −(A+C) · envios_pendientes +A · por_repartir +C */
export async function envioApp(
  tx: Consultas,
  d: DatosEnvioApp,
): Promise<ResultadoDelLibro<string>> {
  positivo(d.importe, 'El importe');
  noNegativo({ comision: d.comision });
  const ids = await idsDeCuentas(tx, {
    unicas: ['envios_pendientes', 'por_repartir'],
    deCliente: [d.clienteId],
  });
  return escribir(tx, {
    operacionId: d.operacionId,
    tipo: 'envio_app',
    movimientos: [
      { cuentaId: cuentaDe(ids, `cliente:${d.clienteId}`), importe: -(d.importe + d.comision) },
      { cuentaId: cuentaDe(ids, 'envios_pendientes'), importe: d.importe },
      { cuentaId: cuentaDe(ids, 'por_repartir'), importe: d.comision },
    ],
  });
}

/**
 * envios_pendientes −A · agente pago +A · por_repartir −C · comision_agencia pago +p · iva +v ·
 * ingresos_send +(C−p−v)
 */
export async function pagoEnvioApp(
  tx: Consultas,
  d: DatosPagoEnvio,
): Promise<ResultadoDelLibro<string>> {
  noNegativo({ partePaga: d.partePaga, iva: d.iva });
  const apertura = await leerApertura(tx, d.operacionId, 'envio_app');
  if (cerrada(apertura.asientos) || noCabe(apertura, [d.partePaga, d.iva])) {
    return fallo('estado_no_valido');
  }
  const { importe, comision } = apertura;
  const red = await redDeAgencia(tx, d.agenciaPagoId);
  sinComisionSiInterno(red.esEmpresa, d.partePaga);
  const ids = await idsDeCuentas(tx, {
    unicas: ['envios_pendientes', 'por_repartir', 'iva_por_pagar', 'ingresos_send'],
    deAgencia: [
      [d.agenciaPagoId, 'agente'],
      [d.agenciaPagoId, 'comision_agencia'],
    ],
  });
  return escribir(tx, {
    operacionId: d.operacionId,
    tipo: 'pago_envio_app',
    movimientos: [
      { cuentaId: cuentaDe(ids, 'envios_pendientes'), importe: 0n - importe },
      { cuentaId: cuentaDe(ids, `agente:${d.agenciaPagoId}`), importe },
      { cuentaId: cuentaDe(ids, 'por_repartir'), importe: 0n - comision },
      { cuentaId: cuentaDe(ids, `comision_agencia:${d.agenciaPagoId}`), importe: d.partePaga },
      { cuentaId: cuentaDe(ids, 'iva_por_pagar'), importe: d.iva },
      { cuentaId: cuentaDe(ids, 'ingresos_send'), importe: comision - d.partePaga - d.iva },
    ],
  });
}

// ─── Monedero ─────────────────────────────────────────────────────────────────────────────

export interface DatosRecargaMonedero {
  readonly operacionId: string;
  readonly agenciaId: string;
  readonly clienteId: string;
  readonly importe: Xaf;
  readonly comision: Xaf;
  readonly parteAgente: Xaf;
  readonly iva: Xaf;
}

/** agente −A · cliente +(A−C) · comision_agencia +g · iva +v · ingresos_send +(C−g−v) */
export async function recargaMonedero(
  tx: Consultas,
  d: DatosRecargaMonedero,
): Promise<ResultadoDelLibro<string>> {
  positivo(d.importe, 'El importe');
  noNegativo({ comision: d.comision, parteAgente: d.parteAgente, iva: d.iva });
  noSuperaLaComision(d.comision, [d.parteAgente, d.iva]);
  if (d.comision >= d.importe) throw new ErrorDelLibro('La comisión no puede llegar al importe');
  const red = await redDeAgencia(tx, d.agenciaId);
  sinComisionSiInterno(red.esEmpresa, d.parteAgente);
  const ids = await idsDeCuentas(tx, {
    unicas: ['iva_por_pagar', 'ingresos_send'],
    deAgencia: [
      [d.agenciaId, 'agente'],
      [d.agenciaId, 'comision_agencia'],
    ],
    deCliente: [d.clienteId],
  });
  return escribir(tx, {
    operacionId: d.operacionId,
    tipo: 'recarga_monedero',
    movimientos: [
      { cuentaId: cuentaDe(ids, `agente:${d.agenciaId}`), importe: 0n - d.importe },
      { cuentaId: cuentaDe(ids, `cliente:${d.clienteId}`), importe: d.importe - d.comision },
      { cuentaId: cuentaDe(ids, `comision_agencia:${d.agenciaId}`), importe: d.parteAgente },
      { cuentaId: cuentaDe(ids, 'iva_por_pagar'), importe: d.iva },
      { cuentaId: cuentaDe(ids, 'ingresos_send'), importe: d.comision - d.parteAgente - d.iva },
    ],
  });
}

export interface DatosRetiroReserva {
  readonly operacionId: string;
  readonly clienteId: string;
  readonly importe: Xaf;
  readonly comision: Xaf;
}

/** cliente −(A+C) · envios_pendientes +A · por_repartir +C */
export async function retiroReserva(
  tx: Consultas,
  d: DatosRetiroReserva,
): Promise<ResultadoDelLibro<string>> {
  positivo(d.importe, 'El importe');
  noNegativo({ comision: d.comision });
  const ids = await idsDeCuentas(tx, {
    unicas: ['envios_pendientes', 'por_repartir'],
    deCliente: [d.clienteId],
  });
  return escribir(tx, {
    operacionId: d.operacionId,
    tipo: 'retiro_reserva',
    movimientos: [
      { cuentaId: cuentaDe(ids, `cliente:${d.clienteId}`), importe: -(d.importe + d.comision) },
      { cuentaId: cuentaDe(ids, 'envios_pendientes'), importe: d.importe },
      { cuentaId: cuentaDe(ids, 'por_repartir'), importe: d.comision },
    ],
  });
}

export interface DatosRetiroPago {
  readonly operacionId: string;
  /** La que paga: la de la sesión. */
  readonly agenciaId: string;
  readonly parteAgente: Xaf;
  readonly iva: Xaf;
}

/**
 * envios_pendientes −A · agente +A · por_repartir −C · comision_agencia +g · iva +v ·
 * ingresos_send +(C−g−v)
 */
export async function retiroPago(
  tx: Consultas,
  d: DatosRetiroPago,
): Promise<ResultadoDelLibro<string>> {
  noNegativo({ parteAgente: d.parteAgente, iva: d.iva });
  const apertura = await leerApertura(tx, d.operacionId, 'retiro_reserva');
  if (cerrada(apertura.asientos) || noCabe(apertura, [d.parteAgente, d.iva])) {
    return fallo('estado_no_valido');
  }
  const { importe, comision } = apertura;
  const red = await redDeAgencia(tx, d.agenciaId);
  sinComisionSiInterno(red.esEmpresa, d.parteAgente);
  const ids = await idsDeCuentas(tx, {
    unicas: ['envios_pendientes', 'por_repartir', 'iva_por_pagar', 'ingresos_send'],
    deAgencia: [
      [d.agenciaId, 'agente'],
      [d.agenciaId, 'comision_agencia'],
    ],
  });
  return escribir(tx, {
    operacionId: d.operacionId,
    tipo: 'retiro_pago',
    movimientos: [
      { cuentaId: cuentaDe(ids, 'envios_pendientes'), importe: 0n - importe },
      { cuentaId: cuentaDe(ids, `agente:${d.agenciaId}`), importe },
      { cuentaId: cuentaDe(ids, 'por_repartir'), importe: 0n - comision },
      { cuentaId: cuentaDe(ids, `comision_agencia:${d.agenciaId}`), importe: d.parteAgente },
      { cuentaId: cuentaDe(ids, 'iva_por_pagar'), importe: d.iva },
      { cuentaId: cuentaDe(ids, 'ingresos_send'), importe: comision - d.parteAgente - d.iva },
    ],
  });
}

/** Inverso exacto de la reserva. */
export async function anularRetiro(
  tx: Consultas,
  operacionId: string,
): Promise<ResultadoDelLibro<string>> {
  return invertirApertura(tx, operacionId, ['retiro_reserva']);
}

async function invertirApertura(
  tx: Consultas,
  operacionId: string,
  tipos: readonly TipoDeAsiento[],
): Promise<ResultadoDelLibro<string>> {
  const apertura = unAsiento(await asientosDe(tx, { operacionId }), tipos);
  if (apertura === undefined) throw new ErrorDelLibro('La operación no tiene su apertura');
  return invertir(tx, apertura.id);
}

// ─── Anulación y «devolver comisión» ──────────────────────────────────────────────────────

export interface DevolucionDeComisionEscrita {
  readonly asientoId: string;
  readonly deComisionPorRecoger: Xaf;
  readonly deComisionRecogidaMaster: Xaf;
  readonly deSaldoMaster: Xaf;
  /** Lo que pone Send hasta la comisión completa, IVA incluido. */
  readonly poneSend: Xaf;
  /** La red no cubrió la parte de quien envió: quien llama crea la alerta. */
  readonly redNoAlcanza: boolean;
}

export interface AnulacionEscrita {
  readonly asientoId: string;
  /** `null` si no se pidió, o si el envío no cobró comisión: no hay nada que devolver. */
  readonly devolucion: DevolucionDeComisionEscrita | null;
}

export type DatosAnulacionEnvioAgencia = {
  readonly operacionId: string;
  readonly iva: Xaf;
} & (
  | {
      readonly quien: 'agente';
      /** La de la sesión. Solo anula la de origen. */
      readonly agenciaId: string;
    }
  /** «Devolver comisión» con un envío pendiente va en la misma transacción que la anulación. */
  | { readonly quien: 'central'; readonly devolverComision: boolean }
);

/**
 * Anula un envío en agencia. No es un inverso: devuelve el importe y reparte la comisión.
 * - El agente: envios_pendientes −A · agente origen +A · por_repartir −(C−e) · iva +v ·
 *   ingresos_send +(C−e−v)
 * - La central: lo mismo, pero el importe va a devoluciones_pendientes. Con «devolver comisión»,
 *   además, el asiento de `devolverComisionAgencia`. Todas las cuentas se bloquean antes de
 *   escribir el primero.
 * Nunca toca comision_agencia ni comision_master, salvo al devolver la comisión.
 */
export async function anularEnvioAgencia(
  tx: Consultas,
  d: DatosAnulacionEnvioAgencia,
): Promise<ResultadoDelLibro<AnulacionEscrita>> {
  noNegativo({ iva: d.iva });
  const apertura = await leerApertura(tx, d.operacionId, 'envio_agencia');
  const { importe, comision, parteEnvia } = apertura;
  const origen = agenciaDe(apertura.pagador);
  if ((d.quien === 'agente' && d.agenciaId !== origen) || noCabe(apertura, [d.iva])) {
    return fallo('estado_no_valido');
  }
  const red = await redDeAgencia(tx, origen);
  // Anular y empezar la liquidación bloquean los dos al master (docs/04)
  await bloquearMaster(tx, red.masterId);
  // El estado se lee después del bloqueo; la apertura no cambia nunca
  if (cerrada(await asientosDe(tx, { operacionId: d.operacionId }))) {
    return fallo('estado_no_valido');
  }
  const devolver = d.quien === 'central' && d.devolverComision && comision > 0n;
  const ids = await idsDeCuentas(tx, {
    unicas: [
      'envios_pendientes',
      'por_repartir',
      'iva_por_pagar',
      'ingresos_send',
      'devoluciones_pendientes',
    ],
    deAgencia: [
      [origen, 'agente'],
      [origen, 'comision_agencia'],
    ],
    deMaster: [
      [red.masterId, 'comision_master'],
      [red.masterId, 'master'],
    ],
  });
  const destino =
    d.quien === 'agente'
      ? cuentaDe(ids, `agente:${origen}`)
      : cuentaDe(ids, 'devoluciones_pendientes');
  const delAsiento = [
    cuentaDe(ids, 'envios_pendientes'),
    destino,
    cuentaDe(ids, 'por_repartir'),
    cuentaDe(ids, 'iva_por_pagar'),
    cuentaDe(ids, 'ingresos_send'),
  ];
  const deLaDevolucion = devolver
    ? [
        cuentaDe(ids, `comision_agencia:${origen}`),
        cuentaDe(ids, `comision_master:${red.masterId}`),
        cuentaDe(ids, `master:${red.masterId}`),
        cuentaDe(ids, 'devoluciones_pendientes'),
      ]
    : [];
  // De una vez: dos bloqueos seguidos podrían pedir un id menor que otro ya bloqueado
  const cuentas = await bloquearCuentas(tx, [...delAsiento, ...deLaDevolucion]);

  const anulacion = await escribir(tx, {
    operacionId: d.operacionId,
    tipo: d.quien === 'agente' ? 'anulacion_envio_agente' : 'anulacion_envio_central',
    movimientos: [
      { cuentaId: cuentaDe(ids, 'envios_pendientes'), importe: 0n - importe },
      { cuentaId: destino, importe },
      { cuentaId: cuentaDe(ids, 'por_repartir'), importe: -(comision - parteEnvia) },
      { cuentaId: cuentaDe(ids, 'iva_por_pagar'), importe: d.iva },
      { cuentaId: cuentaDe(ids, 'ingresos_send'), importe: comision - parteEnvia - d.iva },
    ],
  });
  if (!anulacion.ok) return anulacion;
  if (!devolver) return exito({ asientoId: anulacion.valor, devolucion: null });

  const saldo = (id: string): Xaf => {
    const cuenta = cuentas.get(id);
    if (cuenta === undefined) throw new ErrorDelLibro('Cuenta no bloqueada');
    return cuenta.saldo;
  };
  const devolucion = await escribirDevolucionAgencia(tx, {
    operacionId: d.operacionId,
    comision,
    parteEnvia,
    cuentas: {
      comisionAgencia: cuentaDe(ids, `comision_agencia:${origen}`),
      comisionMaster: cuentaDe(ids, `comision_master:${red.masterId}`),
      master: cuentaDe(ids, `master:${red.masterId}`),
      ingresos: cuentaDe(ids, 'ingresos_send'),
      devoluciones: cuentaDe(ids, 'devoluciones_pendientes'),
    },
    saldo,
  });
  if (!devolucion.ok) return devolucion;
  return exito({ asientoId: anulacion.valor, devolucion: devolucion.valor });
}

/** El envío está anulado, su comisión no se ha devuelto y hay algo que devolver. */
function puedeDevolverComision(asientos: readonly AsientoLeido[], comision: Xaf): boolean {
  const anulado = unAsiento(asientos, [
    'anulacion_envio_agente',
    'anulacion_envio_central',
    'anulacion_envio_app',
  ]);
  const devuelta = unAsiento(asientos, ['devolver_comision_agencia', 'devolver_comision_app']);
  return anulado !== undefined && devuelta === undefined && comision > 0n;
}

interface CuentasDeLaDevolucion {
  readonly comisionAgencia: string;
  readonly comisionMaster: string;
  readonly master: string;
  readonly ingresos: string;
  readonly devoluciones: string;
}

/**
 * comision_agencia origen −e1 · comision_master −e2 · master −e3 · ingresos_send −(C−e1−e2−e3) ·
 * devoluciones_pendientes +C. Los e se toman en ese orden con los saldos ya bloqueados; lo que
 * falta lo pone ingresos_send, que puede quedar en negativo. Nunca falla por saldo.
 */
async function escribirDevolucionAgencia(
  tx: Consultas,
  d: {
    readonly operacionId: string;
    readonly comision: Xaf;
    readonly parteEnvia: Xaf;
    readonly cuentas: CuentasDeLaDevolucion;
    readonly saldo: (id: string) => Xaf;
  },
): Promise<ResultadoDelLibro<DevolucionDeComisionEscrita>> {
  const { cuentas, saldo } = d;
  positivo(d.comision, 'La comisión');
  const toma = tomarEnOrden(
    [saldo(cuentas.comisionAgencia), saldo(cuentas.comisionMaster), saldo(cuentas.master)],
    d.parteEnvia,
  );
  const [e1 = 0n, e2 = 0n, e3 = 0n] = toma.tomado;
  const asiento = await escribir(tx, {
    operacionId: d.operacionId,
    tipo: 'devolver_comision_agencia',
    movimientos: [
      { cuentaId: cuentas.comisionAgencia, importe: 0n - e1 },
      { cuentaId: cuentas.comisionMaster, importe: 0n - e2 },
      { cuentaId: cuentas.master, importe: 0n - e3 },
      { cuentaId: cuentas.ingresos, importe: -(d.comision - toma.total) },
      { cuentaId: cuentas.devoluciones, importe: d.comision },
    ],
  });
  if (!asiento.ok) return asiento;
  return exito({
    asientoId: asiento.valor,
    deComisionPorRecoger: e1 as Xaf,
    deComisionRecogidaMaster: e2 as Xaf,
    deSaldoMaster: e3 as Xaf,
    poneSend: (d.comision - toma.total) as Xaf,
    redNoAlcanza: toma.falta > 0n,
  });
}

/**
 * «Devolver comisión» de un envío en agencia ya anulado: crea una devolución de C, tomada de la
 * red que lo envió.
 */
export async function devolverComisionAgencia(
  tx: Consultas,
  d: { readonly operacionId: string },
): Promise<ResultadoDelLibro<DevolucionDeComisionEscrita>> {
  const { comision, parteEnvia, pagador } = await leerApertura(tx, d.operacionId, 'envio_agencia');
  const origen = agenciaDe(pagador);
  const red = await redDeAgencia(tx, origen);
  await bloquearMaster(tx, red.masterId);
  const asientos = await asientosDe(tx, { operacionId: d.operacionId });
  if (!puedeDevolverComision(asientos, comision)) return fallo('estado_no_valido');
  const ids = await idsDeCuentas(tx, {
    unicas: ['ingresos_send', 'devoluciones_pendientes'],
    deAgencia: [[origen, 'comision_agencia']],
    deMaster: [
      [red.masterId, 'comision_master'],
      [red.masterId, 'master'],
    ],
  });
  const cuentasDevolucion: CuentasDeLaDevolucion = {
    comisionAgencia: cuentaDe(ids, `comision_agencia:${origen}`),
    comisionMaster: cuentaDe(ids, `comision_master:${red.masterId}`),
    master: cuentaDe(ids, `master:${red.masterId}`),
    ingresos: cuentaDe(ids, 'ingresos_send'),
    devoluciones: cuentaDe(ids, 'devoluciones_pendientes'),
  };
  const cuentas = await bloquearCuentas(tx, Object.values(cuentasDevolucion));
  return escribirDevolucionAgencia(tx, {
    operacionId: d.operacionId,
    comision,
    parteEnvia,
    cuentas: cuentasDevolucion,
    saldo: (id) => {
      const cuenta = cuentas.get(id);
      if (cuenta === undefined) throw new ErrorDelLibro('Cuenta no bloqueada');
      return cuenta.saldo;
    },
  });
}

export type DatosAnulacionEnvioApp = {
  readonly operacionId: string;
  readonly iva: Xaf;
} & (
  | {
      readonly quien: 'cliente';
      /** El de la sesión. Solo anula quien envió. */
      readonly clienteId: string;
    }
  /** Con «devolver comisión», además, ingresos_send −C · cliente +C, en la misma transacción. */
  | { readonly quien: 'central'; readonly devolverComision: boolean }
);

export interface AnulacionAppEscrita {
  readonly asientoId: string;
  /** `null` si no se pidió, o si el envío no cobró comisión. */
  readonly devolucionAsientoId: string | null;
}

/** envios_pendientes −A · cliente +A · por_repartir −C · iva +v · ingresos_send +(C−v) */
export async function anularEnvioApp(
  tx: Consultas,
  d: DatosAnulacionEnvioApp,
): Promise<ResultadoDelLibro<AnulacionAppEscrita>> {
  noNegativo({ iva: d.iva });
  const apertura = await leerApertura(tx, d.operacionId, 'envio_app');
  const { importe, comision, pagador } = apertura;
  if (
    (d.quien === 'cliente' && d.clienteId !== pagador.clienteId) ||
    cerrada(apertura.asientos) ||
    noCabe(apertura, [d.iva])
  ) {
    return fallo('estado_no_valido');
  }
  const cliente = pagador.cuentaId;
  const ids = await idsDeCuentas(tx, {
    unicas: ['envios_pendientes', 'por_repartir', 'iva_por_pagar', 'ingresos_send'],
  });
  await bloquearCuentas(tx, [...ids.values(), cliente]);
  const anulacion = await escribir(tx, {
    operacionId: d.operacionId,
    tipo: 'anulacion_envio_app',
    movimientos: [
      { cuentaId: cuentaDe(ids, 'envios_pendientes'), importe: 0n - importe },
      { cuentaId: cliente, importe },
      { cuentaId: cuentaDe(ids, 'por_repartir'), importe: 0n - comision },
      { cuentaId: cuentaDe(ids, 'iva_por_pagar'), importe: d.iva },
      { cuentaId: cuentaDe(ids, 'ingresos_send'), importe: comision - d.iva },
    ],
  });
  if (!anulacion.ok) return anulacion;
  if (d.quien === 'cliente' || !d.devolverComision || comision === 0n)
    return exito({ asientoId: anulacion.valor, devolucionAsientoId: null });
  const devolucion = await escribirDevolucionApp(tx, d.operacionId, cliente, ids, comision);
  if (!devolucion.ok) return devolucion;
  return exito({ asientoId: anulacion.valor, devolucionAsientoId: devolucion.valor });
}

async function escribirDevolucionApp(
  tx: Consultas,
  operacionId: string,
  cliente: string,
  ids: ReadonlyMap<string, string>,
  comision: Xaf,
): Promise<ResultadoDelLibro<string>> {
  positivo(comision, 'La comisión');
  return escribir(tx, {
    operacionId,
    tipo: 'devolver_comision_app',
    movimientos: [
      { cuentaId: cuentaDe(ids, 'ingresos_send'), importe: 0n - comision },
      { cuentaId: cliente, importe: comision },
    ],
  });
}

/** «Devolver comisión» de un envío de la app ya anulado: ingresos_send −C · quien envió +C. */
export async function devolverComisionApp(
  tx: Consultas,
  d: { readonly operacionId: string },
): Promise<ResultadoDelLibro<string>> {
  const { asientos, comision, pagador } = await leerApertura(tx, d.operacionId, 'envio_app');
  if (!puedeDevolverComision(asientos, comision)) return fallo('estado_no_valido');
  const ids = await idsDeCuentas(tx, { unicas: ['ingresos_send'] });
  return escribirDevolucionApp(tx, d.operacionId, pagador.cuentaId, ids, comision);
}

// ─── Devoluciones de efectivo e incidencias ───────────────────────────────────────────────

/**
 * devoluciones_pendientes −D · agente que entrega +D. Solo la agencia que entrega lo recibe. D no
 * se puede leer de un asiento, porque una operación puede tener varias devoluciones: no pasa de lo
 * que a esta operación le queda por entregar. Se lee con `devoluciones_pendientes` bloqueada, así
 * que dos entregas a la vez no lo superan.
 */
export async function entregarDevolucion(
  tx: Consultas,
  d: {
    readonly operacionId: string;
    readonly devolucionId: string;
    /** La que entrega: la de la sesión. */
    readonly agenciaId: string;
    readonly importe: Xaf;
  },
): Promise<ResultadoDelLibro<string>> {
  positivo(d.importe, 'El importe');
  const ids = await idsDeCuentas(tx, {
    unicas: ['devoluciones_pendientes'],
    deAgencia: [[d.agenciaId, 'agente']],
  });
  await bloquearCuentas(tx, ids.values());
  const asientos = await asientosDe(tx, { operacionId: d.operacionId });
  const porEntregar = asientos.reduce((s, a) => s + importeEn(a, 'devoluciones_pendientes'), 0n);
  if (d.importe > porEntregar || asientos.some((a) => a.devolucionId === d.devolucionId)) {
    return fallo('estado_no_valido');
  }
  return escribir(tx, {
    operacionId: d.operacionId,
    tipo: 'entrega_devolucion',
    devolucionId: d.devolucionId,
    movimientos: [
      { cuentaId: cuentaDe(ids, 'devoluciones_pendientes'), importe: 0n - d.importe },
      { cuentaId: cuentaDe(ids, `agente:${d.agenciaId}`), importe: d.importe },
    ],
  });
}

/** Lo apartado de cada cuenta, en el orden en que se toma. */
export interface Apartado {
  readonly agente: Xaf;
  readonly comisionAgencia: Xaf;
  readonly comisionMaster: Xaf;
  readonly master: Xaf;
}

export interface IncidenciaAbierta {
  /** `null` si no había nada que apartar, por ejemplo con el master de baja. */
  readonly asientoId: string | null;
  readonly apartado: Apartado;
  /** Lo mismo que `apartado`, en el orden en que se toma. */
  readonly tomado: readonly Xaf[];
  readonly total: Xaf;
  /** Lo que no se pudo apartar: la incidencia queda sin cubrir. */
  readonly falta: Xaf;
}

/** El paso que se reclama. De su asiento salen la agencia reclamada y el importe. */
export type Reclamado =
  /** Un envío que anuló el agente, o el cobro de uno pagado: se reclama A. */
  | { readonly tipo: 'anulacion' | 'cobro' }
  /** Una devolución que consta como entregada: se reclama su importe. */
  | { readonly tipo: 'entrega'; readonly devolucionId: string };

export interface DatosIncidencia {
  readonly operacionId: string;
  readonly incidenciaId: string;
  readonly reclamado: Reclamado;
}

const ASIENTOS_RECLAMADOS: Readonly<Record<Reclamado['tipo'], readonly TipoDeAsiento[]>> = {
  anulacion: ['anulacion_envio_agente'],
  cobro: ['pago_envio_agencia', 'pago_envio_app'],
  entrega: ['entrega_devolucion'],
};

/**
 * La agencia reclamada y D: a quién y cuánto abonó el paso que se reclama. `undefined` si ese paso
 * no ocurrió, como la entrega que aún no se ha hecho o la anulación que hizo la central.
 */
async function loReclamado(
  tx: Consultas,
  d: DatosIncidencia,
): Promise<{ readonly agenciaId: string; readonly importe: Xaf } | undefined> {
  const { reclamado } = d;
  const abono = (await asientosDe(tx, { operacionId: d.operacionId }))
    .filter((a) => ASIENTOS_RECLAMADOS[reclamado.tipo].includes(a.tipo))
    .filter((a) => reclamado.tipo !== 'entrega' || a.devolucionId === reclamado.devolucionId)
    .flatMap((a) => a.movimientos)
    .find((m) => m.tipoCuenta === 'agente');
  if (abono === undefined) return undefined;
  return { agenciaId: agenciaDe(abono), importe: abono.importe as Xaf };
}

/** Contra qué agencia se abrió, si se apartó algo. */
function agenciaDeLaApertura(previos: readonly AsientoLeido[]): string | undefined {
  const reserva = unAsiento(previos, ['incidencia_abrir'])?.movimientos.find(
    (m) => m.tipoCuenta === 'incidencias_reservadas',
  );
  return reserva === undefined ? undefined : agenciaDe(reserva);
}

async function cuentasDeIncidencia(tx: Consultas, agenciaId: string) {
  const red = await redDeAgencia(tx, agenciaId);
  await bloquearMaster(tx, red.masterId);
  const ids = await idsDeCuentas(tx, {
    unicas: ['ingresos_send', 'devoluciones_pendientes'],
    deAgencia: [
      [agenciaId, 'agente'],
      [agenciaId, 'comision_agencia'],
      [agenciaId, 'incidencias_reservadas'],
    ],
    deMaster: [
      [red.masterId, 'comision_master'],
      [red.masterId, 'master'],
    ],
  });
  // En el orden en que se toman
  const origenes = [
    cuentaDe(ids, `agente:${agenciaId}`),
    cuentaDe(ids, `comision_agencia:${agenciaId}`),
    cuentaDe(ids, `comision_master:${red.masterId}`),
    cuentaDe(ids, `master:${red.masterId}`),
  ] as const;
  const reservadas = cuentaDe(ids, `incidencias_reservadas:${agenciaId}`);
  const cuentas = await bloquearCuentas(tx, ids.values());
  const saldos = origenes.map((id) => {
    const cuenta = cuentas.get(id);
    if (cuenta === undefined) throw new ErrorDelLibro('Cuenta no bloqueada');
    return cuenta.saldo;
  });
  return { ids, origenes, reservadas, saldos };
}

function apartadoDe(tomado: readonly bigint[]): Apartado {
  const [agente = 0n, comisionAgencia = 0n, comisionMaster = 0n, master = 0n] = tomado;
  return {
    agente: agente as Xaf,
    comisionAgencia: comisionAgencia as Xaf,
    comisionMaster: comisionMaster as Xaf,
    master: master as Xaf,
  };
}

async function apartar(
  tx: Consultas,
  d: Pick<DatosIncidencia, 'operacionId' | 'incidenciaId'>,
  tipo: 'incidencia_abrir' | 'incidencia_completar',
  origenes: readonly string[],
  reservadas: string,
  saldos: readonly Xaf[],
  objetivo: Xaf,
): Promise<IncidenciaAbierta> {
  const toma = tomarEnOrden(saldos, objetivo);
  const resultado = await registrar(tx, {
    operacionId: d.operacionId,
    tipo,
    incidenciaId: d.incidenciaId,
    movimientos: [
      ...origenes.map((cuentaId, i) => ({ cuentaId, importe: 0n - (toma.tomado[i] ?? 0n) })),
      { cuentaId: reservadas, importe: toma.total },
    ],
  });
  // Toma como mucho lo que hay: nunca falta saldo
  if (!resultado.ok) throw new ErrorDelLibro('Lo apartado supera un saldo');
  return {
    asientoId: resultado.valor,
    apartado: apartadoDe(toma.tomado),
    tomado: toma.tomado,
    total: toma.total,
    falta: toma.falta,
  };
}

/**
 * agente −x1 · comision_agencia −x2 · comision_master −x3 · master −x4 ·
 * incidencias_reservadas +X, con X ≤ D, cada una hasta su saldo y en ese orden. Nunca toca
 * reembolsos_reservados. Bloquea antes la fila del master. La agencia y D salen del asiento que se
 * reclama: si ese paso no ocurrió, `estado_no_valido`.
 */
export async function abrirIncidencia(
  tx: Consultas,
  d: DatosIncidencia,
): Promise<ResultadoDelLibro<IncidenciaAbierta>> {
  const reclamado = await loReclamado(tx, d);
  if (reclamado === undefined) return fallo('estado_no_valido');
  const { origenes, reservadas, saldos } = await cuentasDeIncidencia(tx, reclamado.agenciaId);
  const previos = await asientosDe(tx, { incidenciaId: d.incidenciaId });
  if (previos.length > 0) return fallo('estado_no_valido');
  return exito(
    await apartar(tx, d, 'incidencia_abrir', origenes, reservadas, saldos, reclamado.importe),
  );
}

export interface IncidenciaResuelta {
  readonly asientoId: string | null;
  /** Lo que se completó al resolver, como mucho una vez. Solo a favor de quien reclama. */
  readonly completado: IncidenciaAbierta | null;
  /** Lo apartado en total, de cada cuenta. */
  readonly apartado: Apartado;
  /** Lo que adelanta Send: la reclamación contra el master, o la pérdida con el de la empresa. */
  readonly poneSend: Xaf;
}

/**
 * Resuelve una incidencia, en la misma transacción que completa lo apartado.
 * - A favor de quien reclama: completa lo apartado una vez y escribe incidencias_reservadas −X ·
 *   ingresos_send −(D−X) · devoluciones_pendientes +D. Nunca falla por saldo.
 * - A favor de la agencia: incidencias_reservadas −X · cada cuenta recupera lo suyo.
 * Lo apartado se lee de los asientos de la incidencia, y la agencia es siempre la de su apertura:
 * si lo reclamado señala a otra, `estado_no_valido`.
 *
 * Repetir la resolución da `estado_no_valido` solo si la primera escribió un asiento. A favor de la
 * agencia y sin nada apartado no lo hay, y el libro no puede saber que ya se resolvió: lo impide el
 * estado de `incidencia`, que comprueba quien llama con su fila bloqueada (fase 07, docs/ESTADO.md).
 */
export async function resolverIncidencia(
  tx: Consultas,
  d: DatosIncidencia & { readonly aFavorDe: 'quien_reclama' | 'agencia' },
): Promise<ResultadoDelLibro<IncidenciaResuelta>> {
  const reclamado = await loReclamado(tx, d);
  if (reclamado === undefined) return fallo('estado_no_valido');
  const abiertaContra = agenciaDeLaApertura(await asientosDe(tx, { incidenciaId: d.incidenciaId }));
  if (abiertaContra !== undefined && abiertaContra !== reclamado.agenciaId) {
    return fallo('estado_no_valido');
  }
  const { importe } = reclamado;
  const { ids, origenes, reservadas, saldos } = await cuentasDeIncidencia(tx, reclamado.agenciaId);
  // Otra vez, ya con las cuentas bloqueadas: pudo resolverse mientras se esperaba
  const previos = await asientosDe(tx, { incidenciaId: d.incidenciaId });
  if (
    previos.some(
      (a) =>
        a.tipo === 'incidencia_a_favor_de_quien_reclama' ||
        a.tipo === 'incidencia_a_favor_de_la_agencia',
    )
  ) {
    return fallo('estado_no_valido');
  }
  const tomadoAntes = origenes.map((cuenta) =>
    previos
      .flatMap((a) => a.movimientos)
      .filter((m) => m.cuentaId === cuenta)
      .reduce((s, m) => s - m.importe, 0n),
  );
  const antes = tomadoAntes.reduce((s, t) => s + t, 0n);
  if (antes > importe) return fallo('estado_no_valido');

  if (d.aFavorDe === 'agencia') {
    const resultado = await registrar(tx, {
      operacionId: d.operacionId,
      tipo: 'incidencia_a_favor_de_la_agencia',
      incidenciaId: d.incidenciaId,
      movimientos: [
        { cuentaId: reservadas, importe: 0n - antes },
        ...origenes.map((cuentaId, i) => ({ cuentaId, importe: tomadoAntes[i] ?? 0n })),
      ],
    });
    if (!resultado.ok) return resultado;
    return exito({
      asientoId: resultado.valor,
      completado: null,
      apartado: apartadoDe(tomadoAntes),
      poneSend: 0n as Xaf,
    });
  }

  const completado = await apartar(
    tx,
    d,
    'incidencia_completar',
    origenes,
    reservadas,
    saldos,
    (importe - antes) as Xaf,
  );
  const total = antes + completado.total;
  const resultado = await registrar(tx, {
    operacionId: d.operacionId,
    tipo: 'incidencia_a_favor_de_quien_reclama',
    incidenciaId: d.incidenciaId,
    movimientos: [
      { cuentaId: reservadas, importe: 0n - total },
      { cuentaId: cuentaDe(ids, 'ingresos_send'), importe: -(importe - total) },
      { cuentaId: cuentaDe(ids, 'devoluciones_pendientes'), importe },
    ],
  });
  if (!resultado.ok) return resultado;
  const completadoDeVerdad = completado.asientoId === null ? null : completado;
  const apartado = apartadoDe(tomadoAntes.map((t, i) => t + (completado.tomado[i] ?? 0n)));
  return exito({
    asientoId: resultado.valor,
    completado: completadoDeVerdad,
    apartado,
    poneSend: (importe - total) as Xaf,
  });
}

// ─── Dinero del master ────────────────────────────────────────────────────────────────────

interface DatosDeImporte {
  readonly operacionId: string;
  readonly importe: Xaf;
}

/** Recarga de master por ingreso, al aceptarla: banco_respaldo −A · master +A */
export async function recargaMasterBanco(
  tx: Consultas,
  d: DatosDeImporte & { readonly masterId: string },
): Promise<ResultadoDelLibro<string>> {
  positivo(d.importe, 'El importe');
  const ids = await idsDeCuentas(tx, {
    unicas: ['banco_respaldo'],
    deMaster: [[d.masterId, 'master']],
  });
  return escribir(tx, {
    operacionId: d.operacionId,
    tipo: 'recarga_master_banco',
    movimientos: [
      { cuentaId: cuentaDe(ids, 'banco_respaldo'), importe: 0n - d.importe },
      { cuentaId: cuentaDe(ids, `master:${d.masterId}`), importe: d.importe },
    ],
  });
}

/** Recarga de la tesorería, al aceptarla: tesoreria_central −A · master de la empresa +A */
export async function recargaTesoreria(
  tx: Consultas,
  d: DatosDeImporte,
): Promise<ResultadoDelLibro<string>> {
  positivo(d.importe, 'El importe');
  const empresa = await masterDeLaEmpresa(tx);
  const ids = await idsDeCuentas(tx, {
    unicas: ['tesoreria_central'],
    deMaster: [[empresa, 'master']],
  });
  return escribir(tx, {
    operacionId: d.operacionId,
    tipo: 'recarga_tesoreria',
    movimientos: [
      { cuentaId: cuentaDe(ids, 'tesoreria_central'), importe: 0n - d.importe },
      { cuentaId: cuentaDe(ids, `master:${empresa}`), importe: d.importe },
    ],
  });
}

/**
 * Anular una recarga de master ya aceptada: su inverso exacto. Si el master ya no tiene el
 * saldo, no escribe nada y responde `saldo_insuficiente`; quien llama crea la alerta.
 */
export async function anularRecargaMaster(
  tx: Consultas,
  operacionId: string,
): Promise<ResultadoDelLibro<string>> {
  return invertirApertura(tx, operacionId, ['recarga_master_banco', 'recarga_tesoreria']);
}

/** Recarga a un punto de venta, al aceptarla: master −A · agente +A. Bloquea al master. */
export async function recargaAgente(
  tx: Consultas,
  d: DatosDeImporte & { readonly agenciaId: string },
): Promise<ResultadoDelLibro<string>> {
  positivo(d.importe, 'El importe');
  const red = await redDeAgencia(tx, d.agenciaId);
  await bloquearMaster(tx, red.masterId);
  const ids = await idsDeCuentas(tx, {
    deMaster: [[red.masterId, 'master']],
    deAgencia: [[d.agenciaId, 'agente']],
  });
  return escribir(tx, {
    operacionId: d.operacionId,
    tipo: 'recarga_agente',
    movimientos: [
      { cuentaId: cuentaDe(ids, `master:${red.masterId}`), importe: 0n - d.importe },
      { cuentaId: cuentaDe(ids, `agente:${d.agenciaId}`), importe: d.importe },
    ],
  });
}

/** Retirada de saldo de un punto de venta: agente −A · master +A, siempre hacia su master. */
export async function retiradaAgente(
  tx: Consultas,
  d: DatosDeImporte & { readonly agenciaId: string },
): Promise<ResultadoDelLibro<string>> {
  positivo(d.importe, 'El importe');
  const red = await redDeAgencia(tx, d.agenciaId);
  const ids = await idsDeCuentas(tx, {
    deMaster: [[red.masterId, 'master']],
    deAgencia: [[d.agenciaId, 'agente']],
  });
  return escribir(tx, {
    operacionId: d.operacionId,
    tipo: 'retirada_agente',
    movimientos: [
      { cuentaId: cuentaDe(ids, `agente:${d.agenciaId}`), importe: 0n - d.importe },
      { cuentaId: cuentaDe(ids, `master:${red.masterId}`), importe: d.importe },
    ],
  });
}

/** Recoger comisión: comision_agencia −A · comision_master de **su** master +A (F26). */
export async function recogidaComision(
  tx: Consultas,
  d: DatosDeImporte & { readonly agenciaId: string },
): Promise<ResultadoDelLibro<string>> {
  positivo(d.importe, 'El importe');
  const red = await redDeAgencia(tx, d.agenciaId);
  const ids = await idsDeCuentas(tx, {
    deMaster: [[red.masterId, 'comision_master']],
    deAgencia: [[d.agenciaId, 'comision_agencia']],
  });
  return escribir(tx, {
    operacionId: d.operacionId,
    tipo: 'recogida_comision',
    movimientos: [
      { cuentaId: cuentaDe(ids, `comision_agencia:${d.agenciaId}`), importe: 0n - d.importe },
      { cuentaId: cuentaDe(ids, `comision_master:${red.masterId}`), importe: d.importe },
    ],
  });
}

/** Comisión a saldo: comision_master −A · master +A */
export async function comisionASaldo(
  tx: Consultas,
  d: DatosDeImporte & { readonly masterId: string },
): Promise<ResultadoDelLibro<string>> {
  positivo(d.importe, 'El importe');
  const ids = await idsDeCuentas(tx, {
    deMaster: [
      [d.masterId, 'comision_master'],
      [d.masterId, 'master'],
    ],
  });
  return escribir(tx, {
    operacionId: d.operacionId,
    tipo: 'comision_a_saldo',
    movimientos: [
      { cuentaId: cuentaDe(ids, `comision_master:${d.masterId}`), importe: 0n - d.importe },
      { cuentaId: cuentaDe(ids, `master:${d.masterId}`), importe: d.importe },
    ],
  });
}

/** El tipo de una operación fija de qué cuenta sale su dinero. */
async function esSuOrigen(
  tx: Consultas,
  operacionId: string,
  cuenta: TipoDeCuenta,
): Promise<boolean> {
  const { rows } = await tx.execute<{ tipo: string }>(
    sql`SELECT tipo FROM operacion WHERE id = ${operacionId}`,
  );
  return ORIGEN_DE_SALIDA.get(rows[0]?.tipo ?? '') === cuenta;
}

// ─── Reembolsos ───────────────────────────────────────────────────────────────────────────

/**
 * Reembolso o cobro de comisión, al pedirlo: master o comision_master −A ·
 * reembolsos_reservados +A, siempre del mismo master. Bloquea antes su fila. Un reembolso sale
 * del saldo y un cobro de comisión, de la comisión: con otro origen, `estado_no_valido`.
 */
export async function reembolsoPeticion(
  tx: Consultas,
  d: DatosDeImporte & { readonly masterId: string; readonly origen: 'saldo' | 'comision' },
): Promise<ResultadoDelLibro<string>> {
  positivo(d.importe, 'El importe');
  const tipoOrigen = d.origen === 'saldo' ? 'master' : 'comision_master';
  if (!(await esSuOrigen(tx, d.operacionId, tipoOrigen))) return fallo('estado_no_valido');
  await bloquearMaster(tx, d.masterId);
  const ids = await idsDeCuentas(tx, {
    deMaster: [
      [d.masterId, tipoOrigen],
      [d.masterId, 'reembolsos_reservados'],
    ],
  });
  return escribir(tx, {
    operacionId: d.operacionId,
    tipo: 'reembolso_peticion',
    movimientos: [
      { cuentaId: cuentaDe(ids, `${tipoOrigen}:${d.masterId}`), importe: 0n - d.importe },
      { cuentaId: cuentaDe(ids, `reembolsos_reservados:${d.masterId}`), importe: d.importe },
    ],
  });
}

/** Lo que reservó la petición de una salida, en la cuenta de reserva. */
async function reservado(
  tx: Consultas,
  operacionId: string,
  tipoPeticion: 'reembolso_peticion' | 'salida_central_peticion',
  tipoReserva: 'reembolsos_reservados' | 'salidas_reservadas',
): Promise<{
  readonly asientos: readonly AsientoLeido[];
  readonly peticion: AsientoLeido;
  readonly importe: bigint;
}> {
  const asientos = await asientosDe(tx, { operacionId });
  const peticion = unAsiento(asientos, [tipoPeticion]);
  if (peticion === undefined) throw new ErrorDelLibro('La salida no tiene su petición');
  return { asientos, peticion, importe: importeEn(peticion, tipoReserva) };
}

/**
 * Reembolso, al aprobarlo: reembolsos_reservados −A · banco_respaldo +A, con lo reservado al
 * pedirlo. Nunca falla por saldo. Una sola vez, y no tras el inverso.
 */
export async function reembolsoAprobacion(
  tx: Consultas,
  operacionId: string,
): Promise<ResultadoDelLibro<string>> {
  const { asientos, peticion, importe } = await reservado(
    tx,
    operacionId,
    'reembolso_peticion',
    'reembolsos_reservados',
  );
  if (asientos.some((a) => a.tipo === 'reembolso_aprobacion' || a.tipo === 'inverso')) {
    return fallo('estado_no_valido');
  }
  const reserva = peticion.movimientos.find((m) => m.tipoCuenta === 'reembolsos_reservados');
  if (reserva === undefined) throw new ErrorDelLibro('La petición no reservó nada');
  const ids = await idsDeCuentas(tx, { unicas: ['banco_respaldo'] });
  return escribir(tx, {
    operacionId,
    tipo: 'reembolso_aprobacion',
    movimientos: [
      { cuentaId: reserva.cuentaId, importe: 0n - importe },
      { cuentaId: cuentaDe(ids, 'banco_respaldo'), importe },
    ],
  });
}

/** Reembolso rechazado o anulado: inverso exacto de la petición, vuelve a su origen. */
export async function reembolsoRechazo(
  tx: Consultas,
  operacionId: string,
): Promise<ResultadoDelLibro<string>> {
  return invertirApertura(tx, operacionId, ['reembolso_peticion']);
}

// ─── Banco y tesorería ────────────────────────────────────────────────────────────────────

/**
 * Transferencia devuelta, al confirmarla: banco_respaldo −A · la cuenta de origen de la salida
 * +A, con el importe exacto que salió. Si el origen era del master y está de baja (con su fila
 * bloqueada), va a su fondos_por_devolver. Una sola vez por salida.
 */
export async function transferenciaDevuelta(
  tx: Consultas,
  operacionId: string,
): Promise<ResultadoDelLibro<string>> {
  const asientos = await asientosDe(tx, { operacionId });
  if (asientos.some((a) => a.tipo === 'transferencia_devuelta')) return fallo('estado_no_valido');
  const transferencia = unAsiento(asientos, [
    'reembolso_aprobacion',
    'salida_central_transferencia',
  ]);
  const peticion = unAsiento(asientos, ['reembolso_peticion', 'salida_central_peticion']);
  if (transferencia === undefined || peticion === undefined) {
    throw new ErrorDelLibro('No hay transferencia que devolver');
  }
  const origen = peticion.movimientos.find((m) => m.importe < 0n);
  if (origen === undefined) throw new ErrorDelLibro('La petición no tiene origen');
  const importe = -origen.importe;

  let destino = origen.cuentaId;
  if (['master', 'comision_master', 'fondos_por_devolver'].includes(origen.tipoCuenta)) {
    const cuentas = await tx.execute<{ master_id: string }>(
      sql`SELECT master_id FROM cuenta WHERE id = ${origen.cuentaId}`,
    );
    const masterId = cuentas.rows[0]?.master_id;
    if (masterId === undefined) throw new ErrorDelLibro('La cuenta de origen no tiene master');
    const master = await bloquearMaster(tx, masterId);
    if (master.estado === 'desactivada') {
      const ids = await idsDeCuentas(tx, { deMaster: [[masterId, 'fondos_por_devolver']] });
      destino = cuentaDe(ids, `fondos_por_devolver:${masterId}`);
    }
  }
  const ids = await idsDeCuentas(tx, { unicas: ['banco_respaldo'] });
  return escribir(tx, {
    operacionId,
    tipo: 'transferencia_devuelta',
    movimientos: [
      { cuentaId: cuentaDe(ids, 'banco_respaldo'), importe: 0n - importe },
      { cuentaId: destino, importe },
    ],
  });
}

export type OrigenDeCompensacion =
  | { readonly cuenta: 'master' | 'comision_master' | 'fondos_por_devolver' }
  | { readonly cuenta: 'agente' | 'comision_agencia'; readonly agenciaId: string };

/**
 * Compensación de una reclamación, al confirmarla: origen −X · ingresos_send +X. El origen es del
 * master reclamado o de un punto de venta de su red, nunca de otra. Si no alcanza, no escribe
 * nada. Bloquea antes la fila del master.
 */
export async function compensacionReclamacion(
  tx: Consultas,
  d: DatosDeImporte & { readonly masterId: string; readonly origen: OrigenDeCompensacion },
): Promise<ResultadoDelLibro<string>> {
  positivo(d.importe, 'El importe');
  const master = await bloquearMaster(tx, d.masterId);
  if (master.esEmpresa) throw new ErrorDelLibro('No hay reclamaciones contra la empresa');
  let clave: string;
  let ids: Map<string, string>;
  if ('agenciaId' in d.origen) {
    const red = await redDeAgencia(tx, d.origen.agenciaId);
    if (red.masterId !== d.masterId) {
      throw new ErrorDelLibro('La agencia no es de la red del master reclamado');
    }
    clave = `${d.origen.cuenta}:${d.origen.agenciaId}`;
    ids = await idsDeCuentas(tx, {
      unicas: ['ingresos_send'],
      deAgencia: [[d.origen.agenciaId, d.origen.cuenta]],
    });
  } else {
    clave = `${d.origen.cuenta}:${d.masterId}`;
    ids = await idsDeCuentas(tx, {
      unicas: ['ingresos_send'],
      deMaster: [[d.masterId, d.origen.cuenta]],
    });
  }
  return escribir(tx, {
    operacionId: d.operacionId,
    tipo: 'compensacion_reclamacion',
    movimientos: [
      { cuentaId: cuentaDe(ids, clave), importe: 0n - d.importe },
      { cuentaId: cuentaDe(ids, 'ingresos_send'), importe: d.importe },
    ],
  });
}

/** ingresos_send solo baja hasta su saldo para reinvertir o retirar, aunque admita negativos. */
async function hastaLasGanancias(
  tx: Consultas,
  ids: ReadonlyMap<string, string>,
  importe: bigint,
): Promise<boolean> {
  const cuentas = await bloquearCuentas(tx, ids.values());
  const ingresos = cuentas.get(cuentaDe(ids, 'ingresos_send'));
  return ingresos !== undefined && ingresos.saldo >= importe;
}

/** Reinversión, al confirmarla: ingresos_send −A · tesoreria_central +A, hasta las ganancias. */
export async function reinversion(
  tx: Consultas,
  d: DatosDeImporte,
): Promise<ResultadoDelLibro<string>> {
  positivo(d.importe, 'El importe');
  const ids = await idsDeCuentas(tx, { unicas: ['ingresos_send', 'tesoreria_central'] });
  if (!(await hastaLasGanancias(tx, ids, d.importe))) return fallo('saldo_insuficiente');
  return escribir(tx, {
    operacionId: d.operacionId,
    tipo: 'reinversion',
    movimientos: [
      { cuentaId: cuentaDe(ids, 'ingresos_send'), importe: 0n - d.importe },
      { cuentaId: cuentaDe(ids, 'tesoreria_central'), importe: d.importe },
    ],
  });
}

/** Aportación de capital, al verificarla: banco_respaldo −A · tesoreria_central +A */
export async function aportacionCapital(
  tx: Consultas,
  d: DatosDeImporte,
): Promise<ResultadoDelLibro<string>> {
  positivo(d.importe, 'El importe');
  const ids = await idsDeCuentas(tx, { unicas: ['banco_respaldo', 'tesoreria_central'] });
  return escribir(tx, {
    operacionId: d.operacionId,
    tipo: 'aportacion_capital',
    movimientos: [
      { cuentaId: cuentaDe(ids, 'banco_respaldo'), importe: 0n - d.importe },
      { cuentaId: cuentaDe(ids, 'tesoreria_central'), importe: d.importe },
    ],
  });
}

export type OrigenDeSalida =
  | { readonly cuenta: 'ingresos_send' | 'iva_por_pagar' | 'tesoreria_central' }
  | { readonly cuenta: 'fondos_por_devolver'; readonly masterId: string };

/**
 * Salida de la central, al pedirla: origen −A · salidas_reservadas +A. Las ganancias, solo hasta
 * su saldo. Desde fondos_por_devolver, bloquea antes la fila de su master. El tipo de la operación
 * fija el origen: con otro, `estado_no_valido`.
 */
export async function salidaCentralPeticion(
  tx: Consultas,
  d: DatosDeImporte & { readonly origen: OrigenDeSalida },
): Promise<ResultadoDelLibro<string>> {
  positivo(d.importe, 'El importe');
  if (!(await esSuOrigen(tx, d.operacionId, d.origen.cuenta))) return fallo('estado_no_valido');
  let clave: string;
  let ids: Map<string, string>;
  if (d.origen.cuenta === 'fondos_por_devolver') {
    await bloquearMaster(tx, d.origen.masterId);
    clave = `fondos_por_devolver:${d.origen.masterId}`;
    ids = await idsDeCuentas(tx, {
      unicas: ['salidas_reservadas'],
      deMaster: [[d.origen.masterId, 'fondos_por_devolver']],
    });
  } else {
    clave = d.origen.cuenta;
    ids = await idsDeCuentas(tx, { unicas: ['salidas_reservadas', d.origen.cuenta] });
    if (d.origen.cuenta === 'ingresos_send' && !(await hastaLasGanancias(tx, ids, d.importe))) {
      return fallo('saldo_insuficiente');
    }
  }
  return escribir(tx, {
    operacionId: d.operacionId,
    tipo: 'salida_central_peticion',
    movimientos: [
      { cuentaId: cuentaDe(ids, clave), importe: 0n - d.importe },
      { cuentaId: cuentaDe(ids, 'salidas_reservadas'), importe: d.importe },
    ],
  });
}

/** Salida de la central, al registrar la transferencia: salidas_reservadas −A · banco_respaldo +A */
export async function salidaCentralTransferencia(
  tx: Consultas,
  operacionId: string,
): Promise<ResultadoDelLibro<string>> {
  const { asientos, importe } = await reservado(
    tx,
    operacionId,
    'salida_central_peticion',
    'salidas_reservadas',
  );
  if (asientos.some((a) => a.tipo === 'salida_central_transferencia' || a.tipo === 'inverso')) {
    return fallo('estado_no_valido');
  }
  const ids = await idsDeCuentas(tx, { unicas: ['salidas_reservadas', 'banco_respaldo'] });
  return escribir(tx, {
    operacionId,
    tipo: 'salida_central_transferencia',
    movimientos: [
      { cuentaId: cuentaDe(ids, 'salidas_reservadas'), importe: 0n - importe },
      { cuentaId: cuentaDe(ids, 'banco_respaldo'), importe },
    ],
  });
}

/** Salida de la central rechazada o caducada: inverso exacto de la petición. */
export async function salidaCentralRechazo(
  tx: Consultas,
  operacionId: string,
): Promise<ResultadoDelLibro<string>> {
  return invertirApertura(tx, operacionId, ['salida_central_peticion']);
}
