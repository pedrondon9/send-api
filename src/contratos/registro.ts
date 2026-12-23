import { z } from 'zod';

/**
 * Esquemas con nombre: los que el contrato publica en `components.schemas`. El orden en que se
 * registran es el orden del archivo exportado.
 */
const esquemasConNombre = new Map<string, z.ZodType>();
const nombreDeEsquema = new Map<z.ZodType, string>();

export function registrar(esquema: z.ZodType, nombre: string): void {
  if (esquemasConNombre.has(nombre)) throw new Error(`Esquema repetido: ${nombre}`);
  if (nombreDeEsquema.has(esquema)) throw new Error(`El esquema ${nombre} ya tiene nombre`);
  esquemasConNombre.set(nombre, esquema);
  nombreDeEsquema.set(esquema, nombre);
}

export function esquemasRegistrados(): ReadonlyMap<string, z.ZodType> {
  return esquemasConNombre;
}

export function nombreDe(esquema: z.ZodType): string | undefined {
  return nombreDeEsquema.get(esquema);
}

/** Fecha y hora ISO 8601 en UTC, con `Z`. */
export function fechaHora() {
  return z.iso.datetime();
}

/** Día, `AAAA-MM-DD`. */
export function fecha() {
  return z.iso.date();
}

export function uuid() {
  return z.uuid();
}

/** Archivo de un formulario `multipart/form-data`. Lo comprueba el módulo que lo recibe. */
export function archivo() {
  return z.file();
}
