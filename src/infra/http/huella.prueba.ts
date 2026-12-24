import { describe, expect, it } from 'vitest';
import { definirRuta } from '../../contratos/ruta.js';
import { huellaDe } from './huella.js';
import { ipDe, redDeIp } from './ip.js';

const ruta = (id: string) =>
  definirRuta({
    id,
    metodo: 'post',
    ruta: '/x',
    resumen: '',
    etiqueta: '',
    apps: ['admin'],
    permiso: 'sesion',
    respuesta: { estado: 204 },
  });
const clave = Buffer.alloc(32, 1);
const h = (id: string, cuerpo: unknown, camino = '/api/v1/x') =>
  huellaDe(clave, ruta(id), camino, cuerpo);

describe('huella de una petición', () => {
  it('no cambia con el orden de los campos ni con los secretos que confirman', () => {
    expect(h('enviar', { a: 1, b: { c: [1, 2], d: null }, pin: '111111' })).toBe(
      h('enviar', { b: { d: null, c: [1, 2] }, pin: '222222', a: 1 }),
    );
    expect(h('enviar', { a: 1, contrasena: 'x', codigo: '1' })).toBe(h('enviar', { a: 1 }));
  });

  it('cambia con los datos, el camino, y un PIN o una contraseña nuevos', () => {
    expect(h('enviar', { importe: '100' })).not.toBe(h('enviar', { importe: '1000' }));
    expect(h('enviar', { a: [1, 2] })).not.toBe(h('enviar', { a: [2, 1] }));
    expect(h('enviar', {}, '/api/v1/x/1')).not.toBe(h('enviar', {}, '/api/v1/x/2'));
    expect(h('cambiarPin', { pin: '111111' })).not.toBe(h('cambiarPin', { pin: '222222' }));
    expect(h('cambiarContrasena', { nueva: 'a' })).not.toBe(h('cambiarContrasena', { nueva: 'b' }));
  });

  it('con otra clave es otra: un PIN no se saca de ella', () => {
    expect(huellaDe(Buffer.alloc(32, 2), ruta('cambiarPin'), '/x', { pin: '111111' })).not.toBe(
      huellaDe(clave, ruta('cambiarPin'), '/x', { pin: '111111' }),
    );
  });
});

describe('IP con la que se cuentan los fallos', () => {
  it.each([
    ['10.0.0.1', '10.0.0.1'],
    ['2001:db8:1:2:3:4:5:6', '2001:db8:1:2::/64'],
    ['2001:db8:1:2::9', '2001:db8:1:2::/64'],
    ['2001:0db8:0001:0002:ffff::', '2001:db8:1:2::/64'],
    ['::1', '0:0:0:0::/64'],
    ['fe80::1%eth0', 'fe80:0:0:0::/64'],
  ])('%s → %s', (ip, red) => {
    expect(redDeIp(ip)).toBe(red);
  });

  it('una IPv4 dentro de IPv6 es la misma IPv4', () => {
    expect(ipDe({ ip: '::ffff:10.0.0.1' } as never)).toBe('10.0.0.1');
  });
});
