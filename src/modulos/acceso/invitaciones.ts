import { sql } from 'drizzle-orm';
import type { BaseDeDatos, Consultas } from '../../infra/base-de-datos/base-de-datos.js';
import { nuevoToken, resumir } from '../../infra/cifrado/resumen.js';
import type { ConfiguracionDeAcceso } from '../../infra/configuracion/configuracion.js';
import type { TipoDeUsuario } from '../../infra/http/contexto.js';

const HORAS = 72;

export interface Invitado {
  readonly invitacionId: string;
  readonly usuarioId: string;
  readonly tipo: TipoDeUsuario;
  readonly telefono: string;
  readonly nombreUsuario: string | null;
}

/** Enlaces de un solo uso para activar una cuenta. Se guarda su HMAC; el enlace se ve una vez. */
export class Invitaciones {
  constructor(
    private readonly base: BaseDeDatos,
    private readonly configuracion: ConfiguracionDeAcceso,
  ) {}

  private resumen(token: string): Buffer {
    return resumir(this.configuracion.claves.codigos, 'enlace', token);
  }

  /** Crea un enlace y anula el anterior. El token va tras `#`: no llega a ningún servidor. */
  async crear(
    tx: Consultas,
    usuario: { readonly id: string; readonly tipo: TipoDeUsuario },
    creadaPor: string | null,
  ): Promise<{ readonly enlace: string; readonly caduca: Date }> {
    await tx.execute(sql`
      UPDATE invitacion SET anulada_en = now()
      WHERE usuario_id = ${usuario.id} AND usada_en IS NULL AND anulada_en IS NULL`);
    const token = nuevoToken();
    const { rows } = await tx.execute<{ caduca: string }>(sql`
      INSERT INTO invitacion (usuario_id, hash, caduca_en, creada_por)
      VALUES (${usuario.id}, ${this.resumen(token)}, now() + make_interval(hours => ${HORAS}),
        ${creadaPor})
      RETURNING caduca_en AS caduca`);
    const { agente, admin } = this.configuracion.origenes;
    const origen = usuario.tipo === 'agente' ? agente : admin;
    return { enlace: `${origen}/activar#t=${token}`, caduca: new Date(rows[0]?.caduca ?? 0) };
  }

  /** A quién invita un enlace vigente, si su cuenta sigue sin activar. */
  async buscar(token: string): Promise<Invitado | undefined> {
    const { rows } = await this.base.consultas.execute<{
      id: string;
      usuario_id: string;
      tipo: TipoDeUsuario;
      telefono: string;
      nombre_usuario: string | null;
    }>(sql`
      SELECT i.id, i.usuario_id, u.tipo, u.telefono_acceso AS telefono, u.nombre_usuario
      FROM invitacion i JOIN usuario u ON u.id = i.usuario_id
      WHERE i.hash = ${this.resumen(token)} AND i.usada_en IS NULL AND i.anulada_en IS NULL
        AND i.caduca_en > now() AND u.estado = 'invitada'`);
    const f = rows[0];
    return f === undefined
      ? undefined
      : {
          invitacionId: f.id,
          usuarioId: f.usuario_id,
          tipo: f.tipo,
          telefono: f.telefono,
          nombreUsuario: f.nombre_usuario,
        };
  }

  /** La gasta. `false` si ya se usó, se anuló o caducó entretanto. */
  async usar(tx: Consultas, invitacionId: string): Promise<boolean> {
    const { rows } = await tx.execute(sql`
      UPDATE invitacion SET usada_en = now()
      WHERE id = ${invitacionId} AND usada_en IS NULL AND anulada_en IS NULL AND caduca_en > now()
      RETURNING 1`);
    return rows.length > 0;
  }
}
