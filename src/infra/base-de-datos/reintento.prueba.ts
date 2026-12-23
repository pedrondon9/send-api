import { describe, expect, it } from 'vitest';
import { esReintentable, reintentarSiInterbloqueo } from './reintento.js';

const conCodigo = (code: string): Error => Object.assign(new Error(code), { code });

describe('reintentarSiInterbloqueo', () => {
  it('repite tras un interbloqueo o un conflicto de serialización, también envueltos', async () => {
    const errores = [conCodigo('40P01'), new Error('Failed query', { cause: conCodigo('40001') })];
    let llamadas = 0;
    const resultado = await reintentarSiInterbloqueo(() => {
      llamadas++;
      const error = errores.shift();
      return error === undefined ? Promise.resolve('hecho') : Promise.reject(error);
    });
    expect(resultado).toBe('hecho');
    expect(llamadas).toBe(3);
  });

  it('no repite otros errores, y se rinde al agotar los intentos', async () => {
    let llamadas = 0;
    await expect(
      reintentarSiInterbloqueo(() => {
        llamadas++;
        return Promise.reject(conCodigo('23505'));
      }),
    ).rejects.toMatchObject({ code: '23505' });
    expect(llamadas).toBe(1);
    llamadas = 0;
    await expect(
      reintentarSiInterbloqueo(() => {
        llamadas++;
        return Promise.reject(conCodigo('40P01'));
      }, 2),
    ).rejects.toMatchObject({ code: '40P01' });
    expect(llamadas).toBe(2);
  });

  it('esReintentable no confunde un valor que no es un error', () => {
    expect(esReintentable('40P01')).toBe(false);
    expect(esReintentable(null)).toBe(false);
  });
});
