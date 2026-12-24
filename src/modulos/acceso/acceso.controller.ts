import { Controller, Inject } from '@nestjs/common';
import type { z } from 'zod';
import type { Entrada } from '../../contratos/esquemas/acceso.js';
import type { Yo } from '../../contratos/esquemas/comunes.js';
import type { DefinicionDeRuta } from '../../contratos/ruta.js';
import { rutasAcceso } from '../../contratos/rutas/acceso.js';
import { ErrorDeAplicacion } from '../../infra/errores/error-de-aplicacion.js';
import { leerCookie, ponerCookie, quitarCookie } from '../../infra/http/cookies.js';
import { Peticion, Ruta, type PeticionDe } from '../../infra/http/rutas-servidas.js';
import { Acceso, type Origen } from './acceso.js';
import { describirNavegador } from './dispositivos.js';
import { Perfil } from './perfil.js';
import { Sesiones } from './sesiones.js';

type Rutas = typeof rutasAcceso;
type De<Id extends Rutas[number]['id']> = Extract<Rutas[number], { readonly id: Id }>;

function ruta<Id extends Rutas[number]['id']>(id: Id): De<Id> {
  const definicion = rutasAcceso.find((r) => r.id === id);
  if (definicion === undefined) throw new Error(`No existe la ruta ${id}`);
  return definicion as De<Id>;
}

function origenDe(p: PeticionDe<DefinicionDeRuta>): Origen {
  return {
    aplicacion: p.aplicacion,
    ip: p.ip,
    navegador: describirNavegador(p.http.headers['user-agent']),
    sesionPrevia: leerCookie(p.http, 'sesion'),
    dispositivo: leerCookie(p.http, 'dispositivo'),
  };
}

@Controller()
export class AccesoController {
  constructor(
    @Inject(Acceso) private readonly acceso: Acceso,
    @Inject(Sesiones) private readonly sesiones: Sesiones,
    @Inject(Perfil) private readonly perfil: Perfil,
  ) {}

  @Ruta(ruta('entrar'))
  async entrar(@Peticion() p: PeticionDe<De<'entrar'>>): Promise<z.input<typeof Entrada>> {
    if (p.cuerpo.aplicacion !== p.aplicacion) {
      throw new ErrorDeAplicacion('SIN_PERMISO', { motivo: 'origen' });
    }
    const resultado = await this.acceso.entrar(p.cuerpo, origenDe(p));
    if (resultado.estado === 'abierta') {
      ponerCookie(p.http, 'sesion', resultado.sesion.token, resultado.sesion.cookieS);
      return { estado: 'abierta', metodo: null };
    }
    ponerCookie(p.http, 'entrada', resultado.pendiente, resultado.cookieS);
    return { estado: 'segundo_factor', metodo: resultado.metodo };
  }

  @Ruta(ruta('comprobarSegundoFactor'))
  async segundoFactor(
    @Peticion() p: PeticionDe<De<'comprobarSegundoFactor'>>,
  ): Promise<z.input<typeof Yo>> {
    const { metodo, codigo, recordarDispositivo } = p.cuerpo;
    const { sesion, dispositivo } = await this.acceso.segundoPaso(
      { metodo, codigo, recordarDispositivo },
      leerCookie(p.http, 'entrada'),
      origenDe(p),
    );
    const contexto = await this.sesiones.resolver(sesion.token);
    if (contexto === undefined) throw new ErrorDeAplicacion('CUENTA_BLOQUEADA');
    const yo = await this.perfil.yo(contexto);
    ponerCookie(p.http, 'sesion', sesion.token, sesion.cookieS);
    quitarCookie(p.http, 'entrada');
    if (dispositivo) ponerCookie(p.http, 'dispositivo', dispositivo.token, dispositivo.cookieS);
    return yo;
  }

  @Ruta(ruta('salir'))
  async salir(@Peticion() p: PeticionDe<De<'salir'>>): Promise<void> {
    await this.acceso.salir(p.contexto, p.ip);
    quitarCookie(p.http, 'sesion');
    quitarCookie(p.http, 'entrada');
  }

  @Ruta(ruta('pedirCodigoRecuperacion'))
  async pedirRecuperacion(@Peticion() p: PeticionDe<De<'pedirCodigoRecuperacion'>>) {
    const { id, caduca } = await this.acceso.pedirRecuperacion(p.cuerpo.telefono, origenDe(p));
    return { recuperacion: id, caduca: caduca.toISOString() };
  }

  @Ruta(ruta('completarRecuperacion'))
  async recuperar(@Peticion() p: PeticionDe<De<'completarRecuperacion'>>): Promise<void> {
    await this.acceso.recuperar(p.cuerpo, origenDe(p));
    quitarCookie(p.http, 'sesion');
  }

  @Ruta(ruta('pedirCodigoInvitacion'))
  async pedirCodigoDeInvitacion(@Peticion() p: PeticionDe<De<'pedirCodigoInvitacion'>>) {
    const codigo = await this.acceso.pedirCodigoDeInvitacion(p.cuerpo.token, origenDe(p));
    return {
      caduca: codigo.caduca.toISOString(),
      reenviarDesde: codigo.reenviarDesde.toISOString(),
    };
  }

  @Ruta(ruta('completarInvitacion'))
  async activar(@Peticion() p: PeticionDe<De<'completarInvitacion'>>): Promise<void> {
    await this.acceso.activar(p.cuerpo, origenDe(p));
  }

  @Ruta(ruta('iniciarTotp'))
  iniciarTotp(@Peticion() p: PeticionDe<De<'iniciarTotp'>>) {
    return this.acceso.iniciarTotp(p.contexto, p.ip);
  }

  @Ruta(ruta('confirmarTotp'))
  async confirmarTotp(@Peticion() p: PeticionDe<De<'confirmarTotp'>>): Promise<void> {
    await this.acceso.confirmarTotp(p.contexto, p.cuerpo.codigo, p.ip);
  }

  @Ruta(ruta('reforzarSesion'))
  async reforzar(@Peticion() p: PeticionDe<De<'reforzarSesion'>>): Promise<void> {
    const { metodo, codigo } = p.cuerpo;
    await this.acceso.reforzar(p.contexto, { metodo, codigo }, p.ip);
  }
}
