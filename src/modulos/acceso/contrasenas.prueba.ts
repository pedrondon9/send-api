import { describe, expect, it } from 'vitest';
import { comprobarHash, hashear } from '../../infra/cifrado/argon2.js';
import { exigirContrasenaValida } from './contrasenas.js';

describe('contraseñas nuevas', () => {
  it.each([
    'contrasena2024',
    'Password1234!',
    'P@ssw0rd1234',
    '123456789012',
    'aaaaaaaaaaaaaaa',
    'qwertyuiop12',
    'Contraseña2026.',
    '222000001!!!!',
    'superadmin123',
  ])('rechaza %s', (contrasena) => {
    expect(() => {
      exigirContrasenaValida(contrasena, 'central', 'contrasena', ['+240222000001', 'ana.b']);
    }).toThrow('VALIDACION');
  });

  it.each(['caballo grapa batería', 'tR9!mKq2#vLx', 'la lluvia de Bata en mayo'])(
    'admite %s',
    (contrasena) => {
      expect(() => {
        exigirContrasenaValida(contrasena, 'central', 'contrasena', ['+240222000001']);
      }).not.toThrow();
    },
  );

  it('12 caracteres como mínimo, y 10 un cliente', () => {
    expect(() => {
      exigirContrasenaValida('tR9!mKq2#vL', 'agente', 'nueva');
    }).toThrow('VALIDACION');
    expect(() => {
      exigirContrasenaValida('tR9!mKq2#v', 'cliente', 'nueva');
    }).not.toThrow();
  });
});

describe('argon2id', () => {
  it('guarda los parámetros, usa una sal distinta y comprueba con ellos', async () => {
    const [a, b] = await Promise.all([hashear('la misma'), hashear('la misma')]);
    expect(a).toMatch(/^\$argon2id\$v=19\$m=47104,t=1,p=1\$/);
    expect(a).not.toBe(b);
    expect(await comprobarHash('la misma', a)).toBe(true);
    expect(await comprobarHash('otra', a)).toBe(false);
    expect(await comprobarHash('la misma', null)).toBe(false);
  });

  it('lee un hash con otros parámetros,', async () => {
    const { argon2Sync } = await import('node:crypto');
    const sal = Buffer.from('0123456789abcdef');
    const hash = argon2Sync('argon2id', {
      message: 'clave',
      nonce: sal,
      parallelism: 1,
      tagLength: 32,
      memory: 8192,
      passes: 2,
    });
    const corto = (b: Buffer) => b.toString('base64').replace(/=+$/, '');
    expect(
      await comprobarHash('clave', `$argon2id$v=19$m=8192,t=2,p=1$${corto(sal)}$${corto(hash)}`),
    ).toBe(true);
  });

  it('con secreto, sin él no se puede comprobar', async () => {
    const secreto = Buffer.alloc(32, 3);
    const hash = await hashear('123456', secreto);
    expect(await comprobarHash('123456', hash, secreto)).toBe(true);
    expect(await comprobarHash('123456', hash)).toBe(false);
  });
});
