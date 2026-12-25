import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Consultas } from '../../src/infra/base-de-datos/base-de-datos.js';
import { bloquear } from '../../src/infra/base-de-datos/bloqueos.js';
import { hashear } from '../../src/infra/cifrado/argon2.js';
import { restablecerSuperadmin } from '../../src/modulos/acceso/index.js';
import {
  CONTRASENA,
  escenarioDeAcceso,
  nuevaClave,
  secretoDe,
  totpDe,
  type EscenarioDeAcceso,
} from '../apoyo/acceso.js';

const NUEVA = 'la lluvia de Bata en mayo';
const DEL_ATACANTE = 'el viento de Malabo en junio';

let e: EscenarioDeAcceso;
beforeAll(async () => {
  e = await escenarioDeAcceso();
});
afterAll(() => e.parar());

const cambiar = (n: ReturnType<typeof e.navegador>, nueva: string) =>
  n.post('/yo/contrasena', { actual: CONTRASENA, nueva }, { clave: nuevaClave() });

/** Espera a que otra conexión esté detenida por un bloqueo. */
async function hastaQueEspere(): Promise<void> {
  await expect
    .poll(
      async () =>
        (await e.ejecutar(sql`SELECT 1 FROM pg_stat_activity WHERE wait_event_type = 'Lock'`)).rows
          .length,
      { timeout: 20_000, interval: 25 },
    )
    .toBeGreaterThan(0);
}

/**
 * Lanza `peticion`, que comprueba sus credenciales y se detiene antes de escribir; entonces hace
 * `entretanto` y confirma. Es la carrera más desfavorable, siempre igual.
 */
function conEstoEntretanto<T>(
  usuarioId: string,
  peticion: () => Promise<T>,
  entretanto: (tx: Consultas) => Promise<void>,
): Promise<T> {
  let enCurso: Promise<T> | undefined;
  return e.base
    .transaccion(async (tx) => {
      await bloquear(tx, 'usuario', [usuarioId]);
      // Quien no bloquee la cuenta también se detiene, al escribir la sesión
      await tx.execute(sql`LOCK TABLE sesion IN SHARE MODE`);
      enCurso = peticion();
      await hastaQueEspere();
      await entretanto(tx);
    })
    .then(() => enCurso as Promise<T>);
}

/** Lo que deja una recuperación terminada. */
async function recuperada(tx: Consultas, usuarioId: string): Promise<void> {
  const hash = await hashear(NUEVA);
  await tx.execute(sql`UPDATE usuario SET contrasena_hash = ${hash} WHERE id = ${usuarioId}`);
  await e.servicios.sesiones.cerrarTodas(tx, usuarioId);
}

describe('a. un paso pendiente no sobrevive a la contraseña con la que se obtuvo', () => {
  /** Alguien con la contraseña de ahora y, después, con el código. */
  async function aMedias() {
    const cuenta = await e.cuenta('agente');
    const titular = await e.dentro(cuenta, 'agente');
    const atacante = e.navegador('agente');
    expect((await atacante.entrar(cuenta.identificador)).cuerpo.metodo).toBe('sms');
    const codigo = await e.codigo(cuenta.telefono);
    const terminar = () =>
      atacante.post('/acceso/segundo-factor', { codigo, recordarDispositivo: true });
    return { cuenta, titular, terminar };
  }

  it('al cambiarla', async () => {
    const { titular, terminar } = await aMedias();
    expect((await cambiar(titular, NUEVA)).estado).toBe(204);
    expect((await terminar()).cuerpo.codigo).toBe('NO_AUTENTICADO');
  });

  it('al recuperarla', async () => {
    const { cuenta, terminar } = await aMedias();
    const n = e.navegador('agente');
    const { cuerpo } = await n.post('/acceso/recuperar/codigo', { telefono: cuenta.telefono });
    const r = await n.post('/acceso/recuperar/completar', {
      recuperacion: cuerpo.recuperacion,
      codigo: await e.codigo(cuenta.telefono),
      contrasena: NUEVA,
    });
    expect(r.estado).toBe(204);
    expect((await terminar()).cuerpo.codigo).toBe('NO_AUTENTICADO');
  });

  it('al restablecer el acceso, tampoco cuando la cuenta vuelve a estar activa', async () => {
    const cuenta = await e.cuenta('central', 'superadmin');
    const atacante = e.navegador('admin');
    expect((await atacante.entrar(cuenta.identificador)).cuerpo.metodo).toBe('totp');
    const { enlace } = await restablecerSuperadmin(e.servicios, { usuario: cuenta.identificador });

    const n = e.navegador('admin');
    const token = enlace.split('#t=')[1];
    await n.post('/acceso/invitacion/codigo', { token });
    const codigo = await e.codigo(cuenta.telefono);
    await n.post('/acceso/invitacion/completar', { token, codigo, contrasena: NUEVA });
    await n.entrar(cuenta.identificador, NUEVA);
    const secreto = secretoDe((await n.post('/acceso/totp/iniciar')).cuerpo.uri);
    expect((await n.post('/acceso/totp/confirmar', { codigo: totpDe(secreto) })).estado).toBe(204);
    await e.olvidarTotp(cuenta.id);
    const r = await atacante.post('/acceso/segundo-factor', {
      codigo: totpDe(secreto),
      recordarDispositivo: false,
    });
    expect(r.cuerpo.codigo).toBe('NO_AUTENTICADO');
  });

  it('tampoco se crea uno si la contraseña cambia mientras se entra', async () => {
    const cuenta = await e.cuenta('central');
    const r = await conEstoEntretanto(
      cuenta.id,
      () => e.navegador('admin').entrar(cuenta.identificador),
      (tx) => recuperada(tx, cuenta.id),
    );
    expect(r.cuerpo.codigo).toBe('NO_AUTENTICADO');
    const { rows } = await e.ejecutar(
      sql`SELECT 1 FROM entrada_pendiente WHERE usuario_id = ${cuenta.id}`,
    );
    expect(rows).toHaveLength(0);
  });
});

it('b. entrar mientras se recupera la contraseña no deja una sesión abierta', async () => {
  const cuenta = await e.cuenta('agente');
  const n = await e.dentro(cuenta, 'agente', true);
  const r = await conEstoEntretanto(
    cuenta.id,
    () => n.entrar(cuenta.identificador),
    (tx) => recuperada(tx, cuenta.id),
  );
  expect(r.cuerpo.codigo).toBe('NO_AUTENTICADO');
  expect((await n.get('/yo')).estado).toBe(401);
});

describe('c. una sesión que se está cerrando no escribe nada', () => {
  it('no pisa la contraseña recuperada', async () => {
    const cuenta = await e.cuenta('agente');
    const n = await e.dentro(cuenta, 'agente');
    const r = await conEstoEntretanto(
      cuenta.id,
      () => cambiar(n, DEL_ATACANTE),
      (tx) => recuperada(tx, cuenta.id),
    );
    expect(r.cuerpo.codigo).toBe('NO_AUTENTICADO');
    const otro = e.navegador('agente');
    expect((await otro.entrar(cuenta.identificador, DEL_ATACANTE)).estado).toBe(401);
    expect((await otro.entrar(cuenta.identificador, NUEVA)).estado).toBe(200);
  });

  it('ni otra contraseña puesta entretanto con esa misma sesión abierta', async () => {
    const cuenta = await e.cuenta('agente');
    const n = await e.dentro(cuenta, 'agente');
    const hash = await hashear(NUEVA);
    const r = await conEstoEntretanto(
      cuenta.id,
      () => cambiar(n, DEL_ATACANTE),
      async (tx) => {
        await tx.execute(sql`UPDATE usuario SET contrasena_hash = ${hash} WHERE id = ${cuenta.id}`);
      },
    );
    expect(r.cuerpo.codigo).toBe('CONTRASENA_INCORRECTA');
  });

  it('ni crea un PIN', async () => {
    const cuenta = await e.cuenta('agente');
    const n = await e.dentro(cuenta, 'agente');
    const r = await conEstoEntretanto(
      cuenta.id,
      () => n.post('/yo/pin', { contrasena: CONTRASENA, pin: '482915' }, { clave: nuevaClave() }),
      (tx) => recuperada(tx, cuenta.id),
    );
    expect(r.cuerpo.codigo).toBe('NO_AUTENTICADO');
    expect(await e.servicios.pines.estado(cuenta.id)).toEqual({ creado: false, bloqueado: false });
  });
});

describe('d. con el TOTP recién activado no se entra solo con la contraseña', () => {
  /** Un superadministrador que ha escaneado su TOTP y aún no lo ha confirmado. */
  async function sinConfirmar() {
    const cuenta = await e.cuenta('central', 'superadmin');
    await e.ejecutar(sql`UPDATE segundo_factor SET activado_en = NULL, secreto = NULL,
      secreto_clave_id = NULL WHERE usuario_id = ${cuenta.id}`);
    const titular = e.navegador('admin');
    await titular.entrar(cuenta.identificador);
    const { cuerpo } = await titular.post('/acceso/totp/iniciar');
    const confirmado = async (tx: Consultas) => {
      await e.servicios.segundoFactor.confirmar(tx, cuenta.id, totpDe(secretoDe(cuerpo.uri)));
      await e.servicios.sesiones.cerrarTodas(tx, cuenta.id);
    };
    return { cuenta, confirmado };
  }

  it('entrar a la vez pide el TOTP', async () => {
    const { cuenta, confirmado } = await sinConfirmar();
    const n = e.navegador('admin');
    const r = await conEstoEntretanto(cuenta.id, () => n.entrar(cuenta.identificador), confirmado);
    expect(r.cuerpo).toEqual({ estado: 'segundo_factor', metodo: 'totp' });
    expect((await n.post('/acceso/totp/iniciar')).cuerpo.codigo).toBe('NO_AUTENTICADO');
  });

  it('y una sesión limitada que se cierra a la vez no lo sustituye', async () => {
    const { cuenta, confirmado } = await sinConfirmar();
    const n = e.navegador('admin');
    expect((await n.entrar(cuenta.identificador)).cuerpo.estado).toBe('abierta');
    const r = await conEstoEntretanto(cuenta.id, () => n.post('/acceso/totp/iniciar'), confirmado);
    expect(r.cuerpo.codigo).toBe('NO_AUTENTICADO');
  });
});
