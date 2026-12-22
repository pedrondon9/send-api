import { z } from 'zod';
import { xafDesdeTexto, type Xaf } from '../dominio/dinero/xaf.js';

/**
 * Importe como texto decimal en JSON y como `Xaf` (bigint) en el código. Al leer una entrada se
 * decodifica (`z.decode` o `parse`); al responder se codifica (`z.encode`), y el texto resultante
 * se comprueba con el mismo patrón, así que una respuesta fuera de rango falla.
 */
export function importeComoTexto(patron: RegExp) {
  return z.codec(
    z.string().regex(patron),
    z.custom<Xaf>((valor) => typeof valor === 'bigint'),
    {
      decode: (texto, contexto) => {
        const resultado = xafDesdeTexto(texto);
        if (resultado.ok) return resultado.valor;
        contexto.issues.push({ code: 'custom', message: resultado.motivo, input: texto });
        return z.NEVER;
      },
      encode: (valor) => valor.toString(),
    },
  );
}
