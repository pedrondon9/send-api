import { describe, expect, it } from 'vitest';
import { apuntarFallo, enEspera, type Contador, type Reglas } from './politica-de-intentos.js';

const T0 = new Date('2026-12-23T10:00:00Z');
const en = (s: number, desde = T0) => new Date(desde.getTime() + s * 1000);
const espera = (c: Contador, ahora: Date) =>
  c.esperaHasta === null ? 0 : (c.esperaHasta.getTime() - ahora.getTime()) / 1000;

/** Apunta `n` fallos, cada uno en cuanto acaba la espera del anterior. */
function fallar(reglas: Reglas, n: number, desde = T0, previo?: Contador) {
  let ahora = desde;
  let contador = previo;
  const esperas: number[] = [];
  let bloqueado = false;
  for (let i = 0; i < n; i++) {
    if (contador?.esperaHasta && contador.esperaHasta > ahora) ahora = contador.esperaHasta;
    ({ contador, bloqueado } = apuntarFallo(contador, reglas, ahora));
    esperas.push(espera(contador, ahora));
  }
  if (contador === undefined) throw new Error('sin fallos');
  return { contador, bloqueado, esperas, ahora };
}

describe('por cuenta e IP', () => {
  const reglas = { esperaDesde: 3 };

  it('desde el tercer fallo espera 1 segundo, que se duplica hasta 15 minutos', () => {
    expect(fallar(reglas, 14).esperas).toEqual([
      0, 0, 1, 2, 4, 8, 16, 32, 64, 128, 256, 512, 900, 900,
    ]);
  });

  it('no bloquea nunca, y se olvida tras 24 horas sin fallos', () => {
    const { contador, ahora } = fallar(reglas, 40);
    expect(contador.bloqueos).toBe(0);
    expect(apuntarFallo(contador, reglas, en(86_400, ahora)).contador.fallos).toBe(1);
  });
});

describe('bloqueo de la cuenta', () => {
  const reglas = { bloqueoEn: 10, bloqueoS: 900 };

  it('nueve fallos no bloquean; el décimo, 15 minutos', () => {
    expect(fallar(reglas, 9)).toMatchObject({ bloqueado: false, contador: { fallos: 9 } });
    const { bloqueado, contador, ahora } = fallar(reglas, 10);
    expect(bloqueado).toBe(true);
    expect(espera(contador, ahora)).toBe(900);
    expect(contador.fallos).toBe(0);
    expect(enEspera(contador, en(899, ahora))).toBe(true);
    expect(enEspera(contador, en(900, ahora))).toBe(false);
  });

  it('cada repetición dura el doble, hasta 24 horas', () => {
    const minutos = fallar(reglas, 100)
      .esperas.filter((e) => e > 0)
      .map((e) => e / 60);
    expect(minutos).toEqual([15, 30, 60, 120, 240, 480, 960, 1440, 1440, 1440]);
  });

  it('vuelve a 15 minutos tras 24 horas sin fallos desde el FIN del bloqueo', () => {
    const { contador, ahora } = fallar(reglas, 20);
    const fin = en(1800, ahora);
    expect(contador.finBloqueo).toEqual(fin);
    // 24 horas desde el último fallo, pero no desde el fin: sigue duplicando
    const pronto = fallar(reglas, 10, en(86_399, fin), contador);
    expect(espera(pronto.contador, pronto.ahora)).toBe(3600);
    const tarde = fallar(reglas, 10, en(86_400, fin), contador);
    expect(espera(tarde.contador, tarde.ahora)).toBe(900);
  });

  it('un fallo durante esas 24 horas las empieza otra vez', () => {
    const { contador, ahora } = fallar(reglas, 10);
    const unoMas = apuntarFallo(contador, reglas, en(50_000, ahora)).contador;
    const despues = apuntarFallo(unoMas, reglas, en(100_000, ahora)).contador;
    expect(despues.bloqueos).toBe(1);
  });
});

describe('por IP', () => {
  const reglas = { ventanaS: 900, esperaDesde: 30 };

  it('desde 30 fallos en 15 minutos, espera creciente', () => {
    expect(fallar(reglas, 33).esperas.slice(28)).toEqual([0, 1, 2, 4, 8]);
  });

  it('29 fallos no esperan, y al acabar la ventana empieza de cero', () => {
    const { contador } = fallar(reglas, 29);
    expect(apuntarFallo(contador, reglas, en(899)).contador.fallos).toBe(30);
    expect(apuntarFallo(contador, reglas, en(900)).contador.fallos).toBe(1);
  });
});
