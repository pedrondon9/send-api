import { sql } from 'drizzle-orm';
import type { Consultas } from '../../infra/base-de-datos/base-de-datos.js';
import type { TipoDeUsuario } from '../../infra/http/contexto.js';

/** `espera_salidas_horas` y `espera_envios_tope` de docs/02. Pasan a `parametro` en la fase 09. */
const ESPERA_HORAS = 24;
const TOPE_DE_ENVIOS = 200_000n;

export type CausaDeEspera = 'contrasena' | 'pin' | 'telefono';

export interface EsperaAbierta {
  readonly id: string;
  readonly causa: CausaDeEspera;
  readonly desde: Date;
  readonly hasta: Date;
  readonly topeEnvios: bigint | null;
}

interface Fila extends Record<string, unknown> {
  readonly id: string;
  readonly causa: CausaDeEspera;
  readonly desde: string;
  readonly hasta: string;
  readonly tope_envios: string | null;
}

/** La espera de una cuenta, si está en ella. */
export async function esperaDe(db: Consultas, usuarioId: string): Promise<EsperaAbierta | null> {
  const { rows } = await db.execute<Fila>(sql`
    SELECT id, causa, desde, hasta, tope_envios::text FROM espera_salidas
    WHERE usuario_id = ${usuarioId} AND terminada_en IS NULL AND hasta > now()
    ORDER BY hasta DESC LIMIT 1`);
  const fila = rows[0];
  if (fila === undefined) return null;
  return {
    id: fila.id,
    causa: fila.causa,
    desde: new Date(fila.desde),
    hasta: new Date(fila.hasta),
    topeEnvios: fila.tope_envios === null ? null : BigInt(fila.tope_envios),
  };
}

/**
 * Empieza 24 horas de espera, o las empieza otra vez si ya había una. El total de envíos sigue
 * contando desde el primer hecho. Quien llama tiene la fila de `usuario` bloqueada.
 */
export async function empezarEspera(
  tx: Consultas,
  usuario: { readonly id: string; readonly tipo: TipoDeUsuario },
  causa: CausaDeEspera,
): Promise<Date | null> {
  // La central no tiene dinero propio que sacar
  if (usuario.tipo === 'central') return null;
  const hasta = sql`now() + make_interval(hours => ${ESPERA_HORAS})`;
  const actual = await esperaDe(tx, usuario.id);
  const { rows } = await tx.execute<{ hasta: string }>(
    actual === null
      ? sql`INSERT INTO espera_salidas (usuario_id, causa, desde, hasta, tope_envios)
          VALUES (${usuario.id}, ${causa}, now(), ${hasta},
            ${usuario.tipo === 'agente' ? TOPE_DE_ENVIOS.toString() : null})
          RETURNING hasta`
      : sql`UPDATE espera_salidas SET causa = ${causa}, hasta = ${hasta}
          WHERE id = ${actual.id} RETURNING hasta`,
  );
  return rows[0] === undefined ? null : new Date(rows[0].hasta);
}
