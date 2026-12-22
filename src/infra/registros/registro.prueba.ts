import { describe, expect, it } from 'vitest';
import { contextoDePeticion, crearRegistro, type Registro } from './registro.js';

function capturar(escribir: (registro: Registro) => void) {
  const lineas: string[] = [];
  escribir(crearRegistro('prueba', { write: (linea) => void lineas.push(linea) }));
  const texto = lineas.join('');
  return { texto, linea: JSON.parse(lineas[0] ?? 'null') as Record<string, unknown> };
}

describe('datos sensibles', () => {
  it.each([
    'pin',
    'PIN',
    'pinActual',
    'nuevoPin',
    'contrasena',
    'contraseña',
    'codigo',
    'codigoCobro',
    'codigo_sms',
    'cookie',
    'set-cookie',
    'Authorization',
    'tokenSesion',
    'numeroDocumento',
    'telefono',
    'cuentaBancaria',
    'cuentasBancarias',
    'numeroBancario',
    'numeroCuenta',
    'numero_cuenta',
    'iban',
    'IBAN',
    'cuentaDestino',
    'aCuentaDestino',
  ])('oculta el campo %s a cualquier profundidad', (campo) => {
    const { texto } = capturar((r) => {
      r.info({ [campo]: 'SECRETO', lista: [{ dentro: { [campo]: { valor: 'SECRETO' } } }] }, 'a');
      r.info({ mapa: new Map([[campo, 'SECRETO']]) }, 'c');
    });
    expect(texto).not.toContain('SECRETO');
    expect(texto).toContain('[oculto]');
  });

  it.each(['cuenta', 'cuentaNueva', 'cuentaAnterior', 'cuentaBancaria', 'cuentasBancarias'])(
    'oculta el número dentro de %s y deja ver lo demás',
    (campo) => {
      const cuenta = { banco: 'Banco X', titular: 'Ana', ultimos4: 'C4D5', numero: 'GQ7012345678' };
      const { texto } = capturar((r) => {
        r.info({ [campo]: cuenta, datos: { [campo]: [cuenta] } }, 'a');
        r.info({ [campo]: { anidada: { numeroCompleto: 'GQ7012345678' } } }, 'b');
      });
      expect(texto).not.toContain('12345678');
      if (!/bancaria/i.test(campo)) expect(texto).toContain('C4D5');
    },
  );

  it('deja ver un número que no es de una cuenta', () => {
    const { linea } = capturar((r) => {
      r.info({ envio: { numero: 42 }, numeroDeIntentos: 3 }, 'a');
    });
    expect(linea).toMatchObject({ envio: { numero: 42 }, numeroDeIntentos: 3 });
  });

  it('deja ver lo que no lo es, incluido el código de un error', () => {
    const datos = { codigoError: 'VALIDACION', opinion: 'x', importe: 100n, estado: 200 };
    const { linea } = capturar((r) => {
      r.info(datos, 'hola');
    });
    expect(linea).toMatchObject({ ...datos, importe: '100', mensaje: 'hola', nivel: 'info' });
  });

  it('quita las credenciales de una URL dentro de un texto', () => {
    const { texto } = capturar((r) => {
      r.error(new Error('fallo en postgresql://usuario:SECR@ETO@servidor/base'));
      r.info('postgresql://usuario:SECRETO@servidor/base');
    });
    expect(texto).not.toMatch(/SECR|ETO/);
    expect(texto).toContain('servidor/base');
  });

  it('no copia el mensaje de un error que repite datos', () => {
    let deJson: unknown;
    try {
      JSON.parse('{"pin":12x4}');
    } catch (e) {
      deJson = e;
    }
    const dePostgres = Object.assign(new Error('Key (nombre)=(María) already exists'), {
      severity: 'ERROR',
      code: '23505',
      detail: 'Key (nombre)=(María) already exists',
      table: 'cliente',
    });
    const deDrizzle = Object.assign(new Error('Failed query: ... params: María'), {
      query: 'insert ...',
      params: ['María'],
      cause: dePostgres,
    });
    const { texto } = capturar((r) => {
      r.error({ error: deJson }, 'a');
      r.error({ error: deDrizzle }, 'b');
    });
    expect(texto).not.toMatch(/María|12x4/);
    expect(texto).toContain('"codigoCausa":"23505"');
    expect(texto).toContain('"tabla":"cliente"');
  });

  it('soporta referencias circulares', () => {
    const a: Record<string, unknown> = {};
    a['a'] = a;
    expect(
      capturar((r) => {
        r.info({ a }, 'x');
      }).texto,
    ).toContain('[circular]');
  });
});

it('cada línea lleva el id de la petición en curso', () => {
  const { linea } = capturar((r) => {
    contextoDePeticion.run({ peticion: 'id-1' }, () => {
      r.info('hola');
    });
  });
  expect(linea).toMatchObject({ peticion: 'id-1', proceso: 'prueba' });
});
