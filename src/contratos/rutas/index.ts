import type { DefinicionDeRuta } from '../ruta.js';
import { rutasAcceso } from './acceso.js';
import { rutasAdminConfiguracion } from './admin-configuracion.js';
import { rutasAdminDinero } from './admin-dinero.js';
import { rutasAdminInformes } from './admin-informes.js';
import { rutasAdminOperaciones } from './admin-operaciones.js';
import { rutasAdminPersonal } from './admin-personal.js';
import { rutasAdminRed } from './admin-red.js';
import { rutasAgencia } from './agencia.js';
import { rutasMaster } from './master.js';
import { rutasMonedero } from './monedero.js';
import { rutasPublicas } from './publicas.js';
import { rutasYo } from './yo.js';

/** Todas las operaciones del contrato, en el orden en que se publican. */
export const RUTAS: readonly DefinicionDeRuta[] = [
  ...rutasAcceso,
  ...rutasYo,
  ...rutasPublicas,
  ...rutasMonedero,
  ...rutasAgencia,
  ...rutasMaster,
  ...rutasAdminOperaciones,
  ...rutasAdminRed,
  ...rutasAdminDinero,
  ...rutasAdminConfiguracion,
  ...rutasAdminPersonal,
  ...rutasAdminInformes,
];
