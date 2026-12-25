import { describe, expect, it } from 'vitest';
import { LectoresDeSms, modulosDeSmsSimulados } from './sms-simulados.js';

const clave = Buffer.alloc(32, 21);
const TEXTO = clave.toString('base64');

const lectores = (
  entorno: 'local' | 'ensayo',
  simulado: { clave: Buffer | undefined; ips: readonly string[] },
) => new LectoresDeSms({ entorno, sms: { proveedor: 'simulado', simulado } });

describe('quién lee los SMS simulados', () => {
  it('en local, cualquiera', () => {
    expect(lectores('local', { clave, ips: [] }).admite(undefined, '203.0.113.9')).toBe(true);
  });

  it('en ensayo, sin clave ni lista, nadie', () => {
    const l = lectores('ensayo', { clave: undefined, ips: [] });
    for (const c of [undefined, '', TEXTO]) expect(l.admite(c, '127.0.0.1')).toBe(false);
  });

  it('en ensayo, solo con la clave exacta', () => {
    const l = lectores('ensayo', { clave, ips: [] });
    expect(l.admite(TEXTO, '203.0.113.9')).toBe(true);
    for (const c of [undefined, '', TEXTO.slice(1), `${TEXTO}=`]) {
      expect(l.admite(c, '203.0.113.9')).toBe(false);
    }
  });

  it('en ensayo, desde una IP o una red de la lista', () => {
    const l = lectores('ensayo', {
      clave: undefined,
      ips: ['203.0.113.9', '10.2.0.0/16', '2001:db8:1::/48'],
    });
    for (const ip of ['203.0.113.9', '10.2.255.1', '2001:db8:1:2::5']) {
      expect(l.admite(undefined, ip)).toBe(true);
    }
    for (const ip of ['203.0.113.10', '10.3.0.1', '2001:db8:2::5', '']) {
      expect(l.admite(undefined, ip)).toBe(false);
    }
  });
});

it('en producción, o con otro proveedor, el módulo no se monta', () => {
  const simulado = { clave, ips: ['127.0.0.1'] };
  const montados = (entorno: 'local' | 'ensayo' | 'produccion', proveedor: 'simulado' | 'twilio') =>
    modulosDeSmsSimulados({ entorno, sms: { proveedor, simulado } }).length;
  expect(montados('ensayo', 'simulado')).toBe(1);
  expect(montados('produccion', 'simulado')).toBe(0);
  expect(montados('ensayo', 'twilio')).toBe(0);
});
