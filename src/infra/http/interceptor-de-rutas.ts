import type { CallHandler, ExecutionContext, NestInterceptor } from '@nestjs/common';
import { from, type Observable, of, switchMap } from 'rxjs';
import type { z } from 'zod';
import type { DefinicionDeRuta } from '../../contratos/ruta.js';
import { Id } from '../../contratos/esquemas/comunes.js';
import { ErrorDeAplicacion } from '../errores/error-de-aplicacion.js';
import type { Idempotencia, PeticionIdempotente } from '../idempotencia/servicio.js';
import { huellaDe } from './huella.js';
import { ipDe } from './ip.js';
import {
  definicionDe,
  esSinNegocio,
  type PeticionDe,
  type PeticionHttp,
} from './rutas-servidas.js';

/** Solo dice qué campo falla y por qué regla: nunca el valor recibido. */
function validar(esquema: z.ZodType | undefined, valor: unknown): unknown {
  if (esquema === undefined) return undefined;
  const leido = esquema.safeParse(valor);
  if (leido.success) return leido.data;
  const campos = leido.error.issues.map((i) => i.path.join('.')).filter((c) => c !== '');
  throw new ErrorDeAplicacion(
    'VALIDACION',
    campos.length > 0 ? { campos: [...new Set(campos)] } : {},
  );
}

/**
 * Pasos 4 y 5 del orden de docs/05, después de la guarda: la `Idempotency-Key` y los datos. Un
 * dato que hoy no vale no oculta que la primera petición sí se hizo.
 */
export class InterceptorDeRutas implements NestInterceptor {
  constructor(
    private readonly idempotencia: Idempotencia,
    private readonly claveDeHuella: Buffer,
  ) {}

  intercept(contexto: ExecutionContext, siguiente: CallHandler): Observable<unknown> {
    const ruta = definicionDe(contexto);
    // Sin negocio, solo sesión y permiso: después, 501 (docs/05)
    if (ruta === undefined || esSinNegocio(contexto)) return siguiente.handle();
    const http = contexto.switchToHttp().getRequest<PeticionHttp>();
    return from(this.preparar(ruta, http)).pipe(
      switchMap((previa) => (previa === undefined ? siguiente.handle() : of(previa.cuerpo))),
    );
  }

  /** Devuelve la respuesta guardada si esta clave ya se consumió. */
  private async preparar(
    ruta: DefinicionDeRuta,
    http: PeticionHttp,
  ): Promise<{ readonly cuerpo: unknown } | undefined> {
    let idempotente: PeticionIdempotente | undefined;
    if (ruta.idempotente === true) {
      const usuarioId = http.contextoDeSesion?.usuarioId;
      if (usuarioId === undefined) throw new Error(`${ruta.id} lleva clave y no pide sesión`);
      const clave = Id.safeParse(http.headers['idempotency-key']);
      if (!clave.success) {
        throw new ErrorDeAplicacion('VALIDACION', { campos: ['Idempotency-Key'] });
      }
      idempotente = {
        usuarioId,
        clave: clave.data.toLowerCase(),
        huella: huellaDe(this.claveDeHuella, ruta, http.path, http.body),
      };
      const previa = await this.idempotencia.consultar(idempotente);
      if (previa !== undefined) return { cuerpo: previa.cuerpo };
    }

    http.peticionDeRuta = {
      parametros: validar(ruta.parametros, http.params),
      consulta: validar(ruta.consulta, http.query),
      // Sin cuerpo es lo mismo que un cuerpo vacío: si faltan campos, los nombra
      cuerpo: validar(ruta.cuerpo, http.body ?? {}),
      get contexto() {
        if (http.contextoDeSesion === undefined) throw new Error('Ruta pública: no hay sesión');
        return http.contextoDeSesion;
      },
      get aplicacion() {
        if (http.aplicacionDeOrigen === undefined) throw new Error('Una lectura no tiene Origin');
        return http.aplicacionDeOrigen;
      },
      ip: ipDe(http),
      http,
      unaVez: async (trabajo, antes) => {
        if (idempotente === undefined) throw new Error(`${ruta.id} no lleva Idempotency-Key`);
        const { cuerpo } = await this.idempotencia.ejecutar(
          idempotente,
          async (tx) => ({ codigoHttp: ruta.respuesta.estado, cuerpo: await trabajo(tx) }),
          antes,
        );
        return cuerpo as Awaited<ReturnType<typeof trabajo>>;
      },
    } as PeticionDe<DefinicionDeRuta>;
    return undefined;
  }
}
