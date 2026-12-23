import { describe, expect, it } from 'vitest';
import { contrato } from './exportacion.js';
import {
  compararContratos,
  comprobarCompatibilidad,
  leerVersion,
  nivelMasAlto,
  type Nivel,
} from './compatibilidad.js';

type Esquema = Record<string, unknown>;

/** Un contrato mínimo: una ruta con cuerpo, una consulta y una respuesta. */
function base(version = '1.0.0'): Esquema {
  return {
    openapi: '3.1.0',
    info: { title: 'Prueba', version, description: 'Texto' },
    servers: [{ url: '/api/v1' }],
    security: [{ sesion: [] }],
    paths: {
      '/cosas': {
        post: {
          'x-apps': ['admin', 'agente'],
          'x-permiso': 'agencia',
          'x-errores': ['VALIDACION'],
          parameters: [
            {
              name: 'limite',
              in: 'query',
              required: false,
              schema: { type: 'integer', maximum: 100 },
            },
          ],
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    nombre: { type: 'string', maxLength: 120 },
                    tipo: { type: 'string', enum: ['a', 'b'] },
                    nota: { type: 'string' },
                  },
                  required: ['nombre', 'tipo'],
                  additionalProperties: false,
                },
              },
            },
          },
          responses: {
            '201': {
              description: 'Correcto',
              content: { 'application/json': { schema: { $ref: '#/components/schemas/Cosa' } } },
            },
          },
        },
      },
    },
    components: {
      securitySchemes: { sesion: { type: 'apiKey', in: 'cookie', name: '__Host-sesion' } },
      schemas: {
        Cosa: {
          type: 'object',
          properties: {
            id: { type: 'string' },
            estado: { type: 'string', enum: ['nueva', 'hecha'] },
            importe: { type: 'string', pattern: '^\\d+$' },
            nota: { anyOf: [{ type: 'string' }, { type: 'null' }] },
          },
          required: ['id', 'estado', 'importe', 'nota'],
          additionalProperties: false,
        },
      },
    },
  };
}

/** Copia de `base` con un cambio aplicado. */
function con(cambiar: (c: Esquema) => void, version?: string): Esquema {
  const copia = structuredClone(base(version));
  cambiar(copia);
  return copia;
}

const op = (c: Esquema) => (c['paths'] as Esquema)['/cosas'] as Record<'post', Esquema>;
const cuerpo = (c: Esquema) =>
  (((op(c).post['requestBody'] as Esquema)['content'] as Esquema)['application/json'] as Esquema)[
    'schema'
  ] as Esquema & { properties: Record<string, Esquema>; required: string[] };
const cosa = (c: Esquema) =>
  ((c['components'] as Esquema)['schemas'] as Esquema)['Cosa'] as Esquema & {
    properties: Record<string, Esquema>;
    required: string[];
  };

function nivel(cambiar: (c: Esquema) => void): Nivel | undefined {
  return nivelMasAlto(compararContratos(base(), con(cambiar)));
}

describe('clasifica cada cambio como docs/10', () => {
  it('sin cambios no hay nada', () => {
    expect(compararContratos(base(), base())).toEqual([]);
  });

  it.each<[string, (c: Esquema) => void]>([
    ['quitar una ruta', (c) => delete (c['paths'] as Esquema)['/cosas']],
    ['quitar un campo de una salida', (c) => delete cosa(c).properties['importe']],
    ['quitar un campo de una entrada estricta', (c) => delete cuerpo(c).properties['nota']],
    [
      'una salida obligatoria pasa a opcional',
      (c) => (cosa(c).required = ['id', 'estado', 'nota']),
    ],
    [
      'una salida pasa a admitir null',
      (c) => (cosa(c).properties['id'] = { type: ['string', 'null'] }),
    ],
    ['una entrada opcional pasa a obligatoria', (c) => cuerpo(c).required.push('nota')],
    [
      'un campo nuevo obligatorio en la entrada',
      (c) => {
        cuerpo(c).properties['extra'] = { type: 'string' };
        cuerpo(c).required.push('extra');
      },
    ],
    [
      'quitar un valor de un enum de entrada',
      (c) => (cuerpo(c).properties['tipo'] = { type: 'string', enum: ['a'] }),
    ],
    [
      'acortar un límite de entrada',
      (c) => (cuerpo(c).properties['nombre'] = { type: 'string', maxLength: 60 }),
    ],
    [
      'cambiar el patrón',
      (c) => (cosa(c).properties['importe'] = { type: 'string', pattern: '^-?\\d+$' }),
    ],
    ['cambiar un tipo', (c) => (cosa(c).properties['importe'] = { type: 'integer' })],
    [
      'un parámetro nuevo obligatorio',
      (c) =>
        (op(c).post['parameters'] as unknown[]).push({
          name: 'Idempotency-Key',
          in: 'header',
          required: true,
          schema: { type: 'string' },
        }),
    ],
    [
      'un parámetro opcional pasa a obligatorio',
      (c) =>
        ((op(c).post['parameters'] as Esquema[])[0] = {
          name: 'limite',
          in: 'query',
          required: true,
          schema: { type: 'integer', maximum: 100 },
        }),
    ],
    [
      'cambiar el estado de éxito',
      (c) => {
        const respuestas = op(c).post['responses'] as Esquema;
        respuestas['200'] = respuestas['201'];
        delete respuestas['201'];
      },
    ],
    ['quitar una app', (c) => (op(c).post['x-apps'] = ['admin'])],
    ['cambiar el permiso', (c) => (op(c).post['x-permiso'] = 'admin')],
    ['quitar el cuerpo', (c) => delete op(c).post['requestBody']],
  ])('mayor: %s', (_nombre, cambiar) => {
    expect(nivel(cambiar)).toBe('mayor');
  });

  it('alargar un límite de salida es mayor; acortarlo, menor', () => {
    const conLimite = (n: number) => (c: Esquema) => {
      cosa(c).properties['id'] = { type: 'string', maxLength: n };
    };
    const antes = con(conLimite(10));
    expect(nivelMasAlto(compararContratos(antes, con(conLimite(20))))).toBe('mayor');
    expect(nivelMasAlto(compararContratos(antes, con(conLimite(5))))).toBe('menor');
  });

  it.each<[string, (c: Esquema) => void]>([
    ['una ruta nueva', (c) => ((c['paths'] as Esquema)['/otras'] = { get: { responses: {} } })],
    ['un campo nuevo en una salida', (c) => (cosa(c).properties['nuevo'] = { type: 'string' })],
    [
      'un campo opcional nuevo en una entrada',
      (c) => (cuerpo(c).properties['nuevo'] = { type: 'string' }),
    ],
    [
      'un valor nuevo en un enum de salida',
      (c) =>
        (cosa(c).properties['estado'] = { type: 'string', enum: ['nueva', 'hecha', 'anulada'] }),
    ],
    [
      'un valor nuevo en un enum de entrada',
      (c) => (cuerpo(c).properties['tipo'] = { type: 'string', enum: ['a', 'b', 'c'] }),
    ],
    ['una entrada obligatoria pasa a opcional', (c) => (cuerpo(c).required = ['nombre'])],
    [
      'alargar un límite de entrada',
      (c) => (cuerpo(c).properties['nombre'] = { type: 'string', maxLength: 200 }),
    ],
    ['una salida deja de admitir null', (c) => (cosa(c).properties['nota'] = { type: 'string' })],
    ['un error nuevo', (c) => (op(c).post['x-errores'] = ['VALIDACION', 'NO_ENCONTRADO'])],
    ['una app nueva', (c) => (op(c).post['x-apps'] = ['admin', 'agente', 'cliente'])],
    [
      'un parámetro nuevo opcional',
      (c) =>
        (op(c).post['parameters'] as unknown[]).push({
          name: 'desde',
          in: 'query',
          required: false,
          schema: { type: 'string' },
        }),
    ],
  ])('menor: %s', (_nombre, cambiar) => {
    expect(nivel(cambiar)).toBe('menor');
  });

  it.each<[string, (c: Esquema) => void]>([
    ['un texto', (c) => ((c['info'] as Esquema)['description'] = 'Otro texto')],
    [
      'una descripción de campo',
      (c) => (cosa(c).properties['id'] = { type: 'string', description: 'El id' }),
    ],
    [
      'un ejemplo',
      (c) =>
        (cosa(c).properties['importe'] = { type: 'string', pattern: '^\\d+$', examples: ['5'] }),
    ],
  ])('parche: %s', (_nombre, cambiar) => {
    expect(nivel(cambiar)).toBe('parche');
  });

  it.each<[string, (c: Esquema) => void]>([
    [
      'un valor fijo con o sin tipo',
      (c) => (cosa(c).properties['id'] = { type: 'string', const: 'x' }),
    ],
  ])('formas equivalentes no son cambios: %s', (_nombre, cambiar) => {
    const antes = con((c) => (cosa(c).properties['id'] = { const: 'x' }));
    // El texto del JSON cambia, así que a lo sumo es un parche
    expect(nivelMasAlto(compararContratos(antes, con(cambiar)))).toBe('parche');
  });

  it('una unión de valores fijos es igual que un enum, y allOf igual que el objeto unido', () => {
    const antes = con((c) => {
      cosa(c).properties['estado'] = { type: 'string', enum: ['nueva', 'hecha'] };
    });
    const despues = con((c) => {
      cosa(c).properties['estado'] = {
        anyOf: [
          { type: 'string', const: 'nueva' },
          { type: 'string', const: 'hecha' },
        ],
      };
      const schemas = (c['components'] as Esquema)['schemas'] as Esquema;
      const { id, ...resto } = cosa(c).properties;
      schemas['Base'] = { type: 'object', properties: { id }, required: ['id'] };
      schemas['Cosa'] = {
        allOf: [
          { $ref: '#/components/schemas/Base' },
          {
            type: 'object',
            properties: resto,
            required: ['estado', 'importe', 'nota'],
            additionalProperties: false,
          },
        ],
      };
    });
    expect(compararContratos(antes, despues).filter((c) => c.nivel !== 'parche')).toEqual([]);
  });

  it('un esquema en línea que pasa a un $ref igual no es un cambio, aunque admita null', () => {
    const numero = { type: 'string', pattern: '^[A-Z0-9]{8,34}$' };
    const antes = con((c) => {
      cosa(c).properties['numero'] = { anyOf: [numero, { type: 'null' }] };
      cuerpo(c).properties['numero'] = numero;
    });
    const despues = con((c) => {
      ((c['components'] as Esquema)['schemas'] as Esquema)['Numero'] = numero;
      const ref = { $ref: '#/components/schemas/Numero' };
      cosa(c).properties['numero'] = { anyOf: [ref, { type: 'null' }] };
      cuerpo(c).properties['numero'] = ref;
    });
    expect(compararContratos(antes, despues).filter((c) => c.nivel !== 'parche')).toEqual([]);
    const otroPatron = structuredClone(despues);
    (((otroPatron['components'] as Esquema)['schemas'] as Esquema)['Numero'] as Esquema)[
      'pattern'
    ] = '^[0-9]{8,34}$';
    expect(nivelMasAlto(compararContratos(antes, otroPatron))).toBe('mayor');
  });

  it('dice dónde está cada cambio', () => {
    const cambios = compararContratos(
      base(),
      con((c) => delete cosa(c).properties['importe']),
    );
    expect(cambios).toContainEqual({
      nivel: 'mayor',
      donde: 'POST /cosas respuesta 201.importe',
      que: 'desaparece',
    });
  });

  it('un cambio en un esquema compartido se anota en cada sitio donde aparece', () => {
    const conImporte = (patron: string) => (c: Esquema) => {
      cosa(c).properties['importe'] = { $ref: '#/components/schemas/Importe' };
      cuerpo(c).properties['importe'] = { $ref: '#/components/schemas/Importe' };
      ((c['components'] as Esquema)['schemas'] as Esquema)['Importe'] = {
        type: 'string',
        pattern: patron,
      };
    };
    const cambios = compararContratos(con(conImporte('^\\d+$')), con(conImporte('^[1-9]\\d*$')));
    expect(cambios.map((c) => c.donde)).toEqual([
      'POST /cosas cuerpo.importe',
      'POST /cosas respuesta 201.importe',
    ]);
  });

  it('no entra en bucle con esquemas recursivos', () => {
    const recursivo = (c: Esquema) => {
      cosa(c).properties['hijos'] = { type: 'array', items: { $ref: '#/components/schemas/Cosa' } };
    };
    expect(compararContratos(con(recursivo), con(recursivo))).toEqual([]);
  });
});

describe('lo que el comparador no clasifica es mayor, nunca un parche', () => {
  const lista = (c: Esquema, campo: Esquema) => (cosa(c).properties['lista'] = campo);
  const deCadenas = { type: 'array', items: { type: 'string' } };
  /** Una respuesta de error común con su propio esquema, que ninguna ruta usa de otra forma. */
  const conError = (c: Esquema, campos: string[]) => {
    const componentes = c['components'] as Esquema;
    (componentes['schemas'] as Esquema)['Fallo'] = {
      type: 'object',
      properties: Object.fromEntries(campos.map((n) => [n, { type: 'string' }])),
      required: campos,
    };
    componentes['responses'] = {
      Error: {
        content: { 'application/json': { schema: { $ref: '#/components/schemas/Fallo' } } },
      },
    };
  };

  it.each<[string, (c: Esquema) => void, (c: Esquema) => void]>([
    [
      'cambiar la cookie de la sesión',
      () => undefined,
      (c) => {
        const esquemas = (c['components'] as Esquema)['securitySchemes'] as Esquema;
        (esquemas['sesion'] as Esquema)['name'] = 'otra-cookie';
      },
    ],
    ['cambiar servers', () => undefined, (c) => (c['servers'] = [{ url: '/api/v2' }])],
    ['cambiar la seguridad general', () => undefined, (c) => (c['security'] = [])],
    [
      'quitar security de una ruta pública',
      (c) => (op(c).post['security'] = []),
      (c) => delete op(c).post['security'],
    ],
    [
      'añadir multipleOf',
      () => undefined,
      (c) => (cosa(c).properties['importe'] = { type: 'string', pattern: '^\\d+$', multipleOf: 5 }),
    ],
    [
      'añadir uniqueItems',
      (c) => lista(c, deCadenas),
      (c) => lista(c, { ...deCadenas, uniqueItems: true }),
    ],
    [
      'cambiar prefixItems',
      (c) => lista(c, { type: 'array', prefixItems: [{ type: 'string' }] }),
      (c) => lista(c, { type: 'array', prefixItems: [{ type: 'integer' }] }),
    ],
    [
      'añadir not',
      (c) => lista(c, deCadenas),
      (c) => lista(c, { ...deCadenas, not: { maxItems: 0 } }),
    ],
    [
      'algo junto a un $ref',
      (c) => (cosa(c).properties['otra'] = { $ref: '#/components/schemas/Cosa' }),
      (c) => (cosa(c).properties['otra'] = { $ref: '#/components/schemas/Cosa', default: {} }),
    ],
    [
      'cambiar el operationId',
      (c) => (op(c).post['operationId'] = 'crearCosa'),
      (c) => (op(c).post['operationId'] = 'nuevaCosa'),
    ],
    [
      'cambiar el estilo de un parámetro',
      () => undefined,
      (c) => (((op(c).post['parameters'] as Esquema[])[0] as Esquema)['style'] = 'deepObject'),
    ],
    [
      'quitar un campo de la respuesta de error común',
      (c) => {
        conError(c, ['codigo', 'mensaje']);
      },
      (c) => {
        conError(c, ['codigo']);
      },
    ],
  ])('mayor: %s', (_nombre, preparar, cambiar) => {
    const antes = con(preparar);
    const despues = con((c) => {
      preparar(c);
      cambiar(c);
    });
    expect(nivelMasAlto(compararContratos(antes, despues))).toBe('mayor');
    expect(
      comprobarCompatibilidad(antes, {
        ...despues,
        info: { title: 'Prueba', version: '1.0.1', description: 'Texto' },
      }).valido,
    ).toBe(false);
  });

  it.each<[string, (c: Esquema) => void]>([
    ['un título', (c) => ((c['info'] as Esquema)['title'] = 'Otro título')],
    ['un resumen de ruta', (c) => (op(c).post['summary'] = 'Crea una cosa')],
    [
      'la descripción de una cookie',
      (c) => {
        const esquemas = (c['components'] as Esquema)['securitySchemes'] as Esquema;
        (esquemas['sesion'] as Esquema)['description'] = 'La sesión';
      },
    ],
  ])('parche: %s', (_nombre, cambiar) => {
    expect(nivel(cambiar)).toBe('parche');
  });

  it('en el contrato real, cambiar la cookie o los servers sin subir la mayor falla', () => {
    const publicado = contrato();
    const conCookie = structuredClone(publicado);
    conCookie.info.version = '1.0.1';
    conCookie.components.securitySchemes['sesion'] = { type: 'apiKey', in: 'cookie', name: 'x' };
    expect(comprobarCompatibilidad(publicado, conCookie).valido).toBe(false);
    const conServers = structuredClone(publicado);
    conServers.info.version = '1.1.0';
    conServers.servers = [{ url: '/api/v2' }];
    expect(comprobarCompatibilidad(publicado, conServers).valido).toBe(false);
  });
});

describe('versión', () => {
  const quitarCampo = (c: Esquema) => delete cosa(c).properties['importe'];
  const campoNuevo = (c: Esquema) => (cosa(c).properties['nuevo'] = { type: 'string' });

  it('quitar un campo sin subir la versión mayor falla', () => {
    for (const version of ['1.0.0', '1.0.1', '1.1.0']) {
      const veredicto = comprobarCompatibilidad(base(), con(quitarCampo, version));
      expect(veredicto.valido, version).toBe(false);
      expect(veredicto.nivelNecesario).toBe('mayor');
    }
    expect(comprobarCompatibilidad(base(), con(quitarCampo, '2.0.0')).valido).toBe(true);
  });

  it('un campo nuevo exige al menos una versión menor', () => {
    expect(comprobarCompatibilidad(base(), con(campoNuevo, '1.0.1')).valido).toBe(false);
    expect(comprobarCompatibilidad(base(), con(campoNuevo, '1.1.0')).valido).toBe(true);
  });

  it('un cambio de texto exige al menos un parche', () => {
    const texto = (c: Esquema) => ((c['info'] as Esquema)['description'] = 'Otro');
    expect(comprobarCompatibilidad(base(), con(texto)).valido).toBe(false);
    expect(comprobarCompatibilidad(base(), con(texto, '1.0.1')).valido).toBe(true);
  });

  it('sin cambios vale la misma versión; una versión anterior nunca', () => {
    expect(comprobarCompatibilidad(base(), base()).valido).toBe(true);
    expect(comprobarCompatibilidad(base('1.2.0'), base('1.1.9')).valido).toBe(false);
    expect(comprobarCompatibilidad(base('1.0.0'), base('1.0.0-borrador.1')).valido).toBe(false);
  });

  it('desde un borrador publicado basta con que la versión sea posterior', () => {
    const borrador = base('1.0.0-borrador.9');
    expect(comprobarCompatibilidad(borrador, con(quitarCampo, '1.0.0')).valido).toBe(true);
    expect(comprobarCompatibilidad(borrador, con(quitarCampo, '1.0.0-borrador.10')).valido).toBe(
      false,
    );
    expect(comprobarCompatibilidad(borrador, con(quitarCampo, '1.0.0-borrador.9')).valido).toBe(
      false,
    );
  });

  it('rechaza una versión que no es semántica', () => {
    expect(comprobarCompatibilidad(base(), base('uno')).valido).toBe(false);
    expect(leerVersion('1.0')).toBeUndefined();
    expect(leerVersion('1.2.3-borrador.4')).toEqual({
      mayor: 1,
      menor: 2,
      parche: 3,
      previa: 'borrador.4',
    });
  });
});

it('el contrato actual no tiene cambios respecto a sí mismo', () => {
  expect(compararContratos(contrato(), contrato())).toEqual([]);
});
