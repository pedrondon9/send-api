import type { DocumentoOpenApi, EsquemaJson } from '../../src/contratos/openapi.js';

export interface Operacion {
  readonly metodo: string;
  readonly ruta: string;
  readonly op: EsquemaJson;
}

export function operaciones(documento: DocumentoOpenApi): Operacion[] {
  return Object.entries(documento.paths).flatMap(([ruta, metodos]) =>
    Object.entries(metodos).map(([metodo, op]) => ({ metodo, ruta, op })),
  );
}

export interface Propiedad {
  /** Camino legible, para los mensajes. */
  readonly camino: string;
  readonly nombre: string;
  readonly esquema: EsquemaJson;
}

function esObjeto(valor: unknown): valor is EsquemaJson {
  return typeof valor === 'object' && valor !== null && !Array.isArray(valor);
}

/** Todas las propiedades a las que llega un esquema, siguiendo los `$ref`. */
export function propiedades(
  documento: DocumentoOpenApi,
  raiz: unknown,
  camino = '',
  vistos = new Set<string>(),
): Propiedad[] {
  if (Array.isArray(raiz)) return raiz.flatMap((x) => propiedades(documento, x, camino, vistos));
  if (!esObjeto(raiz)) return [];
  const fuera: Propiedad[] = [];
  if (typeof raiz.$ref === 'string') {
    const nombre = raiz.$ref.split('/').pop() ?? '';
    if (vistos.has(nombre)) return [];
    const siguientes = new Set(vistos).add(nombre);
    return propiedades(
      documento,
      documento.components.schemas[nombre],
      `${camino}→${nombre}`,
      siguientes,
    );
  }
  if (esObjeto(raiz['properties'])) {
    for (const [nombre, esquema] of Object.entries(raiz['properties'])) {
      if (!esObjeto(esquema)) continue;
      fuera.push({ camino: `${camino}.${nombre}`, nombre, esquema });
      fuera.push(...propiedades(documento, esquema, `${camino}.${nombre}`, vistos));
    }
  }
  for (const clave of ['items', 'anyOf', 'oneOf', 'allOf', 'additionalProperties']) {
    fuera.push(...propiedades(documento, raiz[clave], camino, vistos));
  }
  return fuera;
}

/** Esquemas de entrada de una operación: cuerpo y parámetros, con su nombre de parámetro. */
export function entradas(op: EsquemaJson): { nombre: string; esquema: unknown }[] {
  const lista: { nombre: string; esquema: unknown }[] = [];
  const cuerpo = op.requestBody as { content?: Record<string, { schema: unknown }> } | undefined;
  for (const contenido of Object.values(cuerpo?.content ?? {})) {
    lista.push({ nombre: 'cuerpo', esquema: contenido.schema });
  }
  for (const p of (op.parameters ?? []) as { name?: string; in?: string; schema?: unknown }[]) {
    if (p.in === 'path' || p.in === 'query')
      lista.push({ nombre: p.name ?? '', esquema: p.schema });
  }
  return lista;
}

/** Esquema JSON de la respuesta correcta de una operación. */
export function salida(op: EsquemaJson): unknown {
  const respuestas = op.responses as Record<
    string,
    { content?: Record<string, { schema: unknown }> }
  >;
  const correcta = Object.entries(respuestas).find(([c]) => c.startsWith('2'))?.[1];
  return correcta?.content?.['application/json']?.schema;
}
