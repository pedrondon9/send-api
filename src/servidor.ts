import { parseArgs } from 'node:util';
import { arrancar } from './infra/arrancar.js';
import { BaseDeDatos } from './infra/base-de-datos/base-de-datos.js';
import {
  crearMasterDeEmpresa,
  crearSuperadmin,
  ErrorDeUso,
  montarAcceso,
  restablecerSuperadmin,
  type ServiciosMontados,
} from './modulos/acceso/index.js';

// `pnpm servidor`: lo que no puede hacerse desde ninguna ruta (docs/06, «Comando del servidor»).
// Cada uso queda en la auditoría y crea una alerta. El enlace solo sale por la consola.
const AYUDA = `Uso:
  pnpm servidor superadmin --usuario ana --nombre "Ana Nsue" --telefono 222000001
  pnpm servidor master-empresa --nombre "Agencias propias" --titular "Ana Nsue" --telefono 222000002
  pnpm servidor restablecer --usuario ana
`;

function leerOpciones() {
  try {
    const { values, positionals } = parseArgs({
      allowPositionals: true,
      options: {
        usuario: { type: 'string' },
        nombre: { type: 'string' },
        titular: { type: 'string' },
        telefono: { type: 'string' },
      },
    });
    if (positionals.length !== 1) throw new ErrorDeUso('Falta decir qué hacer');
    return { orden: positionals[0], opciones: values };
  } catch (error) {
    throw error instanceof ErrorDeUso ? error : new ErrorDeUso('Opción desconocida');
  }
}

function hacer(servicios: ServiciosMontados) {
  const { orden, opciones } = leerOpciones();
  const exigir = (nombre: keyof typeof opciones): string => {
    const valor = opciones[nombre];
    if (valor === undefined) throw new ErrorDeUso(`Falta --${nombre}`);
    return valor;
  };
  switch (orden) {
    case 'superadmin':
      return crearSuperadmin(servicios, {
        usuario: exigir('usuario'),
        nombre: exigir('nombre'),
        telefono: exigir('telefono'),
      });
    case 'master-empresa':
      return crearMasterDeEmpresa(servicios, {
        nombre: exigir('nombre'),
        titular: exigir('titular'),
        telefono: exigir('telefono'),
      });
    case 'restablecer':
      return restablecerSuperadmin(servicios, { usuario: exigir('usuario') });
    default:
      throw new ErrorDeUso('Orden desconocida');
  }
}

await arrancar('servidor', async (configuracion, registro) => {
  const base = new BaseDeDatos({ proceso: 'servidor', base: configuracion.base, registro });
  try {
    const { enlace, caduca } = await hacer(montarAcceso(configuracion, base));
    process.stdout.write(
      `\nHecho. Entrega este enlace a esa persona por un medio seguro. No se vuelve a mostrar:\n\n` +
        `  ${enlace}\n\nVale hasta ${caduca.toISOString()} y pide un código por SMS.\n`,
    );
  } catch (error) {
    if (!(error instanceof ErrorDeUso)) throw error;
    process.stderr.write(`${error.message}\n\n${AYUDA}`);
    process.exitCode = 1;
  } finally {
    await base.onApplicationShutdown();
  }
});
