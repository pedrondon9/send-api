import type { App, Permiso } from '../../contratos/ruta.js';

export type TipoDeUsuario = 'cliente' | 'agente' | 'master' | 'central';
export type RolDeSesion = 'superadmin' | 'gestor' | 'cajera_central' | 'contable' | 'master';

/**
 * Quién hace la petición. Sale siempre de la sesión, leída otra vez en cada petición: nunca del
 * cuerpo, la ruta ni una cabecera (regla 5).
 */
export interface Contexto {
  readonly sesionId: string;
  readonly usuarioId: string;
  readonly tipo: TipoDeUsuario;
  readonly nombre: string;
  readonly rol: RolDeSesion | null;
  readonly permisos: ReadonlySet<Permiso>;
  /** La de un punto de venta. */
  readonly agenciaId: string | null;
  /** El propio, para un master; el de su red, para un punto de venta. */
  readonly masterId: string | null;
  readonly aplicacion: App;
  readonly dispositivoId: string | null;
  /** Solo puede configurar un TOTP o salir. */
  readonly limitada: boolean;
  readonly reforzada: boolean;
}
