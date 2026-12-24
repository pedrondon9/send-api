import { sql } from 'drizzle-orm';
import type { z } from 'zod';
import type { Yo } from '../../contratos/esquemas/comunes.js';
import type { BaseDeDatos } from '../../infra/base-de-datos/base-de-datos.js';
import { ErrorDeAplicacion } from '../../infra/errores/error-de-aplicacion.js';
import type { Contexto } from '../../infra/http/contexto.js';
import { esperaDe } from './espera.js';
import type { Pines } from './pin.js';

export class Perfil {
  constructor(
    private readonly base: BaseDeDatos,
    private readonly pines: Pines,
  ) {}

  /** `Yo` del contrato: campo a campo, para que nada de la base salga sin querer (F15). */
  async yo(contexto: Contexto): Promise<z.input<typeof Yo>> {
    const db = this.base.consultas;
    const [pin, espera, agencia, master] = await Promise.all([
      this.pines.estado(contexto.usuarioId),
      esperaDe(db, contexto.usuarioId),
      contexto.agenciaId === null ? null : this.agencia(contexto.agenciaId),
      contexto.tipo === 'master' && contexto.masterId !== null
        ? this.master(contexto.masterId)
        : null,
    ]);
    const tope = espera?.topeEnvios?.toString() ?? null;
    return {
      id: contexto.usuarioId,
      tipo: contexto.tipo,
      nombre: contexto.nombre,
      rol: contexto.rol,
      permisos: [...contexto.permisos].sort(),
      agencia,
      master,
      pinCreado: pin.creado,
      pinBloqueado: pin.bloqueado,
      espera: espera && {
        causa: espera.causa,
        hasta: espera.hasta.toISOString(),
        topeEnvios: tope,
        // Aún no hay envíos ni recargas que restar: los descuenta la fase 07
        disponible: tope,
      },
    };
  }

  private async agencia(id: string) {
    const { rows } = await this.base.consultas.execute<{
      id: string;
      nombre: string;
      ciudad: string;
    }>(sql`
      SELECT a.id, a.nombre, c.nombre AS ciudad FROM agencia a JOIN ciudad c ON c.id = a.ciudad_id
      WHERE a.id = ${id}`);
    const fila = rows[0];
    if (fila === undefined) throw new ErrorDeAplicacion('NO_ENCONTRADO');
    return { id: fila.id, nombre: fila.nombre, ciudad: fila.ciudad };
  }

  private async master(id: string) {
    const { rows } = await this.base.consultas.execute<{
      id: string;
      nombre: string;
      es_empresa: boolean;
    }>(sql`SELECT id, nombre, es_empresa FROM master WHERE id = ${id}`);
    const fila = rows[0];
    if (fila === undefined) throw new ErrorDeAplicacion('NO_ENCONTRADO');
    const tipo = fila.es_empresa ? ('interno' as const) : ('capital_propio' as const);
    return { id: fila.id, nombre: fila.nombre, tipo };
  }
}
