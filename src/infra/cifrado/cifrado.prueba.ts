import { describe, expect, it } from 'vitest';
import { Cifrador, ErrorDeCifrado } from './cifrado.js';

const clave = (n: number): Buffer => Buffer.alloc(32, n);

describe('Cifrador', () => {
  const viejo = new Cifrador({ actual: { id: 1, clave: clave(1) }, anteriores: [] });
  const nuevo = new Cifrador({
    actual: { id: 2, clave: clave(2) },
    anteriores: [{ id: 1, clave: clave(1) }],
  });

  it('descifra lo que cifra, y cada vez con un iv distinto', () => {
    const a = nuevo.cifrar('{"codigo":"1234567890"}', 'fila-1');
    const b = nuevo.cifrar('{"codigo":"1234567890"}', 'fila-1');
    expect(a.claveId).toBe(2);
    expect(a.datos.equals(b.datos)).toBe(false);
    expect(a.datos.toString('utf8')).not.toContain('1234567890');
    expect(nuevo.descifrar(a, 'fila-1')).toBe('{"codigo":"1234567890"}');
  });

  it('tras cambiar la clave, lo antiguo se lee con la suya y lo nuevo usa la actual', () => {
    const antiguo = viejo.cifrar('antiguo', 'fila');
    expect(nuevo.descifrar(antiguo, 'fila')).toBe('antiguo');
    expect(nuevo.cifrar('nuevo', 'fila').claveId).toBe(2);
  });

  it('falla sin la clave, con otro contexto o con el dato alterado', () => {
    const dato = nuevo.cifrar('texto', 'fila');
    expect(() => viejo.descifrar(dato, 'fila')).toThrow(ErrorDeCifrado);
    expect(() => nuevo.descifrar(dato, 'otra-fila')).toThrow(ErrorDeCifrado);
    const alterado = Buffer.from(dato.datos);
    alterado[alterado.length - 1] = (alterado.at(-1) ?? 0) ^ 1;
    expect(() => nuevo.descifrar({ claveId: 2, datos: alterado }, 'fila')).toThrow(ErrorDeCifrado);
    expect(() => nuevo.descifrar({ claveId: 2, datos: Buffer.alloc(5) }, 'fila')).toThrow(
      ErrorDeCifrado,
    );
  });
});
