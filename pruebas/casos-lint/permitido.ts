import { randomInt } from 'node:crypto';
import { z } from 'zod';

export const codigo = randomInt(10);
export const importe = 5n;
export interface Tarifa {
  saldo: bigint;
  importe: string;
  comisionPuntosBasicos: number;
  saldoVersion: number;
}
export function sumarComision(importeInicial: bigint, comision: bigint): bigint {
  return importeInicial + comision;
}
export const esquema = z.object({ importe: z.string(), intentos: z.number() });
