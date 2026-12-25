import { sql, type SQL } from 'drizzle-orm';
import type { App } from '../../contratos/ruta.js';
import type { BaseDeDatos, Consultas } from '../../infra/base-de-datos/base-de-datos.js';
import { nuevoToken, resumir } from '../../infra/cifrado/resumen.js';
import type { ConfiguracionDeAcceso } from '../../infra/configuracion/configuracion.js';
import type { Contexto, RolDeSesion, TipoDeUsuario } from '../../infra/http/contexto.js';
import { permisosDe } from './permisos.js';

/** docs/06 y decisión 77. El cliente no tiene duración máxima. */
export const DURACION: Readonly<
  Record<TipoDeUsuario, { readonly inactividadS: number; readonly maximaS: number | null }>
> = {
  central: { inactividadS: 1800, maximaS: 43_200 },
  master: { inactividadS: 1800, maximaS: 43_200 },
  agente: { inactividadS: 43_200, maximaS: 57_600 },
  cliente: { inactividadS: 2_592_000, maximaS: null },
};
const REFUERZO_S = 300;
/** La actividad se anota como mucho una vez por minuto: no hace falta escribir en cada petición. */
const ENTRE_ANOTACIONES_S = 60;

/**
 * Si una cuenta puede entrar y seguir dentro: la suya activa y sin un bloqueo manual, y su punto
 * de venta y su master, activos. Un bloqueo automático no cierra las sesiones. Usa `u`, `a` y `m`.
 */
export const OPERATIVA: SQL = sql`(u.estado = 'activa'
  AND NOT EXISTS (SELECT 1 FROM usuario_bloqueo b
    WHERE b.usuario_id = u.id AND b.origen <> 'automatico' AND b.quitado_en IS NULL)
  AND (u.tipo NOT IN ('agente', 'master') OR coalesce(m.estado = 'activa', false))
  AND (u.tipo <> 'agente' OR coalesce(a.estado = 'activa', false)))`;

/** Las tablas que usa `OPERATIVA`, a partir de `usuario u`. */
export const CON_SU_RED: SQL = sql`
  LEFT JOIN agencia_usuario au ON au.usuario_id = u.id
  LEFT JOIN agencia a ON a.id = au.agencia_id
  LEFT JOIN master m ON m.id = a.master_id OR (u.tipo = 'master' AND m.usuario_id = u.id)`;

export interface SesionAbierta {
  readonly token: string;
  /** Vida de la cookie. La base decide siempre si la sesión vale. */
  readonly cookieS: number;
}

export interface SesionDeLista {
  readonly id: string;
  readonly dispositivo: string;
  readonly creada: Date;
  readonly ultimaActividad: Date;
}

export class Sesiones {
  constructor(
    private readonly base: BaseDeDatos,
    private readonly configuracion: ConfiguracionDeAcceso,
  ) {}

  private resumen(token: string): Buffer {
    return resumir(this.configuracion.claves.sesion, 'sesion', token);
  }

  /** Siempre con un token nuevo: el que hubiera en el navegador no se reutiliza. */
  async abrir(
    tx: Consultas,
    datos: {
      readonly usuario: { readonly id: string; readonly tipo: TipoDeUsuario };
      readonly aplicacion: App;
      readonly dispositivoId: string | null;
      readonly descripcion: string;
      readonly ip: string;
      readonly limitada: boolean;
    },
  ): Promise<SesionAbierta> {
    const { inactividadS, maximaS } = DURACION[datos.usuario.tipo];
    const token = nuevoToken();
    await tx.execute(sql`
      INSERT INTO sesion (hash, usuario_id, aplicacion, dispositivo_id, descripcion, ip, limitada,
        inactiva_desde, caduca_en)
      VALUES (${this.resumen(token)}, ${datos.usuario.id}, ${datos.aplicacion},
        ${datos.dispositivoId}, ${datos.descripcion}, ${datos.ip}, ${datos.limitada},
        now() + make_interval(secs => ${inactividadS}),
        now() + make_interval(secs => ${maximaS}::int))`);
    return { token, cookieS: maximaS ?? inactividadS };
  }

  /** Quién es, leído otra vez en cada petición. `undefined` si la sesión ya no vale. */
  async resolver(token: string): Promise<Contexto | undefined> {
    if (!/^[A-Za-z0-9_-]{43}$/.test(token)) return undefined;
    const { rows } = await this.base.consultas.execute<{
      id: string;
      usuario_id: string;
      tipo: TipoDeUsuario;
      nombre: string;
      rol: Exclude<RolDeSesion, 'master'> | null;
      agencia_id: string | null;
      master_id: string | null;
      aplicacion: App;
      dispositivo_id: string | null;
      limitada: boolean;
      reforzada: boolean;
      anotar: boolean;
    }>(sql`
      SELECT s.id, s.usuario_id, u.tipo, u.nombre, u.rol, a.id AS agencia_id, m.id AS master_id,
        s.aplicacion, s.dispositivo_id, s.limitada,
        coalesce(s.reforzada_hasta > now(), false) AS reforzada,
        s.ultima_actividad < now() - make_interval(secs => ${ENTRE_ANOTACIONES_S}) AS anotar
      FROM sesion s JOIN usuario u ON u.id = s.usuario_id ${CON_SU_RED}
      WHERE s.hash = ${this.resumen(token)} AND s.cerrada_en IS NULL AND s.inactiva_desde > now()
        AND (s.caduca_en IS NULL OR s.caduca_en > now()) AND ${OPERATIVA}`);
    const f = rows[0];
    if (f === undefined) return undefined;
    if (f.anotar) {
      await this.base.consultas.execute(sql`
        UPDATE sesion SET ultima_actividad = now(),
          inactiva_desde = now() + make_interval(secs => ${DURACION[f.tipo].inactividadS})
        WHERE id = ${f.id} AND cerrada_en IS NULL`);
    }
    const rol = f.tipo === 'master' ? 'master' : f.rol;
    return {
      sesionId: f.id,
      usuarioId: f.usuario_id,
      tipo: f.tipo,
      nombre: f.nombre,
      rol,
      permisos: permisosDe(rol),
      agenciaId: f.agencia_id,
      masterId: f.master_id,
      aplicacion: f.aplicacion,
      dispositivoId: f.dispositivo_id,
      limitada: f.limitada,
      reforzada: f.reforzada,
    };
  }

  async reforzar(tx: Consultas, sesionId: string): Promise<void> {
    await tx.execute(sql`
      UPDATE sesion SET reforzada_hasta = now() + make_interval(secs => ${REFUERZO_S})
      WHERE id = ${sesionId}`);
  }

  /**
   * La sesión tal como está ahora, con la fila de `usuario` ya bloqueada: otra petición pudo
   * cerrarla después de que la guarda la leyera. `undefined` si ya no está abierta.
   */
  async releer(
    tx: Consultas,
    sesionId: string,
  ): Promise<{ readonly limitada: boolean; readonly reforzada: boolean } | undefined> {
    const { rows } = await tx.execute<{ limitada: boolean; reforzada: boolean }>(sql`
      SELECT limitada, coalesce(reforzada_hasta > now(), false) AS reforzada
      FROM sesion WHERE id = ${sesionId} AND cerrada_en IS NULL`);
    return rows[0];
  }

  async quitarLimite(tx: Consultas, sesionId: string): Promise<void> {
    await tx.execute(sql`UPDATE sesion SET limitada = false WHERE id = ${sesionId}`);
  }

  async cerrarPorToken(tx: Consultas, token: string): Promise<void> {
    await tx.execute(sql`
      UPDATE sesion SET cerrada_en = now() WHERE hash = ${this.resumen(token)} AND cerrada_en IS NULL`);
  }

  /** Una de las suyas. Devuelve si existía y seguía abierta. */
  async cerrar(tx: Consultas, usuarioId: string, sesionId: string): Promise<boolean> {
    const { rows } = await tx.execute(sql`
      UPDATE sesion SET cerrada_en = now()
      WHERE id = ${sesionId} AND usuario_id = ${usuarioId} AND cerrada_en IS NULL RETURNING 1`);
    return rows.length > 0;
  }

  /**
   * Las cierra y anula las entradas a medias: quien puso la contraseña antes de este cambio no
   * puede terminar después con el segundo factor.
   */
  async cerrarTodas(tx: Consultas, usuarioId: string, salvo: string | null = null): Promise<void> {
    await tx.execute(sql`DELETE FROM entrada_pendiente WHERE usuario_id = ${usuarioId}`);
    await tx.execute(sql`
      UPDATE sesion SET cerrada_en = now()
      WHERE usuario_id = ${usuarioId} AND cerrada_en IS NULL AND id IS DISTINCT FROM ${salvo}::uuid`);
  }

  async listar(usuarioId: string): Promise<SesionDeLista[]> {
    const { rows } = await this.base.consultas.execute<{
      id: string;
      descripcion: string;
      creada_en: string;
      ultima_actividad: string;
    }>(sql`
      SELECT id, descripcion, creada_en, ultima_actividad FROM sesion
      WHERE usuario_id = ${usuarioId} AND cerrada_en IS NULL AND inactiva_desde > now()
        AND (caduca_en IS NULL OR caduca_en > now())
      ORDER BY ultima_actividad DESC LIMIT 100`);
    return rows.map((r) => ({
      id: r.id,
      dispositivo: r.descripcion,
      creada: new Date(r.creada_en),
      ultimaActividad: new Date(r.ultima_actividad),
    }));
  }
}
