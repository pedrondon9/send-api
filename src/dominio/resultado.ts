/** Resultado de una operación de dominio que puede no proceder, sin lanzar excepciones. */
export type Resultado<T, M> = { readonly ok: true; readonly valor: T } | Fallo<M>;

export interface Fallo<M> {
  readonly ok: false;
  readonly motivo: M;
}

export function exito<T>(valor: T): { readonly ok: true; readonly valor: T } {
  return { ok: true, valor };
}

export function fallo<M>(motivo: M): Fallo<M> {
  return { ok: false, motivo };
}
