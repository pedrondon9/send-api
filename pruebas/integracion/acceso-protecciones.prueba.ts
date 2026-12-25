import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { bloquear } from '../../src/infra/base-de-datos/bloqueos.js';
import { restablecerSuperadmin } from '../../src/modulos/acceso/index.js';
import {
  CONTRASENA,
  escenarioDeAcceso,
  secretoDe,
  totpDe,
  type EscenarioDeAcceso,
  type Navegador,
} from '../apoyo/acceso.js';

// Una prueba por protección que se podía quitar sin que fallara nada (revisión de la fase 05,
// hallazgo 3). Cada una llega hasta ella con todo lo demás en regla.

let e: EscenarioDeAcceso;
beforeAll(async () => {
  e = await escenarioDeAcceso();
});
afterAll(() => e.parar());

const segundo = (n: Navegador, codigo: string | undefined, metodo?: 'recuperacion') =>
  n.post('/acceso/segundo-factor', { codigo, recordarDispositivo: false, metodo });
const tokenDe = (enlace: string) => enlace.split('#t=')[1] ?? '';

/** Una cuenta de la central con sus diez códigos de recuperación. */
async function conRecuperacion() {
  const cuenta = await e.cuenta('central');
  const { uri, codigosRecuperacion } = await e.base.transaccion((tx) =>
    e.servicios.segundoFactor.iniciar(tx, { id: cuenta.id, nombreUsuario: cuenta.identificador }),
  );
  const secreto = secretoDe(uri);
  await e.base.transaccion((tx) =>
    e.servicios.segundoFactor.confirmar(tx, cuenta.id, totpDe(secreto)),
  );
  await e.olvidarTotp(cuenta.id);
  return { cuenta, secreto, codigosRecuperacion };
}

/** Pide recuperar la contraseña y devuelve lo que hace falta para completarlo. */
async function pedirRecuperacion(telefono: string) {
  const r = await e.navegador('agente').post('/acceso/recuperar/codigo', { telefono });
  expect(r.estado).toBe(200);
  return { recuperacion: r.cuerpo.recuperacion, codigo: await e.codigo(telefono) };
}
const recuperar = (datos: object, n = e.navegador('agente')) =>
  n.post('/acceso/recuperar/completar', { ...datos, contrasena: 'la lluvia de Bata en mayo' });

it('una ruta pública rechaza el Origin de una app que no es de las suyas', async () => {
  const token = 'A'.repeat(43);
  const ajena = await e.navegador('cliente').post('/acceso/invitacion/codigo', { token });
  expect(ajena.cuerpo).toMatchObject({ codigo: 'SIN_PERMISO', detalle: { motivo: 'origen' } });
  const suya = await e.navegador('agente').post('/acceso/invitacion/codigo', { token });
  expect(suya.cuerpo.codigo).toBe('NO_ENCONTRADO');
});

describe('paso pendiente', () => {
  it('vale una vez, aunque lleguen a la vez dos códigos buenos distintos', async () => {
    const { cuenta, codigosRecuperacion } = await conRecuperacion();
    const n = e.navegador('admin');
    await n.entrar(cuenta.identificador);
    const cookie = n.cookies.get('__Host-entrada') ?? '';
    const otro = e.navegador('admin');
    otro.cookies.set('__Host-entrada', cookie);
    let dos: Promise<Awaited<ReturnType<typeof segundo>>[]> | undefined;
    await e.base.transaccion(async (tx) => {
      await bloquear(tx, 'usuario', [cuenta.id]);
      dos = Promise.all([
        segundo(n, codigosRecuperacion[0], 'recuperacion'),
        segundo(otro, codigosRecuperacion[1], 'recuperacion'),
      ]);
      // Los dos ya lo han leído sin usar
      await expect
        .poll(
          async () =>
            (await e.ejecutar(sql`SELECT 1 FROM pg_stat_activity WHERE wait_event_type = 'Lock'`))
              .rows.length,
          { timeout: 20_000, interval: 25 },
        )
        .toBe(2);
    });
    expect((await dos)?.map((r) => r.estado).sort()).toEqual([200, 401]);
    // Ni después, con un tercer código bueno
    const tercero = e.navegador('admin');
    tercero.cookies.set('__Host-entrada', cookie);
    expect((await segundo(tercero, codigosRecuperacion[2], 'recuperacion')).estado).toBe(401);
  });

  it('no sirve en otra app', async () => {
    const cuenta = await e.cuenta('agente');
    const n = e.navegador('agente');
    await n.entrar(cuenta.identificador);
    const codigo = await e.codigo(cuenta.telefono);
    const otra = e.navegador('admin');
    otra.cookies.set('__Host-entrada', n.cookies.get('__Host-entrada') ?? '');
    expect((await segundo(otra, codigo)).cuerpo.codigo).toBe('NO_AUTENTICADO');
    expect((await segundo(n, codigo)).estado).toBe(200);
  });

  it('caduca', async () => {
    const cuenta = await e.cuenta('central');
    const n = e.navegador('admin');
    await n.entrar(cuenta.identificador);
    await e.ejecutar(
      sql`UPDATE entrada_pendiente SET caduca_en = now() WHERE usuario_id = ${cuenta.id}`,
    );
    const r = await segundo(n, totpDe(cuenta.secreto ?? Buffer.alloc(0)));
    expect(r.cuerpo.codigo).toBe('NO_AUTENTICADO');
  });
});

describe('TOTP', () => {
  it('los códigos de recuperación nuevos no valen hasta confirmarlo; los anteriores, sí', async () => {
    const { cuenta, codigosRecuperacion } = await conRecuperacion();
    const nuevos = await e.base.transaccion((tx) =>
      e.servicios.segundoFactor.iniciar(tx, { id: cuenta.id, nombreUsuario: cuenta.identificador }),
    );
    const n = e.navegador('admin');
    await n.entrar(cuenta.identificador);
    const r = await segundo(n, nuevos.codigosRecuperacion[0], 'recuperacion');
    expect(r.cuerpo.codigo).toBe('CODIGO_INCORRECTO');
    expect((await segundo(n, codigosRecuperacion[0], 'recuperacion')).estado).toBe(200);
  });

  it('confirmar uno nuevo cierra las demás sesiones, y la suya sigue', async () => {
    const cuenta = await e.cuenta('central');
    const n = await e.dentro(cuenta, 'admin');
    const otra = await e.dentro(cuenta, 'admin');
    const codigo = totpDe(cuenta.secreto ?? Buffer.alloc(0));
    expect((await n.post('/acceso/reforzar', { codigo })).estado).toBe(204);
    const secreto = secretoDe((await n.post('/acceso/totp/iniciar')).cuerpo.uri);
    expect((await otra.get('/yo')).estado).toBe(200);
    expect((await n.post('/acceso/totp/confirmar', { codigo: totpDe(secreto) })).estado).toBe(204);
    expect((await otra.get('/yo')).estado).toBe(401);
    expect((await n.get('/yo')).estado).toBe(200);
  });
});

describe('código SMS', () => {
  it('no vale para otro propósito, ni gasta sus intentos', async () => {
    const cuenta = await e.cuenta('agente');
    const { recuperacion, codigo } = await pedirRecuperacion(cuenta.telefono);
    for (let i = 0; i < 5; i++) {
      await expect(e.servicios.codigos.comprobar(recuperacion, 'entrada', codigo)).rejects.toThrow(
        'CODIGO_INCORRECTO',
      );
    }
    expect((await recuperar({ recuperacion, codigo })).estado).toBe(204);
  });

  it('caduca', async () => {
    const cuenta = await e.cuenta('agente');
    const datos = await pedirRecuperacion(cuenta.telefono);
    await e.ejecutar(
      sql`UPDATE codigo_verificacion SET caduca_en = now() WHERE id = ${datos.recuperacion}`,
    );
    expect((await recuperar(datos)).cuerpo.codigo).toBe('CODIGO_INCORRECTO');
  });

  it('uno nuevo anula el anterior', async () => {
    const cuenta = await e.cuenta('agente');
    const primero = await pedirRecuperacion(cuenta.telefono);
    await e.ejecutar(sql`UPDATE codigo_verificacion SET creado_en = creado_en - interval '61 seconds'
      WHERE usuario_id = ${cuenta.id}`);
    const ultimo = await pedirRecuperacion(cuenta.telefono);
    expect((await recuperar(primero)).cuerpo.codigo).toBe('CODIGO_INCORRECTO');
    expect((await recuperar(ultimo)).estado).toBe(204);
  });
});

describe('límite por IP: tras 30 fallos ya no se comprueba nada', () => {
  async function agotar(pedir: () => Promise<{ readonly cuerpo: { readonly codigo: string } }>) {
    const codigos = new Set<string>();
    for (let i = 0; i < 30; i++) codigos.add((await pedir()).cuerpo.codigo);
    return [...codigos];
  }

  it('enlaces inventados', async () => {
    const n = e.navegador('agente');
    const pedir = () => n.post('/acceso/invitacion/codigo', { token: 'B'.repeat(43) });
    expect(await agotar(pedir)).toEqual(['NO_ENCONTRADO']);
    expect((await pedir()).cuerpo.codigo).toBe('DEMASIADOS_INTENTOS');
  });

  it('códigos inventados con un enlace bueno', async () => {
    const cuenta = await e.cuenta('central', 'superadmin');
    const { enlace } = await restablecerSuperadmin(e.servicios, { usuario: cuenta.identificador });
    const n = e.navegador('admin');
    const pedir = () =>
      n.post('/acceso/invitacion/completar', {
        token: tokenDe(enlace),
        codigo: '000000',
        contrasena: CONTRASENA,
      });
    expect(await agotar(pedir)).toEqual(['CODIGO_INCORRECTO']);
    expect((await pedir()).cuerpo.codigo).toBe('DEMASIADOS_INTENTOS');
  });

  it('códigos de recuperación inventados', async () => {
    const n = e.navegador('agente');
    const pedir = () => recuperar({ recuperacion: randomUUID(), codigo: '000000' }, n);
    expect(await agotar(pedir)).toEqual(['CODIGO_INCORRECTO']);
    expect((await pedir()).cuerpo.codigo).toBe('DEMASIADOS_INTENTOS');
  });
});

describe('dispositivo reconocido', () => {
  it('solo para la cuenta que lo recordó', async () => {
    const suya = await e.cuenta('agente');
    const otra = await e.cuenta('agente');
    const n = await e.dentro(suya, 'agente', true);
    expect((await n.entrar(otra.identificador)).cuerpo.metodo).toBe('sms');
    expect((await n.entrar(suya.identificador)).cuerpo.estado).toBe('abierta');
  });

  it('caduca', async () => {
    const cuenta = await e.cuenta('agente');
    const n = await e.dentro(cuenta, 'agente', true);
    await e.ejecutar(
      sql`UPDATE dispositivo SET reconocido_hasta = now() WHERE usuario_id = ${cuenta.id}`,
    );
    expect((await n.entrar(cuenta.identificador)).cuerpo.metodo).toBe('sms');
  });
});

describe('restablecer el acceso de un superadministrador', () => {
  it('cierra sus sesiones, también cuando la cuenta vuelve a estar activa', async () => {
    const cuenta = await e.cuenta('central', 'superadmin');
    const n = await e.dentro(cuenta, 'admin');
    await restablecerSuperadmin(e.servicios, { usuario: cuenta.identificador });
    await e.ejecutar(
      sql`UPDATE usuario SET estado = 'activa', contrasena_hash = 'otra' WHERE id = ${cuenta.id}`,
    );
    expect((await n.get('/yo')).estado).toBe(401);
  });

  it('olvida sus dispositivos', async () => {
    const cuenta = await e.cuenta('central', 'superadmin');
    const n = await e.dentro(cuenta, 'admin', true);
    const reconocido = () =>
      e.servicios.dispositivos.reconocer(n.cookies.get('__Host-dispositivo'), cuenta.id);
    expect(await reconocido()).not.toBeNull();
    await restablecerSuperadmin(e.servicios, { usuario: cuenta.identificador });
    expect(await reconocido()).toBeNull();
  });
});
