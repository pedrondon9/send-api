/**
 * Reglas de los intentos fallidos (docs/06 y decisión 74). Puras: reciben el estado y la hora, y
 * devuelven el estado siguiente. Quien las usa lo guarda con la fila bloqueada.
 */
export interface Contador {
  readonly fallos: number;
  readonly desde: Date;
  readonly ultimoFallo: Date;
  /** Hasta cuándo no se comprueba nada: por una espera o por un bloqueo. */
  readonly esperaHasta: Date | null;
  /** Bloqueos seguidos, para duplicar el siguiente. */
  readonly bloqueos: number;
  readonly finBloqueo: Date | null;
}

export interface Reglas {
  /** Cuenta por ventana en vez de por fallos seguidos (IP). */
  readonly ventanaS?: number;
  /** Desde qué fallo hay espera: 1 segundo, que se duplica. */
  readonly esperaDesde?: number;
  /** Fallos seguidos que bloquean, y cuánto dura el primer bloqueo. */
  readonly bloqueoEn?: number;
  readonly bloqueoS?: number;
}

const ESPERA_MAXIMA_S = 900;
const BLOQUEO_MAXIMO_S = 86_400;
const OLVIDO_S = 86_400;

const mas = (fecha: Date, segundos: number): Date => new Date(fecha.getTime() + segundos * 1000);
const mayor = (a: Date, b: Date | null): Date => (b !== null && b > a ? b : a);
/** `base · 2^veces`, sin pasar del máximo. */
const duplicar = (base: number, veces: number, maximo: number): number =>
  Math.min(base * 2 ** Math.min(veces, 30), maximo);

export function enEspera(contador: Contador, ahora: Date): boolean {
  return contador.esperaHasta !== null && contador.esperaHasta > ahora;
}

/** Apunta un fallo. Solo se llama si no está en espera. */
export function apuntarFallo(
  contador: Contador | undefined,
  reglas: Reglas,
  ahora: Date,
): { readonly contador: Contador; readonly bloqueado: boolean } {
  let c: Contador = contador ?? {
    fallos: 0,
    desde: ahora,
    ultimoFallo: ahora,
    esperaHasta: null,
    bloqueos: 0,
    finBloqueo: null,
  };
  // Tras 24 horas sin fallos desde el fin del último bloqueo, el siguiente vuelve a durar lo mínimo
  if (c.bloqueos > 0 && mas(mayor(c.ultimoFallo, c.finBloqueo), OLVIDO_S) <= ahora) {
    c = { ...c, bloqueos: 0, finBloqueo: null };
  }
  if (reglas.ventanaS !== undefined) {
    if (mas(c.desde, reglas.ventanaS) <= ahora) c = { ...c, fallos: 0, desde: ahora };
  } else if (reglas.bloqueoEn === undefined && mas(c.ultimoFallo, OLVIDO_S) <= ahora) {
    c = { ...c, fallos: 0 };
  }

  const fallos = c.fallos + 1;
  const base = { ...c, fallos, ultimoFallo: ahora, esperaHasta: null };
  if (reglas.bloqueoEn !== undefined && fallos >= reglas.bloqueoEn) {
    const fin = mas(ahora, duplicar(reglas.bloqueoS ?? 900, c.bloqueos, BLOQUEO_MAXIMO_S));
    // El contador empieza de cero al acabar el bloqueo
    return {
      contador: { ...base, fallos: 0, esperaHasta: fin, bloqueos: c.bloqueos + 1, finBloqueo: fin },
      bloqueado: true,
    };
  }
  if (reglas.esperaDesde !== undefined && fallos >= reglas.esperaDesde) {
    const espera = duplicar(1, fallos - reglas.esperaDesde, ESPERA_MAXIMA_S);
    return { contador: { ...base, esperaHasta: mas(ahora, espera) }, bloqueado: false };
  }
  return { contador: base, bloqueado: false };
}
