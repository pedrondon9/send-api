/** La configuración no es válida. Los problemas nombran la variable y nunca incluyen su valor. */
export class ErrorDeConfiguracion extends Error {
  override readonly name = 'ErrorDeConfiguracion';

  constructor(readonly problemas: readonly string[]) {
    super(`Configuración no válida:\n${problemas.map((p) => `- ${p}`).join('\n')}`);
  }
}
