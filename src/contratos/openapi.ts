import { z } from 'zod';
import { ESTADO_HTTP_DE_ERROR, type CodigoError } from './errores.js';
import { esquemasRegistrados, nombreDe } from './registro.js';
import type { App, DefinicionDeRuta } from './ruta.js';

/** Un objeto del documento: un esquema JSON, una operación o una respuesta. */
export interface EsquemaJson {
  [clave: string]: unknown;
  $ref?: string;
  $schema?: unknown;
  $id?: unknown;
  type?: unknown;
  format?: unknown;
  pattern?: unknown;
  minimum?: unknown;
  maximum?: unknown;
  examples?: unknown;
  contentMediaType?: unknown;
  contentEncoding?: unknown;
  parameters?: unknown;
  content?: unknown;
  responses?: unknown;
  security?: unknown;
  requestBody?: unknown;
  default?: unknown;
}

export interface DocumentoOpenApi {
  openapi: string;
  info: { title: string; version: string; description: string };
  servers: { url: string }[];
  security: Record<string, never[]>[];
  paths: Record<string, Record<string, EsquemaJson>>;
  components: {
    securitySchemes: Record<string, EsquemaJson>;
    parameters: Record<string, EsquemaJson>;
    responses: Record<string, EsquemaJson>;
    schemas: Record<string, EsquemaJson>;
  };
}

export interface OpcionesDeContrato {
  readonly version: string;
  readonly titulo: string;
  readonly descripcion: string;
  /** Sin ella, el contrato completo. */
  readonly app?: App;
}

const PREFIJO_REF = '#/components/schemas/';
const ID_TEMPORAL = '__operacion__';

/**
 * `x-errores` de una ruta: los que declara y los que se deducen de su forma. Con
 * `Idempotency-Key`, una repetición puede estar en curso o traer otra petición; con un `{id}` o
 * un `{ref}`, puede no existir o no ser de quien pregunta.
 */
export function erroresDe(ruta: DefinicionDeRuta): CodigoError[] {
  const errores = new Set<CodigoError>(ruta.errores ?? []);
  if (/\{(id|ref)\}/.test(ruta.ruta)) errores.add('NO_ENCONTRADO');
  if (ruta.idempotente) {
    errores.add('OPERACION_EN_CURSO');
    errores.add('IDEMPOTENCIA_DISTINTA');
  }
  return [...errores];
}

/** Estados de error: los de `x-errores` y los que puede dar cualquier ruta de su clase. */
function estadosDeError(ruta: DefinicionDeRuta): string[] {
  const estados = new Set<number>(erroresDe(ruta).map((c) => ESTADO_HTTP_DE_ERROR[c]));
  if (ruta.permiso !== 'publica') {
    estados.add(ESTADO_HTTP_DE_ERROR.NO_AUTENTICADO);
    estados.add(ESTADO_HTTP_DE_ERROR.SIN_PERMISO);
  }
  if (ruta.parametros ?? ruta.consulta ?? ruta.cuerpo ?? ruta.archivo ?? ruta.idempotente) {
    estados.add(ESTADO_HTTP_DE_ERROR.VALIDACION);
  }
  estados.add(ESTADO_HTTP_DE_ERROR.DEMASIADOS_INTENTOS);
  return [...estados].sort((a, b) => a - b).map(String);
}

const ENTERO_SEGURO = Number.MAX_SAFE_INTEGER;

/**
 * Ajustes al JSON Schema de Zod, en todo el árbol: los formatos sin el patrón que Zod añade (el
 * formato ya lo dice), los enteros sin los límites de JavaScript que Zod añade por su cuenta, y los
 * archivos como `binary`, que es como los describe OpenAPI.
 */
function ajustar(valor: unknown): void {
  if (Array.isArray(valor)) {
    valor.forEach(ajustar);
    return;
  }
  if (typeof valor !== 'object' || valor === null) return;
  const esquema = valor as EsquemaJson;
  if (typeof esquema.format === 'string' && esquema.pattern !== undefined) delete esquema.pattern;
  if (esquema.type === 'integer') {
    if (esquema.maximum === ENTERO_SEGURO) delete esquema.maximum;
    if (esquema.minimum === -ENTERO_SEGURO) delete esquema.minimum;
  }
  if (esquema.contentMediaType !== undefined || esquema.contentEncoding !== undefined) {
    delete esquema.contentMediaType;
    delete esquema.contentEncoding;
    esquema.type = 'string';
    esquema.format = 'binary';
  }
  Object.values(esquema).forEach(ajustar);
}

interface Conversion {
  readonly componentes: Record<string, EsquemaJson>;
  readonly operaciones: Map<z.ZodType, EsquemaJson>;
}

/** Convierte de una vez los esquemas con nombre y los propios de cada operación. */
function convertir(sueltos: readonly z.ZodType[]): Conversion {
  const registro = z.registry<{ id: string }>();
  for (const [nombre, esquema] of esquemasRegistrados()) registro.add(esquema, { id: nombre });
  const temporales = new Map<string, z.ZodType>();
  for (const esquema of sueltos) {
    if (nombreDe(esquema) !== undefined || registro.has(esquema)) continue;
    const id = `${ID_TEMPORAL}${String(temporales.size)}`;
    temporales.set(id, esquema);
    registro.add(esquema, { id });
  }
  const { schemas } = z.toJSONSchema(registro, {
    io: 'input',
    target: 'draft-2020-12',
    uri: (id) => `${PREFIJO_REF}${id}`,
  }) as { schemas: Record<string, EsquemaJson> };
  ajustar(schemas);

  const componentes: Record<string, EsquemaJson> = {};
  const operaciones = new Map<z.ZodType, EsquemaJson>();
  for (const [id, esquema] of Object.entries(schemas)) {
    delete esquema.$schema;
    delete esquema.$id;
    const suelto = temporales.get(id);
    if (suelto) operaciones.set(suelto, esquema);
    else componentes[id] = esquema;
  }
  for (const [nombre, esquema] of esquemasRegistrados()) {
    // Zod no pasa los ejemplos de un codec al lado de entrada
    const ejemplos: unknown = z.globalRegistry.get(esquema)?.['examples'];
    const convertido = componentes[nombre];
    if (ejemplos !== undefined && convertido && convertido.examples === undefined) {
      convertido.examples = ejemplos;
    }
    operaciones.set(esquema, { $ref: `${PREFIJO_REF}${nombre}` });
  }
  return { componentes, operaciones };
}

function esquemasDe(ruta: DefinicionDeRuta): z.ZodType[] {
  const lista: z.ZodType[] = [];
  if (ruta.parametros)
    lista.push(...Object.values(ruta.parametros.shape as Record<string, z.ZodType>));
  if (ruta.consulta) lista.push(...Object.values(ruta.consulta.shape as Record<string, z.ZodType>));
  if (ruta.cuerpo) lista.push(ruta.cuerpo);
  if (ruta.archivo) lista.push(ruta.archivo);
  if (ruta.respuesta.esquema) lista.push(ruta.respuesta.esquema);
  return lista.map(sinOpcional);
}

/** Un parámetro opcional se describe con `required: false`, no en su esquema. */
function sinOpcional(esquema: z.ZodType): z.ZodType {
  return esquema instanceof z.ZodOptional ? (esquema.unwrap() as z.ZodType) : esquema;
}

function parametros(
  objeto: z.ZodObject | undefined,
  donde: 'path' | 'query',
  conversion: Conversion,
): EsquemaJson[] {
  if (!objeto) return [];
  return Object.entries(objeto.shape as Record<string, z.ZodType>).map(([nombre, esquema]) => ({
    name: nombre,
    in: donde,
    required: !(esquema instanceof z.ZodOptional),
    schema: esquemaDe(sinOpcional(esquema), conversion),
  }));
}

function esquemaDe(esquema: z.ZodType, conversion: Conversion): EsquemaJson {
  const convertido = conversion.operaciones.get(esquema);
  if (!convertido) throw new Error('Esquema sin convertir');
  return convertido;
}

function operacion(ruta: DefinicionDeRuta, conversion: Conversion, conApps: boolean): EsquemaJson {
  const op: EsquemaJson = { operationId: ruta.id, summary: ruta.resumen, tags: [ruta.etiqueta] };
  // En el archivo de una aplicación, x-apps no dice nada
  if (conApps) op['x-apps'] = ruta.apps;
  op['x-permiso'] = ruta.permiso;
  const lista: EsquemaJson[] = [
    ...(ruta.idempotente ? [{ $ref: '#/components/parameters/Idempotencia' }] : []),
    ...parametros(ruta.parametros, 'path', conversion),
    ...parametros(ruta.consulta, 'query', conversion),
  ];
  if (lista.length) op.parameters = lista;

  const contenido: EsquemaJson = {};
  if (ruta.respuesta.esquema) {
    contenido['application/json'] = { schema: esquemaDe(ruta.respuesta.esquema, conversion) };
  }
  if (ruta.respuesta.csv) contenido['text/csv'] = { schema: { type: 'string' } };
  for (const tipo of ruta.respuesta.binario ?? []) {
    contenido[tipo] = { schema: { type: 'string', format: 'binary' } };
  }
  const correcta: EsquemaJson = { description: 'Correcto' };
  if (Object.keys(contenido).length) correcta.content = contenido;
  const respuestas: EsquemaJson = { [String(ruta.respuesta.estado)]: correcta };
  for (const estado of estadosDeError(ruta)) {
    respuestas[estado] = { $ref: '#/components/responses/Error' };
  }
  respuestas.default = { $ref: '#/components/responses/Error' };
  op.responses = respuestas;

  if (ruta.permiso === 'publica') op.security = [];
  if (ruta.cuerpo) {
    op.requestBody = {
      required: true,
      content: { 'application/json': { schema: esquemaDe(ruta.cuerpo, conversion) } },
    };
  }
  if (ruta.archivo) {
    op.requestBody = {
      required: true,
      content: { 'multipart/form-data': { schema: esquemaDe(ruta.archivo, conversion) } },
    };
  }
  const errores = erroresDe(ruta);
  if (errores.length) op['x-errores'] = errores;
  return op;
}

/** Nombres de esquemas a los que llega algo de `raiz`, siguiendo los `$ref`. */
function alcanzables(raiz: unknown, componentes: Record<string, EsquemaJson>): Set<string> {
  const vistos = new Set<string>();
  const visitar = (valor: unknown): void => {
    if (Array.isArray(valor)) {
      valor.forEach(visitar);
      return;
    }
    if (typeof valor !== 'object' || valor === null) return;
    for (const [clave, hijo] of Object.entries(valor)) {
      if (clave === '$ref' && typeof hijo === 'string' && hijo.startsWith(PREFIJO_REF)) {
        const nombre = hijo.slice(PREFIJO_REF.length);
        if (!vistos.has(nombre)) {
          vistos.add(nombre);
          visitar(componentes[nombre]);
        }
      } else visitar(hijo);
    }
  };
  visitar(raiz);
  return vistos;
}

/** Una copia de `valor` con `cambiar` aplicado a cada objeto, de las hojas a la raíz. */
function transformar(valor: unknown, cambiar: (o: EsquemaJson) => EsquemaJson): unknown {
  if (Array.isArray(valor)) return valor.map((v) => transformar(v, cambiar));
  if (typeof valor !== 'object' || valor === null) return valor;
  const copia: EsquemaJson = {};
  for (const [clave, hijo] of Object.entries(valor)) copia[clave] = transformar(hijo, cambiar);
  return cambiar(copia);
}

/** Sin `additionalProperties: false`: una salida puede traer campos nuevos en una versión menor. */
function abrir(valor: unknown): unknown {
  return transformar(valor, (o) => {
    if (o['additionalProperties'] !== false) return o;
    return Object.fromEntries(Object.entries(o).filter(([k]) => k !== 'additionalProperties'));
  });
}

function tieneCamposCerrados(valor: unknown): boolean {
  return JSON.stringify(valor).includes('"additionalProperties":false');
}

const SUFIJO_DE_ENTRADA = 'Entrada';

/**
 * Las entradas son estrictas y las salidas abiertas (`docs/10`: un campo nuevo de respuesta es un
 * cambio menor, y las apps deben tolerarlo). Un esquema con nombre que usan las dos y tiene campos
 * cerrados se publica dos veces: abierto con su nombre, para las salidas, y estricto con el sufijo
 * `Entrada`, para las entradas.
 */
function separarEntradasYSalidas(
  paths: Record<string, Record<string, EsquemaJson>>,
  componentes: Record<string, EsquemaJson>,
): {
  paths: Record<string, Record<string, EsquemaJson>>;
  componentes: Record<string, EsquemaJson>;
} {
  const deEntrada = (op: EsquemaJson) => [op.requestBody, op.parameters];
  const deSalida = (op: EsquemaJson) => [op.responses];
  const operacionesDe = Object.values(paths).flatMap((m) => Object.values(m));
  const enEntradas = alcanzables(
    [operacionesDe.map(deEntrada), { $ref: `${PREFIJO_REF}Id` }],
    componentes,
  );
  const enSalidas = alcanzables(
    [operacionesDe.map(deSalida), { $ref: `${PREFIJO_REF}Error` }],
    componentes,
  );

  // Los que se separan: compartidos y con campos cerrados, o que apuntan a uno que se separa
  const separados = new Set<string>();
  const directos = (n: string) => alcanzables(componentes[n], {});
  for (let cambia = true; cambia;) {
    cambia = false;
    for (const nombre of Object.keys(componentes)) {
      if (separados.has(nombre) || !enEntradas.has(nombre) || !enSalidas.has(nombre)) continue;
      const apuntaASeparado = [...directos(nombre)].some((n) => separados.has(n));
      if (tieneCamposCerrados(componentes[nombre]) || apuntaASeparado) {
        if (componentes[`${nombre}${SUFIJO_DE_ENTRADA}`]) {
          throw new Error(`${nombre}${SUFIJO_DE_ENTRADA} ya existe: no se puede separar ${nombre}`);
        }
        separados.add(nombre);
        cambia = true;
      }
    }
  }
  const aEntrada = (valor: unknown) =>
    transformar(valor, (o) => {
      const ref = o.$ref;
      if (typeof ref !== 'string' || !separados.has(ref.slice(PREFIJO_REF.length))) return o;
      return { ...o, $ref: `${ref}${SUFIJO_DE_ENTRADA}` };
    });

  const nuevos: Record<string, EsquemaJson> = {};
  for (const [nombre, esquema] of Object.entries(componentes)) {
    const salida = enSalidas.has(nombre);
    nuevos[nombre] = (salida ? abrir(esquema) : aEntrada(esquema)) as EsquemaJson;
    if (separados.has(nombre)) {
      nuevos[`${nombre}${SUFIJO_DE_ENTRADA}`] = aEntrada(esquema) as EsquemaJson;
    }
  }
  const nuevasRutas: Record<string, Record<string, EsquemaJson>> = {};
  for (const [ruta, metodos] of Object.entries(paths)) {
    nuevasRutas[ruta] = {};
    for (const [metodo, op] of Object.entries(metodos)) {
      const nueva: EsquemaJson = { ...op };
      if (op.requestBody !== undefined) nueva.requestBody = aEntrada(op.requestBody);
      if (op.parameters !== undefined) nueva.parameters = aEntrada(op.parameters);
      nueva.responses = abrir(op.responses);
      nuevasRutas[ruta][metodo] = nueva;
    }
  }
  return { paths: nuevasRutas, componentes: nuevos };
}

/** El documento OpenAPI de las rutas dadas, completo o para una aplicación. */
export function construirContrato(
  rutas: readonly DefinicionDeRuta[],
  opciones: OpcionesDeContrato,
): DocumentoOpenApi {
  const elegidas = opciones.app ? rutas.filter((r) => r.apps.includes(opciones.app as App)) : rutas;
  const conversion = convertir(elegidas.flatMap(esquemasDe));

  const todas: Record<string, Record<string, EsquemaJson>> = {};
  for (const ruta of elegidas) {
    const entrada = (todas[ruta.ruta] ??= {});
    if (entrada[ruta.metodo]) throw new Error(`Ruta repetida: ${ruta.metodo} ${ruta.ruta}`);
    entrada[ruta.metodo] = operacion(ruta, conversion, !opciones.app);
  }
  const { paths, componentes } = separarEntradasYSalidas(todas, conversion.componentes);

  // Error e Id se usan siempre: en las respuestas de error y en Idempotency-Key
  const usados = alcanzables(
    [paths, { $ref: `${PREFIJO_REF}Error` }, { $ref: `${PREFIJO_REF}Id` }],
    componentes,
  );
  const schemas: Record<string, EsquemaJson> = {};
  for (const nombre of esquemasRegistrados().keys()) {
    for (const n of [nombre, `${nombre}${SUFIJO_DE_ENTRADA}`]) {
      const esquema = componentes[n];
      if (esquema && usados.has(n)) schemas[n] = esquema;
    }
  }

  return {
    openapi: '3.1.0',
    info: {
      title: opciones.app ? `${opciones.titulo} · ${opciones.app}` : opciones.titulo,
      version: opciones.version,
      description: opciones.descripcion,
    },
    servers: [{ url: '/api/v1' }],
    security: [{ sesion: [] }],
    paths,
    components: {
      securitySchemes: { sesion: { type: 'apiKey', in: 'cookie', name: '__Host-sesion' } },
      parameters: {
        Idempotencia: {
          name: 'Idempotency-Key',
          in: 'header',
          required: true,
          description:
            'La misma al reintentar, también si se perdió la respuesta o si hubo un error. Solo la consume una respuesta 2xx. Se recuerda 24 horas',
          schema: { $ref: `${PREFIJO_REF}Id` },
        },
      },
      responses: {
        Error: {
          description: 'Error',
          content: { 'application/json': { schema: { $ref: `${PREFIJO_REF}Error` } } },
        },
      },
      schemas,
    },
  };
}
