import { esPuntosBasicos, PUNTOS_BASICOS_TOTAL } from '../dinero/porcentajes.js';
import { XAF_MAXIMO, type Xaf } from '../dinero/xaf.js';
import { exito, fallo, type Resultado } from '../resultado.js';
import { repartirEnvio } from './calculo.js';
import type { Tarifa, TarifaSinValidar } from './tarifa.js';

export type MotivoErrorDeTarifa =
  | 'negativo'
  | 'no_positivo'
  | 'fuera_de_rango'
  | 'porcentaje_no_valido'
  | 'sin_tramos'
  | 'tramos_no_crecientes'
  | 'primer_tramo_bajo_minimo'
  | 'porcentajes_superan_100'
  /** El importe más alto del tramo más su comisión no cabe en el rango de `Xaf`. */
  | 'suma_fuera_de_rango';

export interface ErrorDeTarifa {
  /** Ruta del campo, como `tramos[2].hasta` o `capitalPropio`. */
  readonly campo: string;
  readonly motivo: MotivoErrorDeTarifa;
}

/** No bloquea la aprobación. */
export interface AvisoDeTarifa {
  readonly campo: string;
  readonly motivo: 'send_no_cubre_sms';
}

export interface TarifaValidada {
  readonly tarifa: Tarifa;
  readonly avisos: readonly AvisoDeTarifa[];
}

/**
 * Valida una versión de tarifa y devuelve todos los errores a la vez. Reglas de `docs/02`,
 * «Versiones»: tramos crecientes, importes enteros no negativos, porcentajes de 0 a 100 %, y
 * en cada operación la suma de las partes de agente y el IVA no supera la comisión.
 */
export function validarTarifa(
  sinValidar: TarifaSinValidar,
): Resultado<TarifaValidada, readonly ErrorDeTarifa[]> {
  const errores: ErrorDeTarifa[] = [];
  const error = (campo: string, motivo: MotivoErrorDeTarifa) => errores.push({ campo, motivo });

  const cantidad = (campo: string, valor: bigint, minimo: 0n | 1n) => {
    if (valor < minimo) error(campo, minimo === 0n ? 'negativo' : 'no_positivo');
    else if (valor > XAF_MAXIMO) error(campo, 'fuera_de_rango');
  };
  const porcentaje = (campo: string, valor: number) => {
    if (!esPuntosBasicos(valor)) error(campo, 'porcentaje_no_valido');
  };
  /** Solo se suma si cada parte es válida: si no, el error ya está en la parte. */
  const sumaHasta100 = (campo: string, partes: readonly number[]) => {
    if (!partes.every(esPuntosBasicos)) return;
    if (partes.reduce((a, b) => a + b, 0) > PUNTOS_BASICOS_TOTAL) {
      error(campo, 'porcentajes_superan_100');
    }
  };

  const t = sinValidar;
  cantidad('importeMinimo', t.importeMinimo, 1n);
  cantidad('redondeoApp', t.redondeoApp, 1n);
  cantidad('costeSmsPorEnvio', t.costeSmsPorEnvio, 0n);

  if (t.tramos.length === 0) error('tramos', 'sin_tramos');
  t.tramos.forEach((tramo, i) => {
    cantidad(`tramos[${String(i)}].hasta`, tramo.hasta, 0n);
    cantidad(`tramos[${String(i)}].comisionAgencia`, tramo.comisionAgencia, 0n);
    cantidad(`tramos[${String(i)}].comisionApp`, tramo.comisionApp, 0n);
    // calcularEnvio suma importe y comisión: los dos deben caber juntos en el rango
    const comisionMayor =
      tramo.comisionAgencia > tramo.comisionApp ? tramo.comisionAgencia : tramo.comisionApp;
    const cantidadesValidas = [tramo.hasta, tramo.comisionAgencia, tramo.comisionApp].every(
      (c) => c >= 0n && c <= XAF_MAXIMO,
    );
    if (cantidadesValidas && tramo.hasta + comisionMayor > XAF_MAXIMO) {
      error(`tramos[${String(i)}]`, 'suma_fuera_de_rango');
    }
    const anterior = t.tramos[i - 1];
    if (anterior !== undefined && tramo.hasta <= anterior.hasta) {
      error(`tramos[${String(i)}].hasta`, 'tramos_no_crecientes');
    }
  });
  const primero = t.tramos[0];
  if (primero !== undefined && primero.hasta < t.importeMinimo) {
    error('tramos[0].hasta', 'primer_tramo_bajo_minimo');
  }

  const { capitalPropio, monedero } = t;
  porcentaje('porcentajeAppSobreAgencia', t.porcentajeAppSobreAgencia);
  porcentaje('porcentajeIva', t.porcentajeIva);
  porcentaje('porcentajePagoDeEnvioApp', t.porcentajePagoDeEnvioApp);
  porcentaje('capitalPropio.porcentajeEnvia', capitalPropio.porcentajeEnvia);
  porcentaje('capitalPropio.porcentajePaga', capitalPropio.porcentajePaga);
  for (const tipo of ['recarga', 'retiro'] as const) {
    porcentaje(`monedero.${tipo}.porcentajeCliente`, monedero[tipo].porcentajeCliente);
    porcentaje(`monedero.${tipo}.porcentajeAgente`, monedero[tipo].porcentajeAgente);
    sumaHasta100(`monedero.${tipo}`, [monedero[tipo].porcentajeAgente, t.porcentajeIva]);
  }
  sumaHasta100('capitalPropio', [
    capitalPropio.porcentajeEnvia,
    capitalPropio.porcentajePaga,
    t.porcentajeIva,
  ]);
  sumaHasta100('porcentajePagoDeEnvioApp', [t.porcentajePagoDeEnvioApp, t.porcentajeIva]);

  if (errores.length > 0) return fallo(errores);
  const tarifa = copiaCongelada(sinValidar);
  return exito({ tarifa, avisos: avisosDeSms(tarifa) });
}

/**
 * Copia sin referencias a la tarifa recibida, para que nadie la cambie después de validarla.
 * Todas las cantidades y porcentajes ya están comprobados.
 */
function copiaCongelada(t: TarifaSinValidar): Tarifa {
  const copia: TarifaSinValidar = {
    importeMinimo: t.importeMinimo,
    tramos: Object.freeze(t.tramos.map((tramo) => Object.freeze({ ...tramo }))),
    porcentajeAppSobreAgencia: t.porcentajeAppSobreAgencia,
    redondeoApp: t.redondeoApp,
    porcentajeIva: t.porcentajeIva,
    porcentajePagoDeEnvioApp: t.porcentajePagoDeEnvioApp,
    capitalPropio: Object.freeze({ ...t.capitalPropio }),
    monedero: Object.freeze({
      recarga: Object.freeze({ ...t.monedero.recarga }),
      retiro: Object.freeze({ ...t.monedero.retiro }),
    }),
    costeSmsPorEnvio: t.costeSmsPorEnvio,
  };
  return Object.freeze(copia) as unknown as Tarifa;
}

/** Lo que queda para Send en el peor caso, con los masters `capital_propio`, frente al SMS. */
function avisosDeSms(tarifa: Tarifa): AvisoDeTarifa[] {
  const avisos: AvisoDeTarifa[] = [];
  const revisar = (campo: string, send: Xaf) => {
    if (send < tarifa.costeSmsPorEnvio) avisos.push({ campo, motivo: 'send_no_cubre_sms' });
  };
  tarifa.tramos.forEach((tramo, i) => {
    const agencia = repartirEnvio(tarifa, tramo.comisionAgencia, {
      canal: 'agencia',
      envia: 'capital_propio',
      paga: 'capital_propio',
    });
    revisar(`tramos[${String(i)}].comisionAgencia`, agencia.send);
    const app = repartirEnvio(tarifa, tramo.comisionApp, { canal: 'app', paga: 'capital_propio' });
    revisar(`tramos[${String(i)}].comisionApp`, app.send);
  });
  return avisos;
}
