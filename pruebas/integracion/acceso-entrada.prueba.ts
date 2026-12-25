import type { AddressInfo } from 'node:net';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { crearApi } from '../../src/crear-api.js';
import { leerConfiguracion } from '../../src/infra/configuracion/configuracion.js';
import { crearRegistro } from '../../src/infra/registros/registro.js';
import {
  crearMasterDeEmpresa,
  crearSuperadmin,
  restablecerSuperadmin,
} from '../../src/modulos/acceso/index.js';
import {
  CONTRASENA,
  escenarioDeAcceso,
  secretoDe,
  totpDe,
  type EscenarioDeAcceso,
  type Navegador,
} from '../apoyo/acceso.js';
import { primera } from '../apoyo/libro.js';
import { ejecutar } from '../apoyo/postgres.js';

let e: EscenarioDeAcceso;
beforeAll(async () => {
  e = await escenarioDeAcceso();
});
afterAll(() => e.parar());

const tokenDe = (enlace: string) =>
  /^https:\/\/\w+\.ejemplo\/activar#t=(.+)$/.exec(enlace)?.[1] ?? '';

/** Activa con el enlace y el código SMS. */
async function activar(n: Navegador, enlace: string, telefono: string): Promise<void> {
  const token = tokenDe(enlace);
  expect((await n.post('/acceso/invitacion/codigo', { token })).estado).toBe(200);
  const codigo = await e.codigo(telefono);
  const r = await n.post('/acceso/invitacion/completar', { token, codigo, contrasena: CONTRASENA });
  expect(r.estado).toBe(204);
  expect(n.cookies.size).toBe(0);
}

describe('del comando del servidor a entrar', () => {
  const datos = { usuario: 'ana', nombre: 'Ana Nsue', telefono: '222 000 001' };

  it('superadmin: enlace, código SMS, TOTP obligatorio y entrada', async () => {
    const { codigo, salida } = await ejecutar('servidor', e.variables, undefined, [
      'superadmin',
      '--usuario=ana',
      '--nombre=Ana Nsue',
      '--telefono=222000001',
    ]);
    expect(codigo).toBe(0);
    const enlace = /https:\S+/.exec(salida)?.[0] ?? '';
    // El enlace sale una vez, y no en una línea del registro
    expect(salida.split('\n').filter((l) => l.startsWith('{') && l.includes('#t='))).toEqual([]);

    const n = e.navegador('admin');
    await activar(n, enlace, '+240222000001');
    expect((await n.entrar('Ana')).cuerpo).toEqual({ estado: 'abierta', metodo: null });
    // Sin TOTP, la sesión no alcanza nada más
    expect((await n.get('/yo')).cuerpo.codigo).toBe('SEGUNDO_FACTOR_PENDIENTE');
    const { cuerpo: inicio } = await n.post('/acceso/totp/iniciar');
    const secreto = secretoDe(inicio.uri);
    expect((await n.post('/acceso/totp/confirmar', { codigo: '000000' })).cuerpo.codigo).toBe(
      'CODIGO_INCORRECTO',
    );
    expect((await n.post('/acceso/totp/confirmar', { codigo: totpDe(secreto) })).estado).toBe(204);
    const yo = await n.get('/yo');
    expect(yo.cuerpo).toMatchObject({ tipo: 'central', rol: 'superadmin', pinCreado: false });
    expect(yo.cuerpo.permisos).toContain('usuarios.gestionar');

    // Un código TOTP vale una vez, también dentro de sus 30 segundos
    const otro = e.navegador('admin');
    expect((await otro.entrar('ana')).cuerpo).toEqual({ estado: 'segundo_factor', metodo: 'totp' });
    expect((await otro.get('/yo')).estado).toBe(401);
    const repetido = await otro.post('/acceso/segundo-factor', {
      codigo: totpDe(secreto),
      recordarDispositivo: false,
    });
    expect(repetido.cuerpo.codigo).toBe('CODIGO_INCORRECTO');

    // Con un código de recuperación, solo las rutas de TOTP y salir. Avisa y vale una vez
    const [recuperacion] = inicio.codigosRecuperacion;
    const conCodigo = {
      metodo: 'recuperacion',
      codigo: recuperacion,
      recordarDispositivo: false,
    };
    // La respuesta es Yo, aunque la sesión quede limitada
    expect((await otro.post('/acceso/segundo-factor', conCodigo)).estado).toBe(200);
    for (const camino of ['/yo', '/yo/sesiones', '/admin/usuarios']) {
      expect((await otro.get(camino)).cuerpo.codigo).toBe('SEGUNDO_FACTOR_PENDIENTE');
    }
    expect(await e.sms('+240222000001')).toContain('código de recuperación');
    expect((await otro.post('/acceso/totp/iniciar')).estado).toBe(200);
    expect((await otro.post('/acceso/salir')).estado).toBe(204);
    expect((await otro.post('/acceso/totp/iniciar')).estado).toBe(401);
    const tercero = e.navegador('admin');
    await tercero.entrar('ana');
    expect((await tercero.post('/acceso/segundo-factor', conCodigo)).cuerpo.codigo).toBe(
      'CODIGO_INCORRECTO',
    );
  });

  it('crea hasta tres, uno por teléfono y usuario, y avisa de cada uso', async () => {
    await expect(crearSuperadmin(e.servicios, datos)).rejects.toThrow('ya tienen una cuenta');
    const tres = await Promise.allSettled(
      [2, 3, 4].map((i) =>
        crearSuperadmin(e.servicios, {
          ...datos,
          usuario: `super${String(i)}`,
          telefono: `22200000${String(i)}`,
        }),
      ),
    );
    expect(tres.filter((r) => r.status === 'fulfilled')).toHaveLength(2);
    const { rows } = await e.ejecutar(
      sql`SELECT 1 FROM alerta WHERE tipo = 'comando_servidor' AND gravedad = 'alta'`,
    );
    expect(rows).toHaveLength(3);
    const auditadas = await e.ejecutar(
      sql`SELECT 1 FROM auditoria WHERE accion = 'comando.superadmin_creado'`,
    );
    expect(auditadas.rows).toHaveLength(3);
  });

  it('mal usado, explica cómo y no toca nada', async () => {
    const { codigo, salida } = await ejecutar('servidor', e.variables, undefined, ['superadmin']);
    expect(codigo).toBe(1);
    expect(salida).toContain('Falta --usuario');
  });

  it('master de la empresa: una vez, y entra con su teléfono y un SMS', async () => {
    const master = { nombre: 'Propias', titular: 'Luis Obiang', telefono: '222000009' };
    const { enlace } = await crearMasterDeEmpresa(e.servicios, master);
    await expect(
      crearMasterDeEmpresa(e.servicios, { ...master, telefono: '222000008' }),
    ).rejects.toThrow('ya existe');
    const n = e.navegador('admin');
    await activar(n, enlace, '+240222000009');
    const creado = await e.ejecutar(sql`SELECT limite_puntos FROM master WHERE es_empresa`);
    expect(creado.rows).toEqual([{ limite_puntos: 50 }]);
    // Sin esperar el minuto: el código de activación es de otro tipo (decisión 83)
    expect((await n.entrar('222000009')).cuerpo.metodo).toBe('sms');
    const codigo = await e.codigo('+240222000009');
    const yo = await n.post('/acceso/segundo-factor', { codigo, recordarDispositivo: true });
    expect(yo.cuerpo).toMatchObject({
      tipo: 'master',
      rol: 'master',
      master: { nombre: 'Propias', tipo: 'interno' },
      permisos: ['red.comisiones', 'red.gestionar', 'red.saldo', 'red.ver'],
    });
    // En el dispositivo reconocido ya no hace falta otro SMS
    await n.post('/acceso/salir');
    expect((await n.entrar('222000009')).cuerpo.estado).toBe('abierta');
  });

  it('restablecer: anula contraseña, TOTP y sesiones, y da otro enlace', async () => {
    const { enlace } = await restablecerSuperadmin(e.servicios, { usuario: 'ana' });
    const n = e.navegador('admin');
    expect((await n.entrar('ana')).cuerpo.codigo).toBe('NO_AUTENTICADO');
    await e.pasarUnDia();
    await activar(n, enlace, '+240222000001');
    expect((await n.entrar('ana')).cuerpo.estado).toBe('abierta');
    expect((await n.get('/yo')).cuerpo.codigo).toBe('SEGUNDO_FACTOR_PENDIENTE');
  });

  it('restablecer quita los bloqueos, el automático y el manual', async () => {
    const cuenta = await e.cuenta('central', 'superadmin');
    const usuario = cuenta.identificador;
    for (let i = 0; i < 10; i++) await e.navegador('admin').entrar(usuario, 'no es esta');
    await e.ejecutar(sql`INSERT INTO usuario_bloqueo (usuario_id, origen, motivo, autor_id)
      VALUES (${cuenta.id}, 'central', 'prueba', ${cuenta.id})`);
    const vigentes = sql`SELECT origen FROM usuario_bloqueo
      WHERE usuario_id = ${cuenta.id} AND quitado_en IS NULL ORDER BY origen`;
    expect((await e.ejecutar(vigentes)).rows).toEqual([
      { origen: 'automatico' },
      { origen: 'central' },
    ]);
    expect((await e.navegador('admin').entrar(usuario)).cuerpo.codigo).toBe('DEMASIADOS_INTENTOS');

    const { enlace } = await restablecerSuperadmin(e.servicios, { usuario });
    expect((await e.ejecutar(vigentes)).rows).toEqual([]);
    const n = e.navegador('admin');
    await activar(n, enlace, cuenta.telefono);
    expect((await n.entrar(usuario)).cuerpo.estado).toBe('abierta');
  });
});

describe('enlace de invitación', () => {
  it('sin el código SMS no activa; anulado, usado, ajeno o caducado, no existe', async () => {
    await e.pasarUnDia();
    const { enlace: viejo } = await restablecerSuperadmin(e.servicios, { usuario: 'ana' });
    const { enlace } = await restablecerSuperadmin(e.servicios, { usuario: 'ana' });
    const token = tokenDe(enlace);
    const n = e.navegador('admin');
    const completar = (cambios: object) =>
      n.post('/acceso/invitacion/completar', {
        token,
        codigo: '123456',
        contrasena: CONTRASENA,
        ...cambios,
      });
    expect((await completar({})).cuerpo.codigo).toBe('CODIGO_INCORRECTO');
    expect((await completar({ codigo: undefined })).cuerpo.codigo).toBe('VALIDACION');
    expect((await completar({ token: tokenDe(viejo) })).cuerpo.codigo).toBe('NO_ENCONTRADO');
    const agente = e.navegador('agente');
    expect((await agente.post('/acceso/invitacion/codigo', { token })).cuerpo.codigo).toBe(
      'NO_ENCONTRADO',
    );

    await n.post('/acceso/invitacion/codigo', { token });
    const codigo = await e.codigo('+240222000001');
    expect((await completar({ codigo, contrasena: 'Password1234!' })).cuerpo.detalle.motivo).toBe(
      'contrasena_comun',
    );
    // Dos a la vez: activa una
    const dos = await Promise.all([completar({ codigo }), completar({ codigo })]);
    expect(dos.filter((r) => r.estado === 204)).toHaveLength(1);
    expect((await completar({ codigo })).cuerpo.codigo).toBe('NO_ENCONTRADO');

    const { enlace: otro } = await restablecerSuperadmin(e.servicios, { usuario: 'ana' });
    await e.ejecutar(sql`UPDATE invitacion SET caduca_en = now() WHERE usada_en IS NULL`);
    const caducado = await n.post('/acceso/invitacion/codigo', { token: tokenDe(otro) });
    expect(caducado.cuerpo.codigo).toBe('NO_ENCONTRADO');
  });

  it('un código vale 5 intentos, y después ni el bueno', async () => {
    await e.pasarUnDia();
    const { enlace } = await restablecerSuperadmin(e.servicios, { usuario: 'ana' });
    const token = tokenDe(enlace);
    const n = e.navegador('admin');
    await n.post('/acceso/invitacion/codigo', { token });
    const bueno = await e.codigo('+240222000001');
    const malo = bueno === '111111' ? '222222' : '111111';
    for (const codigo of [malo, malo, malo, malo, malo, bueno]) {
      const r = await n.post('/acceso/invitacion/completar', {
        token,
        codigo,
        contrasena: CONTRASENA,
      });
      expect(r.cuerpo.codigo).toBe('CODIGO_INCORRECTO');
    }
  });
});

describe('sesión', () => {
  it('fijación: la cookie que traía el navegador no pasa a ser válida', async () => {
    const cuenta = await e.cuenta('agente');
    const n = e.navegador('agente');
    const fijada = 'A'.repeat(43);
    n.cookies.set('__Host-sesion', fijada);
    await n.entrar(cuenta.identificador);
    const codigo = await e.codigo(cuenta.telefono);
    await n.post('/acceso/segundo-factor', { codigo, recordarDispositivo: true });
    expect(n.cookies.get('__Host-sesion')).not.toBe(fijada);
    const atacante = e.navegador('agente');
    atacante.cookies.set('__Host-sesion', fijada);
    expect((await atacante.get('/yo')).estado).toBe(401);

    // Volver a entrar cambia el token y cierra la sesión anterior
    const anterior = n.cookies.get('__Host-sesion') ?? '';
    expect((await n.entrar(cuenta.identificador)).cuerpo.estado).toBe('abierta');
    atacante.cookies.set('__Host-sesion', anterior);
    expect((await atacante.get('/yo')).estado).toBe(401);
    expect((await n.get('/yo')).estado).toBe(200);
  });

  it('una cookie manipulada no vale, y la base no guarda el token', async () => {
    const cuenta = await e.cuenta('agente');
    const n = await e.dentro(cuenta, 'agente');
    const token = n.cookies.get('__Host-sesion') ?? '';
    const { rows } = await e.ejecutar(
      sql`SELECT to_jsonb(s)::text AS t FROM sesion s WHERE usuario_id = ${cuenta.id}`,
    );
    expect(JSON.stringify(rows)).not.toContain(token);
    for (const malo of [
      `${token.startsWith('A') ? 'B' : 'A'}${token.slice(1)}`,
      token.slice(1),
      `${token}A`,
      "' OR 1=1 --",
    ]) {
      n.cookies.set('__Host-sesion', malo);
      expect((await n.get('/yo')).estado).toBe(401);
    }
  });

  it('solo escribe desde el Origin de la app en la que se abrió', async () => {
    const n = await e.dentro(await e.cuenta('agente'), 'agente');
    for (const origen of [null, 'https://malo.ejemplo', 'https://admin.ejemplo']) {
      const r = await n.post('/acceso/salir', undefined, { origen });
      expect(r.cuerpo).toMatchObject({ codigo: 'SIN_PERMISO', detalle: { motivo: 'origen' } });
    }
    expect((await n.get('/yo')).estado).toBe(200);
    // La app del cuerpo tampoco puede ser otra
    const r = await e
      .navegador('agente')
      .post('/acceso/entrar', { identificador: 'x@x', contrasena: 'x', aplicacion: 'admin' });
    expect(r.cuerpo.detalle).toEqual({ motivo: 'origen' });
  });

  it('F14: desactivar o bloquear la cuenta, su punto o su master corta la siguiente petición', async () => {
    const casos: ((c: Awaited<ReturnType<typeof e.cuenta>>) => ReturnType<typeof sql>)[] = [
      (c) => sql`UPDATE usuario SET estado = 'desactivada' WHERE id = ${c.id}`,
      (c) => sql`INSERT INTO usuario_bloqueo (usuario_id, origen, motivo, autor_id)
        VALUES (${c.id}, 'central', 'prueba', ${c.id})`,
      (c) => sql`UPDATE agencia SET estado = 'bloqueada' WHERE id = ${c.agenciaId}`,
      (c) => sql`UPDATE master SET estado = 'bloqueada' WHERE id = ${c.masterId}`,
    ];
    const codigos: string[] = [];
    for (const caso of casos) {
      const cuenta = await e.cuenta('agente');
      const n = await e.dentro(cuenta, 'agente', true);
      expect((await n.get('/yo')).estado).toBe(200);
      await e.ejecutar(caso(cuenta));
      expect((await n.get('/yo')).estado).toBe(401);
      codigos.push((await n.entrar(cuenta.identificador)).cuerpo.codigo);
    }
    // Una baja se responde como si no existiera
    expect(codigos).toEqual(['NO_AUTENTICADO', ...Array<string>(3).fill('CUENTA_BLOQUEADA')]);
  });

  it('caduca por inactividad y por duración máxima; el uso solo alarga la primera', async () => {
    const cuenta = await e.cuenta('agente');
    const horas = async () => {
      const { rows } = await e.base.consultas.execute<{ inactiva: number; maxima: number }>(sql`
        SELECT round(extract(epoch FROM inactiva_desde - now()) / 3600)::int AS inactiva,
          round(extract(epoch FROM caduca_en - now()) / 3600)::int AS maxima
        FROM sesion WHERE usuario_id = ${cuenta.id} AND cerrada_en IS NULL`);
      return primera(rows);
    };
    const n = await e.dentro(cuenta, 'agente', true);
    expect(await horas()).toEqual({ inactiva: 12, maxima: 16 });
    await e.ejecutar(sql`UPDATE sesion SET ultima_actividad = ultima_actividad - interval '10 hours',
      inactiva_desde = inactiva_desde - interval '10 hours',
      caduca_en = caduca_en - interval '10 hours' WHERE usuario_id = ${cuenta.id}`);
    expect((await n.get('/yo')).estado).toBe(200);
    expect(await horas()).toEqual({ inactiva: 12, maxima: 6 });
    await e.ejecutar(sql`UPDATE sesion SET caduca_en = now() WHERE usuario_id = ${cuenta.id}`);
    expect((await n.get('/yo')).estado).toBe(401);
    await n.entrar(cuenta.identificador);
    expect((await n.get('/yo')).estado).toBe(200);
    await e.ejecutar(sql`UPDATE sesion SET inactiva_desde = now() WHERE usuario_id = ${cuenta.id}`);
    expect((await n.get('/yo')).estado).toBe(401);
  });

  it('cada uno entra solo en su app', async () => {
    const agente = await e.cuenta('agente');
    const central = await e.cuenta('central');
    expect((await e.navegador('admin').entrar(agente.identificador)).estado).toBe(401);
    expect((await e.navegador('agente').entrar(central.telefono)).estado).toBe(401);
    expect((await e.navegador('admin').entrar(central.telefono)).estado).toBe(401);
  });

  it('un paso pendiente vale una vez y solo con su método', async () => {
    const cuenta = await e.cuenta('agente');
    const n = e.navegador('agente');
    await n.entrar(cuenta.identificador);
    const codigo = await e.codigo(cuenta.telefono);
    const cuerpo = { codigo, recordarDispositivo: false };
    expect((await n.post('/acceso/segundo-factor', { ...cuerpo, metodo: 'totp' })).estado).toBe(
      422,
    );
    const dos = await Promise.all([1, 2].map(() => n.post('/acceso/segundo-factor', cuerpo)));
    expect(dos.filter((r) => r.estado === 200)).toHaveLength(1);
    expect((await e.navegador('agente').post('/acceso/segundo-factor', cuerpo)).estado).toBe(401);
  });
});

it('los SMS simulados se ven en local sin clave', async () => {
  const respuesta = await fetch(`${e.url}/simulado/sms?telefono=%2B240222000001`);
  const lista = (await respuesta.json()) as { telefono: string }[];
  expect(lista.length).toBeGreaterThan(0);
  expect(new Set(lista.map((s) => s.telefono))).toEqual(new Set(['+240222000001']));
});

describe('los SMS simulados fuera de local', () => {
  const CLAVE = Buffer.alloc(32, 21).toString('base64');
  const conClave = { 'x-sms-simulado-clave': CLAVE };

  /** La API en otro entorno, con la misma base, que en ensayo y producción exigiría TLS. */
  async function en(
    entorno: 'ensayo' | 'produccion',
    cambios: Record<string, string>,
    trabajo: (
      pedir: (camino: string, cabeceras?: Record<string, string>) => Promise<unknown[]>,
      lineas: readonly string[],
    ) => Promise<void>,
  ) {
    const lineas: string[] = [];
    const api = await crearApi(
      { ...leerConfiguracion('api', { ...e.variables, ...cambios }), entorno },
      crearRegistro('prueba', { write: (l) => void lineas.push(l) }),
    );
    try {
      await api.listen(0);
      const { port } = api.getHttpServer().address() as AddressInfo;
      await trabajo(async (camino, cabeceras = {}) => {
        const r = await fetch(`http://127.0.0.1:${String(port)}${camino}`, { headers: cabeceras });
        const cuerpo: unknown = await r.json();
        if (r.status === 200) return [200];
        return [r.status, { ...(cuerpo as object), peticion: '' }];
      }, lineas);
    } finally {
      await api.close();
    }
  }

  it('en ensayo piden la clave o una IP de la lista; sin ellas, como si no existiera', async () => {
    const cambios = { SMS_SIMULADO_CLAVE: CLAVE, SMS_SIMULADO_IPS: '203.0.113.0/24' };
    await en('ensayo', cambios, async (pedir, lineas) => {
      const noExiste = await pedir('/no-existe');
      expect(noExiste[0]).toBe(404);
      expect(await pedir('/simulado/sms')).toEqual(noExiste);
      expect(await pedir('/simulado/sms', { 'x-sms-simulado-clave': 'otra' })).toEqual(noExiste);
      expect(await pedir('/simulado/sms', { 'x-forwarded-for': '198.51.100.1' })).toEqual(noExiste);
      expect(await pedir('/simulado/sms', conClave)).toEqual([200]);
      expect(await pedir('/simulado/sms', { 'x-forwarded-for': '203.0.113.7' })).toEqual([200]);
      expect(lineas.join('')).not.toContain(CLAVE);
    });
    // Quien no llega por un proxy de confianza no puede inventarse la IP
    await en('ensayo', { ...cambios, PROXIES_DE_CONFIANZA: '10.9.9.9' }, async (pedir) => {
      expect((await pedir('/simulado/sms', { 'x-forwarded-for': '203.0.113.7' }))[0]).toBe(404);
    });
    await en('ensayo', {}, async (pedir) => {
      expect((await pedir('/simulado/sms', conClave))[0]).toBe(404);
    });
  });

  it('en producción la ruta no existe, ni con la clave ni desde una IP de la lista', async () => {
    const cambios = { SMS_SIMULADO_CLAVE: CLAVE, SMS_SIMULADO_IPS: '127.0.0.1' };
    await en('produccion', cambios, async (pedir) => {
      const noExiste = await pedir('/no-existe', conClave);
      expect(noExiste[0]).toBe(404);
      expect(await pedir('/simulado/sms', conClave)).toEqual(noExiste);
      expect(await pedir('/simulado/sms')).toEqual(noExiste);
    });
  });
});

it('regla 11: ni contraseñas, ni códigos, ni teléfonos, ni cookies en los registros', async () => {
  const registros = e.lineas.join('');
  const { rows } = await e.base.consultas.execute<{ texto: string }>(
    sql`SELECT texto FROM sms_simulado`,
  );
  const codigos = rows.flatMap((r) => r.texto.match(/\b\d{6}\b/g) ?? []);
  expect(codigos.length).toBeGreaterThan(5);
  // Entre comillas o espacios: una duración o un id pueden contener las mismas cifras
  for (const codigo of codigos) expect(registros).not.toMatch(new RegExp(`["\\s]${codigo}["\\s]`));
  expect(registros).not.toMatch(/\+240|__Host-|caballo grapa|argon2id\$|#t=/);
  const auditoria = await e.ejecutar(sql`SELECT to_jsonb(a)::text AS t FROM auditoria a`);
  expect(JSON.stringify(auditoria.rows)).not.toMatch(/\+240|caballo grapa|argon2id|#t=/);
});
