import type { z } from 'zod';
import type { CodigoError } from './errores.js';

export const APPS = ['cliente', 'agente', 'admin'] as const;
export type App = (typeof APPS)[number];

/**
 * Permisos de `x-permiso` (docs/05-api.md). `publica` no pide sesión; `sesion`, cualquier usuario;
 * `cliente`, solo clientes; `agencia`, solo puntos de venta; `red.…`, solo el rol master, sobre su
 * red; el resto son las claves de permiso de la central (docs/02-reglas-de-negocio.md).
 */
export const PERMISOS = [
  'publica',
  'sesion',
  'cliente',
  'agencia',
  'red.comisiones',
  'red.gestionar',
  'red.saldo',
  'red.ver',
  'operaciones.ver',
  'operaciones.anular',
  'masters.recargar',
  'reembolsos.reasignar',
  'masters.gestionar',
  'agencias.gestionar',
  'banco.operar',
  'banco.verificar',
  'tesoreria.ver',
  'ganancias.retirar',
  'iva.pagar',
  'clientes.bloquear',
  'esperas.levantar',
  'tarifas.proponer',
  'tarifas.aprobar',
  'usuarios.gestionar',
  'configuracion.cambiar',
  'auditoria.ver',
] as const;
export type Permiso = (typeof PERMISOS)[number];

export type Metodo = 'get' | 'post' | 'put' | 'patch' | 'delete';

export interface RespuestaDeRuta {
  readonly estado: 200 | 201 | 204;
  /** Cuerpo JSON. Sin él, la respuesta no lleva JSON. */
  readonly esquema?: z.ZodType;
  /** También se puede pedir en CSV, con `Accept: text/csv`. */
  readonly csv?: true;
  /** Tipos de un archivo descargado. */
  readonly binario?: readonly string[];
}

/** Una operación del contrato. De estas definiciones salen el OpenAPI y las rutas de NestJS. */
export interface DefinicionDeRuta {
  readonly id: string;
  readonly metodo: Metodo;
  /** Sin el prefijo `/api/v1`, con los parámetros como `{id}`. */
  readonly ruta: string;
  readonly resumen: string;
  readonly etiqueta: string;
  readonly apps: readonly App[];
  readonly permiso: Permiso;
  /** Exige la cabecera `Idempotency-Key`. */
  readonly idempotente?: true;
  readonly parametros?: z.ZodObject;
  readonly consulta?: z.ZodObject;
  /** Cuerpo JSON. */
  readonly cuerpo?: z.ZodType;
  /** Cuerpo `multipart/form-data`. */
  readonly archivo?: z.ZodType;
  readonly respuesta: RespuestaDeRuta;
  /** Errores de negocio que puede devolver (`x-errores`). */
  readonly errores?: readonly CodigoError[];
}

export function definirRuta<const D extends DefinicionDeRuta>(definicion: D): D {
  return definicion;
}
