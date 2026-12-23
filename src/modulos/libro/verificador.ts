import { sql } from 'drizzle-orm';
import type { Consultas } from '../../infra/base-de-datos/base-de-datos.js';
import { DE_UNA_RED, FLUJOS, INVARIANTE_DE_CUENTA, ORIGEN_DE_SALIDA } from './flujos.js';
import { CUENTAS_CON_NEGATIVO } from './tablas.js';

export interface ProblemaDelLibro {
  /** Número en «Invariantes» de docs/04, o `null` si es una regla de la tabla de asientos. */
  readonly invariante: number | null;
  readonly descripcion: string;
  /** Ids y cifras para encontrarlo. Nunca datos personales: el libro no los tiene. */
  readonly detalle: Readonly<Record<string, string>>;
}

const LIMITE = 50;

/**
 * Comprueba el libro entero (docs/04, «Invariantes»). Devuelve la lista de problemas; vacía si
 * cuadra. Completos: 1 y 2. En parte: 8, 10, 11, 12, 13 y 15, en lo que se ve con las tablas de
 * la fase 04. Los demás se añaden cuando existan sus tablas (docs/ESTADO.md).
 */
export async function verificarLibro(consultas: Consultas): Promise<ProblemaDelLibro[]> {
  const problemas: ProblemaDelLibro[] = [];
  const anotar = (
    invariante: number | null,
    descripcion: string,
    filas: readonly Record<string, unknown>[],
  ): void => {
    for (const fila of filas) {
      problemas.push({
        invariante,
        descripcion,
        detalle: Object.fromEntries(Object.entries(fila).map(([k, v]) => [k, String(v)])),
      });
    }
  };

  // 1. La suma de todos los movimientos es 0, y la de cada asiento también
  const total = await consultas.execute<{ suma: string }>(
    sql`SELECT coalesce(sum(importe), 0)::text AS suma FROM movimiento`,
  );
  anotar(
    1,
    'La suma de todos los movimientos no es 0',
    total.rows.filter((r) => r.suma !== '0'),
  );
  const descuadrados = await consultas.execute(sql`
    SELECT a.id AS asiento, coalesce(sum(m.importe), 0)::text AS suma, count(m.id)::text AS movimientos
    FROM asiento a LEFT JOIN movimiento m ON m.asiento_id = a.id
    GROUP BY a.id HAVING coalesce(sum(m.importe), 0) <> 0 OR count(m.id) < 2
    LIMIT ${LIMITE}`);
  anotar(1, 'Un asiento no suma 0 o tiene menos de dos movimientos', descuadrados.rows);

  // 2. El saldo de cada cuenta es la suma de sus movimientos
  const saldos = await consultas.execute(sql`
    SELECT c.id AS cuenta, c.tipo, c.saldo::text AS saldo,
           coalesce(sum(m.importe), 0)::text AS movimientos
    FROM cuenta c LEFT JOIN movimiento m ON m.cuenta_id = c.id
    GROUP BY c.id HAVING c.saldo <> coalesce(sum(m.importe), 0) OR c.version <> count(m.id)
    LIMIT ${LIMITE}`);
  anotar(2, 'El saldo de una cuenta no es la suma de sus movimientos', saldos.rows);
  const negativos = await consultas.execute(sql`
    SELECT id AS cuenta, tipo, saldo::text AS saldo FROM cuenta
    WHERE saldo < 0 AND tipo <> ALL(${sql.param([...CUENTAS_CON_NEGATIVO])}::text[])
    LIMIT ${LIMITE}`);
  anotar(2, 'Una cuenta que no lo admite tiene saldo negativo', negativos.rows);

  // Cada movimiento, en un asiento donde su cuenta puede moverse en ese sentido
  const permitidos = Object.entries(FLUJOS).flatMap(([cuenta, { sube, baja }]) => [
    ...sube.map((flujo) => [cuenta, flujo, 'sube']),
    ...baja.map((flujo) => [cuenta, flujo, 'baja']),
  ]);
  const fuera = await consultas.execute<{
    movimiento: string;
    asiento: string;
    cuenta: string;
    tipo_cuenta: string;
    flujo: string;
    importe: string;
  }>(sql`
    WITH movimientos AS (
      SELECT m.id AS movimiento, a.id AS asiento, c.id AS cuenta, c.tipo AS tipo_cuenta,
             CASE WHEN a.tipo = 'inverso' THEN 'inverso:' || o.tipo ELSE a.tipo END AS flujo,
             CASE WHEN m.importe > 0 THEN 'sube' ELSE 'baja' END AS sentido,
             m.importe::text AS importe
      FROM movimiento m
      JOIN asiento a ON a.id = m.asiento_id
      JOIN cuenta c ON c.id = m.cuenta_id
      LEFT JOIN asiento o ON o.id = a.asiento_inverso_de
    )
    SELECT movimiento, asiento, cuenta, tipo_cuenta, flujo, importe FROM movimientos x
    WHERE NOT EXISTS (
      SELECT 1 FROM unnest(${sql.param(permitidos.map((p) => p[0]))}::text[], ${sql.param(permitidos.map((p) => p[1]))}::text[],
                           ${sql.param(permitidos.map((p) => p[2]))}::text[]) AS p(cuenta, flujo, sentido)
      WHERE p.cuenta = x.tipo_cuenta AND p.flujo = x.flujo AND p.sentido = x.sentido
    )
    LIMIT ${LIMITE}`);
  for (const fila of fuera.rows) {
    const invariante = INVARIANTE_DE_CUENTA.get(fila.tipo_cuenta) ?? null;
    anotar(invariante, 'Una cuenta se mueve en un asiento que no la admite', [fila]);
  }

  // 8. comision_agencia nunca recibe nada en la red del master de la empresa (`interno`)
  const interno = await consultas.execute(sql`
    SELECT m.id AS movimiento, a.id AS asiento, c.id AS cuenta
    FROM movimiento m JOIN asiento a ON a.id = m.asiento_id JOIN cuenta c ON c.id = m.cuenta_id
    JOIN agencia g ON g.id = c.agencia_id JOIN master ms ON ms.id = g.master_id
    WHERE c.tipo = 'comision_agencia' AND m.importe > 0 AND ms.es_empresa
      AND a.tipo <> 'incidencia_a_favor_de_la_agencia'
    LIMIT ${LIMITE}`);
  anotar(8, 'comision_agencia recibe comisión en la red del master de la empresa', interno.rows);

  // 8. La comisión solo pasa de una agencia a su master, y cada asiento de red, en una sola red
  const redes = await consultas.execute(sql`
    SELECT a.id AS asiento, a.tipo, count(DISTINCT coalesce(c.master_id, g.master_id))::text AS redes
    FROM asiento a JOIN movimiento m ON m.asiento_id = a.id JOIN cuenta c ON c.id = m.cuenta_id
    LEFT JOIN agencia g ON g.id = c.agencia_id
    WHERE a.tipo = ANY(${sql.param([...DE_UNA_RED])}::text[]) AND (c.master_id IS NOT NULL OR c.agencia_id IS NOT NULL)
    GROUP BY a.id HAVING count(DISTINCT coalesce(c.master_id, g.master_id)) > 1
    LIMIT ${LIMITE}`);
  anotar(8, 'Un asiento mueve dinero entre dos redes distintas', redes.rows);

  // Un inverso es exactamente el asiento que invierte, con el signo cambiado
  const inversos = await consultas.execute(sql`
    SELECT a.id AS asiento, a.asiento_inverso_de AS invierte
    FROM asiento a
    WHERE a.tipo = 'inverso' AND EXISTS (
      (SELECT cuenta_id, importe FROM movimiento WHERE asiento_id = a.id
       EXCEPT SELECT cuenta_id, -importe FROM movimiento WHERE asiento_id = a.asiento_inverso_de)
      UNION ALL
      (SELECT cuenta_id, -importe FROM movimiento WHERE asiento_id = a.asiento_inverso_de
       EXCEPT SELECT cuenta_id, importe FROM movimiento WHERE asiento_id = a.id)
    )
    LIMIT ${LIMITE}`);
  anotar(null, 'Un inverso no es exactamente el asiento que invierte', inversos.rows);

  // Cada cierre va a las cuentas y con los importes de su apertura. `pagador` es quien puso el
  // dinero: la agencia de origen, o el cliente en la app
  const aperturas = sql`
    SELECT a.operacion_id, c.agencia_id, c.cliente_id, g.master_id, p.importe,
           -m.importe - p.importe AS comision,
           -m.importe - p.importe - coalesce(e.importe, 0) AS por_repartir
    FROM asiento a
    JOIN movimiento m ON m.asiento_id = a.id
    JOIN cuenta c ON c.id = m.cuenta_id AND c.tipo IN ('agente', 'cliente')
    LEFT JOIN agencia g ON g.id = c.agencia_id
    JOIN LATERAL (SELECT x.importe FROM movimiento x JOIN cuenta y ON y.id = x.cuenta_id
      WHERE x.asiento_id = a.id AND y.tipo = 'envios_pendientes') p ON true
    LEFT JOIN LATERAL (SELECT x.importe FROM movimiento x JOIN cuenta y ON y.id = x.cuenta_id
      WHERE x.asiento_id = a.id AND y.tipo = 'comision_agencia') e ON true
    WHERE a.tipo IN ('envio_agencia', 'envio_app', 'retiro_reserva')`;
  const ajenos = await consultas.execute(sql`
    WITH apertura AS (${aperturas})
    SELECT a.id AS asiento, a.tipo, c.id AS cuenta, c.tipo AS tipo_cuenta
    FROM asiento a JOIN apertura p ON p.operacion_id = a.operacion_id
    JOIN movimiento m ON m.asiento_id = a.id JOIN cuenta c ON c.id = m.cuenta_id
    WHERE (a.tipo = 'anulacion_envio_agente' AND c.tipo = 'agente'
           AND c.agencia_id IS DISTINCT FROM p.agencia_id)
       OR (a.tipo IN ('anulacion_envio_app', 'devolver_comision_app') AND c.tipo = 'cliente'
           AND c.cliente_id IS DISTINCT FROM p.cliente_id)
       OR (a.tipo = 'devolver_comision_agencia' AND (
             (c.tipo = 'comision_agencia' AND c.agencia_id IS DISTINCT FROM p.agencia_id)
             OR (c.tipo IN ('master', 'comision_master') AND c.master_id IS DISTINCT FROM p.master_id)))
    LIMIT ${LIMITE}`);
  anotar(null, 'Un cierre mueve la cuenta de alguien ajeno a su apertura', ajenos.rows);
  const distintos = await consultas.execute(sql`
    WITH apertura AS (${aperturas}), cierre AS (
      SELECT a.id, a.tipo, a.operacion_id,
             coalesce(sum(m.importe) FILTER (WHERE c.tipo = 'envios_pendientes'), 0) AS importe,
             coalesce(sum(m.importe) FILTER (WHERE c.tipo = 'por_repartir'), 0) AS por_repartir,
             coalesce(sum(m.importe) FILTER (WHERE m.importe > 0), 0) AS devuelto
      FROM asiento a JOIN movimiento m ON m.asiento_id = a.id JOIN cuenta c ON c.id = m.cuenta_id
      WHERE a.tipo IN ('pago_envio_agencia', 'pago_envio_app', 'anulacion_envio_agente',
                       'anulacion_envio_central', 'anulacion_envio_app', 'retiro_pago',
                       'devolver_comision_agencia', 'devolver_comision_app')
      GROUP BY a.id
    )
    SELECT k.id AS asiento, k.tipo FROM cierre k JOIN apertura p USING (operacion_id)
    WHERE CASE WHEN k.tipo LIKE 'devolver%' THEN k.devuelto <> p.comision
               ELSE k.importe <> -p.importe OR k.por_repartir <> -p.por_repartir END
    LIMIT ${LIMITE}`);
  anotar(null, 'Un cierre no usa el importe y la comisión de su apertura', distintos.rows);
  const salidas = await consultas.execute(sql`
    SELECT a.id AS asiento, a.tipo
    FROM asiento a
    JOIN asiento p ON p.operacion_id = a.operacion_id
      AND p.tipo IN ('reembolso_peticion', 'salida_central_peticion')
    JOIN movimiento reserva ON reserva.asiento_id = p.id AND reserva.importe > 0
    JOIN movimiento origen ON origen.asiento_id = p.id AND origen.importe < 0
    JOIN cuenta co ON co.id = origen.cuenta_id
    JOIN movimiento baja ON baja.asiento_id = a.id AND baja.importe < 0
    JOIN movimiento sube ON sube.asiento_id = a.id AND sube.importe > 0
    JOIN cuenta cs ON cs.id = sube.cuenta_id
    WHERE (a.tipo IN ('reembolso_aprobacion', 'salida_central_transferencia')
           AND (baja.cuenta_id <> reserva.cuenta_id OR baja.importe <> -reserva.importe))
       OR (a.tipo = 'transferencia_devuelta' AND (sube.importe <> -origen.importe OR NOT (
             cs.id = co.id OR (cs.tipo = 'fondos_por_devolver' AND cs.master_id = co.master_id))))
    LIMIT ${LIMITE}`);
  anotar(null, 'Una salida no se cierra con las cuentas de su petición', salidas.rows);

  // El tipo de la operación fija de qué cuenta sale su dinero
  const origenes = [...ORIGEN_DE_SALIDA];
  const deOtraCuenta = await consultas.execute(sql`
    SELECT a.id AS asiento, o.tipo AS operacion, c.tipo AS origen
    FROM asiento a JOIN operacion o ON o.id = a.operacion_id
    JOIN movimiento m ON m.asiento_id = a.id AND m.importe < 0 JOIN cuenta c ON c.id = m.cuenta_id
    WHERE a.tipo IN ('reembolso_peticion', 'salida_central_peticion') AND NOT EXISTS (
      SELECT 1 FROM unnest(${sql.param(origenes.map(([tipo]) => tipo))}::text[],
                           ${sql.param(origenes.map(([, cuenta]) => cuenta))}::text[]) AS s(tipo, cuenta)
      WHERE s.tipo = o.tipo AND s.cuenta = c.tipo)
    LIMIT ${LIMITE}`);
  anotar(null, 'Una salida no sale de la cuenta de su tipo de operación', deOtraCuenta.rows);

  // Una incidencia es contra una sola agencia, y al resolverla no le queda nada apartado
  const incidencias = await consultas.execute(sql`
    SELECT a.incidencia_id AS incidencia
    FROM asiento a JOIN movimiento m ON m.asiento_id = a.id JOIN cuenta c ON c.id = m.cuenta_id
    WHERE a.incidencia_id IS NOT NULL
    GROUP BY a.incidencia_id
    HAVING count(DISTINCT c.agencia_id) > 1
      OR (bool_or(a.clase = 'resolver')
          AND coalesce(sum(m.importe) FILTER (WHERE c.tipo = 'incidencias_reservadas'), 0) <> 0)
    LIMIT ${LIMITE}`);
  anotar(14, 'Una incidencia no se resuelve contra la agencia de su apertura', incidencias.rows);

  // 13. Ninguna operación entrega más de lo que debía devolver
  const entregas = await consultas.execute(sql`
    SELECT a.operacion_id AS operacion, sum(m.importe)::text AS por_entregar
    FROM asiento a JOIN movimiento m ON m.asiento_id = a.id JOIN cuenta c ON c.id = m.cuenta_id
    WHERE c.tipo = 'devoluciones_pendientes'
    GROUP BY a.operacion_id HAVING sum(m.importe) < 0
    LIMIT ${LIMITE}`);
  anotar(13, 'Una operación ha entregado más de lo que debía devolver', entregas.rows);

  // 12. Un master desactivado tiene a cero sus cuentas y las de sus agencias, salvo fondos
  const baja = await consultas.execute(sql`
    SELECT ms.id AS master, c.id AS cuenta, c.tipo, c.saldo::text AS saldo
    FROM master ms
    JOIN cuenta c ON c.master_id = ms.id
      OR c.agencia_id IN (SELECT id FROM agencia WHERE master_id = ms.id)
    WHERE ms.estado = 'desactivada' AND c.tipo <> 'fondos_por_devolver' AND c.saldo <> 0
    LIMIT ${LIMITE}`);
  anotar(12, 'Un master desactivado tiene saldo en su red', baja.rows);

  return problemas;
}
