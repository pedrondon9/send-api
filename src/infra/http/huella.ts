import type { DefinicionDeRuta } from '../../contratos/ruta.js';
import { resumir } from '../cifrado/resumen.js';

/** No distinguen una petición de otra: se corrigen y se repite con la misma clave (docs/03). */
const SECRETOS = new Set(['actual', 'codigo', 'contrasena', 'pin', 'pinActual', 'secreto']);

/** Rutas en las que uno de esos campos es el valor NUEVO: cambiarlo es pedir otra cosa. */
const VALORES_NUEVOS: Readonly<Record<string, readonly string[]>> = {
  cambiarPin: ['pin'],
  recuperarPin: ['pin'],
};

/** JSON con los campos en orden, para que el orden del cliente no cambie la huella. */
function canonico(valor: unknown): string {
  if (Array.isArray(valor)) return `[${valor.map(canonico).join(',')}]`;
  if (typeof valor === 'object' && valor !== null) {
    const campos = Object.entries(valor)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : 1));
    return `{${campos.map(([k, v]) => `${JSON.stringify(k)}:${canonico(v)}`).join(',')}}`;
  }
  return JSON.stringify(valor);
}

/**
 * Huella de una petición con `Idempotency-Key`: método, camino y cuerpo, sin los secretos con los
 * que se confirma. Es un HMAC: un PIN o una contraseña nuevos no se pueden sacar de ella.
 */
export function huellaDe(
  clave: Buffer,
  ruta: DefinicionDeRuta,
  camino: string,
  cuerpo: unknown,
): string {
  const nuevos = VALORES_NUEVOS[ruta.id] ?? [];
  const visible =
    typeof cuerpo === 'object' && cuerpo !== null && !Array.isArray(cuerpo)
      ? Object.fromEntries(
          Object.entries(cuerpo).filter(
            ([campo]) => !SECRETOS.has(campo) || nuevos.includes(campo),
          ),
        )
      : cuerpo;
  return resumir(
    clave,
    'huella',
    ruta.metodo,
    camino.toLowerCase(),
    canonico(visible ?? null),
  ).toString('hex');
}
