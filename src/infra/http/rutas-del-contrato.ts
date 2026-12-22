import { Controller, Module, RequestMapping, RequestMethod, type Type } from '@nestjs/common';
import { PERMISOS, type DefinicionDeRuta } from '../../contratos/ruta.js';
import { ErrorDeAplicacion } from '../errores/error-de-aplicacion.js';

/** Prefijo de todas las rutas del contrato (`docs/05`). */
export const PREFIJO_DEL_CONTRATO = 'api/v1';

const METODOS: Readonly<Record<DefinicionDeRuta['metodo'], RequestMethod>> = {
  get: RequestMethod.GET,
  post: RequestMethod.POST,
  put: RequestMethod.PUT,
  patch: RequestMethod.PATCH,
  delete: RequestMethod.DELETE,
};

/** `/agencia/envios/{ref}` → `/agencia/envios/:ref`, como lo entiende Express. */
export function rutaDeExpress(ruta: string): string {
  return ruta.replace(/\{([A-Za-z]\w*)\}/g, ':$1');
}

/**
 * Denegado por defecto: una ruta sin permiso conocido impide arrancar. El tipo ya lo exige; esto
 * cubre lo que llega sin pasar por él.
 */
export function comprobarPermisos(rutas: readonly DefinicionDeRuta[]): void {
  const conocidos = new Set<string>(PERMISOS);
  const sinPermiso = rutas.filter(
    (r) => typeof r.permiso !== 'string' || !conocidos.has(r.permiso),
  );
  if (sinPermiso.length > 0) {
    const nombres = sinPermiso.map((r) => `${r.metodo.toUpperCase()} ${r.ruta}`).join(', ');
    throw new Error(`Rutas sin permiso declarado: ${nombres}`);
  }
}

/**
 * Registra las rutas del contrato que todavía no tienen negocio. Responden 501 con el formato
 * común (`NO_IMPLEMENTADO`), a través del filtro de errores. Cada fase que implemente una la
 * quita de esta lista y la sirve desde su módulo.
 */
export function moduloDeRutasSinNegocio(rutas: readonly DefinicionDeRuta[]): Type {
  comprobarPermisos(rutas);

  // eslint-disable-next-line @typescript-eslint/no-extraneous-class -- sus métodos se añaden abajo, uno por ruta
  class RutasSinNegocio {}
  const prototipo = RutasSinNegocio.prototype as unknown as Record<string, unknown>;
  for (const ruta of rutas) {
    const nombre = `sinNegocio_${ruta.id}`;
    Object.defineProperty(prototipo, nombre, {
      value: function sinNegocio(): never {
        throw new ErrorDeAplicacion('NO_IMPLEMENTADO');
      },
      writable: false,
      enumerable: false,
      configurable: false,
    });
    const descriptor = Object.getOwnPropertyDescriptor(prototipo, nombre);
    if (descriptor === undefined) throw new Error(`No se pudo registrar ${ruta.id}`);
    RequestMapping({ path: rutaDeExpress(ruta.ruta), method: METODOS[ruta.metodo] })(
      prototipo,
      nombre,
      descriptor,
    );
  }
  Controller(PREFIJO_DEL_CONTRATO)(RutasSinNegocio);

  // eslint-disable-next-line @typescript-eslint/no-extraneous-class -- un módulo de NestJS es una clase vacía con decorador
  class RutasSinNegocioModule {}
  Module({ controllers: [RutasSinNegocio] })(RutasSinNegocioModule);
  return RutasSinNegocioModule;
}
