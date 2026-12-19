// Cada línea marcada debe dar el error indicado. Lo comprueba pruebas/unitarias/lint.prueba.ts
import { z } from 'zod';

export const a = Math.random(); // azar
export const { random } = Math; // azar
export const b = globalThis.Math.random(); // azar

export const importe = 5; // importe
export interface Cuenta {
  saldoDisponible: number; // importe
  comisiones: number[]; // importe
  ganancia?: number | null; // importe
}
export function calcularComision(): number { // importe
  return 1;
}
export function cobrar(importeTotal: number): void { // importe
  void importeTotal;
}
export class Caja {
  constructor(private readonly efectivo: number) {} // importe
  ver(): string {
    return String(this.efectivo);
  }
}
export const esquema = z.object({
  importe: z.number(), // importe
  saldo: z.coerce.number().int().optional(), // importe
});
export const convertir = (c: { importe: bigint }) => Number(c.importe); // importe
export const masUno = (c: { saldo: string }) => +c.saldo; // importe
