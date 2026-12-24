import type { Request } from 'express';

/** IP de quien llama. Detrás de un proxy de confianza, la que indica él (`trust proxy`). */
export function ipDe(peticion: Request): string {
  const ip = peticion.ip ?? '0.0.0.0';
  return ip.startsWith('::ffff:') && ip.includes('.') ? ip.slice(7) : ip;
}

/**
 * Con qué se cuentan los fallos de una IP. En IPv6, su red /64: un solo equipo tiene millones de
 * direcciones dentro de ella.
 */
export function redDeIp(ip: string): string {
  if (!ip.includes(':')) return ip;
  const [inicio = '', fin] = ip.split('%')[0]?.split('::') ?? [];
  const antes = inicio === '' ? [] : inicio.split(':');
  const despues = fin === undefined || fin === '' ? [] : fin.split(':');
  const ceros = fin === undefined ? 0 : Math.max(0, 8 - antes.length - despues.length);
  const grupos = [...antes, ...Array<string>(ceros).fill('0'), ...despues];
  return `${grupos
    .slice(0, 4)
    .map((g) => Number.parseInt(g, 16).toString(16))
    .join(':')}::/64`;
}
