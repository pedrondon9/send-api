import { describe, expect, it } from 'vitest';
import {
  codigoTotp,
  enBase32,
  nuevoCodigoDeRecuperacion,
  pasoDelCodigo,
  pasoDe,
  uriTotp,
} from './totp.js';

const SECRETO = Buffer.from('12345678901234567890');

describe('TOTP', () => {
  // RFC 6238, apéndice B (SHA-1), con las 6 últimas cifras
  it.each([
    [59, '287082'],
    [1_111_111_109, '081804'],
    [1_111_111_111, '050471'],
    [1_234_567_890, '005924'],
    [2_000_000_000, '279037'],
    [20_000_000_000, '353130'],
  ])('a los %i segundos da %s', (segundos, codigo) => {
    const ahora = new Date(segundos * 1000);
    expect(codigoTotp(SECRETO, pasoDe(ahora))).toBe(codigo);
    expect(pasoDelCodigo(SECRETO, codigo, ahora)).toBe(pasoDe(ahora));
  });

  it('admite un paso de desfase, no dos', () => {
    const ahora = new Date(1_234_567_890_000);
    const paso = pasoDe(ahora);
    for (const d of [-1, 1]) {
      expect(pasoDelCodigo(SECRETO, codigoTotp(SECRETO, paso + d), ahora)).toBe(paso + d);
    }
    for (const d of [-2, 2]) {
      expect(pasoDelCodigo(SECRETO, codigoTotp(SECRETO, paso + d), ahora)).toBeUndefined();
    }
    expect(pasoDelCodigo(SECRETO, 'ABCDE-FGH23', ahora)).toBeUndefined();
  });

  it('la dirección lleva el secreto en base 32 y el nombre de la app', () => {
    expect(enBase32(SECRETO)).toBe('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ');
    const uri = new URL(uriTotp(SECRETO, 'Marca Ñ', 'ana'));
    expect(uri.searchParams.get('secret')).toBe('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ');
    expect(uri.searchParams.get('issuer')).toBe('Marca Ñ');
    expect(uri.pathname).toContain('ana');
  });

  it('los códigos de recuperación tienen la forma del contrato y no se repiten', () => {
    const codigos = Array.from({ length: 500 }, nuevoCodigoDeRecuperacion);
    for (const c of codigos) expect(c).toMatch(/^[A-HJ-NP-Z2-9]{5}-[A-HJ-NP-Z2-9]{5}$/);
    expect(new Set(codigos).size).toBe(500);
  });
});
