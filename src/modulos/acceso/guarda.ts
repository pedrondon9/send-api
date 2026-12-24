import type { CanActivate, ExecutionContext } from '@nestjs/common';
import { APPS, type App } from '../../contratos/ruta.js';
import type { ConfiguracionDeAcceso } from '../../infra/configuracion/configuracion.js';
import { ErrorDeAplicacion } from '../../infra/errores/error-de-aplicacion.js';
import { leerCookie } from '../../infra/http/cookies.js';
import { definicionDe, esPublica, type PeticionHttp } from '../../infra/http/rutas-servidas.js';
import { puedeUsar } from './permisos.js';
import type { Sesiones } from './sesiones.js';

/** Lo único que alcanza una sesión limitada: activar un TOTP y salir. */
const CON_SESION_LIMITADA = new Set(['iniciarTotp', 'confirmarTotp', 'salir']);

/**
 * Guarda global (regla 6). Comprueba los pasos 1 a 3 de docs/05: `Origin`, sesión y permiso. Una
 * ruta que no es del contrato ni declara `@Publica()` se rechaza, y además no deja arrancar.
 */
export class GuardaDeAcceso implements CanActivate {
  private readonly appDe: ReadonlyMap<string, App>;

  constructor(
    configuracion: ConfiguracionDeAcceso,
    private readonly sesiones: Sesiones,
  ) {
    this.appDe = new Map(APPS.map((app) => [configuracion.origenes[app], app]));
  }

  async canActivate(contexto: ExecutionContext): Promise<boolean> {
    const ruta = definicionDe(contexto);
    if (ruta === undefined) {
      if (esPublica(contexto)) return true;
      throw new ErrorDeAplicacion('SIN_PERMISO');
    }
    const http = contexto.switchToHttp().getRequest<PeticionHttp>();
    const escribe = ruta.metodo !== 'get';
    if (escribe) {
      const app = this.appDe.get(http.headers.origin ?? '');
      if (app === undefined) throw origenAjeno();
      http.aplicacionDeOrigen = app;
    }
    if (ruta.permiso === 'publica') {
      if (http.aplicacionDeOrigen !== undefined && !ruta.apps.includes(http.aplicacionDeOrigen)) {
        throw origenAjeno();
      }
      return true;
    }

    const token = leerCookie(http, 'sesion');
    const sesion = token === undefined ? undefined : await this.sesiones.resolver(token);
    if (sesion === undefined) throw new ErrorDeAplicacion('NO_AUTENTICADO');
    if (escribe && http.aplicacionDeOrigen !== sesion.aplicacion) throw origenAjeno();
    if (sesion.limitada && !CON_SESION_LIMITADA.has(ruta.id)) {
      throw new ErrorDeAplicacion('SEGUNDO_FACTOR_PENDIENTE');
    }
    if (!puedeUsar(ruta, sesion)) throw new ErrorDeAplicacion('SIN_PERMISO');
    http.contextoDeSesion = sesion;
    return true;
  }
}

const origenAjeno = () => new ErrorDeAplicacion('SIN_PERMISO', { motivo: 'origen' });
