import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { describe, expect, it } from 'vitest';

// F02: solo el libro escribe en `cuenta`, `asiento` y `movimiento`. Y solo bloqueos.ts usa
// FOR UPDATE, para que el orden de docs/03 se compruebe siempre (decisión del H4, fase 04).

const RAIZ = 'src';

function archivos(carpeta: string): string[] {
  return readdirSync(carpeta, { withFileTypes: true }).flatMap((e) => {
    const ruta = join(carpeta, e.name);
    if (e.isDirectory()) return archivos(ruta);
    return e.name.endsWith('.ts') && !e.name.endsWith('.prueba.ts') ? [ruta] : [];
  });
}

const TABLAS_DEL_LIBRO = '(cuenta|asiento|movimiento)';
const ESCRITURA_SQL = new RegExp(
  `\\b(INSERT\\s+INTO|UPDATE|DELETE\\s+FROM|TRUNCATE(\\s+TABLE)?)\\s+"?${TABLAS_DEL_LIBRO}"?\\b`,
  'i',
);
const ESCRITURA_DRIZZLE = new RegExp(`\\.(insert|update|delete)\\(\\s*${TABLAS_DEL_LIBRO}\\b`);
const BLOQUEO_SQL = /\bFOR\s+(NO\s+KEY\s+)?(UPDATE|SHARE)\b|\bFOR\s+KEY\s+SHARE\b/i;
const BLOQUEO_DRIZZLE = /\.for\(\s*['"`](update|share|no key update|key share)/i;

function escribeEnElLibro(codigo: string): boolean {
  return ESCRITURA_SQL.test(codigo) || ESCRITURA_DRIZZLE.test(codigo);
}

function bloqueaFilas(codigo: string): boolean {
  return BLOQUEO_SQL.test(codigo) || BLOQUEO_DRIZZLE.test(codigo);
}

const posix = (ruta: string): string => relative('.', ruta).split(sep).join('/');

describe('detectores', () => {
  it.each([
    'INSERT INTO cuenta (tipo) VALUES ($1)',
    'update "cuenta" set saldo = 0',
    'DELETE FROM movimiento',
    'TRUNCATE asiento',
    'tx.insert(movimiento).values(x)',
    'db.update( cuenta ).set({ saldo })',
  ])('reconoce una escritura en el libro: %s', (codigo) => {
    expect(escribeEnElLibro(codigo)).toBe(true);
  });

  it.each(['SELECT saldo FROM cuenta', 'INSERT INTO cuenta_bancaria', 'UPDATE agencia SET x'])(
    'no confunde: %s',
    (codigo) => {
      expect(escribeEnElLibro(codigo)).toBe(false);
    },
  );

  it.each([
    'SELECT 1 FROM t FOR UPDATE',
    'for no key update',
    'FOR SHARE',
    'FOR KEY SHARE',
    "db.select().from(t).for('update')",
  ])('reconoce un bloqueo: %s', (codigo) => {
    expect(bloqueaFilas(codigo)).toBe(true);
  });
});

describe('el código', () => {
  const todos = archivos(RAIZ).map((ruta) => ({
    ruta: posix(ruta),
    codigo: readFileSync(ruta, 'utf8'),
  }));

  it('solo el módulo libro escribe en cuenta, asiento y movimiento (F02)', () => {
    const fuera = todos
      .filter(({ ruta }) => !ruta.startsWith('src/modulos/libro/'))
      .filter(({ codigo }) => escribeEnElLibro(codigo))
      .map(({ ruta }) => ruta);
    expect(fuera).toEqual([]);
  });

  it('solo bloqueos.ts bloquea filas', () => {
    const fuera = todos
      .filter(({ ruta }) => ruta !== 'src/infra/base-de-datos/bloqueos.ts')
      .filter(({ codigo }) => bloqueaFilas(codigo))
      .map(({ ruta }) => ruta);
    expect(fuera).toEqual([]);
  });

  it('el índice del libro no exporta sus tablas ni registrar', () => {
    const indice = readFileSync('src/modulos/libro/index.ts', 'utf8').replace(/\/\/.*$/gm, '');
    expect(indice).not.toMatch(/tablas\.js|\bregistrar\b/);
  });

  it('las migraciones no escriben saldos: solo crean las cuentas a cero', () => {
    const migraciones = readdirSync('migraciones').filter((n) => n.endsWith('.sql'));
    for (const nombre of migraciones) {
      const sqlDeMigracion = readFileSync(join('migraciones', nombre), 'utf8');
      expect(sqlDeMigracion).not.toMatch(/INSERT\s+INTO\s+"?(asiento|movimiento)\b/i);
      expect(sqlDeMigracion).not.toMatch(/INSERT\s+INTO\s+cuenta\s*\([^)]*saldo/i);
    }
  });
});
