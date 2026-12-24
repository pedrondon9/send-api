import {
  applyDecorators,
  createParamDecorator,
  HttpCode,
  RequestMapping,
  RequestMethod,
  SetMetadata,
  type ExecutionContext,
  type INestApplicationContext,
  type Type,
} from '@nestjs/common';
import { ModulesContainer } from '@nestjs/core';
import type { Request } from 'express';
import type { z } from 'zod';
import type { App, DefinicionDeRuta } from '../../contratos/ruta.js';
import type { Consultas } from '../base-de-datos/base-de-datos.js';
import type { Contexto } from './contexto.js';

/** Prefijo de todas las rutas del contrato (`docs/05`). */
export const PREFIJO_DEL_CONTRATO = 'api/v1';

const RUTA = Symbol('RUTA');
const PUBLICA = Symbol('PUBLICA');
const SIN_NEGOCIO = Symbol('SIN_NEGOCIO');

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

/** Sirve una ruta del contrato: su método, camino, permiso y esquemas salen de la definición. */
export function Ruta(definicion: DefinicionDeRuta): MethodDecorator {
  return applyDecorators(
    RequestMapping({
      path: `${PREFIJO_DEL_CONTRATO}${rutaDeExpress(definicion.ruta)}`,
      method: METODOS[definicion.metodo],
    }),
    HttpCode(definicion.respuesta.estado),
    SetMetadata(RUTA, definicion),
  );
}

/** Una ruta fuera del contrato que no pide sesión, como `/salud`. */
export const Publica = (): ClassDecorator & MethodDecorator => SetMetadata(PUBLICA, true);

/** Una ruta del contrato que su fase aún no ha construido. */
export const SinNegocio = (): MethodDecorator => SetMetadata(SIN_NEGOCIO, true);

export function esSinNegocio(contexto: ExecutionContext): boolean {
  return Reflect.getMetadata(SIN_NEGOCIO, contexto.getHandler()) === true;
}

export function definicionDe(contexto: ExecutionContext): DefinicionDeRuta | undefined {
  return Reflect.getMetadata(RUTA, contexto.getHandler()) as DefinicionDeRuta | undefined;
}

export function esPublica(contexto: ExecutionContext): boolean {
  return [contexto.getHandler(), contexto.getClass()].some(
    (o) => Reflect.getMetadata(PUBLICA, o) === true,
  );
}

function metodosDe(controlador: Type): [string, object][] {
  const prototipo = controlador.prototype as Record<string, unknown>;
  return Object.getOwnPropertyNames(prototipo).flatMap((nombre): [string, object][] => {
    const metodo = nombre === 'constructor' ? undefined : prototipo[nombre];
    return typeof metodo === 'function' ? [[nombre, metodo]] : [];
  });
}

/** Rutas del contrato que sirve un controlador. */
export function rutasDe(controlador: Type): DefinicionDeRuta[] {
  return metodosDe(controlador).flatMap(([, metodo]) => {
    const definicion = Reflect.getMetadata(RUTA, metodo) as DefinicionDeRuta | undefined;
    return definicion ? [definicion] : [];
  });
}

/**
 * Denegado por defecto (regla 6): una ruta registrada que no es del contrato ni declara
 * `@Publica()` impide arrancar.
 */
export function comprobarRutasDeclaradas(api: INestApplicationContext): void {
  const sinDeclarar: string[] = [];
  for (const modulo of api.get(ModulesContainer).values()) {
    for (const { metatype } of modulo.controllers.values()) {
      if (typeof metatype !== 'function') continue;
      const clase = metatype as Type;
      for (const [nombre, metodo] of metodosDe(clase)) {
        const esRuta = Reflect.getMetadata('path', metodo) !== undefined;
        const declarada =
          Reflect.getMetadata(RUTA, metodo) !== undefined ||
          Reflect.getMetadata(PUBLICA, metodo) === true ||
          Reflect.getMetadata(PUBLICA, clase) === true;
        if (esRuta && !declarada) sinDeclarar.push(`${clase.name}.${nombre}`);
      }
    }
  }
  if (sinDeclarar.length > 0) {
    throw new Error(`Rutas sin permiso declarado: ${sinDeclarar.join(', ')}`);
  }
}

type SalidaDe<E> = E extends z.ZodType ? z.output<E> : undefined;
type Campo<D, C extends string> = D extends Readonly<Record<C, infer E>> ? SalidaDe<E> : undefined;

/** Lo que recibe el método que sirve la ruta `D`, ya comprobado en el orden de docs/05. */
export interface PeticionDe<D extends DefinicionDeRuta> {
  readonly cuerpo: Campo<D, 'cuerpo'>;
  readonly parametros: Campo<D, 'parametros'>;
  readonly consulta: Campo<D, 'consulta'>;
  /** De la sesión. Lanza si la ruta es pública. */
  readonly contexto: Contexto;
  readonly ip: string;
  /** La aplicación desde la que se escribe, según `Origin`. */
  readonly aplicacion: App;
  readonly http: Request;
  /**
   * Ejecuta `trabajo` una sola vez por `Idempotency-Key`, en la transacción principal, y devuelve
   * su resultado. `antes` va entre la reserva de la clave y la transacción: ahí se comprueban la
   * contraseña o el PIN (docs/03, paso 4). Si falla, la clave queda libre.
   */
  unaVez<T>(trabajo: (tx: Consultas) => Promise<T>, antes?: () => Promise<void>): Promise<T>;
}

export interface PeticionHttp extends Request {
  contextoDeSesion?: Contexto;
  aplicacionDeOrigen?: App;
  peticionDeRuta?: PeticionDe<DefinicionDeRuta>;
}

/** El argumento de un método con `@Ruta(…)`. */
export const Peticion = createParamDecorator((_: unknown, contexto: ExecutionContext): unknown => {
  const { peticionDeRuta } = contexto.switchToHttp().getRequest<PeticionHttp>();
  if (peticionDeRuta === undefined) throw new Error('@Peticion() solo vale con @Ruta(…)');
  return peticionDeRuta;
});
