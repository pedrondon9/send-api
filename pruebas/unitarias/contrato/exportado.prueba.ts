import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { documentosDelContrato } from '../../../src/contratos/exportacion.js';

describe('Contrato exportado', () => {
  // Todo cambio del contrato se ve en la revisión: si falla, ejecuta `pnpm contrato:exportar`
  it.each(documentosDelContrato())('%s coincide con lo que generan los esquemas', (archivo, texto) => {
    const guardado = readFileSync(join('contrato', archivo), 'utf8');
    expect(guardado === texto, `contrato/${archivo} no está al día`).toBe(true);
  });
});
