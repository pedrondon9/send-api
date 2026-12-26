import { randomInt, randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import type { App } from '../../contratos/ruta.js';
import type { BaseDeDatos, Consultas } from '../../infra/base-de-datos/base-de-datos.js';
import { iguales, resumir } from '../../infra/cifrado/resumen.js';
import type { ConfiguracionDeAcceso } from '../../infra/configuracion/configuracion.js';
import { ErrorDeAplicacion } from '../../infra/errores/error-de-aplicacion.js';
import { redDeIp } from '../../infra/http/ip.js';
import { crearAlerta } from '../alertas/index.js';
import type { BandejaDeSms } from '../mensajes/index.js';

export type Proposito = 'activacion' | 'entrada' | 'recuperacion';

const VIGENCIA_S = 300;
/** Entre dos códigos del mismo tipo al mismo teléfono, salvo tras usar el de entrada (decisión 83). */
const ENTRE_ENVIOS_S = 60;
const INTENTOS = 5;

const PLANTILLAS = {
  activacion: 'codigo_activacion',
  entrada: 'codigo_entrada',
  recuperacion: 'codigo_recuperacion_contrasena',
} as const;

/** Los dos máximos diarios entre todas las cuentas (decisión 90). */
const MAXIMOS = {
  entrada: { cerrojo: 1, para: 'para entrar' },
  recuperacion: { cerrojo: 2, para: 'para recuperar la contraseña y activar cuentas' },
} as const;

export interface CodigoEnviado {
  readonly id: string;
  readonly caduca: Date;
  readonly reenviarDesde: Date;
}

/**
 * Códigos de 6 cifras por SMS (docs/06): se guarda su HMAC, valen 5 minutos, 5 intentos y un uso,
 * y solo para el propósito y el teléfono con los que se pidieron.
 */
export class Codigos {
  constructor(
    private readonly base: BaseDeDatos,
    private readonly configuracion: ConfiguracionDeAcceso,
    private readonly bandeja: BandejaDeSms,
  ) {}

  /**
   * Envía un código nuevo, que anula el anterior. Con `usuarioId` nulo (la cuenta no existe) hace
   * y cuenta lo mismo, pero no deja ningún SMS.
   */
  async enviar(datos: {
    readonly proposito: Proposito;
    readonly usuarioId: string | null;
    readonly telefono: string;
    readonly aplicacion: App;
    readonly ip: string;
    /** Si el último se envió hace menos de un minuto, vale ese: no se envía otro ni falla. */
    readonly reutilizar?: boolean;
  }): Promise<CodigoEnviado> {
    const { proposito, usuarioId, telefono, aplicacion, ip } = datos;
    const resultado = await this.base.transaccion(async (tx) => {
      // Uno a uno por IP y por teléfono, siempre en este orden: así los límites son exactos
      await tx.execute(sql`SELECT pg_advisory_xact_lock(73, hashtext(${redDeIp(ip)}))`);
      await tx.execute(sql`SELECT pg_advisory_xact_lock(74, hashtext(${telefono}))`);
      const reciente = await this.ultimo(tx, datos);
      if (datos.reutilizar === true && reciente !== undefined) return { enviado: reciente };
      const esperaS = await this.esperaPorLimites(tx, proposito, telefono, ip);
      if (esperaS > 0) return { esperaS };

      await tx.execute(sql`
        UPDATE codigo_verificacion SET anulado_en = now()
        WHERE proposito = ${proposito} AND telefono = ${telefono} AND aplicacion = ${aplicacion}
          AND usado_en IS NULL AND anulado_en IS NULL`);
      const id = randomUUID();
      const codigo = String(randomInt(1_000_000)).padStart(6, '0');
      const { rows } = await tx.execute<{ caduca: string; reenviar: string }>(sql`
        INSERT INTO codigo_verificacion
          (id, proposito, usuario_id, telefono, aplicacion, hash, ip, caduca_en)
        VALUES (${id}, ${proposito}, ${usuarioId}, ${telefono}, ${aplicacion},
          ${this.resumen(id, proposito, telefono, codigo)}, ${ip},
          now() + make_interval(secs => ${VIGENCIA_S}))
        RETURNING caduca_en AS caduca, creado_en + make_interval(secs => ${ENTRE_ENVIOS_S}) AS reenviar`);
      const fila = rows[0];
      if (fila === undefined) throw new Error('No se ha guardado el código');
      const enviado = {
        id,
        caduca: new Date(fila.caduca),
        reenviarDesde: new Date(fila.reenviar),
      };
      if (usuarioId !== null) {
        await this.bandeja.dejar(tx, {
          telefono,
          plantilla: PLANTILLAS[proposito],
          datos: { codigo },
          caducaEn: enviado.caduca,
        });
      }
      await this.avisarAlOchenta(tx, proposito);
      return { enviado };
    });
    if (resultado.enviado === undefined) {
      throw new ErrorDeAplicacion('DEMASIADOS_INTENTOS', { esperaSegundos: resultado.esperaS });
    }
    return resultado.enviado;
  }

  /**
   * Comprueba un código. El intento se cuenta antes, en su propia consulta. Devuelve de quién es;
   * quien llama lo gasta con `usar` en su transacción.
   */
  async comprobar(
    id: string | null,
    proposito: Proposito,
    codigo: string,
  ): Promise<{ readonly id: string; readonly usuarioId: string }> {
    const { rows } = await this.base.consultas.execute<{
      id: string;
      usuario_id: string | null;
      telefono: string;
      hash: Buffer;
    }>(sql`
      UPDATE codigo_verificacion SET intentos = intentos + 1
      WHERE id = ${id} AND proposito = ${proposito} AND intentos < ${INTENTOS}
        AND usado_en IS NULL AND anulado_en IS NULL AND caduca_en > now()
      RETURNING id, usuario_id, telefono, hash`);
    const fila = rows[0];
    // Se calcula siempre, para tardar lo mismo
    const recibido = this.resumen(fila?.id ?? '', proposito, fila?.telefono ?? '', codigo);
    if (fila?.usuario_id == null || !iguales(recibido, fila.hash)) {
      throw new ErrorDeAplicacion('CODIGO_INCORRECTO');
    }
    return { id: fila.id, usuarioId: fila.usuario_id };
  }

  /** Gasta un código ya comprobado. Dos usos a la vez: el segundo falla. */
  async usar(tx: Consultas, id: string): Promise<void> {
    const { rows } = await tx.execute(sql`
      UPDATE codigo_verificacion SET usado_en = now()
      WHERE id = ${id} AND usado_en IS NULL AND anulado_en IS NULL RETURNING 1`);
    if (rows.length === 0) throw new ErrorDeAplicacion('CODIGO_INCORRECTO');
  }

  private resumen(id: string, proposito: string, telefono: string, codigo: string): Buffer {
    return resumir(this.configuracion.claves.codigos, 'sms', id, proposito, telefono, codigo);
  }

  private async ultimo(
    tx: Consultas,
    datos: {
      readonly proposito: Proposito;
      readonly usuarioId: string | null;
      readonly telefono: string;
      readonly aplicacion: App;
    },
  ): Promise<CodigoEnviado | undefined> {
    const { rows } = await tx.execute<{ id: string; caduca: string; reenviar: string }>(sql`
      SELECT id, caduca_en AS caduca, creado_en + make_interval(secs => ${ENTRE_ENVIOS_S}) AS reenviar
      FROM codigo_verificacion
      WHERE telefono = ${datos.telefono} AND proposito = ${datos.proposito}
        AND aplicacion = ${datos.aplicacion} AND usuario_id = ${datos.usuarioId}
        AND usado_en IS NULL AND anulado_en IS NULL AND intentos < ${INTENTOS}
        AND creado_en > now() - make_interval(secs => ${ENTRE_ENVIOS_S})
      LIMIT 1`);
    const fila = rows[0];
    return fila === undefined
      ? undefined
      : { id: fila.id, caduca: new Date(fila.caduca), reenviarDesde: new Date(fila.reenviar) };
  }

  /** El máximo diario que gasta un código, y qué envíos cuentan para él. */
  private maximoDe(proposito: Proposito) {
    const { politica } = this.configuracion;
    const grupo = proposito === 'entrada' ? 'entrada' : 'recuperacion';
    return {
      grupo,
      ...MAXIMOS[grupo],
      maximo:
        grupo === 'entrada' ? politica.maximoDiarioEntrada : politica.maximoDiarioRecuperacion,
      // A una cuenta que no existe no se le envía nada
      suyos: sql`usuario_id IS NOT NULL AND (proposito = 'entrada') = ${grupo === 'entrada'}`,
    } as const;
  }

  private async avisarAlOchenta(tx: Consultas, proposito: Proposito): Promise<void> {
    const { grupo, para, maximo, suyos } = this.maximoDe(proposito);
    const { rows } = await tx.execute<{ n: number }>(sql`
      SELECT count(*)::int AS n FROM codigo_verificacion
      WHERE ${suyos} AND creado_en > now() - interval '1 day'`);
    if ((rows[0]?.n ?? 0) < Math.ceil((maximo * 4) / 5)) return;
    await this.avisar(tx, {
      gravedad: 'media',
      texto: `Los códigos por SMS ${para} han llegado al 80 % de su máximo diario`,
      unica: `maximo_diario_80:${grupo}`,
    });
  }

  /** Una vez al día: una alerta de ayer sin cerrar no calla la de hoy. */
  private async avisar(
    tx: Consultas,
    alerta: { readonly gravedad: 'alta' | 'media'; readonly texto: string; readonly unica: string },
  ): Promise<void> {
    const { rows } = await tx.execute<{ dia: string }>(
      sql`SELECT to_char(now(), 'YYYY-MM-DD') AS dia`,
    );
    const unica = `${alerta.unica}:${rows[0]?.dia ?? ''}`;
    await crearAlerta(tx, { ...alerta, tipo: 'sms_fallido', unica });
  }

  /** Segundos hasta poder enviar otro, o 0. El máximo diario avisa a la central al alcanzarse. */
  private async esperaPorLimites(
    tx: Consultas,
    proposito: Proposito,
    telefono: string,
    ip: string,
  ): Promise<number> {
    const { politica } = this.configuracion;
    const { grupo, cerrojo, para, maximo, suyos } = this.maximoDe(proposito);
    // El último cerrojo, después de los de IP y teléfono: el máximo y su aviso también son exactos
    await tx.execute(sql`SELECT pg_advisory_xact_lock(76, ${cerrojo})`);
    // Cada límite se libera cuando el envío número `maximo`, contando hacia atrás, sale del plazo
    const espera = (filtro: ReturnType<typeof sql>, maximo: number, plazoS: number) => sql`(
      SELECT ceil(extract(epoch FROM creado_en + make_interval(secs => ${plazoS}) - now()))::int
      FROM codigo_verificacion
      WHERE ${filtro} AND creado_en > now() - make_interval(secs => ${plazoS})
      ORDER BY creado_en DESC OFFSET ${maximo - 1} LIMIT 1)`;
    // Una recuperación la pide cualquiera que sepa el teléfono: con topes comunes, dejaría a su
    // titular sin códigos para entrar (decisión 88)
    const recupera = proposito === 'recuperacion';
    const mismoTelefono = sql`telefono = ${telefono}
      AND (proposito = 'recuperacion') = ${recupera}`;
    const porHora = recupera ? politica.recuperacionesPorHora : politica.codigosPorHora;
    const porDia = recupera ? politica.recuperacionesPorDia : politica.codigosPorDia;
    // Quien ya usó su código de entrada demostró tener el teléfono: no espera el minuto. Uno sin usar
    // sí hace esperar (decisión 83)
    const mismoTipo = sql`${mismoTelefono} AND proposito = ${proposito}
      AND (proposito <> 'entrada' OR usado_en IS NULL)`;
    // En IPv6, su red /64
    const mismaIp = sql`ip <<= network(set_masklen(${ip}::inet, CASE family(${ip}::inet) WHEN 4 THEN 32 ELSE 64 END))`;
    const { rows } = await tx.execute<{ espera: number; tope: number | null }>(sql`
      SELECT ${espera(suyos, maximo, 86_400)} AS tope, greatest(
        ${espera(mismoTipo, 1, ENTRE_ENVIOS_S)},
        ${espera(mismoTelefono, porHora, 3600)},
        ${espera(mismoTelefono, porDia, 86_400)},
        ${espera(mismaIp, politica.codigosPorIpHora, 3600)},
        0) AS espera`);
    const { espera: propia = 0, tope = null } = rows[0] ?? {};
    if (tope !== null) {
      await this.avisar(tx, {
        gravedad: 'alta',
        texto: `Se ha alcanzado el máximo diario de códigos por SMS ${para}: no se envían más`,
        unica: `maximo_diario:${grupo}`,
      });
    }
    return Math.max(propia, tope ?? 0);
  }
}
