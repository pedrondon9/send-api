/**
 * Textos de los SMS. Cada plantilla recibe sus datos y el nombre comercial, que sale de APP_NAME.
 * Sin enlaces: así, un SMS con un enlace nunca es de la empresa.
 */
interface Datos {
  codigo_activacion: { readonly codigo: string };
  codigo_entrada: { readonly codigo: string };
  codigo_recuperacion_contrasena: { readonly codigo: string };
  contrasena_recuperada: { readonly hasta: string };
  telefono_cambiado: Record<string, never>;
  cuenta_bloqueada: { readonly minutos: number };
  codigo_recuperacion_usado: Record<string, never>;
}

export type Plantilla = keyof Datos;
export type DatosDePlantilla<P extends Plantilla> = Datos[P];

const NO_COMPARTIR = 'No lo compartas con nadie, tampoco con nuestro personal.';

const textos: { readonly [P in Plantilla]: (app: string, datos: Datos[P]) => string } = {
  codigo_activacion: (app, d) =>
    `${app}: tu código para activar la cuenta es ${d.codigo}. Vale 5 minutos. ${NO_COMPARTIR}`,
  codigo_entrada: (app, d) =>
    `${app}: tu código para entrar es ${d.codigo}. Vale 5 minutos. ${NO_COMPARTIR}`,
  codigo_recuperacion_contrasena: (app, d) =>
    `${app}: tu código para cambiar la contraseña es ${d.codigo}. Vale 5 minutos. Si no lo has pedido, no hagas nada.`,
  contrasena_recuperada: (app, d) =>
    `${app}: se ha cambiado la contraseña de tu cuenta con un código SMS. Por seguridad, las salidas de dinero esperan hasta el ${d.hasta}. Si no has sido tú, avísanos ya.`,
  telefono_cambiado: (app) =>
    `${app}: este número ya no es el de acceso de tu cuenta. Si no lo has pedido, avísanos ya.`,
  cuenta_bloqueada: (app, d) =>
    `${app}: tu cuenta se ha bloqueado ${String(d.minutos)} minutos por varios intentos fallidos. Si no has sido tú, avísanos.`,
  codigo_recuperacion_usado: (app) =>
    `${app}: se ha usado un código de recuperación de tu cuenta. Si no has sido tú, avísanos ya.`,
};

export function textoDeSms<P extends Plantilla>(
  app: string,
  plantilla: P,
  datos: Datos[P],
): string {
  return textos[plantilla](app, datos);
}
