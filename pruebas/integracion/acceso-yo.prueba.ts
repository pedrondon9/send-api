import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { RUTAS } from '../../src/contratos/rutas/index.js';
import { RUTAS_SIN_NEGOCIO } from '../../src/api.module.js';
import { puedeUsar } from '../../src/modulos/acceso/index.js';
import { permisosDe } from '../../src/modulos/acceso/permisos.js';
import {
  CONTRASENA,
  escenarioDeAcceso,
  nuevaClave,
  type EscenarioDeAcceso,
  type Navegador,
} from '../apoyo/acceso.js';
import { primera } from '../apoyo/libro.js';

const NUEVA = 'la lluvia de Bata en mayo';
let e: EscenarioDeAcceso;
beforeAll(async () => {
  e = await escenarioDeAcceso();
});
afterAll(() => e.parar());

const cambiar = (n: Navegador, cuerpo: object, clave = nuevaClave()) =>
  n.post('/yo/contrasena', cuerpo, { clave });
const pin = (n: Navegador, cuerpo: object, clave = nuevaClave()) =>
  n.post('/yo/pin', { contrasena: CONTRASENA, ...cuerpo }, { clave });

describe('contraseña', () => {
  it('cambiarla cierra las demás sesiones; con la actual mal, la sesión sigue', async () => {
    const cuenta = await e.cuenta('agente');
    const [n, otra] = [await e.dentro(cuenta, 'agente'), await e.dentro(cuenta, 'agente')];
    const mala = await cambiar(n, { actual: 'no es esta', nueva: NUEVA });
    expect([mala.estado, mala.cuerpo.codigo]).toEqual([403, 'CONTRASENA_INCORRECTA']);
    expect((await otra.get('/yo')).estado).toBe(200);

    expect((await cambiar(n, { actual: CONTRASENA, nueva: NUEVA })).estado).toBe(204);
    expect((await n.get('/yo')).estado).toBe(200);
    expect((await otra.get('/yo')).estado).toBe(401);
    expect((await otra.entrar(cuenta.identificador)).estado).toBe(401);
    expect((await otra.entrar(cuenta.identificador, NUEVA)).cuerpo.metodo).toBe('sms');
  });

  it('una común o corta se rechaza', async () => {
    const n = await e.dentro(await e.cuenta('agente'), 'agente');
    for (const nueva of ['Password1234!', 'tR9!mKq2#vL']) {
      expect((await cambiar(n, { actual: CONTRASENA, nueva })).cuerpo.codigo).toBe('VALIDACION');
    }
  });
});

describe('idempotencia y orden de comprobación (petición 27)', () => {
  it('la primera que falla da la respuesta: sesión, permiso, clave, datos y contraseña', async () => {
    const sin = e.navegador('agente');
    const mal = { sobra: 1 };
    expect((await sin.post('/yo/pin', mal)).cuerpo.codigo).toBe('NO_AUTENTICADO');
    const central = await e.dentro(await e.cuenta('central'), 'admin');
    expect((await central.post('/yo/pin', mal)).cuerpo.codigo).toBe('SIN_PERMISO');
    const n = await e.dentro(await e.cuenta('agente'), 'agente');
    for (const clave of [undefined, 'no-es-uuid']) {
      const r = await n.post('/yo/pin', mal, clave === undefined ? {} : { clave });
      expect(r.cuerpo).toMatchObject({
        codigo: 'VALIDACION',
        detalle: { campos: ['Idempotency-Key'] },
      });
    }
    const datos = await n.post('/yo/pin', mal, { clave: nuevaClave() });
    expect(datos.cuerpo.codigo).toBe('VALIDACION');
    expect(datos.cuerpo.detalle.campos).toContain('contrasena');
    const contrasena = await pin(n, { contrasena: 'mala', pin: '482915' });
    expect(contrasena.cuerpo.codigo).toBe('CONTRASENA_INCORRECTA');
  });

  it('un error deja la clave libre; el éxito se repite sin ejecutarse otra vez', async () => {
    const cuenta = await e.cuenta('agente');
    const n = await e.dentro(cuenta, 'agente');
    const clave = nuevaClave();
    expect((await cambiar(n, { actual: 'mala', nueva: NUEVA }, clave)).estado).toBe(403);
    expect((await cambiar(n, { actual: CONTRASENA, nueva: NUEVA }, clave)).estado).toBe(204);
    // La actual ya no es esa, pero la petición sí se hizo
    expect((await cambiar(n, { actual: CONTRASENA, nueva: NUEVA }, clave)).estado).toBe(204);
    // Otro valor nuevo es otra petición, y ni siquiera se comprueba la contraseña
    const distinta = await cambiar(n, { actual: 'mala', nueva: `${NUEVA}!` }, clave);
    expect(distinta.cuerpo.codigo).toBe('IDEMPOTENCIA_DISTINTA');
    const { rows } = await e.ejecutar(sql`
      SELECT 1 FROM auditoria WHERE accion = 'contrasena.cambiada' AND autor_id = ${cuenta.id}`);
    expect(rows).toHaveLength(1);
  });

  it('desde otra sesión de la misma persona, el primer resultado; otra persona, la suya', async () => {
    const cuenta = await e.cuenta('agente');
    const [a, b] = [await e.dentro(cuenta, 'agente'), await e.dentro(cuenta, 'agente')];
    const otra = await e.dentro(await e.cuenta('agente'), 'agente');
    const clave = nuevaClave();
    for (const n of [a, b, otra]) expect((await pin(n, { pin: '482915' }, clave)).estado).toBe(204);
    const { rows } = await e.base.consultas.execute<{ n: number }>(
      sql`SELECT count(*)::int AS n FROM auditoria WHERE accion = 'pin.creado'`,
    );
    expect(primera(rows).n).toBe(2);
  });

  it('20 a la vez con la misma clave: se crea una vez', async () => {
    const cuenta = await e.cuenta('agente');
    const n = await e.dentro(cuenta, 'agente');
    const clave = nuevaClave();
    const estados = (
      await Promise.all(Array.from({ length: 20 }, () => pin(n, { pin: '482915' }, clave)))
    ).map((r) => r.estado);
    expect(estados).toContain(204);
    expect(estados.every((s) => s === 204 || s === 409)).toBe(true);
    const { rows } = await e.ejecutar(sql`
      SELECT 1 FROM auditoria WHERE accion = 'pin.creado' AND autor_id = ${cuenta.id}`);
    expect(rows).toHaveLength(1);
  });
});

describe('PIN', () => {
  it('se crea con 6 cifras y se cambia con el actual; al tercer fallo se bloquea', async () => {
    const cuenta = await e.cuenta('master');
    const n = await e.dentro(cuenta, 'admin');
    expect((await pin(n, { pin: '4829' })).cuerpo.codigo).toBe('VALIDACION');
    expect((await pin(n, { pin: '482915', pinActual: '111111' })).cuerpo.codigo).toBe('VALIDACION');
    expect((await pin(n, { pin: '482915' })).estado).toBe(204);
    expect((await n.get('/yo')).cuerpo).toMatchObject({ pinCreado: true, pinBloqueado: false });

    expect((await pin(n, { pin: '593026' })).cuerpo).toMatchObject({
      codigo: 'VALIDACION',
      detalle: { campos: ['pinActual'] },
    });
    expect((await pin(n, { pin: '593026', pinActual: '482915' })).estado).toBe(204);
    for (const intentosRestantes of [2, 1]) {
      expect((await pin(n, { pin: '1', pinActual: '482915' })).cuerpo.codigo).toBe('VALIDACION');
      const r = await pin(n, { pin: '604137', pinActual: '482915' });
      expect(r.cuerpo).toMatchObject({ codigo: 'PIN_INCORRECTO', detalle: { intentosRestantes } });
    }
    expect((await pin(n, { pin: '604137', pinActual: '482915' })).estado).toBe(423);
    expect((await pin(n, { pin: '604137', pinActual: '593026' })).estado).toBe(423);
    expect((await n.get('/yo')).cuerpo.pinBloqueado).toBe(true);
    const { rows } = await e.base.consultas.execute<{ hash: string }>(
      sql`SELECT hash FROM credencial_pin WHERE usuario_id = ${cuenta.id}`,
    );
    expect(primera(rows).hash).toMatch(/^\$argon2id\$/);
  });

  it('el fallo no se pierde al revertir la operación, y acertar pone a cero', async () => {
    const cuenta = await e.cuenta('agente');
    const n = await e.dentro(cuenta, 'agente');
    await pin(n, { pin: '482915' });
    const { pines } = e.servicios;
    await expect(pines.comprobar(cuenta.id, '000000', '10.0.0.1')).rejects.toThrow(
      'PIN_INCORRECTO',
    );
    await expect(pines.comprobar(cuenta.id, '000000', '10.0.0.1')).rejects.toThrow(
      'PIN_INCORRECTO',
    );
    await pines.comprobar(cuenta.id, '482915', '10.0.0.1');
    await expect(pines.comprobar(cuenta.id, '000000', '10.0.0.1')).rejects.toMatchObject({
      detalle: { intentosRestantes: 2 },
    });
  });

  it('desbloquear la pantalla: el punto de venta, con su contraseña', async () => {
    const n = await e.dentro(await e.cuenta('agente'), 'agente');
    const volver = (metodo: string, secreto: string) =>
      n.post('/yo/desbloquear', { metodo, secreto });
    expect((await volver('contrasena', CONTRASENA)).estado).toBe(204);
    expect((await volver('contrasena', 'mala')).cuerpo.codigo).toBe('CONTRASENA_INCORRECTA');
    expect((await volver('pin', '482915')).cuerpo.codigo).toBe('VALIDACION');
  });
});

describe('recuperar la contraseña', () => {
  it('cierra sesiones, empieza la espera con su tope, avisa y no toca el PIN', async () => {
    const cuenta = await e.cuenta('agente');
    const dentro = await e.dentro(cuenta, 'agente', true);
    await pin(dentro, { pin: '482915' });
    const n = e.navegador('agente');
    const { cuerpo } = await n.post('/acceso/recuperar/codigo', { telefono: cuenta.telefono });
    const codigo = await e.codigo(cuenta.telefono);
    const completar = (cambios: object = {}) =>
      n.post('/acceso/recuperar/completar', {
        recuperacion: cuerpo.recuperacion,
        codigo,
        contrasena: NUEVA,
        ...cambios,
      });
    expect((await completar({ recuperacion: nuevaClave() })).cuerpo.codigo).toBe(
      'CODIGO_INCORRECTO',
    );
    const dos = await Promise.all([completar(), completar()]);
    expect(dos.filter((r) => r.estado === 204)).toHaveLength(1);
    expect(n.cookies.has('__Host-sesion')).toBe(false);
    expect((await dentro.get('/yo')).estado).toBe(401);
    expect(await e.sms(cuenta.telefono)).toMatch(/esperan hasta el \d\d\/\d\d a las \d\d:\d\d/);

    await e.pasarUnDia();
    expect((await dentro.entrar(cuenta.identificador, NUEVA)).cuerpo.estado).toBe('abierta');
    const yo = (await dentro.get('/yo')).cuerpo;
    expect(yo.espera).toMatchObject({
      causa: 'contrasena',
      topeEnvios: '200000',
      disponible: '200000',
    });
    const horas = (Date.parse(yo.espera.hasta) - Date.now()) / 3_600_000;
    expect(horas).toBeGreaterThan(23.9);
    expect(horas).toBeLessThanOrEqual(24);
    // Con el teléfono no basta para cambiar el PIN
    const sinActual = await pin(dentro, { contrasena: NUEVA, pin: '111222' });
    expect(sinActual.cuerpo.codigo).toBe('VALIDACION');
    expect((await dentro.get('/yo')).cuerpo.pinCreado).toBe(true);
  });

  it('una segunda recuperación alarga el plazo y conserva el principio y una sola espera', async () => {
    const cuenta = await e.cuenta('master');
    for (let i = 0; i < 2; i++) {
      await e.pasarUnDia();
      const n = e.navegador('admin');
      const { cuerpo } = await n.post('/acceso/recuperar/codigo', { telefono: cuenta.telefono });
      const r = await n.post('/acceso/recuperar/completar', {
        recuperacion: cuerpo.recuperacion,
        codigo: await e.codigo(cuenta.telefono),
        contrasena: `${NUEVA} ${String(i)}`,
      });
      expect(r.estado).toBe(204);
      if (i === 0) {
        await e.ejecutar(sql`UPDATE espera_salidas SET desde = desde - interval '5 hours',
          hasta = hasta - interval '5 hours' WHERE usuario_id = ${cuenta.id}`);
      }
    }
    const { rows } = await e.base.consultas.execute<{ horas: number; tope: string | null }>(sql`
      SELECT round(extract(epoch FROM hasta - desde) / 3600)::int AS horas, tope_envios::text AS tope
      FROM espera_salidas WHERE usuario_id = ${cuenta.id}`);
    expect(rows).toEqual([{ horas: 29, tope: null }]);
  });

  it('la central no recupera por SMS, y la respuesta no lo dice', async () => {
    const central = await e.cuenta('central');
    const r = await e
      .navegador('admin')
      .post('/acceso/recuperar/codigo', { telefono: central.telefono });
    expect(r.estado).toBe(200);
    expect(await e.cuantosSms(central.telefono)).toBe(0);
  });
});

describe('sesiones propias', () => {
  it('las lista y cierra otra; la de otra persona no existe', async () => {
    const cuenta = await e.cuenta('agente');
    const [n, otra] = [await e.dentro(cuenta, 'agente'), await e.dentro(cuenta, 'agente')];
    const ajena = await e.dentro(await e.cuenta('agente'), 'agente');
    const lista = (await n.get('/yo/sesiones')).cuerpo as unknown as {
      id: string;
      actual: boolean;
      dispositivo: string;
    }[];
    expect(lista.map((s) => s.actual).sort()).toEqual([false, true]);
    expect(lista[0]?.dispositivo).toBe('Chrome en Windows');
    const id = lista.find((s) => !s.actual)?.id ?? '';
    expect((await ajena.pedir('DELETE', `/yo/sesiones/${id}`)).estado).toBe(404);
    expect((await otra.get('/yo')).estado).toBe(200);
    expect((await n.pedir('DELETE', `/yo/sesiones/${id}`)).estado).toBe(204);
    expect((await otra.get('/yo')).estado).toBe(401);
    expect((await n.pedir('DELETE', `/yo/sesiones/${id}`)).estado).toBe(404);
    expect((await n.pedir('DELETE', '/yo/sesiones/no-es-uuid')).estado).toBe(422);
  });
});

describe('F13 y F28: la identidad sale solo de la sesión', () => {
  it('un campo de identidad en el cuerpo se rechaza', async () => {
    const n = await e.dentro(await e.cuenta('agente'), 'agente');
    for (const campo of ['usuarioId', 'rol', 'agenciaId', 'masterId', 'permisos', 'typeUser']) {
      const r = await pin(n, { pin: '482915', [campo]: 'a112pSup3rAdmi7' });
      expect(r.cuerpo.codigo).toBe('VALIDACION');
    }
    expect((await n.get('/yo')).cuerpo).toMatchObject({ tipo: 'agente', rol: null, permisos: [] });
  });
});

describe('cada rol en cada ruta del contrato', () => {
  it.each([
    ['cliente', 'cliente', ''],
    ['agente', 'agente', ''],
    ['master', 'admin', ''],
    ['central', 'admin', 'superadmin'],
    ['central', 'admin', 'gestor'],
    ['central', 'admin', 'cajera_central'],
    ['central', 'admin', 'contable'],
  ] as const)('%s en %s %s: 501 en las suyas y 403 en las demás', async (tipo, app, rol) => {
    const n = await e.dentro(await e.cuenta(tipo, rol), app);
    const permisos = permisosDe(tipo === 'master' ? 'master' : rol === '' ? null : rol);
    const sinNegocio = RUTAS_SIN_NEGOCIO.filter((r) => r.permiso !== 'publica');
    let suyas = 0;
    // De diez en diez, para no saturar el pool de conexiones
    for (let i = 0; i < sinNegocio.length; i += 10) {
      await Promise.all(
        sinNegocio.slice(i, i + 10).map(async (ruta) => {
          const camino = ruta.ruta.replace(/\{\w+\}/g, nuevaClave());
          const metodo = ruta.metodo.toUpperCase() as Parameters<Navegador['pedir']>[0];
          const conCuerpo = metodo === 'GET' || ruta.metodo === 'delete' ? undefined : {};
          const r = await n.pedir(metodo, camino, conCuerpo);
          const puede = puedeUsar(ruta, { tipo, permisos, aplicacion: app });
          if (puede) suyas++;
          expect([ruta.id, r.cuerpo.codigo]).toEqual([
            ruta.id,
            puede ? 'NO_IMPLEMENTADO' : 'SIN_PERMISO',
          ]);
        }),
      );
    }
    expect(suyas).toBeGreaterThan(5);
    if (tipo !== 'cliente') {
      for (const camino of [
        '/yo/telefono/codigo',
        '/yo/telefono/confirmar',
        '/yo/pin/recuperar',
        '/yo/pin/recuperar/codigo',
      ]) {
        expect((await n.post(camino, {})).cuerpo.codigo).toBe('SIN_PERMISO');
      }
    }
  });

  it('ya no están entre las rutas sin negocio las de esta entrega', () => {
    const construidas = RUTAS.filter((r) => !RUTAS_SIN_NEGOCIO.includes(r)).map((r) => r.id);
    expect(construidas.sort()).toEqual(
      [
        'entrar',
        'comprobarSegundoFactor',
        'salir',
        'pedirCodigoRecuperacion',
        'completarRecuperacion',
        'pedirCodigoInvitacion',
        'completarInvitacion',
        'iniciarTotp',
        'confirmarTotp',
        'reforzarSesion',
        'obtenerYo',
        'listarSesiones',
        'cerrarSesion',
        'cambiarContrasena',
        'cambiarPin',
        'desbloquearPantalla',
      ].sort(),
    );
  });
});
