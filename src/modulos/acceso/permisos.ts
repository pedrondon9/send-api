import type { DefinicionDeRuta, Permiso } from '../../contratos/ruta.js';
import type { Contexto, RolDeSesion, TipoDeUsuario } from '../../infra/http/contexto.js';

type PermisoDeCentral = Exclude<
  Permiso,
  'publica' | 'sesion' | 'cliente' | 'agencia' | `red.${string}`
>;

const S = 'superadmin';
const G = 'gestor';
const C = 'cajera_central';
const K = 'contable';

/** La tabla de docs/02, «Roles y permisos». Es la única: de ella salen la guarda y las pruebas. */
export const ROLES_POR_PERMISO: Readonly<Record<PermisoDeCentral, readonly RolDeSesion[]>> = {
  'operaciones.ver': [S, G, C, K],
  'operaciones.anular': [S, G],
  'masters.recargar': [S, C],
  'reembolsos.reasignar': [S],
  'masters.gestionar': [S, G],
  'agencias.gestionar': [S, G],
  'banco.operar': [S, C, K],
  'banco.verificar': [S, K],
  'tesoreria.ver': [S, K],
  'ganancias.retirar': [S, K],
  'iva.pagar': [S, K],
  'clientes.bloquear': [S, G],
  'esperas.levantar': [S, G],
  'tarifas.proponer': [S, G],
  'tarifas.aprobar': [S],
  'usuarios.gestionar': [S],
  'configuracion.cambiar': [S],
  'auditoria.ver': [S, K],
};

const DE_MASTER: readonly Permiso[] = ['red.ver', 'red.gestionar', 'red.saldo', 'red.comisiones'];

export function permisosDe(rol: RolDeSesion | null): ReadonlySet<Permiso> {
  if (rol === null) return new Set();
  if (rol === 'master') return new Set(DE_MASTER);
  return new Set(
    (Object.keys(ROLES_POR_PERMISO) as PermisoDeCentral[]).filter((p) =>
      ROLES_POR_PERMISO[p].includes(rol),
    ),
  );
}

/** Rutas de `sesion` que no son para todos: lo dice su resumen en el contrato. */
const TIPOS_POR_RUTA: Readonly<Record<string, readonly TipoDeUsuario[]>> = {
  iniciarTotp: ['central'],
  confirmarTotp: ['central'],
  reforzarSesion: ['central'],
  cambiarPin: ['cliente', 'agente', 'master'],
};

/** Si esta sesión puede usar la ruta. Denegado por defecto. */
export function puedeUsar(
  ruta: Pick<DefinicionDeRuta, 'id' | 'permiso' | 'apps'>,
  contexto: Pick<Contexto, 'tipo' | 'permisos' | 'aplicacion'>,
): boolean {
  if (!ruta.apps.includes(contexto.aplicacion)) return false;
  switch (ruta.permiso) {
    case 'publica':
      return true;
    case 'sesion':
      return TIPOS_POR_RUTA[ruta.id]?.includes(contexto.tipo) ?? true;
    case 'cliente':
      return contexto.tipo === 'cliente';
    case 'agencia':
      return contexto.tipo === 'agente';
    default:
      return contexto.permisos.has(ruta.permiso);
  }
}
