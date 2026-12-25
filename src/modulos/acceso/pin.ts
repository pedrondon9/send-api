import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import type { BaseDeDatos, Consultas } from '../../infra/base-de-datos/base-de-datos.js';
import { comprobarHash, hashear } from '../../infra/cifrado/argon2.js';
import { ErrorDeAplicacion } from '../../infra/errores/error-de-aplicacion.js';
import type { TipoDeUsuario } from '../../infra/http/contexto.js';
import { crearAlerta } from '../alertas/index.js';
import { auditar } from '../auditoria/index.js';

const FALLOS = 3;

export interface EstadoDelPin {
  readonly creado: boolean;
  readonly bloqueado: boolean;
}

/** El PIN confirma operaciones con la sesión abierta. Se bloquea al tercer fallo, sin plazo. */
export class Pines {
  constructor(
    private readonly base: BaseDeDatos,
    private readonly secreto: Buffer,
  ) {}

  async estado(usuarioId: string): Promise<EstadoDelPin> {
    const { rows } = await this.base.consultas.execute<{ bloqueado: boolean }>(
      sql`SELECT bloqueado_en IS NOT NULL AS bloqueado FROM credencial_pin WHERE usuario_id = ${usuarioId}`,
    );
    return { creado: rows.length > 0, bloqueado: rows[0]?.bloqueado === true };
  }

  /**
   * Comprueba el PIN antes de la transacción de la operación (docs/03, paso 4). El fallo se apunta
   * ANTES de comprobar: ni se pierde si la operación se revierte (F14), ni cien intentos a la vez
   * prueban más de tres PIN.
   */
  async comprobar(usuarioId: string, pin: string, ip: string): Promise<void> {
    const intento = randomUUID();
    const { rows } = await this.base.consultas.execute<{ hash: string; fallos: number }>(sql`
      UPDATE credencial_pin SET fallos = fallos + 1,
        bloqueado_en = CASE WHEN fallos + 1 >= ${FALLOS} THEN now() END,
        bloqueado_por_intento = CASE WHEN fallos + 1 >= ${FALLOS} THEN ${intento}::uuid END
      WHERE usuario_id = ${usuarioId} AND bloqueado_en IS NULL
      RETURNING hash, fallos`);
    const fila = rows[0];
    if (fila === undefined) {
      const { creado } = await this.estado(usuarioId);
      if (creado) throw new ErrorDeAplicacion('PIN_BLOQUEADO');
      throw new ErrorDeAplicacion('ESTADO_NO_VALIDO', { motivo: 'sin_pin' });
    }
    let correcto: boolean;
    try {
      correcto = await comprobarHash(pin, fila.hash, this.secreto);
    } catch (error) {
      await this.quitarFallo(usuarioId, fila.hash);
      throw error;
    }
    if (correcto) {
      // Si otro intento lo bloqueó entretanto, sigue bloqueado: solo se deshace el propio
      await this.base.consultas.execute(sql`
        UPDATE credencial_pin SET fallos = 0, bloqueado_en = NULL, bloqueado_por_intento = NULL
        WHERE usuario_id = ${usuarioId} AND hash = ${fila.hash}
          AND (bloqueado_en IS NULL OR bloqueado_por_intento = ${intento})`);
      return;
    }

    const bloqueado = fila.fallos >= FALLOS;
    await this.base.transaccion(async (tx) => {
      const objeto = { tipo: 'usuario', id: usuarioId };
      await auditar(tx, {
        autorId: usuarioId,
        accion: bloqueado ? 'pin.bloqueado' : 'pin.fallo',
        objeto,
        ip,
      });
      if (bloqueado) {
        await crearAlerta(tx, {
          tipo: 'pin_bloqueado',
          gravedad: 'media',
          texto: 'PIN bloqueado tras tres intentos fallidos',
          objeto,
          autorId: usuarioId,
          unica: usuarioId,
        });
      }
    });
    if (bloqueado) throw new ErrorDeAplicacion('PIN_BLOQUEADO');
    throw new ErrorDeAplicacion('PIN_INCORRECTO', { intentosRestantes: FALLOS - fila.fallos });
  }

  /**
   * El PIN no se llegó a comprobar (la API está saturada): el fallo apuntado no lo era. Si contó
   * para bloquearlo, aunque lo bloqueara otro intento, tampoco había tres fallos.
   */
  private async quitarFallo(usuarioId: string, hash: string): Promise<void> {
    await this.base.consultas.execute(sql`
      UPDATE credencial_pin SET fallos = greatest(fallos - 1, 0), bloqueado_en = NULL,
        bloqueado_por_intento = NULL
      WHERE usuario_id = ${usuarioId} AND hash = ${hash}`);
  }

  /** 4 cifras el cliente y 6 el punto de venta y el master. La central no tiene PIN. */
  exigirFormato(pin: string, tipo: TipoDeUsuario): void {
    if (tipo === 'central') throw new ErrorDeAplicacion('SIN_PERMISO');
    const cifras = tipo === 'cliente' ? 4 : 6;
    if (pin.length !== cifras)
      throw new ErrorDeAplicacion('VALIDACION', { campos: ['pin'], cifras });
  }

  hashear(pin: string): Promise<string> {
    return hashear(pin, this.secreto);
  }

  /** Guarda el primero. Si otra petición lo creó a la vez, falla: hacía falta el actual. */
  async crear(tx: Consultas, usuarioId: string, hash: string): Promise<void> {
    const { rows } = await tx.execute(sql`
      INSERT INTO credencial_pin (usuario_id, hash) VALUES (${usuarioId}, ${hash})
      ON CONFLICT DO NOTHING RETURNING 1`);
    if (rows.length === 0) throw new ErrorDeAplicacion('VALIDACION', { campos: ['pinActual'] });
  }

  async cambiar(tx: Consultas, usuarioId: string, hash: string): Promise<void> {
    const { rows } = await tx.execute(sql`
      UPDATE credencial_pin SET hash = ${hash}, fallos = 0, creado_en = now()
      WHERE usuario_id = ${usuarioId} AND bloqueado_en IS NULL RETURNING 1`);
    if (rows.length === 0) throw new ErrorDeAplicacion('PIN_BLOQUEADO');
  }
}
