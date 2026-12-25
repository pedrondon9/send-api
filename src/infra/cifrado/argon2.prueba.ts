import { expect, it, vi } from 'vitest';

it('con la cola llena, la primera cuenta que no existe no deja un error guardado', async () => {
  vi.resetModules();
  const { comprobarHash, hashear } = await import('./argon2.js');
  const ocupados = Array.from({ length: 204 }, () => hashear('relleno'));
  await expect(comprobarHash('mala', undefined)).rejects.toThrow('NO_DISPONIBLE');
  await Promise.all(ocupados);
  await expect(comprobarHash('mala', undefined)).resolves.toBe(false);
}, 30_000);
