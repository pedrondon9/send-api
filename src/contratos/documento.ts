/** Datos del documento publicado. La versión sigue docs/10-contrato-y-repositorios.md. */
export const VERSION_DEL_CONTRATO = '1.0.0';

// Sin el nombre comercial, que es provisional (APP_NAME)
export const TITULO_DEL_CONTRATO = 'Contrato de la API';

export const DESCRIPCION_DEL_CONTRATO = [
  'Contrato entre la API y sus aplicaciones. Lo publica el repositorio de la API; los demás lo copian sin editarlo.',
  '**Respuesta perdida.** Si una petición con `Idempotency-Key` se queda sin respuesta, reenvía la misma petición con la misma clave. No hay una ruta aparte para consultarlo.\n- Si la primera terminó bien, la API devuelve su resultado con el mismo código HTTP y no la ejecuta otra vez.\n- Si la primera sigue en curso, responde 409 `OPERACION_EN_CURSO` sin esperar. Espera y reenvía con la misma clave.\n- Si la clave ya se consumió o está en curso con un cuerpo distinto, responde 409 `IDEMPOTENCIA_DISTINTA`. El PIN, las contraseñas y los códigos no cuentan como parte del cuerpo.',
  '**Cuándo se consume la clave.** Solo con una respuesta 2xx. Cualquier error la deja libre: corrige el dato, por ejemplo el PIN, y repite con la misma clave. Ante un 5xx o un corte no supongas que falló: reenvía lo mismo con la misma clave, nunca con una nueva.',
  '**Duración.** La clave se recuerda 24 horas. Pasado ese plazo, la misma petición se ejecutaría otra vez: no reenvíes automáticamente y consulta antes si la operación existe.',
  '**Segundo factor.** `SEGUNDO_FACTOR` tampoco consume la clave. Refuerza la sesión y repite la misma petición con la misma clave: se ejecuta una sola vez.',
  '**Enlaces de un solo uso.** Es la única diferencia al repetir: la respuesta trae el mismo recurso, pero con `enlaceVisible: false` y sin el enlace.',
  '**Segundo factor sin configurar.** Una sesión iniciada con un código de recuperación, o de personal que aún no activó su TOTP, solo puede configurarlo o salir. Cualquier otra ruta con sesión responde 403 `SEGUNDO_FACTOR_PENDIENTE`.',
  '**Segunda persona.** Toda petición de dos personas trae `puedeConfirmar` y, si es `false`, `motivoNoConfirmar`, para saber de antemano si quien pregunta puede confirmarla. Al confirmar, `SIN_PERMISO` con `detalle.motivo = "relacion_reciente"` significa que una de las dos creó, ascendió, restableció o cambió el teléfono de la otra en los últimos 30 días, o que la cuenta de quien confirma tiene menos de 30 días (salvo las creadas con el comando del servidor). Debe confirmarlo otra persona.',
  '**Demasiados intentos.** `DEMASIADOS_INTENTOS` lleva en `detalle.esperaSegundos` cuánto falta para poder repetir.',
  '**Masters.** Usan la app de administración con el rol `master` y las rutas `/master/…`. La API los limita siempre a su red. No usan TOTP: entran con contraseña y SMS, y confirman con su PIN de 6 cifras.',
  '**Espera tras recuperar el acceso.** Después de recuperar la contraseña, desbloquear el PIN o cambiar el teléfono de acceso, las salidas de dinero esperan 24 horas. `SALIDA_EN_ESPERA` lleva en `detalle.hasta` cuándo termina y, en un punto de venta, en `detalle.disponible` cuánto puede enviar todavía. `Yo.espera` lo dice por adelantado.',
  '**Rutas sin negocio.** Hasta que su fase las construya, las rutas responden 501 `NO_IMPLEMENTADO` con el formato de error común. Ese código no figura en `x-errores`.',
  '**Suma en 24 horas.** Los límites que exigen una segunda persona se comparan con la suma de las operaciones del mismo tipo hacia el mismo destino en las últimas 24 horas, no con cada una.',
].join('\n\n');
