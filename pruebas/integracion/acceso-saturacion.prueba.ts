import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { hashear } from '../../src/infra/cifrado/argon2.js';
import {
  CONTRASENA,
  escenarioDeAcceso,
  nuevaClave,
  type CuentaDePrueba,
  type EscenarioDeAcceso,
} from '../apoyo/acceso.js';
import { primera } from '../apoyo/libro.js';

const PIN = '482915';

let e: EscenarioDeAcceso;
beforeAll(async () => {
  e = await escenarioDeAcceso();
});
afterAll(() => e.parar());

/** Con los 4 turnos y los 200 puestos de la cola ocupados: cada uno que acaba deja a otro. */
async function saturada<T>(trabajo: () => Promise<T>): Promise<T> {
  let seguir = true;
  const ocupar = async () => {
    while (seguir) await hashear('relleno');
  };
  const ocupados = Array.from({ length: 204 }, ocupar);
  try {
    return await trabajo();
  } finally {
    seguir = false;
    await Promise.all(ocupados);
  }
}

const codigoDe = (promesa: Promise<unknown>): Promise<string> =>
  promesa.then(
    () => 'bien',
    (error: unknown) => (error as { codigo: string }).codigo,
  );

describe('con la API saturada, lo que no se llegó a comprobar no cuenta', () => {
  async function conPin(): Promise<CuentaDePrueba> {
    const cuenta = await e.cuenta('agente');
    const n = await e.dentro(cuenta, 'agente');
    const r = await n.post(
      '/yo/pin',
      { contrasena: CONTRASENA, pin: PIN },
      { clave: nuevaClave() },
    );
    expect(r.estado).toBe(204);
    return cuenta;
  }
  const comprobar = (cuenta: CuentaDePrueba, pin: string) =>
    codigoDe(e.servicios.pines.comprobar(cuenta.id, pin, '10.0.0.1'));

  it('el PIN: ni uno tras otro ni a la vez, y conserva los fallos de verdad', async () => {
    const cuenta = await conPin();
    expect(await comprobar(cuenta, '000000')).toBe('PIN_INCORRECTO');
    await saturada(async () => {
      for (let i = 0; i < 4; i++) expect(await comprobar(cuenta, PIN)).toBe('NO_DISPONIBLE');
      const aLaVez = await Promise.all(Array.from({ length: 6 }, () => comprobar(cuenta, PIN)));
      expect(aLaVez).toContain('NO_DISPONIBLE');
      expect(aLaVez).not.toContain('bien');
    });
    expect(await e.servicios.pines.estado(cuenta.id)).toEqual({ creado: true, bloqueado: false });
    // Sigue contando el fallo de antes: con dos más se bloquea
    expect(await comprobar(cuenta, '000000')).toBe('PIN_INCORRECTO');
    expect(await comprobar(cuenta, '000000')).toBe('PIN_BLOQUEADO');
    // Y ya bloqueado de verdad, la saturación no lo desbloquea
    await saturada(async () => {
      expect(await comprobar(cuenta, PIN)).toBe('PIN_BLOQUEADO');
    });
    expect(await e.servicios.pines.estado(cuenta.id)).toEqual({ creado: true, bloqueado: true });
  });

  it('la contraseña al entrar: ni uno tras otro ni a la vez, y conserva los fallos', async () => {
    const cuenta = await e.cuenta('agente');
    const entrar = (contrasena?: string) =>
      e.navegador('agente').entrar(cuenta.identificador, contrasena);
    for (let i = 0; i < 8; i++) expect((await entrar('mala')).estado).toBe(401);
    await saturada(async () => {
      for (let i = 0; i < 4; i++) expect((await entrar()).cuerpo.codigo).toBe('NO_DISPONIBLE');
      const aLaVez = await Promise.all(Array.from({ length: 6 }, () => entrar()));
      expect(aLaVez.map((r) => r.cuerpo.codigo)).toContain('NO_DISPONIBLE');
    });
    // Con ocho fallos de verdad, el noveno aún no bloquea y el décimo sí
    expect((await entrar('mala')).estado).toBe(401);
    expect((await entrar()).cuerpo.metodo).toBe('sms');
    expect((await entrar('mala')).estado).toBe(401);
    expect((await entrar()).cuerpo.codigo).toBe('DEMASIADOS_INTENTOS');
    const { rows } = await e.ejecutar(sql`
      SELECT count(*)::int AS n FROM usuario_bloqueo WHERE usuario_id = ${cuenta.id}`);
    expect(primera(rows)).toEqual({ n: 1 });
  });

  it('la contraseña con la sesión abierta', async () => {
    const cuenta = await e.cuenta('agente');
    const n = await e.dentro(cuenta, 'agente');
    const cambiar = () =>
      n.post(
        '/yo/contrasena',
        { actual: CONTRASENA, nueva: 'la lluvia de Bata en mayo' },
        { clave: nuevaClave() },
      );
    await saturada(async () => {
      for (let i = 0; i < 10; i++) expect((await cambiar()).cuerpo.codigo).toBe('NO_DISPONIBLE');
    });
    expect((await cambiar()).estado).toBe(204);
  });

  it('responde igual exista o no la cuenta, también después', async () => {
    const entrar = () => e.navegador('agente').entrar('+240222999997');
    await saturada(async () => {
      expect((await entrar()).cuerpo.codigo).toBe('NO_DISPONIBLE');
    });
    expect((await entrar()).cuerpo.codigo).toBe('NO_AUTENTICADO');
  });
});
