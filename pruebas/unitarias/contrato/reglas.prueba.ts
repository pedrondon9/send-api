import { describe, expect, it } from 'vitest';
import { ESTADO_HTTP_DE_ERROR, type CodigoError } from '../../../src/contratos/errores.js';
import { contrato } from '../../../src/contratos/exportacion.js';
import { PERMISOS } from '../../../src/contratos/ruta.js';
import { RUTAS } from '../../../src/contratos/rutas/index.js';
import { entradas, operaciones, propiedades, salida } from '../../apoyo/contrato.js';

const completo = contrato();
const todas = operaciones(completo);
const nombre = (o: { metodo: string; ruta: string }) => `${o.metodo.toUpperCase()} ${o.ruta}`;
const erroresDe = (op: Record<string, unknown>) => (op['x-errores'] ?? []) as string[];

describe('Reglas del contrato', () => {
  it('cada ruta declara permiso y aplicaciones (denegado por defecto)', () => {
    for (const ruta of RUTAS) {
      expect(PERMISOS, ruta.id).toContain(ruta.permiso);
      expect(ruta.apps.length, ruta.id).toBeGreaterThan(0);
    }
    expect(new Set(RUTAS.map((r) => r.id)).size).toBe(RUTAS.length);
  });

  it('openapi.cliente.json no contiene ninguna ruta de agente ni de administración', () => {
    const delCliente = operaciones(contrato('cliente'));
    expect(delCliente.length).toBeGreaterThan(0);
    for (const o of delCliente) {
      expect(o.ruta, nombre(o)).not.toMatch(/^\/(agencia|admin|master)(\/|$)/);
      const enCompleto = completo.paths[o.ruta]?.[o.metodo];
      expect(enCompleto?.['x-apps'], nombre(o)).toContain('cliente');
    }
  });

  it('cada archivo de una aplicación tiene solo sus rutas, y todas', () => {
    for (const app of ['cliente', 'agente', 'admin'] as const) {
      const suyas = todas.filter((o) => (o.op['x-apps'] as string[]).includes(app)).map(nombre);
      expect(operaciones(contrato(app)).map(nombre).sort()).toEqual(suyas.sort());
    }
  });

  it('toda escritura lleva Idempotency-Key, salvo las excepciones escritas (petición 23)', () => {
    const sinClave: Record<string, string> = {
      // Su respuesta guardada contendría un secreto o una cookie (regla 11)
      'POST /acceso/registro/completar': 'abre sesión',
      'POST /acceso/entrar': 'abre sesión',
      'POST /acceso/segundo-factor': 'abre sesión',
      'POST /acceso/reforzar': 'refuerza la sesión',
      'POST /acceso/totp/iniciar': 'devuelve el secreto TOTP',
      'POST /acceso/totp/confirmar': 'cambia la sesión, y su código vale una vez',
      'POST /acceso/invitacion/completar': 'un solo uso y sin usuario al que ligar la clave',
      'POST /acceso/recuperar/completar': 'un solo uso y sin usuario al que ligar la clave',
      'POST /agencia/operaciones/{ref}/recibo': 'lleva el código de cobro',
      // Envían un código nuevo que anula el anterior: repetirla debe enviar otro
      'POST /acceso/registro/codigo': 'código nuevo',
      'POST /acceso/recuperar/codigo': 'código nuevo',
      'POST /acceso/invitacion/codigo': 'código nuevo',
      'POST /yo/telefono/codigo': 'código nuevo',
      'POST /yo/pin/recuperar/codigo': 'código nuevo',
      'POST /agencia/operaciones/{ref}/anular/codigo': 'código nuevo',
      'POST /agencia/devoluciones/{id}/codigo': 'código nuevo',
      // Solo consultan: van por POST para no llevar un código en la URL
      'POST /acceso/registro/comprobar': 'consulta',
      'POST /agencia/cobros/buscar': 'consulta',
      'POST /agencia/monedero/buscar': 'consulta',
      'POST /admin/tarifas/simular': 'consulta',
      // Repetirlas da el mismo resultado
      'POST /acceso/salir': 'idempotente por naturaleza',
      'DELETE /yo/sesiones/{id}': 'idempotente por naturaleza',
      'PATCH /monedero/avisos': 'idempotente por naturaleza',
      'POST /yo/desbloquear': 'idempotente por naturaleza',
    };
    const escriturasSinClave = todas
      .filter((o) => o.metodo !== 'get')
      .filter((o) => !((o.op.parameters ?? []) as { $ref?: string }[]).some((p) => p.$ref?.endsWith('/Idempotencia')))
      .map(nombre);
    expect(escriturasSinClave.sort()).toEqual(Object.keys(sinClave).sort());
  });

  it('toda ruta con {id} o {ref} declara NO_ENCONTRADO', () => {
    for (const o of todas.filter((x) => /\{(id|ref)\}/.test(x.ruta))) {
      expect(erroresDe(o.op), nombre(o)).toContain('NO_ENCONTRADO');
    }
  });

  it('toda ruta con Idempotency-Key declara OPERACION_EN_CURSO e IDEMPOTENCIA_DISTINTA', () => {
    const conClave = todas.filter((o) =>
      ((o.op.parameters ?? []) as { $ref?: string }[]).some((p) => p.$ref?.endsWith('/Idempotencia')),
    );
    expect(conClave.length).toBeGreaterThan(100);
    for (const o of conClave) {
      expect(erroresDe(o.op), nombre(o)).toEqual(
        expect.arrayContaining(['OPERACION_EN_CURSO', 'IDEMPOTENCIA_DISTINTA']),
      );
    }
  });

  it('cada error de x-errores tiene su respuesta con el estado HTTP que le toca', () => {
    for (const o of todas) {
      const respuestas = Object.keys(o.op.responses as object);
      expect(respuestas, nombre(o)).toContain('default');
      for (const codigo of erroresDe(o.op)) {
        const estado = String(ESTADO_HTTP_DE_ERROR[codigo as CodigoError]);
        expect(respuestas, `${nombre(o)} ${codigo}`).toContain(estado);
      }
      expect(respuestas.filter((c) => c.startsWith('2')), nombre(o)).toHaveLength(1);
    }
  });

  it('los campos de identidad no existen en ninguna entrada, salvo el rol que fija la central', () => {
    // La identidad, el rol y la agencia salen de la sesión (regla 5). Fijar el rol de otra persona
    // es lo que hacen estas dos rutas de la central
    const excepciones = new Set(['POST /admin/usuarios cuerpo.rol', 'PATCH /admin/usuarios/{id} cuerpo.rol']);
    const identidad = new Set(['usuarioId', 'agenciaId', 'masterId', 'rol', 'saldo']);
    const encontrados: string[] = [];
    for (const o of todas) {
      for (const entrada of entradas(o.op)) {
        if (identidad.has(entrada.nombre)) encontrados.push(`${nombre(o)} ${entrada.nombre}`);
        for (const p of propiedades(completo, entrada.esquema, entrada.nombre)) {
          if (identidad.has(p.nombre)) encontrados.push(`${nombre(o)} ${p.camino}`);
        }
      }
    }
    expect(encontrados.filter((e) => !excepciones.has(e))).toEqual([]);
    expect(encontrados.sort()).toEqual([...excepciones].sort());
  });

  describe('entradas estrictas y salidas abiertas (docs/10)', () => {
    const cerrados = (valor: unknown): boolean =>
      JSON.stringify(valor).includes('"additionalProperties":false');
    const esquemas = completo.components.schemas;
    const conSusEsquemas = (raiz: unknown) => [
      raiz,
      ...[...JSON.stringify(raiz).matchAll(/#\/components\/schemas\/(\w+)/g)].map(
        (m) => esquemas[m[1] ?? ''],
      ),
    ];

    it('ninguna salida cierra sus campos: una versión menor puede añadir uno', () => {
      const mal: string[] = [];
      for (const o of todas) {
        // La respuesta y los esquemas a los que llega, también la de error
        const raiz = [o.op.responses, completo.components.responses];
        const nombres = [...new Set(propiedades(completo, raiz).flatMap((p) => p.camino.split('→').slice(1).map((c) => c.split('.')[0] ?? '')))];
        if (cerrados(o.op.responses)) mal.push(nombre(o));
        for (const n of nombres) if (cerrados(esquemas[n])) mal.push(`${nombre(o)} ${n}`);
      }
      expect([...new Set(mal)]).toEqual([]);
    });

    it('todo cuerpo de entrada es estricto, también en sus esquemas con nombre', () => {
      const abiertos: string[] = [];
      for (const o of todas) {
        const cuerpo = o.op.requestBody;
        if (cuerpo === undefined) continue;
        for (const p of propiedades(completo, cuerpo, 'cuerpo')) {
          const e = p.esquema as { type?: unknown; properties?: unknown; additionalProperties?: unknown; $ref?: string };
          const objeto = e.$ref ? esquemas[e.$ref.split('/').pop() ?? ''] : e;
          if ((objeto as { properties?: unknown } | undefined)?.properties !== undefined && (objeto as { additionalProperties?: unknown }).additionalProperties !== false) {
            abiertos.push(`${nombre(o)} ${p.camino}`);
          }
        }
        if (!conSusEsquemas(cuerpo).some(cerrados)) abiertos.push(nombre(o));
      }
      expect(abiertos).toEqual([]);
    });

    it('un esquema que comparten entradas y salidas tiene su copia estricta …Entrada', () => {
      for (const n of ['Destinatario', 'Comisiones', 'Tramo']) {
        expect(cerrados(esquemas[n]), n).toBe(false);
        expect(cerrados(esquemas[`${n}Entrada`]), `${n}Entrada`).toBe(true);
      }
    });
  });

  describe('número de cuenta completo (docs/02 y docs/06)', () => {
    const esNumeroDeCuenta = (e: unknown): boolean => {
      const x = e as { $ref?: string; anyOf?: unknown[] } | undefined;
      if (x?.$ref) return x.$ref.endsWith('/NumeroDeCuenta');
      return (x?.anyOf ?? []).some(esNumeroDeCuenta);
    };

    it('solo sale en las cuentas de destino', () => {
      // Reembolso: quien lo tiene en_proceso. Salidas de Send y de fondos por devolver: quien puede
      // confirmarlas, quien las transfiere y quien las concilia. Las demás salidas llevan los últimos 4
      const permitidos = ['CuentaDestino', 'CuentaDestinoSend'];
      const contenedores = new Set<string>();
      const encontrados: string[] = [];
      for (const o of todas) {
        for (const p of propiedades(completo, salida(o.op), 'salida')) {
          if (!esNumeroDeCuenta(p.esquema)) continue;
          const contenedor = p.camino.split('→').pop()?.split('.')[0] ?? '';
          contenedores.add(contenedor);
          if (!permitidos.includes(contenedor)) encontrados.push(`${nombre(o)} ${p.camino}`);
        }
      }
      expect(encontrados).toEqual([]);
      expect([...contenedores].sort()).toEqual(permitidos);
    });

    it('nunca va en línea: el patrón solo está en NumeroDeCuenta', () => {
      const { NumeroDeCuenta, ...otros } = completo.components.schemas;
      const patron = (NumeroDeCuenta as { pattern?: string } | undefined)?.pattern;
      expect(patron).toBe('^[A-Z0-9]{8,34}$');
      const resto = JSON.stringify({ ...completo, components: { ...completo.components, schemas: otros } });
      expect(resto).not.toContain(JSON.stringify(patron));
    });

    it('en una cuenta de una salida, numero es siempre un NumeroDeCuenta', () => {
      // Una cuenta se reconoce por ultimos4: un numero a su lado con otra forma escaparía al resto
      const mal: string[] = [];
      for (const o of todas) {
        const lista = propiedades(completo, salida(o.op), 'salida');
        for (const p of lista.filter((x) => x.nombre === 'ultimos4')) {
          const objeto = p.camino.slice(0, -'.ultimos4'.length);
          const numero = lista.find((x) => x.camino === `${objeto}.numero`);
          if (numero && !esNumeroDeCuenta(numero.esquema)) mal.push(`${nombre(o)} ${numero.camino}`);
        }
      }
      expect(mal).toEqual([]);
    });
  });

  describe('importes de entrada (decisión 54)', () => {
    /** Palabras que dicen que un campo es una cantidad de XAF, y las que dicen que no lo es. */
    const DINERO = new Set(
      'importe importes saldo saldos comision comisiones iva ganancia ganancias capital efectivo deuda xaf contado hasta monto coste redondeo minimo maximo tope umbral total'.split(
        ' ',
      ),
    );
    const NO_DINERO = new Set('pb puntos porcentaje numero version id dias horas minutos segundos'.split(' '));
    const esNombreDeDinero = (n: string) => {
      const palabras = n
        .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
        .toLowerCase()
        .split(/[^a-z]+/);
      return palabras.some((p) => DINERO.has(p)) && !palabras.some((p) => NO_DINERO.has(p));
    };
    // Textos de cifras que no son importes, y enteros que son contadores o plazos
    const CIFRAS_QUE_NO_SON_DINERO = new Set(['pin', 'pinActual', 'codigo']);
    const ENTEROS_QUE_NO_SON_DINERO = new Set(['limite', 'dias', 'limitePuntos']);
    // Pueden ser 0: la comisión que vio la persona (una recarga al 0 %), el efectivo de la caja y
    // los valores de una tarifa, que valida validarTarifa
    const admitenCero = [
      /^POST \/(monedero\/envios|monedero\/retiros|agencia\/envios) cuerpo\.comisionVista$/,
      /^POST \/agencia\/caja\/(abrir cuerpo\.efectivo|cerrar cuerpo\.contado)$/,
      /^(POST|PUT) \/admin\/tarifas(\/\{id\}|\/simular)? cuerpo\.comisiones→ComisionesEntrada\./,
    ];

    const esquemas = completo.components.schemas;
    const nombreDeRef = (r: string) => r.split('/').pop() ?? '';
    /** Los `$ref` de un campo, también dentro de un `anyOf` con null. */
    const refsDe = (e: unknown): string[] => {
      const x = e as { $ref?: string; anyOf?: unknown[] } | undefined;
      if (x?.$ref) return [nombreDeRef(x.$ref)];
      return (x?.anyOf ?? []).flatMap(refsDe);
    };
    /** Las formas de un campo, con los `$ref` resueltos y sin el null. */
    interface Forma {
      readonly type?: unknown;
      readonly pattern?: string;
      readonly format?: string;
    }
    const formasDe = (e: unknown): Forma[] => {
      const x = e as { $ref?: string; anyOf?: unknown[] } | undefined;
      if (x?.$ref) return [(esquemas[nombreDeRef(x.$ref)] ?? {}) as Forma];
      if (x?.anyOf) return x.anyOf.flatMap(formasDe);
      return x ? [x as Forma] : [];
    };

    /** Cada campo de cada entrada: cuerpo, consulta y ruta. */
    const campos: { donde: string; nombre: string; esquema: unknown }[] = [];
    for (const o of todas) {
      for (const entrada of entradas(o.op)) {
        campos.push({ donde: `${nombre(o)} ${entrada.nombre}`, nombre: entrada.nombre, esquema: entrada.esquema });
        for (const p of propiedades(completo, entrada.esquema, entrada.nombre)) {
          campos.push({ donde: `${nombre(o)} ${p.camino}`, nombre: p.nombre, esquema: p.esquema });
        }
      }
    }
    const esImporte = (e: unknown) => refsDe(e).some((r) => r === 'Xaf' || r === 'XafPositivo');

    it('todo campo con nombre de dinero es un $ref a Xaf o XafPositivo', () => {
      const mal = campos.filter(({ nombre: n, esquema }) => {
        if (!esNombreDeDinero(n) || esImporte(esquema)) return false;
        // Un objeto (las comisiones de una tarifa), un sí o no (efectivoCobrado) o una fecha
        // (hasta) no son una cantidad
        return formasDe(esquema).some(
          (f) => f.type !== 'object' && f.type !== 'boolean' && f.type !== 'null' && f.format === undefined,
        );
      });
      expect(mal.map((c) => c.donde)).toEqual([]);
    });

    it('ningún importe va en línea: un texto de cifras o un entero tiene que ser otra cosa', () => {
      const mal = campos.filter(({ nombre: n, esquema }) => {
        if (refsDe(esquema).length > 0) return false;
        return formasDe(esquema).some((f) => {
          if (f.type === 'integer' || f.type === 'number') return !ENTEROS_QUE_NO_SON_DINERO.has(n);
          const cifras = f.type === 'string' && f.pattern !== undefined && ['1000', '100000'].some((t) => new RegExp(f.pattern ?? '').test(t));
          return cifras && !CIFRAS_QUE_NO_SON_DINERO.has(n);
        });
      });
      expect(mal.map((c) => c.donde)).toEqual([]);
    });

    it('ninguna entrada de dinero admite "0": Xaf solo donde está escrito', () => {
      const conCero = campos
        .filter((c) => refsDe(c.esquema).includes('Xaf'))
        .map((c) => c.donde)
        .filter((donde) => !admitenCero.some((re) => re.test(donde)));
      expect(conCero).toEqual([]);
    });
  });

  it('una devolución sin agencia operativa se asigna al master de la empresa (M34)', () => {
    const anular = completo.paths['/admin/operaciones/{ref}/anular']?.['post'];
    const cuerpo = JSON.stringify(anular?.requestBody);
    expect(cuerpo).toContain('agenciaDevolucion');
    expect(cuerpo).toContain('master de la empresa');
    const asignar = completo.paths['/admin/devoluciones/{id}/asignar']?.['post'];
    expect(asignar?.['summary']).toContain('master de la empresa');
    const liquidacion = JSON.stringify(completo.components.schemas['Liquidacion']);
    expect(liquidacion).toContain('enviosPendientes');
  });

  it('toda petición de dos personas dice si quien la mira puede confirmarla (petición 24)', () => {
    const esquemas = completo.components.schemas;
    const conCampos = (n: string) => {
      const propiedadesDe = (esquemas[n]?.['properties'] ?? {}) as Record<string, unknown>;
      return 'puedeConfirmar' in propiedadesDe && 'motivoNoConfirmar' in propiedadesDe;
    };
    const deDosPersonas = Object.keys(esquemas).filter((n) => {
      const propiedadesDe = (esquemas[n]?.['properties'] ?? {}) as Record<string, unknown>;
      return 'confirmadoPor' in propiedadesDe && 'rechazadoPor' in propiedadesDe;
    });
    expect(deDosPersonas.length).toBeGreaterThanOrEqual(12);
    const otras = ['EsperaAdmin', 'TarifaVersion', 'Incidencia'];
    expect([...deDosPersonas, ...otras].filter((n) => !conCampos(n))).toEqual([]);
  });
});
