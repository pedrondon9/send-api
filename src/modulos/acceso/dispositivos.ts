import { sql } from 'drizzle-orm';
import type { BaseDeDatos, Consultas } from '../../infra/base-de-datos/base-de-datos.js';
import { nuevoToken, resumir } from '../../infra/cifrado/resumen.js';
import type { ConfiguracionDeAcceso } from '../../infra/configuracion/configuracion.js';

/** Dispositivos en los que la cuenta completó una entrada y eligió recordarla (docs/06). */
export class Dispositivos {
  constructor(
    private readonly base: BaseDeDatos,
    private readonly configuracion: ConfiguracionDeAcceso,
  ) {}

  private resumen(token: string): Buffer {
    return resumir(this.configuracion.claves.sesion, 'dispositivo', token);
  }

  /** El id si este navegador está reconocido para esta cuenta, y solo para ella. */
  async reconocer(
    token: string | undefined,
    usuarioId: string | undefined,
  ): Promise<string | null> {
    if (token === undefined) return null;
    const { rows } = await this.base.consultas.execute<{ id: string }>(sql`
      SELECT id FROM dispositivo WHERE hash = ${this.resumen(token)}
        AND usuario_id = ${usuarioId ?? null} AND reconocido_hasta > now()`);
    return rows[0]?.id ?? null;
  }

  /**
   * Recuerda el navegador con un identificador nuevo. Las demás cuentas que ya lo usaban pasan a
   * él: quien copiara antes la cookie de un equipo compartido no hereda el reconocimiento.
   */
  async recordar(
    tx: Consultas,
    usuarioId: string,
    anterior: string | undefined,
  ): Promise<{ readonly id: string; readonly token: string; readonly cookieS: number }> {
    const token = nuevoToken();
    const hash = this.resumen(token);
    if (anterior !== undefined) {
      await tx.execute(
        sql`UPDATE dispositivo SET hash = ${hash} WHERE hash = ${this.resumen(anterior)}`,
      );
    }
    const dias = this.configuracion.politica.dispositivoDias;
    const { rows } = await tx.execute<{ id: string }>(sql`
      INSERT INTO dispositivo (usuario_id, hash, reconocido_hasta)
      VALUES (${usuarioId}, ${hash}, now() + make_interval(days => ${dias}))
      ON CONFLICT (usuario_id, hash) DO UPDATE SET reconocido_hasta = excluded.reconocido_hasta
      RETURNING id`);
    const id = rows[0]?.id;
    if (id === undefined) throw new Error('No se ha guardado el dispositivo');
    return { id, token, cookieS: dias * 86_400 };
  }

  async olvidarTodos(tx: Consultas, usuarioId: string): Promise<void> {
    await tx.execute(sql`DELETE FROM dispositivo WHERE usuario_id = ${usuarioId}`);
  }
}

/** `Chrome en Windows`, para la lista de sesiones. Lo dice el navegador: solo orienta. */
export function describirNavegador(agente: string | undefined): string {
  const texto = agente ?? '';
  const navegador =
    (
      [
        ['Edge', /\bEdgA?\//],
        ['Opera', /\bOPR\//],
        ['Samsung Internet', /\bSamsungBrowser\//],
        ['Firefox', /\b(Firefox|FxiOS)\//],
        ['Chrome', /\b(Chrome|CriOS)\//],
        ['Safari', /\bSafari\//],
      ] as const
    ).find(([, patron]) => patron.test(texto))?.[0] ?? 'Navegador desconocido';
  const sistema = (
    [
      ['Android', /Android/],
      ['iPhone', /iPhone/],
      ['iPad', /iPad/],
      ['Windows', /Windows/],
      ['Mac', /Macintosh/],
      ['Linux', /Linux/],
    ] as const
  ).find(([, patron]) => patron.test(texto))?.[0];
  return sistema === undefined ? navegador : `${navegador} en ${sistema}`;
}
