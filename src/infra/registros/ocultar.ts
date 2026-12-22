const OCULTO = '[oculto]';
const PROFUNDIDAD_MAXIMA = 8;

/** Basta con que una de estas palabras forme parte del nombre del campo. */
const PALABRAS_SENSIBLES = new Set([
  'pin',
  'contrasena',
  'contrasenas',
  'password',
  'clave',
  'claves',
  'codigo',
  'codigos',
  'cookie',
  'cookies',
  'authorization',
  'token',
  'tokens',
  'secreto',
  'secreta',
  'secret',
  'totp',
  'enlace',
  'documento',
  'documentos',
  'telefono',
  'telefonos',
  'cuentabancaria',
  'cuentasbancarias',
  'numerobancario',
  'numerocuenta',
  'cuentadestino',
  'iban',
]);

/** Dentro de un campo con una de estas palabras, se trata de una cuenta bancaria. */
const PALABRAS_DE_CUENTA = new Set(['cuenta', 'cuentas', 'bancaria', 'bancarias']);

/** Códigos que no son secretos: el de un error de la API y el de PostgreSQL o del sistema. */
const PERMITIDOS = new Set(['codigoError', 'codigoCausa']);

function palabrasDe(campo: string): string[] {
  return campo
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/([A-Z])([A-Z][a-z])/g, '$1 $2')
    .toLowerCase()
    .split(/[^a-z]+/)
    .filter((p) => p !== '');
}

/** `enCuenta`: el campo está dentro de una cuenta bancaria, donde `numero` es el de la cuenta. */
function esSensible(campo: string, enCuenta: boolean): boolean {
  if (PERMITIDOS.has(campo)) return false;
  const palabras = palabrasDe(campo);
  return (
    (enCuenta && palabras.includes('numero')) ||
    palabras.some((p) => PALABRAS_SENSIBLES.has(p)) ||
    palabras.some((p, i) => PALABRAS_SENSIBLES.has(p + (palabras[i + 1] ?? '')))
  );
}

function esDeCuenta(campo: string): boolean {
  return palabrasDe(campo).some((p) => PALABRAS_DE_CUENTA.has(p));
}

/** Quita el usuario y la contraseña de cualquier URL que aparezca en un texto. */
export function ocultarTexto(texto: string): string {
  return texto.replace(/([a-z][a-z0-9+.-]*:\/\/)[^\s/]*@/gi, `$1${OCULTO}@`);
}

function propiedad(objeto: object, nombre: string): unknown {
  return (objeto as Record<string, unknown>)[nombre];
}

/**
 * Los mensajes de PostgreSQL, Drizzle y JSON.parse repiten datos de la petición: valores de una
 * fila, parámetros de la consulta o un trozo del cuerpo. De esos errores solo queda dónde y qué.
 */
function mensajeConDatos(error: Error): boolean {
  return (
    error instanceof SyntaxError ||
    typeof propiedad(error, 'query') === 'string' ||
    typeof propiedad(error, 'severity') === 'string'
  );
}

function describirError(error: Error, profundidad: number): Record<string, unknown> {
  const descripcion: Record<string, unknown> = {
    tipo: error.name,
    mensaje: mensajeConDatos(error) ? OCULTO : ocultarTexto(error.message),
    // Solo las líneas de la pila: las primeras repiten el mensaje
    pila: (error.stack ?? '').split('\n').filter((linea) => /^\s+at /.test(linea)),
  };
  for (const [origen, destino] of [
    ['code', 'codigoCausa'],
    ['table', 'tabla'],
    ['constraint', 'restriccion'],
  ] as const) {
    const valor = propiedad(error, origen);
    if (typeof valor === 'string') descripcion[destino] = valor;
  }
  if (error.cause !== undefined && profundidad < PROFUNDIDAD_MAXIMA) {
    descripcion['causa'] = limpiar(error.cause, profundidad + 1, new Set(), false);
  }
  return descripcion;
}

function limpiar(
  valor: unknown,
  profundidad: number,
  padres: ReadonlySet<object>,
  enCuenta: boolean,
): unknown {
  if (typeof valor === 'string') return ocultarTexto(valor);
  if (typeof valor === 'bigint') return valor.toString();
  if (typeof valor !== 'object' || valor === null) return valor;
  if (valor instanceof Error) return describirError(valor, profundidad);
  if (valor instanceof Date) return Number.isNaN(valor.getTime()) ? null : valor.toISOString();
  if (ArrayBuffer.isView(valor)) return '[binario]';
  if (padres.has(valor)) return '[circular]';
  if (profundidad >= PROFUNDIDAD_MAXIMA) return '[demasiado profundo]';

  const camino = new Set(padres).add(valor);
  if (valor instanceof Set) {
    return limpiar([...(valor as Set<unknown>)], profundidad, camino, enCuenta);
  }
  if (valor instanceof Map) {
    const entradas = [...(valor as Map<unknown, unknown>)].map(([k, v]) => [String(k), v]);
    return limpiar(Object.fromEntries(entradas), profundidad, camino, enCuenta);
  }
  if (Array.isArray(valor)) {
    return valor.map((v) => limpiar(v, profundidad + 1, camino, enCuenta));
  }
  return Object.fromEntries(
    Object.entries(valor).map(([campo, v]) => [
      campo,
      esSensible(campo, enCuenta)
        ? OCULTO
        : limpiar(v, profundidad + 1, camino, enCuenta || esDeCuenta(campo)),
    ]),
  );
}

/** Copia del valor sin datos sensibles, a cualquier profundidad. */
export function ocultar(valor: unknown): unknown {
  return limpiar(valor, 0, new Set(), false);
}
