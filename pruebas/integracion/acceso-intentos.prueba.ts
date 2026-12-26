import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  nuevaClave,
  CONTRASENA,
  escenarioDeAcceso,
  totpDe,
  type EscenarioDeAcceso,
} from '../apoyo/acceso.js';
import { primera } from '../apoyo/libro.js';

let e: EscenarioDeAcceso;
beforeAll(async () => {
  e = await escenarioDeAcceso();
});
afterAll(() => e.parar());

/** Como si hubieran pasado `segundos` para los contadores. */
const pasar = (segundos: number) =>
  e.ejecutar(sql`UPDATE intento_acceso SET
    desde = desde - make_interval(secs => ${segundos}),
    ultimo_fallo = ultimo_fallo - make_interval(secs => ${segundos}),
    espera_hasta = espera_hasta - make_interval(secs => ${segundos}),
    fin_bloqueo = fin_bloqueo - make_interval(secs => ${segundos})`);

/** Diez fallos desde diez IP distintas: solo cuenta el contador de la cuenta. */
async function diezFallos(identificador: string, app: 'agente' | 'admin' = 'agente') {
  for (let i = 0; i < 10; i++) {
    const r = await e.navegador(app).entrar(identificador, 'no es esta');
    expect(r.cuerpo.codigo).toBe('NO_AUTENTICADO');
  }
}

const sinPeticion = (cuerpo: Record<string, unknown>) => ({ ...cuerpo, peticion: '' });

describe('bloqueo automático', () => {
  it('10 fallos: 15 minutos, después 30 y 60; avisa una vez por bloqueo y las sesiones siguen', async () => {
    const cuenta = await e.cuenta('agente');
    const abierta = await e.dentro(cuenta, 'agente', true);
    const antes = await e.cuantosSms(cuenta.telefono);
    for (const [vez, minutos] of [15, 30, 60].entries()) {
      await diezFallos(cuenta.identificador);
      const r = await e.navegador('agente').entrar(cuenta.identificador);
      expect(r.cuerpo.codigo).toBe('DEMASIADOS_INTENTOS');
      expect(r.cuerpo.detalle.esperaSegundos).toBeGreaterThan(minutos * 60 - 30);
      expect(r.cuerpo.detalle.esperaSegundos).toBeLessThanOrEqual(minutos * 60);
      expect(await e.cuantosSms(cuenta.telefono)).toBe(antes + vez + 1);
      expect(await e.sms(cuenta.telefono)).toContain(`${String(minutos)} minutos`);
      await pasar(minutos * 60);
    }
    const alertas = await e.ejecutar(sql`
      SELECT 1 FROM alerta WHERE tipo = 'cuenta_bloqueada' AND objeto_id = ${cuenta.id}`);
    expect(alertas.rows).toHaveLength(3);
    expect((await abierta.get('/yo')).estado).toBe(200);

    // El dispositivo reconocido entra durante el bloqueo; otro no
    await diezFallos(cuenta.identificador);
    expect((await abierta.entrar(cuenta.identificador)).cuerpo.estado).toBe('abierta');
    expect((await e.navegador('agente').entrar(cuenta.identificador)).estado).toBe(429);
  });

  it('durante el bloqueo, la buena, la mala y una cuenta que no existe responden igual', async () => {
    const cuenta = await e.cuenta('agente');
    await diezFallos(cuenta.identificador);
    await diezFallos('+240222999999');
    // Se congela el reloj de los dos bloqueos para comparar hasta los segundos
    await e.ejecutar(sql`UPDATE intento_acceso SET espera_hasta = now() + interval '899.5 seconds'
      WHERE ambito = 'cuenta' AND espera_hasta > now()`);
    const respuestas = await Promise.all([
      e.navegador('agente').entrar(cuenta.identificador),
      e.navegador('agente').entrar(cuenta.identificador, 'mala'),
      e.navegador('agente').entrar('+240222999999', 'mala'),
    ]);
    for (const r of respuestas) {
      expect(r.estado).toBe(429);
      expect(Math.abs((r.cuerpo.detalle.esperaSegundos ?? 0) - 899)).toBeLessThanOrEqual(1);
      expect(sinPeticion({ ...r.cuerpo, detalle: {} })).toEqual(
        sinPeticion({ ...respuestas[0].cuerpo, detalle: {} }),
      );
    }
  });

  it('si el décimo intento es el bueno, entra y no bloquea', async () => {
    const cuenta = await e.cuenta('agente');
    for (let i = 0; i < 9; i++) await e.navegador('agente').entrar(cuenta.identificador, 'mala');
    expect((await e.navegador('agente').entrar(cuenta.identificador)).cuerpo.metodo).toBe('sms');
    const { rows } = await e.ejecutar(
      sql`SELECT 1 FROM usuario_bloqueo WHERE usuario_id = ${cuenta.id}`,
    );
    expect(rows).toHaveLength(0);
    // Acertar solo la contraseña no pone a cero: falta el segundo factor
    await e.navegador('agente').entrar(cuenta.identificador, 'mala');
    expect((await e.navegador('agente').entrar(cuenta.identificador)).estado).toBe(429);
  });

  it('un cliente no se bloquea', async () => {
    const cuenta = await e.cuenta('cliente');
    for (let i = 0; i < 15; i++) {
      expect((await e.navegador('cliente').entrar(cuenta.identificador, 'mala')).estado).toBe(401);
    }
    expect((await e.navegador('cliente').entrar(cuenta.identificador)).cuerpo.metodo).toBe('sms');
  });

  it('el TOTP también cuenta: con la contraseña no se adivina', async () => {
    const cuenta = await e.cuenta('central');
    for (let i = 0; i < 10; i++) {
      const n = e.navegador('admin');
      await n.entrar(cuenta.identificador);
      const r = await n.post('/acceso/segundo-factor', {
        codigo: '000000',
        recordarDispositivo: false,
      });
      expect(r.cuerpo.codigo).toBe('CODIGO_INCORRECTO');
    }
    expect((await e.navegador('admin').entrar(cuenta.identificador)).estado).toBe(429);
  });
});

describe('esperas', () => {
  it('por cuenta e IP: desde el tercer fallo, 1 segundo que se duplica', async () => {
    const cuenta = await e.cuenta('agente');
    const n = e.navegador('agente');
    for (let i = 0; i < 3; i++) {
      expect((await n.entrar(cuenta.identificador, 'mala')).estado).toBe(401);
    }
    const r = await n.entrar(cuenta.identificador);
    expect(r.cuerpo).toMatchObject({
      codigo: 'DEMASIADOS_INTENTOS',
      detalle: { esperaSegundos: 1 },
    });
    // Otra IP y otra cuenta no esperan
    expect((await e.navegador('agente').entrar(cuenta.identificador)).estado).toBe(200);
    expect((await n.entrar('+240222999998')).estado).toBe(401);
  });

  it('por IP: desde 30 fallos, con la IP real detrás del proxy', async () => {
    const n = e.navegador('agente');
    for (let i = 0; i < 30; i++) {
      expect((await n.entrar(`+2402229910${String(i).padStart(2, '0')}`, 'x')).estado).toBe(401);
    }
    expect((await n.entrar('+240222991099')).estado).toBe(429);
    n.ip = '10.200.0.1';
    expect((await n.entrar('+240222991099')).estado).toBe(401);
  });

  it('cien intentos a la vez no prueban más que los permitidos', async () => {
    const cuenta = await e.cuenta('agente');
    const respuestas = await Promise.all(
      Array.from({ length: 40 }, () => e.navegador('agente').entrar(cuenta.identificador, 'mala')),
    );
    expect(respuestas.filter((r) => r.estado === 401)).toHaveLength(10);
    expect(respuestas.filter((r) => r.estado === 429)).toHaveLength(30);
    const { rows } = await e.ejecutar(
      sql`SELECT 1 FROM usuario_bloqueo WHERE usuario_id = ${cuenta.id}`,
    );
    expect(rows).toHaveLength(1);
  });
});

describe('reforzar la sesión', () => {
  it('10 fallos impiden reforzarla, pero la sesión sigue y otra persona entra', async () => {
    const cuenta = await e.cuenta('central');
    const n = await e.dentro(cuenta, 'admin');
    expect((await n.post('/acceso/totp/iniciar')).cuerpo.codigo).toBe('SEGUNDO_FACTOR');
    for (let i = 0; i < 10; i++) {
      expect((await n.post('/acceso/reforzar', { codigo: '000000' })).cuerpo.codigo).toBe(
        'CODIGO_INCORRECTO',
      );
      if (i < 9) await pasar(300);
    }
    const buena = { codigo: totpDe(cuenta.secreto ?? Buffer.alloc(0)) };
    expect((await n.post('/acceso/reforzar', buena)).estado).toBe(429);
    expect((await n.get('/yo')).estado).toBe(200);
    // Quien entra desde fuera no paga esos fallos
    expect((await e.navegador('admin').entrar(cuenta.identificador)).cuerpo.metodo).toBe('totp');
    await pasar(900);
    expect((await n.post('/acceso/reforzar', buena)).estado).toBe(204);
    expect((await n.post('/acceso/totp/iniciar')).estado).toBe(200);
    // Vale 5 minutos
    await e.ejecutar(
      sql`UPDATE sesion SET reforzada_hasta = now() WHERE usuario_id = ${cuenta.id}`,
    );
    expect((await n.post('/acceso/totp/iniciar')).cuerpo.codigo).toBe('SEGUNDO_FACTOR');
  });

  it('el master no tiene TOTP: 403, también con datos que no valen', async () => {
    const n = await e.dentro(await e.cuenta('master'), 'admin');
    for (const camino of ['totp/iniciar', 'totp/confirmar', 'reforzar']) {
      expect((await n.post(`/acceso/${camino}`, {})).cuerpo.codigo).toBe('SIN_PERMISO');
    }
  });
});

describe('códigos por SMS', () => {
  const pedir = (n: ReturnType<EscenarioDeAcceso['navegador']>, telefono: string) =>
    n.post('/acceso/recuperar/codigo', { telefono });
  const envejecer = (intervalo: string) =>
    e.ejecutar(sql`UPDATE codigo_verificacion SET creado_en = creado_en - ${intervalo}::interval`);

  it('1 por minuto, 5 por hora y 10 al día, exista o no la cuenta', async () => {
    const cuenta = await e.cuenta('agente');
    for (const telefono of [cuenta.telefono, '+240222888888']) {
      await e.pasarUnDia();
      const intentar = async () => (await pedir(e.navegador('agente'), telefono)).estado;
      expect(await intentar()).toBe(200);
      expect(await intentar()).toBe(429);
      for (let i = 0; i < 4; i++) {
        await envejecer('61 seconds');
        expect(await intentar()).toBe(200);
      }
      await envejecer('61 seconds');
      expect(await intentar()).toBe(429);
      await envejecer('1 hour');
      for (let i = 0; i < 5; i++) {
        expect(await intentar()).toBe(200);
        await envejecer('61 seconds');
      }
      await envejecer('1 hour');
      expect(await intentar()).toBe(429);
    }
    expect(await e.cuantosSms(cuenta.telefono)).toBe(10);
    expect(await e.cuantosSms('+240222888888')).toBe(0);
  });

  it('el minuto se cuenta por tipo de código; la hora y el día, por teléfono', async () => {
    const cuenta = await e.cuenta('agente');
    const { telefono } = cuenta;
    const enviar = (proposito: 'activacion' | 'entrada' | 'recuperacion') =>
      e.servicios.codigos
        .enviar({
          proposito,
          usuarioId: cuenta.id,
          telefono,
          aplicacion: 'agente',
          ip: e.navegador('agente').ip,
        })
        .then(
          () => 'enviado',
          (error: unknown) => (error as { codigo: string }).codigo,
        );
    const TIPOS = ['activacion', 'entrada', 'recuperacion'] as const;
    for (const tipo of TIPOS) expect(await enviar(tipo)).toBe('enviado');
    for (const tipo of TIPOS) expect(await enviar(tipo)).toBe('DEMASIADOS_INTENTOS');
    // Cinco en la hora entre activar y entrar
    await envejecer('61 seconds');
    expect(await enviar('activacion')).toBe('enviado');
    expect(await enviar('entrada')).toBe('enviado');
    await envejecer('61 seconds');
    expect(await enviar('entrada')).toBe('enviado');
    await envejecer('61 seconds');
    expect(await enviar('activacion')).toBe('DEMASIADOS_INTENTOS');
    expect(await enviar('entrada')).toBe('DEMASIADOS_INTENTOS');
    // Diez en el día
    await envejecer('1 hour');
    for (let i = 0; i < 5; i++) {
      expect(await enviar('entrada')).toBe('enviado');
      await envejecer('61 seconds');
    }
    await envejecer('1 hour');
    expect(await enviar('activacion')).toBe('DEMASIADOS_INTENTOS');
    expect(await enviar('entrada')).toBe('DEMASIADOS_INTENTOS');
    // Los de recuperar van aparte
    expect(await enviar('recuperacion')).toBe('enviado');
    expect(await e.cuantosSms(telefono)).toBe(12);
  });

  it('agotar las recuperaciones de otra persona no le impide entrar', async () => {
    const cuenta = await e.cuenta('agente');
    for (let vez = 0; vez < 2; vez++) {
      for (let i = 0; i < 5; i++) {
        expect((await pedir(e.navegador('agente'), cuenta.telefono)).estado).toBe(200);
        await envejecer('61 seconds');
      }
      expect((await pedir(e.navegador('agente'), cuenta.telefono)).estado).toBe(429);
      const r = await e.navegador('agente').entrar(cuenta.identificador);
      expect(r.cuerpo).toEqual({ estado: 'segundo_factor', metodo: 'sms' });
      await envejecer('1 hour');
    }
    // Diez en el día, aunque ya no haya cinco en la última hora
    expect((await pedir(e.navegador('agente'), cuenta.telefono)).estado).toBe(429);
    expect((await e.navegador('agente').entrar(cuenta.identificador)).estado).toBe(200);
  });

  it('entrar otra vez en el mismo minuto reutiliza el código vigente, sin otro SMS', async () => {
    const cuenta = await e.cuenta('agente');
    const primero = e.navegador('agente');
    await primero.entrar(cuenta.identificador);
    const codigo = await e.codigo(cuenta.telefono);
    const segundo = e.navegador('agente');
    const r = await segundo.entrar(cuenta.identificador);
    expect(r.cuerpo).toEqual({ estado: 'segundo_factor', metodo: 'sms' });
    expect(await e.cuantosSms(cuenta.telefono)).toBe(1);
    const paso = { codigo, recordarDispositivo: false };
    expect((await segundo.post('/acceso/segundo-factor', paso)).estado).toBe(200);

    // Ya usado, no vale para nadie más ni se reutiliza: se envía otro sin esperar el minuto
    expect((await primero.post('/acceso/segundo-factor', paso)).cuerpo.codigo).toBe(
      'CODIGO_INCORRECTO',
    );
    expect((await e.navegador('agente').entrar(cuenta.identificador)).estado).toBe(200);
    expect(await e.cuantosSms(cuenta.telefono)).toBe(2);
    // Pasado el minuto se envía otro, aunque el anterior siguiera vigente
    await envejecer('61 seconds');
    expect((await e.navegador('agente').entrar(cuenta.identificador)).estado).toBe(200);
    expect(await e.cuantosSms(cuenta.telefono)).toBe(3);
  });

  it('tras usar el código de entrada se envía otro sin esperar, con los topes de hora y día', async () => {
    const cuenta = await e.cuenta('agente');
    const entrar = async () => {
      const n = e.navegador('agente');
      const r = await n.entrar(cuenta.identificador);
      if (r.estado !== 200) return r.cuerpo.codigo;
      const paso = { codigo: await e.codigo(cuenta.telefono), recordarDispositivo: false };
      return (await n.post('/acceso/segundo-factor', paso)).estado;
    };
    for (const enviados of [5, 10]) {
      for (let i = 0; i < 5; i++) expect(await entrar()).toBe(200);
      // Cinco en la hora: ni con el último usado
      expect(await entrar()).toBe('DEMASIADOS_INTENTOS');
      expect(await e.cuantosSms(cuenta.telefono)).toBe(enviados);
      await envejecer('1 hour');
    }
    // Diez en el día
    expect(await entrar()).toBe('DEMASIADOS_INTENTOS');
  });

  it('un código de entrada gastado con fallos, o uno usado de otro tipo, sí hacen esperar', async () => {
    const cuenta = await e.cuenta('agente');
    await e.navegador('agente').entrar(cuenta.identificador);
    await e.ejecutar(
      sql`UPDATE codigo_verificacion SET intentos = 5 WHERE telefono = ${cuenta.telefono}`,
    );
    const r = await e.navegador('agente').entrar(cuenta.identificador);
    expect(r.cuerpo.codigo).toBe('DEMASIADOS_INTENTOS');
    expect(r.cuerpo.detalle.esperaSegundos).toBeLessThanOrEqual(60);

    expect((await pedir(e.navegador('agente'), cuenta.telefono)).estado).toBe(200);
    await e.ejecutar(sql`UPDATE codigo_verificacion SET usado_en = now()
      WHERE telefono = ${cuenta.telefono} AND proposito = 'recuperacion'`);
    expect((await pedir(e.navegador('agente'), cuenta.telefono)).estado).toBe(429);
  });

  it('20 por hora desde una IP', async () => {
    const n = e.navegador('agente');
    const estados: number[] = [];
    for (let i = 0; i < 21; i++) {
      estados.push((await pedir(n, `+2402227700${String(i).padStart(2, '0')}`)).estado);
    }
    expect(estados).toEqual([...Array<number>(20).fill(200), 429]);
  });

  it('dos peticiones a la vez envían un solo código', async () => {
    const cuenta = await e.cuenta('agente');
    const dos = await Promise.all(
      [1, 2, 3].map(() => pedir(e.navegador('agente'), cuenta.telefono)),
    );
    expect(dos.map((r) => r.estado).sort()).toEqual([200, 429, 429]);
  });
});

it('tarda parecido exista o no la cuenta', async () => {
  const medir = async (identificador: () => string) => {
    const tiempos: number[] = [];
    for (let i = 0; i < 12; i++) {
      const n = e.navegador('agente');
      const id = identificador();
      const inicio = performance.now();
      await n.entrar(id, 'mala');
      tiempos.push(performance.now() - inicio);
    }
    return tiempos.sort((a, b) => a - b)[6] ?? 0;
  };
  const cuentas = await Promise.all(Array.from({ length: 12 }, () => e.cuenta('agente')));
  let i = 0;
  let j = 0;
  const existe = await medir(() => cuentas[i++]?.identificador ?? '');
  const noExiste = await medir(() => `+2402225500${String(j++).padStart(2, '0')}`);
  // Sin el cálculo ficticio sería unas diez veces más rápida
  expect(noExiste / existe).toBeGreaterThan(0.5);
  expect(noExiste / existe).toBeLessThan(2);
});

it('el máximo diario corta el envío y avisa una vez a la central', async () => {
  const otro = await escenarioDeAcceso({ SMS_MAXIMO_DIARIO: '2' });
  try {
    const cuentas = await Promise.all([1, 2, 3, 4].map(() => otro.cuenta('agente')));
    const estados: number[] = [];
    for (const { telefono } of cuentas) {
      const r = await otro.navegador('agente').post('/acceso/recuperar/codigo', { telefono });
      estados.push(r.estado);
    }
    expect(estados).toEqual([200, 200, 429, 429]);
    const { rows } = await otro.base.consultas.execute<{ n: number }>(
      sql`SELECT count(*)::int AS n FROM alerta WHERE unica = 'maximo_diario'`,
    );
    expect(primera(rows).n).toBe(1);
  } finally {
    await otro.parar();
  }
});

it('un PIN: 20 intentos a la vez prueban tres, y el bueno ya no entra', async () => {
  const cuenta = await e.cuenta('agente');
  const n = await e.dentro(cuenta, 'agente');
  const crear = await n.post(
    '/yo/pin',
    { contrasena: CONTRASENA, pin: '482915' },
    { clave: nuevaClave() },
  );
  expect(crear.estado).toBe(204);
  const respuestas = await Promise.allSettled(
    Array.from({ length: 20 }, () => e.servicios.pines.comprobar(cuenta.id, '000000', '10.0.0.1')),
  );
  const codigos = respuestas.map((r) =>
    r.status === 'rejected' ? (r.reason as { codigo: string }).codigo : 'bien',
  );
  expect(codigos.filter((c) => c === 'PIN_INCORRECTO')).toHaveLength(2);
  expect(codigos.filter((c) => c === 'PIN_BLOQUEADO')).toHaveLength(18);
  await expect(e.servicios.pines.comprobar(cuenta.id, '482915', '10.0.0.1')).rejects.toThrow(
    'PIN_BLOQUEADO',
  );
  const { rows } = await e.ejecutar(
    sql`SELECT 1 FROM alerta WHERE tipo = 'pin_bloqueado' AND objeto_id = ${cuenta.id}`,
  );
  expect(rows).toHaveLength(1);
});
