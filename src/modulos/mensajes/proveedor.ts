import type { Configuracion } from '../../infra/configuracion/configuracion.js';
import { ErrorDeConfiguracion } from '../../infra/configuracion/error-de-configuracion.js';
import type { BaseDeDatos } from '../../infra/base-de-datos/base-de-datos.js';
import { smsSimulado } from './tablas.js';

export interface Sms {
  /** El del mensaje en la bandeja, para que el proveedor reconozca una repetición. */
  readonly id: string;
  readonly telefono: string;
  readonly texto: string;
}

/** Quien envía los SMS. Se llama siempre fuera de una transacción. */
export interface ProveedorSms {
  /** Devuelve la referencia del proveedor. `senal` se activa al agotarse el plazo. */
  enviar(sms: Sms, senal: AbortSignal): Promise<{ readonly referencia: string }>;
}

/** El proveedor no acepta este mensaje y nunca lo aceptará: no se reintenta. */
export class SmsRechazado extends Error {
  override readonly name = 'SmsRechazado';
}

/** Guarda los mensajes en `sms_simulado`, para leerlos en local y ensayo. */
export class ProveedorSimulado implements ProveedorSms {
  constructor(private readonly base: BaseDeDatos) {}

  async enviar(sms: Sms): Promise<{ referencia: string }> {
    await this.base.consultas
      .insert(smsSimulado)
      .values({ id: sms.id, telefono: sms.telefono, texto: sms.texto })
      .onConflictDoNothing();
    return { referencia: `simulado:${sms.id}` };
  }
}

export function crearProveedor(configuracion: Configuracion, base: BaseDeDatos): ProveedorSms {
  if (configuracion.sms.proveedor === 'twilio') {
    throw new ErrorDeConfiguracion(['SMS_PROVEEDOR=twilio llega en la fase 06']);
  }
  if (configuracion.entorno === 'produccion') {
    // Con él nadie recibiría sus códigos, y quedarían escritos en la base
    throw new ErrorDeConfiguracion(['SMS_PROVEEDOR=simulado no se admite en producción']);
  }
  return new ProveedorSimulado(base);
}
