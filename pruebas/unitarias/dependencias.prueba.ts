import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import type { ICruiseResult } from 'dependency-cruiser';
import { expect, it } from 'vitest';

const PROGRAMA = resolve('node_modules/dependency-cruiser/bin/dependency-cruiser.mjs');

// Se ejecuta el mismo programa que `pnpm lint:dependencias`, sobre casos preparados.
// El código real lo revisa ese comando, que forma parte de `pnpm comprobar`.
it('marca cada dependencia prohibida entre carpetas y módulos, y ninguna permitida', () => {
  const { stdout } = spawnSync(
    process.execPath,
    [PROGRAMA, '--config', resolve('.dependency-cruiser.js'), '--output-type', 'json', 'src'],
    { cwd: 'pruebas/casos-dependencias', encoding: 'utf8' },
  );
  const { summary } = JSON.parse(stdout) as ICruiseResult;
  const infracciones = new Set(summary.violations.map((v) => `${v.rule.name}: ${v.from}`));

  expect([...infracciones].sort()).toEqual([
    'contratos-sin-infraestructura: src/contratos/malo.ts',
    'dominio-puro: src/dominio/malo.ts',
    'infra-sin-modulos: src/infra/malo.ts',
    'modulos-por-su-indice: src/modulos/caja/malo.ts',
    'sin-ciclos: src/infra/ciclo-a.ts',
  ]);
});
