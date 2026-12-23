/**
 * Compara dos versiones del contrato y clasifica cada diferencia según `docs/10`:
 * - **parche:** textos y ejemplos (`description`, `summary`, `title` y `examples`);
 * - **menor:** rutas, campos opcionales o valores nuevos;
 * - **mayor:** todo lo demás. Una diferencia que el comparador no sabe clasificar es mayor: lo que
 *   no entiende nunca pasa por un texto.
 *
 * El sentido importa. En una **entrada** (lo que envía la app) rompe lo que estrecha: un campo
 * nuevo obligatorio, un valor que ya no se admite, un límite más corto. En una **salida** (lo que
 * recibe la app) rompe lo que ensancha o quita: un campo que desaparece o puede faltar, un `null`
 * nuevo, un límite más largo. Un valor nuevo de un enum es menor también en las salidas: las apps
 * deben tolerar valores desconocidos (`docs/10`).
 */

export type Nivel = 'mayor' | 'menor' | 'parche';

export interface Cambio {
  readonly nivel: Nivel;
  /** Dónde, como `POST /agencia/envios cuerpo.remitente.nombre`. */
  readonly donde: string;
  readonly que: string;
}

type Sentido = 'entrada' | 'salida';
type Objeto = Readonly<Record<string, unknown>>;

const METODOS = ['get', 'put', 'post', 'delete', 'options', 'head', 'patch', 'trace'] as const;
const ORDEN: Readonly<Record<Nivel, number>> = { parche: 0, menor: 1, mayor: 2 };

function esObjeto(valor: unknown): valor is Objeto {
  return typeof valor === 'object' && valor !== null && !Array.isArray(valor);
}

function objeto(valor: unknown): Objeto {
  return esObjeto(valor) ? valor : {};
}

function lista(valor: unknown): readonly unknown[] {
  return Array.isArray(valor) ? valor : [];
}

/** Lo único que puede cambiar en un parche. */
const CLAVES_DE_TEXTO: ReadonlySet<string> = new Set([
  'description',
  'summary',
  'title',
  'examples',
]);

/** Palabras de un esquema que el comparador sabe clasificar. Las demás, si cambian, son mayores. */
const CLAVES_DE_ESQUEMA: ReadonlySet<string> = new Set([
  'type',
  'enum',
  'default',
  'minLength',
  'maxLength',
  'minimum',
  'maximum',
  'exclusiveMinimum',
  'exclusiveMaximum',
  'minItems',
  'maxItems',
  'minProperties',
  'maxProperties',
  'pattern',
  'format',
  'properties',
  'required',
  'additionalProperties',
  'propertyNames',
  'items',
  'anyOf',
  'oneOf',
]);

/** El valor sin sus textos, en todo el árbol, para saber si cambia algo más que un texto. */
function sinTextos(valor: unknown): unknown {
  if (Array.isArray(valor)) return valor.map(sinTextos);
  if (!esObjeto(valor)) return valor;
  return Object.fromEntries(
    Object.entries(valor)
      .filter(([clave]) => !CLAVES_DE_TEXTO.has(clave))
      .map(([clave, hijo]) => [clave, sinTextos(hijo)]),
  );
}

function iguales(a: unknown, b: unknown): boolean {
  return JSON.stringify(sinTextos(a)) === JSON.stringify(sinTextos(b));
}

function textos(valor: unknown): readonly string[] {
  return lista(valor).filter((v): v is string => typeof v === 'string');
}

/** El más grave de una lista, o `undefined` si está vacía. */
export function nivelMasAlto(cambios: readonly Cambio[]): Nivel | undefined {
  let mayor: Nivel | undefined;
  for (const { nivel } of cambios) {
    if (mayor === undefined || ORDEN[nivel] > ORDEN[mayor]) mayor = nivel;
  }
  return mayor;
}

/** Sigue un `$ref` local, como `#/components/schemas/Xaf`. */
function resolver(documento: Objeto, valor: unknown): { esquema: Objeto; ref?: string } {
  const esquema = objeto(valor);
  const ref = esquema['$ref'];
  if (typeof ref !== 'string' || !ref.startsWith('#/')) return { esquema };
  let actual: unknown = documento;
  for (const parte of ref.slice(2).split('/')) actual = objeto(actual)[parte];
  return { esquema: objeto(actual), ref };
}

class Comparador {
  readonly cambios: Cambio[] = [];
  /** Los `$ref` que se están comparando ahora, de fuera adentro: solo corta un ciclo real. */
  private readonly enCurso = new Set<string>();

  constructor(
    private readonly antes: Objeto,
    private readonly despues: Objeto,
  ) {}

  anotar(nivel: Nivel, donde: string, que: string): void {
    this.cambios.push({ nivel, donde, que });
  }

  /** Rompe en un sentido y es menor en el otro. */
  private segunSentido(sentido: Sentido, rompeEn: Sentido, donde: string, que: string): void {
    this.anotar(sentido === rompeEn ? 'mayor' : 'menor', donde, que);
  }

  comparar(a: unknown, b: unknown, sentido: Sentido, donde: string): void {
    const ra = resolver(this.antes, a);
    const rb = resolver(this.despues, b);
    // Lo que acompaña a un $ref, salvo los textos, también cuenta
    if (ra.ref !== undefined && rb.ref !== undefined) {
      this.desconocidas(objeto(a), objeto(b), new Set(['$ref']), donde, 'junto al $ref');
    }
    // Un esquema compartido se compara en cada sitio donde aparece, para decir dónde rompe
    const clave =
      ra.ref !== undefined && rb.ref !== undefined ? `${ra.ref}|${rb.ref}|${sentido}` : undefined;
    if (clave !== undefined) {
      if (this.enCurso.has(clave)) return;
      this.enCurso.add(clave);
    }
    try {
      this.compararResueltos(ra.esquema, rb.esquema, sentido, donde);
    } finally {
      if (clave !== undefined) this.enCurso.delete(clave);
    }
  }

  private compararResueltos(a: Objeto, b: Objeto, sentido: Sentido, donde: string): void {
    const ra = { esquema: a };
    const rb = { esquema: b };
    const ea = separarNulo(normalizar(this.antes, ra.esquema));
    const eb = separarNulo(normalizar(this.despues, rb.esquema));
    if (ea.nulo !== eb.nulo) {
      if (eb.nulo) this.segunSentido(sentido, 'salida', donde, 'ahora puede ser null');
      else this.segunSentido(sentido, 'entrada', donde, 'ya no admite null');
    }
    // Sin el null puede quedar un $ref ({ anyOf: [{ $ref }, { type: 'null' }] }): se sigue
    if (typeof ea.esquema['$ref'] === 'string' || typeof eb.esquema['$ref'] === 'string') {
      this.comparar(ea.esquema, eb.esquema, sentido, donde);
      return;
    }
    this.compararSinNulo(
      normalizar(this.antes, ea.esquema),
      normalizar(this.despues, eb.esquema),
      sentido,
      donde,
    );
  }

  /**
   * Las claves que nadie compara (ni `conocidas` ni textos): si cambian, mayor. Así lo que el
   * comparador no entiende no se toma por un parche.
   */
  desconocidas(
    a: Objeto,
    b: Objeto,
    conocidas: ReadonlySet<string>,
    donde: string,
    contexto?: string,
  ): void {
    const claves = new Set([...Object.keys(a), ...Object.keys(b)]);
    for (const clave of [...claves].sort()) {
      if (conocidas.has(clave) || CLAVES_DE_TEXTO.has(clave)) continue;
      if (iguales(a[clave], b[clave])) continue;
      this.anotar('mayor', donde, `cambia ${clave}${contexto ? ` ${contexto}` : ''}`);
    }
  }

  private compararSinNulo(a: Objeto, b: Objeto, sentido: Sentido, donde: string): void {
    this.desconocidas(a, b, CLAVES_DE_ESQUEMA, donde);
    const va = variantes(a);
    const vb = variantes(b);
    if (va !== undefined || vb !== undefined) {
      if (va === undefined || vb === undefined) {
        this.anotar('mayor', donde, 'cambia entre una sola forma y varias');
        return;
      }
      this.compararVariantes(va, vb, sentido, donde);
      return;
    }

    const ta = tipos(a);
    const tb = tipos(b);
    if (ta.join() !== tb.join()) {
      this.anotar(
        'mayor',
        donde,
        `cambia el tipo de ${ta.join('|') || 'libre'} a ${tb.join('|') || 'libre'}`,
      );
      return;
    }
    if (sentido === 'entrada' && JSON.stringify(a['default']) !== JSON.stringify(b['default'])) {
      this.anotar('mayor', donde, 'cambia el valor por defecto');
    }
    this.compararEnum(a, b, sentido, donde);
    this.compararLimites(a, b, sentido, donde);
    this.compararObjeto(a, b, sentido, donde);
    if (a['items'] !== undefined || b['items'] !== undefined) {
      this.comparar(a['items'], b['items'], sentido, `${donde}[]`);
    }
  }

  private compararVariantes(
    va: readonly Objeto[],
    vb: readonly Objeto[],
    sentido: Sentido,
    donde: string,
  ): void {
    const porFirma = (vs: readonly Objeto[], documento: Objeto) =>
      new Map(vs.map((v) => [firma(documento, v), v] as const));
    const ma = porFirma(va, this.antes);
    const mb = porFirma(vb, this.despues);
    for (const [clave, v] of ma) {
      const otra = mb.get(clave);
      if (otra === undefined) {
        this.segunSentido(sentido, 'entrada', donde, `desaparece la forma ${clave}`);
      } else {
        this.comparar(v, otra, sentido, `${donde}<${clave}>`);
      }
    }
    for (const clave of mb.keys()) {
      if (!ma.has(clave)) this.segunSentido(sentido, 'salida', donde, `nueva forma ${clave}`);
    }
  }

  private compararEnum(a: Objeto, b: Objeto, sentido: Sentido, donde: string): void {
    if (a['enum'] === undefined && b['enum'] === undefined) return;
    if (a['enum'] === undefined || b['enum'] === undefined) {
      this.segunSentido(
        sentido,
        a['enum'] === undefined ? 'entrada' : 'salida',
        donde,
        a['enum'] === undefined
          ? 'pasa a una lista de valores'
          : 'deja de ser una lista de valores',
      );
      return;
    }
    const ca = new Set(lista(a['enum']).map((v) => JSON.stringify(v)));
    const cb = new Set(lista(b['enum']).map((v) => JSON.stringify(v)));
    for (const v of ca) {
      if (!cb.has(v)) this.segunSentido(sentido, 'entrada', donde, `quita el valor ${v}`);
    }
    for (const v of cb) {
      if (!ca.has(v)) this.anotar('menor', donde, `añade el valor ${v}`);
    }
  }

  private compararLimites(a: Objeto, b: Objeto, sentido: Sentido, donde: string): void {
    // [palabra, true si un valor mayor es más estricto]
    const limites = [
      ['minLength', true],
      ['maxLength', false],
      ['minimum', true],
      ['maximum', false],
      ['exclusiveMinimum', true],
      ['exclusiveMaximum', false],
      ['minItems', true],
      ['maxItems', false],
      ['minProperties', true],
      ['maxProperties', false],
    ] as const;
    for (const [palabra, subirEstrecha] of limites) {
      const x = a[palabra];
      const y = b[palabra];
      if (x === y) continue;
      let estrecha: boolean;
      if (typeof x !== 'number') estrecha = true;
      else if (typeof y !== 'number') estrecha = false;
      else estrecha = y > x === subirEstrecha;
      this.limite(estrecha, sentido, donde, `${palabra}: ${String(x)} → ${String(y)}`);
    }
    for (const palabra of ['pattern', 'format'] as const) {
      const x = a[palabra];
      const y = b[palabra];
      if (x === y) continue;
      if (x === undefined || y === undefined) {
        this.limite(x === undefined, sentido, donde, `${palabra}: ${String(x)} → ${String(y)}`);
      } else {
        this.anotar('mayor', donde, `cambia ${palabra}`);
      }
    }
  }

  /** Estrechar rompe las entradas; ensanchar, las salidas. */
  private limite(estrecha: boolean, sentido: Sentido, donde: string, que: string): void {
    this.segunSentido(sentido, estrecha ? 'entrada' : 'salida', donde, que);
  }

  private compararObjeto(a: Objeto, b: Objeto, sentido: Sentido, donde: string): void {
    const pa = objeto(a['properties']);
    const pb = objeto(b['properties']);
    const ra = new Set(textos(a['required']));
    const rb = new Set(textos(b['required']));
    const campo = (nombre: string) => (donde === '' ? nombre : `${donde}.${nombre}`);

    for (const nombre of Object.keys(pa)) {
      if (!(nombre in pb)) {
        // Las entradas son estrictas: enviar el campo quitado daría VALIDACION
        this.anotar('mayor', campo(nombre), 'desaparece');
        continue;
      }
      if (ra.has(nombre) && !rb.has(nombre)) {
        this.segunSentido(sentido, 'salida', campo(nombre), 'pasa a opcional');
      } else if (!ra.has(nombre) && rb.has(nombre)) {
        this.segunSentido(sentido, 'entrada', campo(nombre), 'pasa a obligatorio');
      }
      this.comparar(pa[nombre], pb[nombre], sentido, campo(nombre));
    }
    for (const nombre of Object.keys(pb)) {
      if (nombre in pa) continue;
      if (sentido === 'entrada' && rb.has(nombre)) {
        this.anotar('mayor', campo(nombre), 'nuevo y obligatorio');
      } else {
        this.anotar('menor', campo(nombre), 'nuevo');
      }
    }

    const xa = a['additionalProperties'];
    const xb = b['additionalProperties'];
    if (esObjeto(xa) && esObjeto(xb)) {
      this.comparar(xa, xb, sentido, `${donde}{}`);
    } else if (JSON.stringify(xa) !== JSON.stringify(xb)) {
      // false es lo más estricto; ausente o true, lo más abierto; un esquema, en medio
      const rango = (x: unknown) => (x === false ? 0 : esObjeto(x) ? 1 : 2);
      this.limite(rango(xb) < rango(xa), sentido, donde, 'cambian los campos libres');
    }
    if (a['propertyNames'] !== undefined || b['propertyNames'] !== undefined) {
      this.comparar(a['propertyNames'], b['propertyNames'], sentido, `${donde}{clave}`);
    }
  }

  compararOperacion(a: Objeto, b: Objeto, donde: string): void {
    this.desconocidas(a, b, CLAVES_DE_OPERACION, donde);
    this.compararApps(a, b, donde);
    if (a['x-permiso'] !== b['x-permiso']) {
      this.anotar('mayor', donde, `cambia el permiso a ${String(b['x-permiso'])}`);
    }
    this.compararErrores(a, b, donde);
    this.compararParametros(a, b, donde);
    this.compararCuerpo(a, b, donde);
    this.compararRespuestas(a, b, donde);
  }

  private compararApps(a: Objeto, b: Objeto, donde: string): void {
    const xa = textos(a['x-apps']);
    const xb = textos(b['x-apps']);
    for (const app of xa) {
      if (!xb.includes(app)) this.anotar('mayor', donde, `deja de estar en la app ${app}`);
    }
    for (const app of xb) {
      if (!xa.includes(app)) this.anotar('menor', donde, `llega a la app ${app}`);
    }
  }

  private compararErrores(a: Objeto, b: Objeto, donde: string): void {
    const xa = textos(a['x-errores']);
    const xb = textos(b['x-errores']);
    for (const codigo of xb) {
      if (!xa.includes(codigo)) this.anotar('menor', donde, `puede responder ${codigo}`);
    }
    for (const codigo of xa) {
      if (!xb.includes(codigo)) this.anotar('menor', donde, `ya no responde ${codigo}`);
    }
  }

  private parametros(documento: Objeto, operacion: Objeto): Map<string, Objeto> {
    const mapa = new Map<string, Objeto>();
    for (const p of lista(operacion['parameters'])) {
      const { esquema } = resolver(documento, p);
      mapa.set(`${String(esquema['in'])}:${String(esquema['name'])}`, esquema);
    }
    return mapa;
  }

  private compararParametros(a: Objeto, b: Objeto, donde: string): void {
    const pa = this.parametros(this.antes, a);
    const pb = this.parametros(this.despues, b);
    for (const [clave, p] of pa) {
      const q = pb.get(clave);
      const lugar = `${donde} ${clave}`;
      if (q === undefined) {
        this.anotar('mayor', lugar, 'desaparece el parámetro');
        continue;
      }
      this.desconocidas(p, q, CLAVES_DE_PARAMETRO, lugar);
      if (p['required'] !== true && q['required'] === true) {
        this.anotar('mayor', lugar, 'pasa a obligatorio');
      } else if (p['required'] === true && q['required'] !== true) {
        this.anotar('menor', lugar, 'pasa a opcional');
      }
      this.comparar(p['schema'], q['schema'], 'entrada', lugar);
    }
    for (const [clave, q] of pb) {
      if (pa.has(clave)) continue;
      const lugar = `${donde} ${clave}`;
      if (q['required'] === true) this.anotar('mayor', lugar, 'nuevo parámetro obligatorio');
      else this.anotar('menor', lugar, 'nuevo parámetro');
    }
  }

  private compararCuerpo(a: Objeto, b: Objeto, donde: string): void {
    const ca = resolver(this.antes, a['requestBody']).esquema;
    const cb = resolver(this.despues, b['requestBody']).esquema;
    const lugar = `${donde} cuerpo`;
    const hayA = a['requestBody'] !== undefined;
    const hayB = b['requestBody'] !== undefined;
    if (!hayA && !hayB) return;
    if (!hayB) {
      this.anotar('mayor', lugar, 'desaparece');
      return;
    }
    if (!hayA) {
      this.anotar(cb['required'] === true ? 'mayor' : 'menor', lugar, 'nuevo');
      return;
    }
    if (ca['required'] !== true && cb['required'] === true) {
      this.anotar('mayor', lugar, 'pasa a obligatorio');
    }
    this.desconocidas(ca, cb, new Set(['required', 'content']), lugar);
    this.compararContenido(ca, cb, 'entrada', lugar);
  }

  compararContenido(a: Objeto, b: Objeto, sentido: Sentido, donde: string): void {
    const ma = objeto(a['content']);
    const mb = objeto(b['content']);
    for (const tipo of Object.keys(ma)) {
      if (!(tipo in mb)) {
        this.anotar('mayor', donde, `deja de aceptar o dar ${tipo}`);
        continue;
      }
      const xa = objeto(ma[tipo]);
      const xb = objeto(mb[tipo]);
      this.desconocidas(xa, xb, new Set(['schema']), donde, `de ${tipo}`);
      this.comparar(xa['schema'], xb['schema'], sentido, donde);
    }
    for (const tipo of Object.keys(mb)) {
      if (!(tipo in ma)) this.segunSentido(sentido, 'salida', donde, `nuevo tipo ${tipo}`);
    }
  }

  private compararRespuestas(a: Objeto, b: Objeto, donde: string): void {
    const ra = objeto(a['responses']);
    const rb = objeto(b['responses']);
    const exitos = (r: Objeto) => Object.keys(r).filter((e) => e.startsWith('2'));
    const ea = exitos(ra);
    const eb = exitos(rb);
    if (ea.join() !== eb.join()) {
      this.anotar('mayor', donde, `cambia la respuesta de ${ea.join(',')} a ${eb.join(',')}`);
      return;
    }
    for (const estado of ea)
      this.compararRespuesta(ra[estado], rb[estado], `${donde} respuesta ${estado}`);

    // Los estados de error son como x-errores: añadir o quitar uno es menor
    const errores = (r: Objeto) => Object.keys(r).filter((e) => !e.startsWith('2'));
    const xa = errores(ra);
    const xb = errores(rb);
    for (const estado of xb) {
      if (!xa.includes(estado)) this.anotar('menor', donde, `puede responder el estado ${estado}`);
    }
    for (const estado of xa) {
      if (!xb.includes(estado)) {
        this.anotar('menor', donde, `ya no responde el estado ${estado}`);
      } else if (!iguales(ra[estado], rb[estado])) {
        // Si las dos apuntan a la misma respuesta común, se compara una vez, en compararContratos
        this.compararRespuesta(ra[estado], rb[estado], `${donde} respuesta ${estado}`);
      }
    }
  }

  compararRespuesta(a: unknown, b: unknown, donde: string): void {
    const x = resolver(this.antes, a);
    const y = resolver(this.despues, b);
    if (x.ref !== y.ref) this.anotar('mayor', donde, 'cambia la respuesta común a la que apunta');
    this.desconocidas(x.esquema, y.esquema, new Set(['content']), donde);
    this.compararContenido(x.esquema, y.esquema, 'salida', donde);
  }
}

/**
 * Formas distintas de decir lo mismo, que no son cambios: `allOf` se une en un solo objeto; un
 * valor fijo es una lista de un valor; una unión de valores fijos, una lista; y con una lista de
 * valores el tipo sobra (`{ const: true }` y `{ type: 'boolean', const: true }` son iguales).
 */
function normalizar(documento: Objeto, original: Objeto): Objeto {
  let esquema = original;
  const partes = esquema['allOf'];
  if (Array.isArray(partes)) {
    const resto = Object.fromEntries(Object.entries(esquema).filter(([k]) => k !== 'allOf'));
    const unidas = partes.map((p) => normalizar(documento, resolver(documento, p).esquema));
    esquema = {
      type: 'object',
      ...(Object.assign({}, ...unidas, resto) as Objeto),
      properties: Object.assign({}, ...unidas.map((u) => objeto(u['properties']))) as Objeto,
      required: [...new Set(unidas.flatMap((u) => textos(u['required'])))],
    };
  }
  const vs = variantes(esquema);
  if (vs !== undefined && vs.length > 0) {
    const fijos = vs.map((v) => resolver(documento, v).esquema);
    if (fijos.every((v) => 'const' in v && v['type'] !== 'null')) {
      const resto = Object.fromEntries(
        Object.entries(esquema).filter(([k]) => k !== 'anyOf' && k !== 'oneOf'),
      );
      esquema = { ...resto, enum: fijos.map((v) => v['const']) };
    }
  }
  if ('const' in esquema) {
    const resto = Object.fromEntries(Object.entries(esquema).filter(([k]) => k !== 'const'));
    esquema = { ...resto, enum: [esquema['const']] };
  }
  if ('enum' in esquema && 'type' in esquema) {
    const tipo = esquema['type'];
    const conNulo = Array.isArray(tipo) && tipo.includes('null');
    const resto = Object.fromEntries(Object.entries(esquema).filter(([k]) => k !== 'type'));
    esquema = conNulo ? { ...resto, enum: [...lista(resto['enum']), null] } : resto;
  }
  return esquema;
}

/** Quita `null` de un esquema y dice si lo admitía. */
function separarNulo(esquema: Objeto): { esquema: Objeto; nulo: boolean } {
  const valores = esquema['enum'];
  if (Array.isArray(valores) && valores.includes(null)) {
    return { esquema: { ...esquema, enum: valores.filter((v) => v !== null) }, nulo: true };
  }
  const tipo = esquema['type'];
  if (Array.isArray(tipo) && tipo.includes('null')) {
    const resto = tipo.filter((t) => t !== 'null');
    return { esquema: { ...esquema, type: resto.length === 1 ? resto[0] : resto }, nulo: true };
  }
  for (const palabra of ['anyOf', 'oneOf'] as const) {
    const vs = esquema[palabra];
    if (!Array.isArray(vs)) continue;
    const sinNulo = vs.filter((v) => objeto(v)['type'] !== 'null');
    if (sinNulo.length === vs.length) continue;
    const resto = Object.fromEntries(Object.entries(esquema).filter(([k]) => k !== palabra));
    if (sinNulo.length === 1) return { esquema: { ...resto, ...objeto(sinNulo[0]) }, nulo: true };
    return { esquema: { ...resto, [palabra]: sinNulo }, nulo: true };
  }
  return { esquema, nulo: false };
}

function variantes(esquema: Objeto): readonly Objeto[] | undefined {
  const vs = esquema['anyOf'] ?? esquema['oneOf'];
  return Array.isArray(vs) ? vs.map(objeto) : undefined;
}

function tipos(esquema: Objeto): readonly string[] {
  const tipo = esquema['type'];
  return (Array.isArray(tipo) ? textos(tipo) : typeof tipo === 'string' ? [tipo] : []).toSorted();
}

/** Lo que identifica una forma de una unión: su `$ref`, su discriminador o su tipo. */
function firma(documento: Objeto, variante: Objeto): string {
  const ref = variante['$ref'];
  if (typeof ref === 'string') return ref.replace('#/components/schemas/', '');
  const { esquema } = resolver(documento, variante);
  for (const [nombre, propiedad] of Object.entries(objeto(esquema['properties']))) {
    const fijo = objeto(propiedad)['const'];
    if (typeof fijo === 'string') return `${nombre}=${fijo}`;
  }
  return tipos(esquema).join('|') || JSON.stringify(esquema);
}

/** Lo que `compararOperacion` sabe clasificar. */
const CLAVES_DE_OPERACION: ReadonlySet<string> = new Set([
  'x-apps',
  'x-permiso',
  'x-errores',
  'parameters',
  'requestBody',
  'responses',
]);

const CLAVES_DE_PARAMETRO: ReadonlySet<string> = new Set(['name', 'in', 'required', 'schema']);

/**
 * Lo que queda fuera de las rutas y de lo que se compara a través de ellas: `servers`, `security`,
 * los esquemas de seguridad... Sin textos ni versión.
 */
function restoDelDocumento(documento: Objeto): unknown {
  const sin = (o: Objeto, claves: readonly string[]) =>
    Object.fromEntries(Object.entries(o).filter(([k]) => !claves.includes(k)));
  return sinTextos({
    ...sin(documento, ['paths', 'info', 'components']),
    info: sin(objeto(documento['info']), ['version']),
    components: sin(objeto(documento['components']), ['schemas', 'parameters', 'responses']),
  });
}

function operaciones(documento: Objeto): Map<string, Objeto> {
  const mapa = new Map<string, Objeto>();
  for (const [ruta, item] of Object.entries(objeto(documento['paths']))) {
    for (const metodo of METODOS) {
      const operacion = objeto(item)[metodo];
      if (esObjeto(operacion)) mapa.set(`${metodo.toUpperCase()} ${ruta}`, operacion);
    }
  }
  return mapa;
}

function sinVersion(documento: Objeto): string {
  return JSON.stringify({ ...documento, info: { ...objeto(documento['info']), version: '' } });
}

/** Todas las diferencias entre la versión publicada y la nueva, con su nivel. */
export function compararContratos(
  documentoAntes: object,
  documentoDespues: object,
): readonly Cambio[] {
  const antes = objeto(documentoAntes);
  const despues = objeto(documentoDespues);
  const comparador = new Comparador(antes, despues);
  const oa = operaciones(antes);
  const ob = operaciones(despues);
  const rutasA = objeto(antes['paths']);
  const rutasB = objeto(despues['paths']);
  for (const ruta of Object.keys(rutasA)) {
    if (ruta in rutasB) {
      comparador.desconocidas(objeto(rutasA[ruta]), objeto(rutasB[ruta]), new Set(METODOS), ruta);
    }
  }
  for (const [clave, operacion] of oa) {
    const otra = ob.get(clave);
    if (otra === undefined) comparador.anotar('mayor', clave, 'desaparece la ruta');
    else comparador.compararOperacion(operacion, otra, clave);
  }
  for (const clave of ob.keys()) {
    if (!oa.has(clave)) comparador.anotar('menor', clave, 'nueva ruta');
  }
  // Las respuestas comunes (la de error), una vez
  const comunesA = objeto(objeto(antes['components'])['responses']);
  const comunesB = objeto(objeto(despues['components'])['responses']);
  for (const nombre of Object.keys(comunesA)) {
    const lugar = `respuesta común ${nombre}`;
    if (!(nombre in comunesB)) comparador.anotar('mayor', lugar, 'desaparece');
    else comparador.compararRespuesta(comunesA[nombre], comunesB[nombre], lugar);
  }
  if (JSON.stringify(restoDelDocumento(antes)) !== JSON.stringify(restoDelDocumento(despues))) {
    comparador.anotar(
      'mayor',
      '',
      'cambia algo fuera de las rutas: servidores, seguridad o componentes',
    );
  }
  if (comparador.cambios.length === 0 && sinVersion(antes) !== sinVersion(despues)) {
    comparador.anotar('parche', '', 'cambian textos o ejemplos');
  }
  return comparador.cambios;
}

interface Version {
  readonly mayor: number;
  readonly menor: number;
  readonly parche: number;
  readonly previa: string | undefined;
}

export function leerVersion(texto: string): Version | undefined {
  const partes = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/.exec(texto);
  if (partes === null) return undefined;
  const [, mayor = '', menor = '', parche = '', previa] = partes;
  return { mayor: Number(mayor), menor: Number(menor), parche: Number(parche), previa };
}

/** Qué subió de una versión a otra, o `undefined` si la nueva no es posterior. */
function subida(antes: Version, despues: Version): Nivel | 'previa' | undefined {
  if (despues.mayor !== antes.mayor) return despues.mayor > antes.mayor ? 'mayor' : undefined;
  if (despues.menor !== antes.menor) return despues.menor > antes.menor ? 'menor' : undefined;
  if (despues.parche !== antes.parche) return despues.parche > antes.parche ? 'parche' : undefined;
  // Misma base: 1.0.0-borrador.9 → 1.0.0 sube; 1.0.0 → 1.0.0-x baja
  if (antes.previa === despues.previa) return undefined;
  if (antes.previa === undefined) return undefined;
  if (despues.previa === undefined) return 'previa';
  return despues.previa > antes.previa ? 'previa' : undefined;
}

export interface Veredicto {
  readonly valido: boolean;
  readonly motivo: string;
  readonly cambios: readonly Cambio[];
  readonly nivelNecesario: Nivel | undefined;
}

/**
 * Comprueba que la versión nueva sube lo bastante respecto a la publicada. Mientras la publicada
 * sea una versión previa (un borrador), basta con que la nueva sea posterior.
 */
export function comprobarCompatibilidad(
  documentoPublicado: object,
  documentoNuevo: object,
): Veredicto {
  const publicado = objeto(documentoPublicado);
  const nuevo = objeto(documentoNuevo);
  const textoA = String(objeto(publicado['info'])['version']);
  const textoB = String(objeto(nuevo['info'])['version']);
  const cambios = compararContratos(publicado, nuevo);
  const nivelNecesario = nivelMasAlto(cambios);
  const veredicto = (valido: boolean, motivo: string): Veredicto => ({
    valido,
    motivo,
    cambios,
    nivelNecesario,
  });

  const va = leerVersion(textoA);
  const vb = leerVersion(textoB);
  if (va === undefined || vb === undefined) {
    return veredicto(false, `Versión no válida: ${va === undefined ? textoA : textoB}`);
  }
  if (textoA === textoB) {
    return nivelNecesario === undefined
      ? veredicto(true, `Sin cambios respecto a ${textoA}`)
      : veredicto(false, `El contrato cambia y sigue en ${textoA}: sube la versión`);
  }
  const subio = subida(va, vb);
  if (subio === undefined) return veredicto(false, `${textoB} no es posterior a ${textoA}`);
  if (va.previa !== undefined || subio === 'previa' || nivelNecesario === undefined) {
    return veredicto(true, `${textoA} → ${textoB}`);
  }
  if (ORDEN[subio] < ORDEN[nivelNecesario]) {
    return veredicto(
      false,
      `${textoA} → ${textoB} es un cambio ${subio}, pero hay cambios de nivel ${nivelNecesario}`,
    );
  }
  return veredicto(true, `${textoA} → ${textoB}`);
}
