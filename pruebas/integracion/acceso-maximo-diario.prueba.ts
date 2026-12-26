import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import { escenarioDeAcceso, type EscenarioDeAcceso } from '../apoyo/acceso.js';

type Proposito = 'activacion' | 'entrada' | 'recuperacion';

let e: EscenarioDeAcceso;
beforeAll(async () => {
  e = await escenarioDeAcceso({
    SMS_MAXIMO_DIARIO_ENTRADA: '5',
    SMS_MAXIMO_DIARIO_RECUPERACION: '10',
  });
});
afterAll(() => e.parar());
beforeEach(async () => {
  await e.pasarUnDia();
  await e.ejecutar(sql`UPDATE alerta SET resuelta_en = now() WHERE resuelta_en IS NULL`);
});

/** Un código a una cuenta nueva desde otra IP: solo lo puede parar el máximo diario. */
async function enviar(proposito: Proposito): Promise<string> {
  const { id, telefono } = await e.cuenta('agente');
  const { ip } = e.navegador('agente');
  return e.servicios.codigos
    .enviar({ proposito, usuarioId: id, telefono, aplicacion: 'agente', ip })
    .then(
      () => 'enviado',
      (error: unknown) => (error as { codigo: string }).codigo,
    );
}

/** Las abiertas, por orden. */
async function alertas(): Promise<string[]> {
  const { rows } = await e.ejecutar(
    sql`SELECT gravedad, texto FROM alerta WHERE resuelta_en IS NULL ORDER BY creada_en`,
  );
  return rows.map((r) => `${String(r['gravedad'])}: ${String(r['texto'])}`);
}

const ENTRADA_80 = 'media: Los códigos por SMS para entrar han llegado al 80 % de su máximo diario';
const ENTRADA_100 =
  'alta: Se ha alcanzado el máximo diario de códigos por SMS para entrar: no se envían más';
const RECUPERACION_80 =
  'media: Los códigos por SMS para recuperar la contraseña y activar cuentas han llegado al 80 % de su máximo diario';
const RECUPERACION_100 =
  'alta: Se ha alcanzado el máximo diario de códigos por SMS para recuperar la contraseña y activar cuentas: no se envían más';

it('recuperar y activar comparten su máximo, y agotarlo no impide entrar', async () => {
  for (let i = 0; i < 7; i++) {
    expect(await enviar(i % 2 === 0 ? 'recuperacion' : 'activacion')).toBe('enviado');
  }
  expect(await alertas()).toEqual([]);
  expect(await enviar('activacion')).toBe('enviado');
  expect(await alertas()).toEqual([RECUPERACION_80]);
  for (let i = 0; i < 2; i++) expect(await enviar('recuperacion')).toBe('enviado');
  expect(await alertas()).toEqual([RECUPERACION_80]);
  for (const tipo of ['recuperacion', 'activacion', 'recuperacion'] as const) {
    expect(await enviar(tipo)).toBe('DEMASIADOS_INTENTOS');
  }
  expect(await alertas()).toEqual([RECUPERACION_80, RECUPERACION_100]);

  const { identificador } = await e.cuenta('agente');
  const r = await e.navegador('agente').entrar(identificador);
  expect(r.cuerpo).toEqual({ estado: 'segundo_factor', metodo: 'sms' });
});

it('agotar el máximo de entrar no impide recuperar ni activar, y avisa por su cuenta', async () => {
  for (let i = 0; i < 3; i++) expect(await enviar('entrada')).toBe('enviado');
  expect(await alertas()).toEqual([]);
  expect(await enviar('entrada')).toBe('enviado');
  expect(await alertas()).toEqual([ENTRADA_80]);
  expect(await enviar('entrada')).toBe('enviado');
  for (let i = 0; i < 2; i++) expect(await enviar('entrada')).toBe('DEMASIADOS_INTENTOS');
  expect(await alertas()).toEqual([ENTRADA_80, ENTRADA_100]);

  expect(await enviar('recuperacion')).toBe('enviado');
  expect(await enviar('activacion')).toBe('enviado');
});

it('una cuenta que no existe no gasta el máximo: no se le envía nada', async () => {
  for (let i = 0; i < 12; i++) {
    const r = await e
      .navegador('agente')
      .post('/acceso/recuperar/codigo', { telefono: `+2402226600${String(i).padStart(2, '0')}` });
    expect(r.estado).toBe(200);
  }
  expect(await alertas()).toEqual([]);
});

it('muchos a la vez: ni uno más del máximo, y un aviso de cada', async () => {
  const cuentas = await Promise.all(Array.from({ length: 12 }, () => e.cuenta('agente')));
  const estados = await Promise.all(
    cuentas.map(async (c) => (await e.navegador('agente').entrar(c.identificador)).estado),
  );
  expect(estados.filter((estado) => estado === 200)).toHaveLength(5);
  expect(estados.filter((estado) => estado === 429)).toHaveLength(7);
  expect((await alertas()).sort()).toEqual([ENTRADA_100, ENTRADA_80].sort());
});

it('un aviso del día anterior sin cerrar no calla el de hoy', async () => {
  for (let i = 0; i < 6; i++) await enviar('entrada');
  await e.pasarUnDia();
  await e.ejecutar(sql`UPDATE alerta SET creada_en = creada_en - interval '1 day',
    unica = replace(unica, to_char(now(), 'YYYY-MM-DD'), to_char(now() - interval '1 day', 'YYYY-MM-DD'))
    WHERE resuelta_en IS NULL`);
  for (let i = 0; i < 6; i++) await enviar('entrada');
  expect(await alertas()).toEqual([ENTRADA_80, ENTRADA_100, ENTRADA_80, ENTRADA_100]);
});
