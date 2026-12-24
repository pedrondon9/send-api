import { Controller, Module, type Type } from '@nestjs/common';
import { PERMISOS, type DefinicionDeRuta } from '../../contratos/ruta.js';
import { ErrorDeAplicacion } from '../errores/error-de-aplicacion.js';
import { Ruta, SinNegocio } from './rutas-servidas.js';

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
 * común (`NO_IMPLEMENTADO`), después de comprobar sesión y permiso. Cada fase sirve las suyas desde
 * su módulo, y dejan de estar aquí.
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
    Ruta(ruta)(prototipo, nombre, descriptor);
    SinNegocio()(prototipo, nombre, descriptor);
  }
  Controller()(RutasSinNegocio);

  // eslint-disable-next-line @typescript-eslint/no-extraneous-class -- un módulo de NestJS es una clase vacía con decorador
  class RutasSinNegocioModule {}
  Module({ controllers: [RutasSinNegocio] })(RutasSinNegocioModule);
  return RutasSinNegocioModule;
}
