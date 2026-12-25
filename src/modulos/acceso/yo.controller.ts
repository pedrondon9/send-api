import { Controller, Inject } from '@nestjs/common';
import type { z } from 'zod';
import type { Yo } from '../../contratos/esquemas/comunes.js';
import type { Sesion } from '../../contratos/esquemas/yo.js';
import { rutasYo } from '../../contratos/rutas/yo.js';
import { BaseDeDatos } from '../../infra/base-de-datos/base-de-datos.js';
import { ErrorDeAplicacion } from '../../infra/errores/error-de-aplicacion.js';
import { Peticion, Ruta, type PeticionDe } from '../../infra/http/rutas-servidas.js';
import { auditar } from '../auditoria/index.js';
import { Acceso } from './acceso.js';
import { Perfil } from './perfil.js';
import { Pines } from './pin.js';
import { Sesiones } from './sesiones.js';

type Rutas = typeof rutasYo;
type De<Id extends Rutas[number]['id']> = Extract<Rutas[number], { readonly id: Id }>;

function ruta<Id extends Rutas[number]['id']>(id: Id): De<Id> {
  const definicion = rutasYo.find((r) => r.id === id);
  if (definicion === undefined) throw new Error(`No existe la ruta ${id}`);
  return definicion as De<Id>;
}

/** Lo que cualquier usuario hace con su propia cuenta. Lo del cliente llega en la fase 06. */
@Controller()
export class YoController {
  constructor(
    @Inject(Acceso) private readonly acceso: Acceso,
    @Inject(Sesiones) private readonly sesiones: Sesiones,
    @Inject(Perfil) private readonly perfil: Perfil,
    @Inject(Pines) private readonly pines: Pines,
    @Inject(BaseDeDatos) private readonly base: BaseDeDatos,
  ) {}

  @Ruta(ruta('obtenerYo'))
  yo(@Peticion() p: PeticionDe<De<'obtenerYo'>>): Promise<z.input<typeof Yo>> {
    return this.perfil.yo(p.contexto);
  }

  @Ruta(ruta('listarSesiones'))
  async listar(@Peticion() p: PeticionDe<De<'listarSesiones'>>): Promise<z.input<typeof Sesion>[]> {
    const sesiones = await this.sesiones.listar(p.contexto.usuarioId);
    return sesiones.map((s) => ({
      id: s.id,
      dispositivo: s.dispositivo,
      creada: s.creada.toISOString(),
      ultimaActividad: s.ultimaActividad.toISOString(),
      actual: s.id === p.contexto.sesionId,
    }));
  }

  @Ruta(ruta('cerrarSesion'))
  async cerrar(@Peticion() p: PeticionDe<De<'cerrarSesion'>>): Promise<void> {
    const { usuarioId } = p.contexto;
    await this.base.transaccion(async (tx) => {
      // La de otra persona se responde igual que una que no existe
      if (!(await this.sesiones.cerrar(tx, usuarioId, p.parametros.id))) {
        throw new ErrorDeAplicacion('NO_ENCONTRADO');
      }
      await auditar(tx, {
        autorId: usuarioId,
        accion: 'sesion.cerrada',
        objeto: { tipo: 'sesion', id: p.parametros.id },
        ip: p.ip,
      });
    });
  }

  @Ruta(ruta('cambiarContrasena'))
  async cambiarContrasena(@Peticion() p: PeticionDe<De<'cambiarContrasena'>>): Promise<void> {
    const { actual, nueva } = p.cuerpo;
    let comprobada = '';
    let hash = '';
    await p.unaVez(
      (tx) => this.acceso.cambiarContrasena(tx, p.contexto, { comprobada, nueva: hash }, p.ip),
      async () => {
        await this.acceso.exigirContrasenaNueva(p.contexto, nueva);
        comprobada = await this.acceso.comprobarContrasena(p.contexto, actual, p.ip);
        hash = await this.acceso.hashearContrasena(nueva);
      },
    );
  }

  @Ruta(ruta('cambiarPin'))
  async cambiarPin(@Peticion() p: PeticionDe<De<'cambiarPin'>>): Promise<void> {
    const { contrasena, pin, pinActual } = p.cuerpo;
    const { usuarioId, tipo } = p.contexto;
    let comprobada = '';
    let hash = '';
    await p.unaVez(
      async (tx) => {
        await this.acceso.contrasenaVigente(tx, p.contexto, comprobada);
        const cambio = pinActual !== undefined;
        if (cambio) await this.pines.cambiar(tx, usuarioId, hash);
        else await this.pines.crear(tx, usuarioId, hash);
        await auditar(tx, {
          autorId: usuarioId,
          accion: cambio ? 'pin.cambiado' : 'pin.creado',
          objeto: { tipo: 'usuario', id: usuarioId },
          ip: p.ip,
        });
      },
      async () => {
        this.pines.exigirFormato(pin, tipo);
        comprobada = await this.acceso.comprobarContrasena(p.contexto, contrasena, p.ip);
        // Falta el actual, o se envía sin haber ninguno (tras un desbloqueo)
        const { creado } = await this.pines.estado(usuarioId);
        if (creado !== (pinActual !== undefined)) {
          throw new ErrorDeAplicacion('VALIDACION', { campos: ['pinActual'] });
        }
        if (pinActual !== undefined) await this.pines.comprobar(usuarioId, pinActual, p.ip);
        hash = await this.pines.hashear(pin);
      },
    );
  }

  @Ruta(ruta('desbloquearPantalla'))
  async desbloquear(@Peticion() p: PeticionDe<De<'desbloquearPantalla'>>): Promise<void> {
    const { metodo, secreto } = p.cuerpo;
    // El punto de venta vuelve con su contraseña; el cliente, con su PIN
    if (metodo !== (p.contexto.tipo === 'cliente' ? 'pin' : 'contrasena')) {
      throw new ErrorDeAplicacion('VALIDACION', { campos: ['metodo'] });
    }
    if (metodo === 'pin') await this.pines.comprobar(p.contexto.usuarioId, secreto, p.ip);
    else await this.acceso.comprobarContrasena(p.contexto, secreto, p.ip);
  }
}
