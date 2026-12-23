import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import type { ClaveDeCifrado, ConfiguracionDeCifrado } from '../configuracion/configuracion.js';

const ALGORITMO = 'aes-256-gcm';
const LONGITUD_IV = 12;
const LONGITUD_ETIQUETA = 16;

/** Lo que se guarda: el id de la clave con la que se cifró y `iv · etiqueta · texto cifrado`. */
export interface Cifrado {
  readonly claveId: number;
  readonly datos: Buffer;
}

export class ErrorDeCifrado extends Error {}

/**
 * AES-256-GCM con claves identificadas (docs/06). Lo nuevo se cifra con la clave actual; lo
 * antiguo se descifra con la suya mientras siga en la configuración. El contexto se autentica sin
 * guardarse: un dato copiado a otra fila no se descifra.
 */
export class Cifrador {
  private readonly claves: ReadonlyMap<number, Buffer>;
  private readonly actual: ClaveDeCifrado;

  constructor(configuracion: ConfiguracionDeCifrado) {
    this.actual = configuracion.actual;
    this.claves = new Map(
      [configuracion.actual, ...configuracion.anteriores].map((c) => [c.id, c.clave]),
    );
  }

  cifrar(texto: string, contexto: string): Cifrado {
    const iv = randomBytes(LONGITUD_IV);
    const cifra = createCipheriv(ALGORITMO, this.actual.clave, iv);
    cifra.setAAD(Buffer.from(contexto, 'utf8'));
    const cuerpo = Buffer.concat([cifra.update(texto, 'utf8'), cifra.final()]);
    return { claveId: this.actual.id, datos: Buffer.concat([iv, cifra.getAuthTag(), cuerpo]) };
  }

  descifrar(cifrado: Cifrado, contexto: string): string {
    const clave = this.claves.get(cifrado.claveId);
    // Sin el id ni el contexto en el mensaje: no ayudan a nadie y pueden identificar la fila
    if (clave === undefined) throw new ErrorDeCifrado('Falta la clave con la que se cifró');
    const { datos } = cifrado;
    if (datos.length < LONGITUD_IV + LONGITUD_ETIQUETA) {
      throw new ErrorDeCifrado('El dato cifrado está incompleto');
    }
    try {
      const descifra = createDecipheriv(ALGORITMO, clave, datos.subarray(0, LONGITUD_IV));
      descifra.setAAD(Buffer.from(contexto, 'utf8'));
      descifra.setAuthTag(datos.subarray(LONGITUD_IV, LONGITUD_IV + LONGITUD_ETIQUETA));
      const cuerpo = datos.subarray(LONGITUD_IV + LONGITUD_ETIQUETA);
      return Buffer.concat([descifra.update(cuerpo), descifra.final()]).toString('utf8');
    } catch {
      throw new ErrorDeCifrado('El dato cifrado no se puede autenticar');
    }
  }
}
