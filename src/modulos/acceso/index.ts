export { AccesoModule, CONTROLADORES_DE_ACCESO } from './acceso.module.js';
export {
  crearMasterDeEmpresa,
  crearSuperadmin,
  ErrorDeUso,
  restablecerSuperadmin,
} from './comando.js';
export { puedeUsar, ROLES_POR_PERMISO } from './permisos.js';
export { montarAcceso, type ServiciosMontados } from './servicios.js';
