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
