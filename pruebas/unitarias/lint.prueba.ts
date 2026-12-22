import { readFileSync } from 'node:fs';
import { ESLint } from 'eslint';
import { describe, expect, it } from 'vitest';

const REGLAS: Record<string, string> = {
  'no-restricted-properties': 'azar',
  'no-restricted-syntax': 'azar',
  'propias/importes-sin-number': 'importe',
};

async function analizar(archivo: string): Promise<string[]> {
  const [resultado] = await new ESLint({ ignore: false }).lintFiles(archivo);
  if (!resultado) throw new Error(`No se ha analizado ${archivo}`);
  return [
    ...new Set(
      resultado.messages
        .filter((m) => m.ruleId !== null && m.ruleId in REGLAS)
        .map((m) => `${String(m.line)}: ${REGLAS[m.ruleId ?? ''] ?? ''}`),
    ),
  ];
}

describe('reglas propias de lint', () => {
  it('F20 y reglas de dinero: marca Math.random y number en importes', async () => {
    const archivo = 'pruebas/casos-lint/prohibido.ts';
    const esperados = readFileSync(archivo, 'utf8')
      .split('\n')
      .flatMap((linea, i) => {
        const tipo = /\/\/ (azar|importe)\s*$/.exec(linea)?.[1];
        return tipo === undefined ? [] : [`${String(i + 1)}: ${tipo}`];
      });

    expect(esperados.length).toBeGreaterThan(10);
    expect(await analizar(archivo)).toEqual(esperados);
  });

  it('no marca bigint, texto, porcentajes ni el azar criptográfico', async () => {
    expect(await analizar('pruebas/casos-lint/permitido.ts')).toEqual([]);
  });
});

describe('src/dominio no usa number para el dinero', () => {
  const codigo = [
    "export const a = Number('1');",
    'export const b = Math.floor(1.5);',
    "export const c = parseInt('2', 10);",
    "export const d = Number.parseFloat('1');",
    "export const e = globalThis.parseFloat('1');",
    "export const f = new Number('1');",
    'export const g = Number.isInteger(1);',
    '',
  ].join('\n');

  // Se analiza con la ruta de un archivo que existe: el análisis con tipos lo necesita
  async function marcas(ruta: string): Promise<[number, string | null][]> {
    const [resultado] = await new ESLint({ ignore: false }).lintText(codigo, { filePath: ruta });
    return (resultado?.messages ?? []).map((m) => [m.line, m.ruleId]);
  }

  it('marca Number(), parseInt, parseFloat y Math dentro del dominio', async () => {
    expect(await marcas('src/dominio/resultado.ts')).toEqual([
      [1, 'no-restricted-syntax'],
      [2, 'no-restricted-syntax'],
      [3, 'no-restricted-globals'],
      [4, 'no-restricted-syntax'],
      [5, 'no-restricted-syntax'],
      [6, 'no-restricted-syntax'],
    ]);
  });

  it('no se aplica fuera del dominio ni a sus pruebas', async () => {
    expect(await marcas('src/infra/registros/ocultar.ts')).toEqual([]);
    expect(await marcas('src/dominio/dinero/xaf.prueba.ts')).toEqual([]);
  });
});
