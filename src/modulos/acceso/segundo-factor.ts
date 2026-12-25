import { randomBytes } from 'node:crypto';
import { sql } from 'drizzle-orm';
import type { BaseDeDatos, Consultas } from '../../infra/base-de-datos/base-de-datos.js';
import type { Cifrador } from '../../infra/cifrado/cifrado.js';
import { resumir } from '../../infra/cifrado/resumen.js';
import type { ConfiguracionDeAcceso } from '../../infra/configuracion/configuracion.js';
import { ErrorDeAplicacion } from '../../infra/errores/error-de-aplicacion.js';
import { nuevoCodigoDeRecuperacion, pasoDelCodigo, uriTotp } from './totp.js';

const CODIGOS = 10;

interface Fila extends Record<string, unknown> {
  readonly secreto: Buffer | null;
  readonly secreto_clave_id: number | null;
  readonly nuevo_secreto: Buffer | null;
  readonly nuevo_secreto_clave_id: number | null;
}

/** TOTP y códigos de recuperación de la central (docs/06). El secreto se guarda cifrado. */
export class SegundoFactor {
  constructor(
    private readonly base: BaseDeDatos,
    private readonly configuracion: ConfiguracionDeAcceso,
    private readonly cifrador: Cifrador,
    private readonly nombreApp: string,
  ) {}

  async activo(usuarioId: string, db: Consultas = this.base.consultas): Promise<boolean> {
    const { rows } = await db.execute(
      sql`SELECT 1 FROM segundo_factor WHERE usuario_id = ${usuarioId} AND activado_en IS NOT NULL`,
    );
    return rows.length > 0;
  }

  /** Secreto y códigos nuevos. Los actuales siguen valiendo hasta `confirmar`. */
  async iniciar(
    tx: Consultas,
    usuario: { readonly id: string; readonly nombreUsuario: string },
  ): Promise<{ readonly uri: string; readonly codigosRecuperacion: string[] }> {
    const secreto = randomBytes(20);
    const cifrado = this.cifrador.cifrar(secreto.toString('base64'), contexto(usuario.id));
    await tx.execute(sql`
      INSERT INTO segundo_factor (usuario_id, nuevo_secreto, nuevo_secreto_clave_id)
      VALUES (${usuario.id}, ${cifrado.datos}, ${cifrado.claveId})
      ON CONFLICT (usuario_id) DO UPDATE SET nuevo_secreto = excluded.nuevo_secreto,
        nuevo_secreto_clave_id = excluded.nuevo_secreto_clave_id`);
    await tx.execute(
      sql`DELETE FROM codigo_recuperacion WHERE usuario_id = ${usuario.id} AND NOT vigente`,
    );
    const codigos = Array.from({ length: CODIGOS }, nuevoCodigoDeRecuperacion);
    for (const codigo of codigos) {
      await tx.execute(sql`
        INSERT INTO codigo_recuperacion (usuario_id, hash)
        VALUES (${usuario.id}, ${this.resumen(usuario.id, codigo)})`);
    }
    return {
      uri: uriTotp(secreto, this.nombreApp, usuario.nombreUsuario),
      codigosRecuperacion: codigos,
    };
  }

  /** Activa lo que se inició: sustituye el secreto y los códigos anteriores. */
  async confirmar(tx: Consultas, usuarioId: string, codigo: string): Promise<void> {
    const { rows } = await tx.execute<Fila>(sql`
      SELECT secreto, secreto_clave_id, nuevo_secreto, nuevo_secreto_clave_id
      FROM segundo_factor WHERE usuario_id = ${usuarioId}`);
    const f = rows[0];
    if (f?.nuevo_secreto == null || f.nuevo_secreto_clave_id === null) {
      throw new ErrorDeAplicacion('ESTADO_NO_VALIDO', { motivo: 'totp_sin_iniciar' });
    }
    const secreto = this.descifrar(usuarioId, f.nuevo_secreto, f.nuevo_secreto_clave_id);
    const paso = pasoDelCodigo(secreto, codigo, new Date());
    if (paso === undefined) throw new ErrorDeAplicacion('CODIGO_INCORRECTO');
    await tx.execute(sql`
      UPDATE segundo_factor SET secreto = nuevo_secreto, secreto_clave_id = nuevo_secreto_clave_id,
        activado_en = now(), ultimo_paso = ${paso}, nuevo_secreto = NULL,
        nuevo_secreto_clave_id = NULL
      WHERE usuario_id = ${usuarioId}`);
    await tx.execute(
      sql`DELETE FROM codigo_recuperacion WHERE usuario_id = ${usuarioId} AND vigente`,
    );
    await tx.execute(
      sql`UPDATE codigo_recuperacion SET vigente = true WHERE usuario_id = ${usuarioId}`,
    );
  }

  /** Gasta un código TOTP: cada uno vale una vez, también dentro de sus 30 segundos. */
  async usarTotp(tx: Consultas, usuarioId: string, codigo: string): Promise<boolean> {
    const { rows } = await tx.execute<Fila>(sql`
      SELECT secreto, secreto_clave_id, nuevo_secreto, nuevo_secreto_clave_id
      FROM segundo_factor WHERE usuario_id = ${usuarioId} AND activado_en IS NOT NULL`);
    const f = rows[0];
    if (f?.secreto == null || f.secreto_clave_id === null) return false;
    const paso = pasoDelCodigo(
      this.descifrar(usuarioId, f.secreto, f.secreto_clave_id),
      codigo,
      new Date(),
    );
    if (paso === undefined) return false;
    const usado = await tx.execute(sql`
      UPDATE segundo_factor SET ultimo_paso = ${paso}
      WHERE usuario_id = ${usuarioId} AND (ultimo_paso IS NULL OR ultimo_paso < ${paso})
      RETURNING 1`);
    return usado.rows.length > 0;
  }

  /** Gasta un código de recuperación. Dos usos a la vez: solo uno vale. */
  async usarRecuperacion(tx: Consultas, usuarioId: string, codigo: string): Promise<boolean> {
    const { rows } = await tx.execute(sql`
      UPDATE codigo_recuperacion SET usado_en = now()
      WHERE usuario_id = ${usuarioId} AND hash = ${this.resumen(usuarioId, codigo)}
        AND vigente AND usado_en IS NULL RETURNING 1`);
    return rows.length > 0;
  }

  async borrar(tx: Consultas, usuarioId: string): Promise<void> {
    await tx.execute(sql`DELETE FROM segundo_factor WHERE usuario_id = ${usuarioId}`);
    await tx.execute(sql`DELETE FROM codigo_recuperacion WHERE usuario_id = ${usuarioId}`);
  }

  private resumen(usuarioId: string, codigo: string): Buffer {
    return resumir(this.configuracion.claves.codigos, 'recuperacion', usuarioId, codigo);
  }

  private descifrar(usuarioId: string, datos: Buffer, claveId: number): Buffer {
    return Buffer.from(this.cifrador.descifrar({ claveId, datos }, contexto(usuarioId)), 'base64');
  }
}

const contexto = (usuarioId: string): string => `segundo_factor:${usuarioId}`;
