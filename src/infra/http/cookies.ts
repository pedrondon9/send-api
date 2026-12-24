import type { Request, Response } from 'express';

/**
 * Las tres cookies de la API. `__Host-` obliga al navegador a aceptarlas solo con `Secure`, sin
 * dominio y con `Path=/`: otro subdominio no puede ponerlas ni leerlas.
 */
export const COOKIES = {
  sesion: '__Host-sesion',
  entrada: '__Host-entrada',
  dispositivo: '__Host-dispositivo',
} as const;
export type Cookie = keyof typeof COOKIES;

const OPCIONES = { httpOnly: true, secure: true, sameSite: 'strict', path: '/' } as const;

export function leerCookie(peticion: Request, cookie: Cookie): string | undefined {
  const prefijo = `${COOKIES[cookie]}=`;
  const valor = (peticion.headers.cookie ?? '')
    .split(';')
    .map((parte) => parte.trim())
    .find((parte) => parte.startsWith(prefijo))
    ?.slice(prefijo.length);
  // Solo lo que esta API ha podido poner
  return valor !== undefined && /^[A-Za-z0-9_-]{43}$/.test(valor) ? valor : undefined;
}

export function ponerCookie(
  peticion: Request,
  cookie: Cookie,
  token: string,
  segundos: number,
): void {
  respuestaDe(peticion).cookie(COOKIES[cookie], token, { ...OPCIONES, maxAge: segundos * 1000 });
}

export function quitarCookie(peticion: Request, cookie: Cookie): void {
  respuestaDe(peticion).clearCookie(COOKIES[cookie], OPCIONES);
}

function respuestaDe(peticion: Request): Response {
  if (peticion.res === undefined) throw new Error('La petición no tiene respuesta');
  return peticion.res;
}
