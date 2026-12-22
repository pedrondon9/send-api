import {
  DESCRIPCION_DEL_CONTRATO,
  TITULO_DEL_CONTRATO,
  VERSION_DEL_CONTRATO,
} from './documento.js';
import { construirContrato, type DocumentoOpenApi } from './openapi.js';
import { APPS, type App } from './ruta.js';
import { RUTAS } from './rutas/index.js';

export const ARCHIVO_COMPLETO = 'openapi.json';
export const ARCHIVO_DE_APP: Readonly<Record<App, string>> = {
  cliente: 'openapi.cliente.json',
  agente: 'openapi.agente.json',
  admin: 'openapi.admin.json',
};

export function contrato(app?: App): DocumentoOpenApi {
  return construirContrato(RUTAS, {
    version: VERSION_DEL_CONTRATO,
    titulo: TITULO_DEL_CONTRATO,
    descripcion: DESCRIPCION_DEL_CONTRATO,
    ...(app ? { app } : {}),
  });
}

/** Texto de un archivo del contrato, tal como se guarda en `contrato/`. */
export function textoDelContrato(documento: DocumentoOpenApi): string {
  return `${JSON.stringify(documento, null, 2)}\n`;
}

/** Los cuatro archivos: nombre y contenido. */
export function documentosDelContrato(): [string, string][] {
  return [
    [ARCHIVO_COMPLETO, textoDelContrato(contrato())],
    ...APPS.map((app): [string, string] => [ARCHIVO_DE_APP[app], textoDelContrato(contrato(app))]),
  ];
}
