import { EventEmitter } from 'node:events';
import { DrizzleQueryError } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { vigilarErroresSinCapturar, type ProcesoVigilado } from './arrancar.js';
import { crearRegistro } from './registros/registro.js';

const TELEFONO = '+240222123456';
const HASH = '$argon2id$v=19$m=65536,t=3,p=4$c2FsdA$aGFzaA';

/** Con la forma de los de Drizzle: la consulta, sus parámetros y el error de PostgreSQL. */
function errorDeDrizzle(): Error {
  const dePostgres = Object.assign(new Error(`clave duplicada: (telefono)=(${TELEFONO})`), {
    severity: 'ERROR',
    code: '23505',
    detail: `Key (telefono)=(${TELEFONO}) already exists.`,
    constraint: 'cliente_telefono_unico',
  });
  return new DrizzleQueryError(
    'insert into "cliente" ("telefono", "pin_hash") values ($1, $2)',
    [TELEFONO, HASH],
    dePostgres,
  );
}

function vigilar() {
  const lineas: string[] = [];
  const salidas: number[] = [];
  const eventos = new EventEmitter();
  const proceso: ProcesoVigilado = {
    on: (evento, escucha) => void eventos.on(evento, escucha),
    exit: (codigo) => void salidas.push(codigo),
  };
  vigilarErroresSinCapturar(
    crearRegistro('prueba', { write: (l) => void lineas.push(l) }),
    proceso,
  );
  return { eventos, lineas, salidas };
}

describe('errores sin capturar', () => {
  it.each(['uncaughtException', 'unhandledRejection'])(
    '%s se registra sin datos y sale con 1',
    (evento) => {
      const { eventos, lineas, salidas } = vigilar();
      eventos.emit(evento, errorDeDrizzle());

      expect(salidas).toEqual([1]);
      expect(lineas).toHaveLength(1);
      const texto = lineas.join('');
      expect(JSON.parse(texto)).toMatchObject({ nivel: 'error' });
      expect(texto).toContain('cliente_telefono_unico');
      expect(texto).not.toContain('222123456');
      expect(texto).not.toContain('argon2');
    },
  );

  it('sale con 1 aunque lo rechazado no sea un Error', () => {
    const { eventos, lineas, salidas } = vigilar();
    eventos.emit('unhandledRejection', { telefono: TELEFONO });
    expect(salidas).toEqual([1]);
    expect(lineas.join('')).not.toContain('222123456');
  });
});
