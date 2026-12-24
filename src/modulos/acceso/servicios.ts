import type { BaseDeDatos } from '../../infra/base-de-datos/base-de-datos.js';
import { Cifrador } from '../../infra/cifrado/cifrado.js';
import type { Configuracion } from '../../infra/configuracion/configuracion.js';
import { BandejaDeSms } from '../mensajes/index.js';
import { Acceso } from './acceso.js';
import { Codigos } from './codigos.js';
import { Dispositivos } from './dispositivos.js';
import { Intentos } from './intentos.js';
import { Invitaciones } from './invitaciones.js';
import { Perfil } from './perfil.js';
import { Pines } from './pin.js';
import { SegundoFactor } from './segundo-factor.js';
import { Sesiones } from './sesiones.js';

/** Los servicios de acceso, montados. Los usan la API, el comando del servidor y las pruebas. */
export function montarAcceso(configuracion: Configuracion, base: BaseDeDatos) {
  const { acceso: configuracionDeAcceso, cifrado, nombreApp } = configuracion;
  if (configuracionDeAcceso === undefined || cifrado === undefined) {
    throw new Error('Este proceso no tiene la configuración de acceso');
  }
  const cifrador = new Cifrador(cifrado);
  const bandeja = new BandejaDeSms(cifrador, nombreApp);
  const servicios = {
    base,
    configuracion: configuracionDeAcceso,
    bandeja,
    intentos: new Intentos(base, configuracionDeAcceso),
    codigos: new Codigos(base, configuracionDeAcceso, bandeja),
    sesiones: new Sesiones(base, configuracionDeAcceso),
    dispositivos: new Dispositivos(base, configuracionDeAcceso),
    invitaciones: new Invitaciones(base, configuracionDeAcceso),
    segundoFactor: new SegundoFactor(base, configuracionDeAcceso, cifrador, nombreApp),
  };
  const pines = new Pines(base, configuracionDeAcceso.claves.pin);
  return {
    ...servicios,
    cifrador,
    pines,
    perfil: new Perfil(base, pines),
    acceso: new Acceso(servicios),
  };
}

export type ServiciosMontados = ReturnType<typeof montarAcceso>;
