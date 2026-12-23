import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import openapiTS, { astToString } from 'openapi-typescript';
import ts from 'typescript';
import { afterAll, describe, expect, it } from 'vitest';
import { contrato } from '../../../src/contratos/exportacion.js';
import { APPS } from '../../../src/contratos/ruta.js';

const carpeta = mkdtempSync(join(tmpdir(), 'tipos-del-contrato-'));
afterAll(() => {
  rmSync(carpeta, { recursive: true, force: true });
});

/** Genera los tipos como lo harán las apps y los compila con las opciones más estrictas. */
async function generarYCompilar(nombre: string, documento: object) {
  const texto = astToString(await openapiTS(JSON.parse(JSON.stringify(documento)) as never));
  const archivo = join(carpeta, `${nombre}.ts`);
  writeFileSync(archivo, `${texto}\nexport type Xaf = components['schemas']['Xaf'];\n`);
  const programa = ts.createProgram([archivo], {
    strict: true,
    exactOptionalPropertyTypes: true,
    noUncheckedIndexedAccess: true,
    noEmit: true,
    skipLibCheck: true,
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.NodeNext,
    moduleResolution: ts.ModuleResolutionKind.NodeNext,
  });
  const errores = ts
    .getPreEmitDiagnostics(programa)
    .map((d) => ts.flattenDiagnosticMessageText(d.messageText, '\n'));
  return { texto, errores };
}

describe('las apps pueden generar tipos de su archivo', () => {
  it.each([...APPS, undefined])('%s', async (app) => {
    const { texto, errores } = await generarYCompilar(app ?? 'completo', contrato(app));
    expect(errores).toEqual([]);
    // Los importes llegan como texto, nunca como number
    expect(texto).toMatch(/\bXaf: string;/);
  }, 60_000);
});
