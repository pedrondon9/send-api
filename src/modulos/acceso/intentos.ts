import { sql } from 'drizzle-orm';
import type { App } from '../../contratos/ruta.js';
import type { BaseDeDatos, Consultas } from '../../infra/base-de-datos/base-de-datos.js';
import { resumir } from '../../infra/cifrado/resumen.js';
import type { ConfiguracionDeAcceso } from '../../infra/configuracion/configuracion.js';
import { ErrorDeAplicacion } from '../../infra/errores/error-de-aplicacion.js';
import { redDeIp } from '../../infra/http/ip.js';
import { apuntarFallo, enEspera, type Contador, type Reglas } from './politica-de-intentos.js';

type Ambito = 'ip' | 'cuenta_ip' | 'cuenta' | 'dispositivo' | 'sesion';

interface Objetivo {
  readonly ambito: Ambito;
  readonly clave: string;
  readonly reglas: Reglas;
}

interface Apuntado extends Objetivo {
  readonly antes: Contador | undefined;
  readonly despues: Contador;
  readonly bloqueado: boolean;
}

/** Un intento ya apuntado como fallo. Quien lo pidió dice después cómo acabó. */
export interface Intento {
  /** Ha provocado un bloqueo automático: su fin, si al comprobarlo falla de verdad. */
  readonly bloqueoHasta: Date | null;
  readonly apuntados: readonly Apuntado[];
}

interface Fila extends Record<string, unknown> {
  readonly fallos: number;
  readonly desde: Date;
  readonly ultimo_fallo: Date;
  readonly espera_hasta: Date | null;
  readonly bloqueos: number;
  readonly fin_bloqueo: Date | null;
  readonly ahora: Date;
  readonly nueva: boolean;
}

/**
 * Cuenta los fallos de contraseña, código y segundo factor. El intento se apunta como fallo ANTES
 * de comprobarlo, en su propia transacción: así cien intentos a la vez no pasan todos antes de que
 * el primero se cuente, y nada se pierde al revertir (docs/03, paso 4).
 */
export class Intentos {
  constructor(
    private readonly base: BaseDeDatos,
    private readonly configuracion: ConfiguracionDeAcceso,
  ) {}

  /**
   * Para entrar. Un dispositivo reconocido se cuenta aparte: los fallos de otros no le afectan.
   * `identificador` es lo que escribió la persona, exista o no la cuenta.
   */
  alEntrar(datos: {
    readonly aplicacion: App;
    readonly identificador: string;
    readonly ip: string;
    readonly dispositivoId: string | null;
  }): Promise<Intento> {
    const { politica } = this.configuracion;
    // Los clientes no tienen bloqueo automático (docs/06). La app decide, no la cuenta: así una
    // que no existe se comporta igual
    const bloqueo =
      datos.aplicacion === 'cliente'
        ? {}
        : { bloqueoEn: politica.fallosParaBloquear, bloqueoS: politica.bloqueoS };
    if (datos.dispositivoId !== null) {
      return this.apuntar([
        this.objetivo(
          'dispositivo',
          { esperaDesde: politica.fallosPorCuentaEIp },
          datos.dispositivoId,
          'espera',
        ),
        this.objetivo('dispositivo', bloqueo, datos.dispositivoId, 'bloqueo'),
      ]);
    }
    const cuenta = [datos.aplicacion, datos.identificador] as const;
    return this.apuntar([
      this.deIp(datos.ip),
      this.objetivo(
        'cuenta_ip',
        { esperaDesde: politica.fallosPorCuentaEIp },
        ...cuenta,
        redDeIp(datos.ip),
      ),
      this.objetivo('cuenta', bloqueo, ...cuenta),
    ]);
  }

  /**
   * Con la sesión abierta: reforzarla o repetir la contraseña. Cuenta para su dispositivo o, si no
   * es reconocido, para la sesión: quien ataca desde fuera no impide trabajar a quien ya entró.
   */
  conSesion(contexto: {
    readonly sesionId: string;
    readonly dispositivoId: string | null;
  }): Promise<Intento> {
    const { politica } = this.configuracion;
    const ambito = contexto.dispositivoId === null ? 'sesion' : 'dispositivo';
    const id = contexto.dispositivoId ?? contexto.sesionId;
    return this.apuntar([
      this.objetivo(ambito, { esperaDesde: politica.fallosPorCuentaEIp }, id, 'espera'),
      this.objetivo(
        ambito,
        { bloqueoEn: politica.fallosParaBloquear, bloqueoS: politica.bloqueoS },
        id,
        'bloqueo',
      ),
    ]);
  }

  /** Enlaces y códigos sin cuenta a la vista: solo por IP. */
  desdeIp(ip: string): Promise<Intento> {
    return this.apuntar([this.deIp(ip)]);
  }

  /** Era correcto, pero aún no se ha entrado (falta el segundo factor): se quita solo este. */
  async deshacer(intento: Intento): Promise<void> {
    await this.corregir(intento, 0);
  }

  /** Entrada completa: los fallos seguidos vuelven a cero. Los de la IP, no. */
  async acertar(intento: Intento): Promise<void> {
    await this.corregir(intento, 'cero');
  }

  /** Quita el bloqueo automático de una cuenta. Las esperas por IP siguen. */
  async olvidarCuenta(tx: Consultas, aplicacion: App, identificador: string): Promise<void> {
    const { ambito, clave } = this.objetivo('cuenta', {}, aplicacion, identificador);
    await tx.execute(sql`DELETE FROM intento_acceso WHERE ambito = ${ambito} AND clave = ${clave}`);
  }

  private deIp(ip: string): Objetivo {
    const { fallosPorIp, ventanaIpS } = this.configuracion.politica;
    return this.objetivo('ip', { esperaDesde: fallosPorIp, ventanaS: ventanaIpS }, redDeIp(ip));
  }

  private objetivo(ambito: Ambito, reglas: Reglas, ...partes: readonly string[]): Objetivo {
    const { sesion } = this.configuracion.claves;
    return {
      ambito,
      reglas,
      clave: resumir(sesion, `intentos:${ambito}`, ...partes).toString('hex'),
    };
  }

  private async apuntar(objetivos: readonly Objetivo[]): Promise<Intento> {
    // Siempre en el mismo orden, para que dos intentos a la vez no se interbloqueen
    const enOrden = [...objetivos].sort((a, b) =>
      `${a.ambito}:${a.clave}` < `${b.ambito}:${b.clave}` ? -1 : 1,
    );
    const resultado = await this.base.transaccion(async (tx) => {
      const leidos: { objetivo: Objetivo; contador: Contador | undefined; ahora: Date }[] = [];
      for (const objetivo of enOrden) {
        // Crea la fila o la deja igual: en los dos casos queda bloqueada hasta confirmar
        const { rows } = await tx.execute<Fila>(sql`
          INSERT INTO intento_acceso AS i (ambito, clave, desde, ultimo_fallo)
          VALUES (${objetivo.ambito}, ${objetivo.clave}, clock_timestamp(), clock_timestamp())
          ON CONFLICT (ambito, clave) DO UPDATE SET fallos = i.fallos
          RETURNING fallos, desde, ultimo_fallo, espera_hasta, bloqueos, fin_bloqueo,
            clock_timestamp() AS ahora, xmax = 0 AS nueva`);
        const fila = rows[0];
        if (fila === undefined) throw new Error('No se ha podido leer un contador de intentos');
        leidos.push({
          objetivo,
          ahora: fecha(fila.ahora),
          contador: fila.nueva
            ? undefined
            : {
                fallos: fila.fallos,
                desde: fecha(fila.desde),
                ultimoFallo: fecha(fila.ultimo_fallo),
                esperaHasta: fechaONada(fila.espera_hasta),
                bloqueos: fila.bloqueos,
                finBloqueo: fechaONada(fila.fin_bloqueo),
              },
        });
      }
      const ahora = leidos.at(-1)?.ahora ?? new Date();
      const esperas = leidos.flatMap(({ contador }) =>
        contador !== undefined && enEspera(contador, ahora) && contador.esperaHasta !== null
          ? [contador.esperaHasta.getTime() - ahora.getTime()]
          : [],
      );
      // En espera no se comprueba nada ni se cuenta: la respuesta es la misma acierte o no
      if (esperas.length > 0) return { esperaMs: Math.max(...esperas) };

      const apuntados: Apuntado[] = [];
      for (const { objetivo, contador } of leidos) {
        const { contador: despues, bloqueado } = apuntarFallo(contador, objetivo.reglas, ahora);
        await tx.execute(sql`
          UPDATE intento_acceso SET fallos = ${despues.fallos}, desde = ${despues.desde},
            ultimo_fallo = ${despues.ultimoFallo}, espera_hasta = ${despues.esperaHasta},
            bloqueos = ${despues.bloqueos}, fin_bloqueo = ${despues.finBloqueo}
          WHERE ambito = ${objetivo.ambito} AND clave = ${objetivo.clave}`);
        apuntados.push({ ...objetivo, antes: contador, despues, bloqueado });
      }
      return { apuntados };
    });
    if (resultado.esperaMs !== undefined) {
      throw new ErrorDeAplicacion('DEMASIADOS_INTENTOS', {
        esperaSegundos: Math.max(1, Math.ceil(resultado.esperaMs / 1000)),
      });
    }
    const { apuntados } = resultado;
    return {
      apuntados,
      bloqueoHasta: apuntados.find((a) => a.bloqueado)?.despues.finBloqueo ?? null,
    };
  }

  /** Quita lo que apuntó este intento, sin tocar una espera o un bloqueo que puso otro. */
  private async corregir(intento: Intento, modo: 0 | 'cero'): Promise<void> {
    await this.base.transaccion(async (tx) => {
      for (const a of intento.apuntados) {
        const fallosPrevios = a.antes?.fallos ?? 0;
        const mia = sql`espera_hasta IS NOT DISTINCT FROM ${a.despues.esperaHasta}`;
        const aCero = modo === 'cero' && a.ambito !== 'ip';
        await tx.execute(sql`
          UPDATE intento_acceso SET
            fallos = ${
              aCero
                ? sql`0`
                : a.bloqueado
                  ? sql`CASE WHEN ${mia} THEN ${fallosPrevios} ELSE fallos END`
                  : sql`greatest(fallos - 1, 0)`
            },
            bloqueos = CASE WHEN ${a.bloqueado} AND ${mia} THEN ${a.despues.bloqueos - 1} ELSE bloqueos END,
            fin_bloqueo = CASE WHEN ${a.bloqueado} AND ${mia} THEN ${a.antes?.finBloqueo ?? null}::timestamptz ELSE fin_bloqueo END,
            espera_hasta = CASE WHEN ${mia} THEN NULL ELSE espera_hasta END
          WHERE ambito = ${a.ambito} AND clave = ${a.clave}`);
      }
    });
  }
}

// Con SQL directo, `drizzle` devuelve las fechas como texto
const fecha = (valor: Date | string): Date => new Date(valor);
const fechaONada = (valor: Date | string | null): Date | null =>
  valor === null ? null : new Date(valor);
