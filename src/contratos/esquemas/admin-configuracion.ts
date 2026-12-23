import { z } from 'zod';
import { FechaHora, Id, Producto, Xaf, XafConSigno, camposDeConfirmacion } from './comunes.js';
import { registrar } from '../registro.js';
import { MOTIVOS_DE_AVISO_DE_TARIFA, MOTIVOS_DE_ERROR_DE_TARIFA } from '../motivos-de-tarifa.js';

export const PuntosBasicos = z.int().min(0).max(10000).meta({ description: '3000 = 30 %' });
registrar(PuntosBasicos, 'PuntosBasicos');

export const Tramo = z.strictObject({ hasta: Xaf, agencia: Xaf, app: Xaf });
registrar(Tramo, 'Tramo');

export const Comisiones = z.strictObject({
  importeMinimo: Xaf.meta({
    description: 'Importe mínimo de envío. El máximo en agencia es el hasta del último tramo',
  }),
  tramos: z.array(Tramo).min(1),
  ivaPb: PuntosBasicos.meta({ description: 'IVA, incluido en la comisión' }),
  pagoDeEnvioAppPb: PuntosBasicos.meta({
    description:
      'Parte de quien paga un envío de la app, si su master es capital_propio. Si es interno, 0',
  }),
  agentes: z
    .strictObject({
      capital_propio: z.strictObject({ enviaPb: PuntosBasicos, pagaPb: PuntosBasicos }),
    })
    .meta({
      description:
        'Parte de un master capital_propio. La del tipo interno es siempre 0 % y no se configura',
    }),
  monedero: z
    .strictObject({
      recarga: z.strictObject({ clientePb: PuntosBasicos, agentePb: PuntosBasicos }),
      retiro: z.strictObject({ clientePb: PuntosBasicos, agentePb: PuntosBasicos }),
    })
    .meta({
      description:
        'clientePb: parte del importe que se cobra como comisión. agentePb: parte de esa comisión, no del importe, para un master capital_propio. La parte del agente más el IVA no puede superar el 100 % de la comisión',
    }),
  appSobreAgenciaPb: PuntosBasicos.meta({
    description:
      'Para sugerir en Administración la comisión de la app de cada tramo, como parte de la de agencia. No se aplica sola: cada tramo lleva la suya',
  }),
  appRedondeo: Xaf.meta({ description: 'Múltiplo al que se redondea esa sugerencia. Mayor que 0' }),
  costeSmsPorEnvio: Xaf,
});
registrar(Comisiones, 'Comisiones');

export const TarifaVersion = z.strictObject({
  id: Id,
  numero: z.int().min(0),
  estado: z.enum(['borrador', 'propuesta', 'aprobada', 'vigente', 'sustituida', 'rechazada']),
  comisiones: Comisiones,
  motivo: z.string().min(4).max(300).nullable(),
  propuestaPor: z.string().min(1).max(120).nullable(),
  revisadaPor: z.string().min(1).max(120).nullable(),
  vigenteDesde: FechaHora.nullable(),
  cambios: z.array(
    z.strictObject({
      campo: z.string(),
      antes: z.string().nullable(),
      despues: z.string().nullable(),
    }),
  ),
  ...camposDeConfirmacion,
});
registrar(TarifaVersion, 'TarifaVersion');

export const Reparto = z.strictObject({
  comision: Xaf,
  parteEnvia: Xaf,
  partePaga: Xaf,
  iva: Xaf,
  send: XafConSigno,
});
registrar(Reparto, 'Reparto');

export const ErrorDeTarifa = z
  .strictObject({
    campo: z
      .string()
      .meta({ description: 'Camino dentro de comisiones, como tramos[2].agencia o ivaPb' }),
    motivo: z.enum(MOTIVOS_DE_ERROR_DE_TARIFA),
  })
  .meta({
    description:
      'Una regla que la tarifa no cumple. También llega en detalle.errores de VALIDACION al crearla, editarla o proponerla',
  });
registrar(ErrorDeTarifa, 'ErrorDeTarifa');

export const AvisoDeTarifa = z
  .strictObject({ campo: z.string(), motivo: z.enum(MOTIVOS_DE_AVISO_DE_TARIFA) })
  .meta({ description: 'No impide aprobarla' });
registrar(AvisoDeTarifa, 'AvisoDeTarifa');

export const Simulacion = z.strictObject({
  valida: z.boolean(),
  errores: z.array(ErrorDeTarifa),
  avisos: z.array(AvisoDeTarifa),
  agencia: Reparto.nullable(),
  app: Reparto.nullable(),
});
registrar(Simulacion, 'Simulacion');

export const ProductoEstado = z.strictObject({
  producto: Producto,
  activo: z.boolean(),
  modificable: z.boolean(),
});
registrar(ProductoEstado, 'ProductoEstado');

export const Parametro = z.strictObject({
  clave: z.string(),
  valor: z.string(),
  descripcion: z.string(),
  dosPersonas: z.boolean().meta({ description: 'true: cambiarlo necesita otra persona' }),
});
registrar(Parametro, 'Parametro');

export const CambioParametros = z.strictObject({
  id: Id,
  cambios: z
    .array(z.strictObject({ clave: z.string(), anterior: z.string(), nuevo: z.string() }))
    .min(1),
  motivo: z.string().min(4).max(300),
  estado: z.enum(['pendiente', 'completado', 'rechazado', 'caducado']),
  solicitadoPor: z.string().min(1).max(120),
  solicitadoEn: FechaHora,
  confirmadoPor: z.string().min(1).max(120).nullable(),
  rechazadoPor: z.string().min(1).max(120).nullable(),
  motivoRechazo: z.string().min(4).max(300).nullable(),
  caducaEn: FechaHora.nullable().meta({
    description: 'Plazo para confirmarlo. null si no está pendiente',
  }),
  ...camposDeConfirmacion,
});
registrar(CambioParametros, 'CambioParametros');
