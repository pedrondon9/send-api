import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { textoDeSms, type DatosDePlantilla, type Plantilla } from '../../idiomas/sms.es.js';
import type { BaseDeDatos, Consultas } from '../../infra/base-de-datos/base-de-datos.js';
import type { Cifrador } from '../../infra/cifrado/cifrado.js';
import type { Registro } from '../../infra/registros/registro.js';
import { crearAlerta } from '../alertas/index.js';
import { SmsRechazado, type ProveedorSms } from './proveedor.js';
import { mensajeSalida } from './tablas.js';

const VIGENCIA_DE_UN_AVISO_MS = 24 * 3_600_000;

export interface NuevoSms<P extends Plantilla> {
  readonly telefono: string;
  readonly plantilla: P;
  readonly datos: DatosDePlantilla<P>;
  /** Después no se envía. Un código, hasta que caduque; un aviso, 24 horas. */
  readonly caducaEn?: Date;
}

const contexto = (id: string): string => `mensaje_salida:${id}`;

/** Deja un SMS en la bandeja, en la transacción del hecho. Lo envía después el trabajador. */
export class BandejaDeSms {
  constructor(
    private readonly cifrador: Cifrador,
    private readonly nombreApp: string,
  ) {}

  async dejar<P extends Plantilla>(tx: Consultas, sms: NuevoSms<P>): Promise<void> {
    const id = randomUUID();
    const texto = textoDeSms(this.nombreApp, sms.plantilla, sms.datos);
    const cifrado = this.cifrador.cifrar(texto, contexto(id));
    await tx.insert(mensajeSalida).values({
      id,
      telefono: sms.telefono,
      plantilla: sms.plantilla,
      contenido: cifrado.datos,
      claveCifradoId: cifrado.claveId,
      caducaEn: sms.caducaEn ?? new Date(Date.now() + VIGENCIA_DE_UN_AVISO_MS),
    });
  }
}

export interface PlazosDeEnvio {
  readonly plazoMs: number;
  readonly intentos: number;
  /** Espera antes de cada reintento, por orden; la última se repite. */
  readonly esperasS: readonly number[];
  /** Un mensaje `enviando` durante más tiempo quedó a medias: se vuelve a tomar. */
  readonly abandonoS: number;
  readonly simultaneos: number;
}

export const PLAZOS_DE_ENVIO: PlazosDeEnvio = {
  plazoMs: 10_000,
  intentos: 5,
  esperasS: [5, 20, 60, 300],
  abandonoS: 60,
  simultaneos: 5,
};

interface Tomado extends Record<string, unknown> {
  readonly id: string;
  readonly telefono: string;
  readonly plantilla: string;
  readonly contenido: Buffer;
  readonly clave_cifrado_id: number;
  readonly intentos: number;
}

/**
 * Envía la bandeja. Un fallo del proveedor nunca llega a la operación: se reintenta aquí y, si no
 * hay manera, el mensaje queda `fallido` con una alerta (F12).
 *
 * Se envía al menos una vez: si el proceso cae entre enviar y anotarlo, se repite con el mismo id.
 */
export class Cartero {
  constructor(
    private readonly base: BaseDeDatos,
    private readonly cifrador: Cifrador,
    private readonly proveedor: ProveedorSms,
    private readonly registro: Registro,
    private readonly plazos: PlazosDeEnvio = PLAZOS_DE_ENVIO,
  ) {}

  /** Envía lo que toca ahora. Devuelve cuántos mensajes ha tomado. */
  async repartir(): Promise<number> {
    await this.caducar();
    const turnos = await Promise.all(
      Array.from({ length: this.plazos.simultaneos }, () => this.turno()),
    );
    return turnos.reduce((suma, n) => suma + n, 0);
  }

  private async turno(): Promise<number> {
    let tomados = 0;
    for (;;) {
      const mensaje = await this.tomar();
      if (mensaje === undefined) return tomados;
      if (mensaje === 'ocupado') continue;
      tomados++;
      await this.enviar(mensaje);
    }
  }

  /** `ocupado`: otro turno se llevó el mismo mensaje a la vez; puede haber más. */
  private async tomar(): Promise<Tomado | 'ocupado' | undefined> {
    const disponible = sql`estado IN ('pendiente', 'enviando') AND proximo_intento <= now() AND caduca_en > now()`;
    const { rows: candidatos } = await this.base.consultas.execute<{ id: string }>(sql`
      SELECT id FROM mensaje_salida WHERE ${disponible}
      ORDER BY proximo_intento, random() LIMIT 1`);
    const id = candidatos[0]?.id;
    if (id === undefined) return undefined;
    // Al tomarlo se aplaza: si este proceso cae, otro lo recoge pasado el plazo de abandono
    const { rows } = await this.base.consultas.execute<Tomado>(sql`
      UPDATE mensaje_salida SET estado = 'enviando', intentos = intentos + 1,
        proximo_intento = now() + make_interval(secs => ${this.plazos.abandonoS})
      WHERE id = ${id} AND ${disponible}
      RETURNING id, telefono, plantilla, contenido, clave_cifrado_id, intentos`);
    return rows[0] ?? 'ocupado';
  }

  private async enviar(mensaje: Tomado): Promise<void> {
    try {
      const texto = this.cifrador.descifrar(
        { claveId: mensaje.clave_cifrado_id, datos: mensaje.contenido },
        contexto(mensaje.id),
      );
      const senal = AbortSignal.timeout(this.plazos.plazoMs);
      const { promise: agotado, reject } = Promise.withResolvers<never>();
      senal.addEventListener('abort', () => {
        reject(new Error('El proveedor de SMS no ha respondido a tiempo'));
      });
      const { referencia } = await Promise.race([
        this.proveedor.enviar({ id: mensaje.id, telefono: mensaje.telefono, texto }, senal),
        agotado,
      ]);
      await this.terminar(this.base.consultas, mensaje.id, 'enviado', referencia);
    } catch (error) {
      const definitivo = error instanceof SmsRechazado || mensaje.intentos >= this.plazos.intentos;
      this.registro.warn(
        { error, mensaje: mensaje.id, plantilla: mensaje.plantilla, definitivo },
        'No se ha podido enviar un SMS',
      );
      if (definitivo) await this.fallar(mensaje);
      else await this.aplazar(mensaje);
    }
  }

  private async aplazar(mensaje: Tomado): Promise<void> {
    const { esperasS } = this.plazos;
    const espera = esperasS[mensaje.intentos - 1] ?? esperasS.at(-1) ?? 60;
    await this.base.consultas.execute(sql`
      UPDATE mensaje_salida SET estado = 'pendiente',
        proximo_intento = now() + make_interval(secs => ${espera})
      WHERE id = ${mensaje.id} AND estado = 'enviando'`);
  }

  private async fallar(mensaje: Tomado): Promise<void> {
    await this.base.transaccion(async (tx) => {
      await this.terminar(tx, mensaje.id, 'fallido');
      await crearAlerta(tx, {
        tipo: 'sms_fallido',
        gravedad: 'media',
        // Una sola abierta por plantilla: si cae el proveedor, no una por mensaje
        texto: `No se ha podido enviar un SMS (${mensaje.plantilla})`,
        objeto: { tipo: 'mensaje_salida', id: mensaje.id },
        unica: mensaje.plantilla,
      });
    });
  }

  /** Un mensaje terminado no guarda su texto: puede llevar un código. */
  private async terminar(
    tx: Consultas,
    id: string,
    estado: 'enviado' | 'fallido',
    referencia: string | null = null,
  ): Promise<void> {
    await tx.execute(sql`
      UPDATE mensaje_salida SET estado = ${estado}, referencia_proveedor = ${referencia},
        contenido = NULL, clave_cifrado_id = NULL, terminado_en = now()
      WHERE id = ${id} AND estado = 'enviando'`);
  }

  private async caducar(): Promise<void> {
    await this.base.consultas.execute(sql`
      UPDATE mensaje_salida SET estado = 'caducado', contenido = NULL, clave_cifrado_id = NULL,
        terminado_en = now()
      WHERE estado IN ('pendiente', 'enviando') AND caduca_en <= now()`);
  }
}
