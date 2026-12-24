import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { BaseDeDatos, falloAlConfirmar, type Consultas } from '../base-de-datos/base-de-datos.js';
import { reintentarSiInterbloqueo } from '../base-de-datos/reintento.js';
import type { Cifrador } from '../cifrado/cifrado.js';
import { ErrorDeAplicacion } from '../errores/error-de-aplicacion.js';

/** La petición, tal como la identifica docs/03. La huella la calcula la capa HTTP. */
export interface PeticionIdempotente {
  /** De la sesión, nunca del cliente. */
  readonly usuarioId: string;
  readonly clave: string;
  /** HMAC en hexadecimal de método, camino y cuerpo (`src/infra/http/huella.ts`). */
  readonly huella: string;
}

/** Solo una respuesta 2xx consume la clave. Un error se lanza, y deja la clave libre. */
export interface RespuestaGuardada {
  readonly codigoHttp: number;
  /** `undefined` si la respuesta no lleva cuerpo, como un 204. */
  readonly cuerpo?: unknown;
}

interface FilaDeClave extends Record<string, unknown> {
  readonly huella: string;
  readonly estado: 'en_curso' | 'completada';
  readonly codigo_http: number | null;
  readonly respuesta: Buffer | null;
  readonly clave_cifrado_id: number | null;
}

const VIGENCIA = sql`interval '24 hours'`;

/**
 * Ejecuta una operación de dinero una sola vez por clave (docs/03, pasos 3, 9 y 10):
 * 1. Reserva la clave en una consulta corta y propia, ya confirmada.
 * 2. Ejecuta `trabajo` en la transacción principal, y en ella misma marca la clave `completada`
 *    con la respuesta cifrada, solo si sigue siendo de este intento.
 * 3. Si algo falla antes de confirmar, libera la clave si sigue siendo de este intento. Si el
 *    fallo llega al confirmar, no la toca: no se sabe si se guardó.
 * Un interbloqueo repite todo desde la reserva, nunca tras un COMMIT dudoso.
 */
export class Idempotencia {
  constructor(
    private readonly base: BaseDeDatos,
    private readonly cifrador: Cifrador,
    /** Plazo tras el que una clave `en_curso` abandonada se puede recuperar. */
    private readonly plazoAbandonoMs: number,
  ) {}

  ejecutar(
    peticion: PeticionIdempotente,
    trabajo: (tx: Consultas) => Promise<RespuestaGuardada>,
    /** Entre la reserva y la transacción: contraseña o PIN. Si falla, la clave queda libre. */
    antes?: () => Promise<void>,
  ): Promise<RespuestaGuardada> {
    return reintentarSiInterbloqueo(() => this.unaVez(peticion, trabajo, antes));
  }

  private async unaVez(
    peticion: PeticionIdempotente,
    trabajo: (tx: Consultas) => Promise<RespuestaGuardada>,
    antes: (() => Promise<void>) | undefined,
  ): Promise<RespuestaGuardada> {
    const reserva = await this.reservar(peticion);
    if ('guardada' in reserva) return reserva.guardada;
    const { intento } = reserva;
    try {
      await antes?.();
      return await this.base.transaccion(async (tx) => {
        const respuesta = await trabajo(tx);
        if (respuesta.codigoHttp < 200 || respuesta.codigoHttp > 299) {
          throw new Error('Solo una respuesta 2xx consume la clave: un error se lanza');
        }
        // Lo que se devuelve es lo mismo que devolverá una repetición
        const texto = escribirCuerpo(respuesta.cuerpo);
        const cifrado = this.cifrador.cifrar(texto, contexto(peticion));
        const { rows } = await tx.execute(sql`
          UPDATE idempotencia SET estado = 'completada', codigo_http = ${respuesta.codigoHttp},
            respuesta = ${cifrado.datos}, clave_cifrado_id = ${cifrado.claveId},
            completada_en = now(), caduca_en = now() + ${VIGENCIA}
          WHERE usuario_id = ${peticion.usuarioId} AND clave = ${peticion.clave}
            AND intento = ${intento} AND estado = 'en_curso'
          RETURNING 1`);
        // Otro intento recuperó la clave por abandonada: este no confirma nada
        if (rows.length === 0) throw new ErrorDeAplicacion('OPERACION_EN_CURSO');
        return { codigoHttp: respuesta.codigoHttp, cuerpo: leerCuerpo(texto) };
      });
    } catch (error) {
      if (!falloAlConfirmar(error)) await this.liberar(peticion, intento);
      throw error;
    }
  }

  /**
   * Mira la clave sin escribir nada: su respuesta si ya se consumió, o `undefined` si está libre.
   * Lanza si está en curso o es de otra petición. Quien va a ejecutar la reserva después.
   */
  async consultar(peticion: PeticionIdempotente): Promise<RespuestaGuardada | undefined> {
    const { rows } = await this.base.consultas.execute<FilaDeClave>(sql`
      SELECT huella, estado, codigo_http, respuesta, clave_cifrado_id FROM idempotencia
      WHERE usuario_id = ${peticion.usuarioId} AND clave = ${peticion.clave}
        AND (caduca_en IS NULL OR caduca_en > now())
        AND NOT (estado = 'en_curso' AND huella = ${peticion.huella}
          AND reservada_en <= now() - make_interval(secs => ${this.plazoAbandonoMs / 1000}))`);
    return rows[0] === undefined ? undefined : this.leer(peticion, rows[0]);
  }

  private leer(peticion: PeticionIdempotente, fila: FilaDeClave): RespuestaGuardada {
    if (fila.huella !== peticion.huella) throw new ErrorDeAplicacion('IDEMPOTENCIA_DISTINTA');
    if (fila.estado === 'en_curso') throw new ErrorDeAplicacion('OPERACION_EN_CURSO');
    if (fila.codigo_http === null || fila.respuesta === null || fila.clave_cifrado_id === null) {
      throw new Error('Una clave completada sin respuesta guardada');
    }
    const texto = this.cifrador.descifrar(
      { claveId: fila.clave_cifrado_id, datos: fila.respuesta },
      contexto(peticion),
    );
    return { codigoHttp: fila.codigo_http, cuerpo: leerCuerpo(texto) };
  }

  private async reservar(
    peticion: PeticionIdempotente,
  ): Promise<{ readonly intento: string } | { readonly guardada: RespuestaGuardada }> {
    const { usuarioId, clave, huella } = peticion;
    const db = this.base.consultas;
    // Dos vueltas como mucho: la fila puede borrarse entre la reserva y la lectura
    for (let vuelta = 0; vuelta < 2; vuelta++) {
      const intento = randomUUID();
      const nueva = await db.execute(sql`
        INSERT INTO idempotencia (usuario_id, clave, huella, estado, intento, reservada_en)
        VALUES (${usuarioId}, ${clave}, ${huella}, 'en_curso', ${intento}, now())
        ON CONFLICT (usuario_id, clave) DO NOTHING RETURNING 1`);
      if (nueva.rows.length > 0) return { intento };

      // Caducada: como si no existiera. Abandonada con la misma petición: se recupera
      const recuperada = await db.execute(sql`
        UPDATE idempotencia SET huella = ${huella}, estado = 'en_curso', intento = ${intento},
          reservada_en = now(), codigo_http = NULL, respuesta = NULL, clave_cifrado_id = NULL,
          completada_en = NULL, caduca_en = NULL
        WHERE usuario_id = ${usuarioId} AND clave = ${clave}
          AND ((estado = 'completada' AND caduca_en <= now())
            OR (estado = 'en_curso' AND huella = ${huella}
                AND reservada_en <= now() - make_interval(secs => ${this.plazoAbandonoMs / 1000})))
        RETURNING 1`);
      if (recuperada.rows.length > 0) return { intento };

      const { rows } = await db.execute<FilaDeClave>(sql`
        SELECT huella, estado, codigo_http, respuesta, clave_cifrado_id FROM idempotencia
        WHERE usuario_id = ${usuarioId} AND clave = ${clave}`);
      const fila = rows[0];
      if (fila === undefined) continue;
      return { guardada: this.leer(peticion, fila) };
    }
    throw new ErrorDeAplicacion('OPERACION_EN_CURSO');
  }

  /** Libera la clave solo si sigue siendo de este intento. Si falla, caduca por abandono. */
  private async liberar(peticion: PeticionIdempotente, intento: string): Promise<void> {
    try {
      await this.base.consultas.execute(sql`
        DELETE FROM idempotencia WHERE usuario_id = ${peticion.usuarioId}
          AND clave = ${peticion.clave} AND intento = ${intento} AND estado = 'en_curso'`);
    } catch {
      // El error que importa es el de la operación; la clave se recupera pasado el plazo
    }
  }
}

/** Borra las claves caducadas con sus respuestas, y las abandonadas de hace más de 24 horas. */
export async function borrarClavesCaducadas(db: Consultas): Promise<number> {
  const { rowCount } = await db.execute(sql`
    DELETE FROM idempotencia
    WHERE caduca_en <= now() OR (estado = 'en_curso' AND reservada_en <= now() - ${VIGENCIA})`);
  return rowCount ?? 0;
}

// Una respuesta sin cuerpo se guarda como texto vacío, que ningún JSON produce
function escribirCuerpo(cuerpo: unknown): string {
  return cuerpo === undefined ? '' : JSON.stringify(cuerpo);
}

function leerCuerpo(texto: string): unknown {
  return texto === '' ? undefined : (JSON.parse(texto) as unknown);
}

/** Autentica la respuesta con su fila: copiada a otra clave o a otro usuario, no se descifra. */
function contexto(peticion: PeticionIdempotente): string {
  return `idempotencia:${peticion.usuarioId}:${peticion.clave}:${peticion.huella}`;
}
