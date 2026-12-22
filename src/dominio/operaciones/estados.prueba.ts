import { describe, expect, it } from 'vitest';
import {
  ESTADO_INICIAL,
  cambiarEstado,
  esEstadoFinal,
  estadosSiguientes,
  type EstadoOperacion,
  type TipoOperacionConEstado,
} from './estados.js';

const TIPOS: TipoOperacionConEstado[] = [
  'envio_agencia',
  'envio_app',
  'recarga_monedero',
  'retiro_monedero',
  'recarga_agente',
];
const ESTADOS: EstadoOperacion[] = ['pendiente', 'pagada', 'anulada', 'caducada'];
const FINALES: EstadoOperacion[] = ['pagada', 'anulada', 'caducada'];

it('toda operación nace pendiente', () => {
  expect(ESTADO_INICIAL).toBe('pendiente');
  expect(esEstadoFinal('pendiente')).toBe(false);
});

describe.each(TIPOS)('%s', (tipo) => {
  it.each(['pagada', 'anulada'] as const)('pendiente → %s', (hasta) => {
    expect(cambiarEstado(tipo, 'pendiente', hasta)).toEqual({ ok: true, valor: hasta });
  });

  it('pendiente → pendiente no es una transición', () => {
    expect(cambiarEstado(tipo, 'pendiente', 'pendiente')).toEqual({
      ok: false,
      motivo: 'transicion_no_permitida',
    });
  });

  it.each(FINALES)('un estado final (%s) no cambia nunca (F23)', (desde) => {
    expect(esEstadoFinal(desde)).toBe(true);
    expect(estadosSiguientes(tipo, desde)).toEqual([]);
    for (const hasta of ESTADOS) {
      expect(cambiarEstado(tipo, desde, hasta)).toEqual({ ok: false, motivo: 'estado_final' });
    }
  });
});

describe('caducar', () => {
  it.each(['recarga_monedero', 'recarga_agente'] as const)(
    '%s caduca: aún no ha movido dinero',
    (tipo) => {
      expect(cambiarEstado(tipo, 'pendiente', 'caducada')).toEqual({ ok: true, valor: 'caducada' });
    },
  );

  it.each(['envio_agencia', 'envio_app', 'retiro_monedero'] as const)('%s no caduca', (tipo) => {
    expect(cambiarEstado(tipo, 'pendiente', 'caducada')).toEqual({
      ok: false,
      motivo: 'transicion_no_permitida',
    });
  });
});
