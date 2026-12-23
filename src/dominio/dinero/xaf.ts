import { exito, fallo, type Resultado } from '../resultado.js';

declare const marcaXaf: unique symbol;

/**
 * Cantidad entera de francos CFA (XAF). Puede ser negativa: el libro la necesita.
 * Un importe de operación o una comisión se crean con sus constructores estrictos.
 */
export type Xaf = bigint & { readonly [marcaXaf]: true };

/** Límites de `bigint` en PostgreSQL. */
export const XAF_MAXIMO = 9_223_372_036_854_775_807n;
export const XAF_MINIMO = -9_223_372_036_854_775_808n;

export const XAF_CERO = 0n as Xaf;

export type MotivoXafNoValido = 'no_es_entero' | 'fuera_de_rango' | 'negativo' | 'cero';

// Solo dígitos, con signo menos opcional y sin ceros a la izquierda. Rechaza «-0», «+5»,
// «1.000», «1,5», «1e3», espacios y texto vacío.
const ENTERO_DECIMAL = /^(0|-?[1-9][0-9]*)$/;

/** Crea un `Xaf` desde un `bigint`. Falla fuera del rango de PostgreSQL. */
export function xaf(valor: bigint): Resultado<Xaf, MotivoXafNoValido> {
  if (valor > XAF_MAXIMO || valor < XAF_MINIMO) return fallo('fuera_de_rango');
  return exito(valor as Xaf);
}

/** El más largo que cabe en el rango: «-9223372036854775808». */
const LONGITUD_MAXIMA = 20;

/**
 * Texto decimal con signo, como llega en JSON. Un texto más largo que cualquier valor del rango se
 * rechaza antes de convertirlo, sin depender del límite del cuerpo de la petición.
 */
export function xafDesdeTexto(texto: string): Resultado<Xaf, MotivoXafNoValido> {
  if (texto.length > LONGITUD_MAXIMA) {
    return fallo(ENTERO_DECIMAL.test(texto) ? 'fuera_de_rango' : 'no_es_entero');
  }
  if (!ENTERO_DECIMAL.test(texto)) return fallo('no_es_entero');
  return xaf(BigInt(texto));
}

/** Cantidad que no puede ser negativa, como una comisión o un saldo disponible. */
export function xafNoNegativoDesdeTexto(texto: string): Resultado<Xaf, MotivoXafNoValido> {
  const resultado = xafDesdeTexto(texto);
  if (resultado.ok && resultado.valor < 0n) return fallo('negativo');
  return resultado;
}

/** Importe de una operación de dinero: nunca negativo ni 0. */
export function importeDesdeTexto(texto: string): Resultado<Xaf, MotivoXafNoValido> {
  const resultado = xafNoNegativoDesdeTexto(texto);
  if (resultado.ok && resultado.valor === 0n) return fallo('cero');
  return resultado;
}

function dentroDeRango(valor: bigint): Xaf {
  const resultado = xaf(valor);
  if (!resultado.ok) throw new RangeError('La cantidad sale del rango de XAF');
  return resultado.valor;
}

export function sumar(a: Xaf, b: Xaf): Xaf {
  return dentroDeRango(a + b);
}

export function restar(a: Xaf, b: Xaf): Xaf {
  return dentroDeRango(a - b);
}

export function comparar(a: Xaf, b: Xaf): -1 | 0 | 1 {
  if (a < b) return -1;
  return a > b ? 1 : 0;
}

export function menor(a: Xaf, b: Xaf): Xaf {
  return a < b ? a : b;
}

/** `100.000 XAF`, con punto de miles. */
export function formatear(cantidad: Xaf): string {
  const valor: bigint = cantidad;
  const signo = valor < 0n ? '-' : '';
  const digitos = (valor < 0n ? -valor : valor).toString();
  return `${signo}${digitos.replace(/\B(?=(\d{3})+$)/g, '.')} XAF`;
}
