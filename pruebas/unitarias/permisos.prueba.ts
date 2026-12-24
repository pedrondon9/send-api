import { describe, expect, it } from 'vitest';
import { PERMISOS } from '../../src/contratos/ruta.js';
import { RUTAS } from '../../src/contratos/rutas/index.js';
import type { RolDeSesion } from '../../src/infra/http/contexto.js';
import { puedeUsar, ROLES_POR_PERMISO } from '../../src/modulos/acceso/index.js';
import { permisosDe } from '../../src/modulos/acceso/permisos.js';

/** docs/02, «Roles y permisos», escrita otra vez a mano: si el código cambia, esto falla. */
const TABLA = `
  operaciones.ver       S G C K
  operaciones.anular    S G
  masters.recargar      S C
  reembolsos.reasignar  S
  masters.gestionar     S G
  agencias.gestionar    S G
  banco.operar          S C K
  banco.verificar       S K
  tesoreria.ver         S K
  ganancias.retirar     S K
  iva.pagar             S K
  clientes.bloquear     S G
  esperas.levantar      S G
  tarifas.proponer      S G
  tarifas.aprobar       S
  usuarios.gestionar    S
  configuracion.cambiar S
  auditoria.ver         S K
  red.ver               M
  red.gestionar         M
  red.saldo             M
  red.comisiones        M`;
const ROLES: Readonly<Record<string, RolDeSesion>> = {
  S: 'superadmin',
  G: 'gestor',
  C: 'cajera_central',
  K: 'contable',
  M: 'master',
};
const filas = TABLA.trim()
  .split('\n')
  .map((linea) => linea.trim().split(/\s+/));

describe('matriz de rol y permiso', () => {
  it('la tabla cubre todos los permisos de rol del contrato', () => {
    const deRol = PERMISOS.filter((p) => !['publica', 'sesion', 'cliente', 'agencia'].includes(p));
    expect(filas.map(([p]) => p).sort()).toEqual([...deRol].sort());
    expect(Object.keys(ROLES_POR_PERMISO)).toHaveLength(18);
  });

  it.each(Object.entries(ROLES))('%s: exactamente los suyos', (letra, rol) => {
    const esperados = filas.filter(([, ...roles]) => roles.includes(letra)).map(([p]) => p);
    expect([...permisosDe(rol)].sort()).toEqual(esperados.sort());
  });

  it('sin rol no hay permisos', () => {
    expect(permisosDe(null).size).toBe(0);
  });

  it('un cliente y un punto de venta no usan ninguna ruta de la central ni de un master', () => {
    for (const [tipo, aplicacion] of [
      ['cliente', 'cliente'],
      ['agente', 'agente'],
    ] as const) {
      for (const ruta of RUTAS.filter((r) => /^\/(admin|master)\b/.test(r.ruta))) {
        for (const app of [aplicacion, 'admin'] as const) {
          expect([
            ruta.id,
            puedeUsar(ruta, { tipo, permisos: new Set(), aplicacion: app }),
          ]).toEqual([ruta.id, false]);
        }
      }
    }
  });
});
