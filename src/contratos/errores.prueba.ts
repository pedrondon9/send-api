import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { ESTADO_HTTP_DE_ERROR } from './errores.js';

it('coincide con el contrato y con docs/05, salvo los códigos pendientes de la fase 03', () => {
  const contrato = JSON.parse(readFileSync('contrato/openapi.json', 'utf8')) as {
    components: { schemas: { CodigoError: { enum: string[] } } };
  };
  const pendientes = ['CUERPO_DEMASIADO_GRANDE', 'NO_DISPONIBLE'];
  expect(Object.keys(ESTADO_HTTP_DE_ERROR).sort()).toEqual(
    [...contrato.components.schemas.CodigoError.enum, ...pendientes].sort(),
  );

  const documento = readFileSync('docs/05-api.md', 'utf8');
  const linea = documento.split('\n').find((l) => l.startsWith('Códigos: ')) ?? '';
  const documentados = [...linea.matchAll(/`([A-Z_]+)` (\d{3})/g)].map((m) => [m[1], Number(m[2])]);
  expect(ESTADO_HTTP_DE_ERROR).toEqual(Object.fromEntries(documentados));
});
