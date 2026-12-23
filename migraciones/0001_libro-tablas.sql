CREATE TABLE "agencia" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"master_id" uuid NOT NULL,
	"nombre" text NOT NULL,
	"estado" text DEFAULT 'invitada' NOT NULL,
	"creada_en" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "agencia_estado" CHECK ("agencia"."estado" IN ('invitada', 'activa', 'bloqueada', 'desactivada')),
	CONSTRAINT "agencia_nombre" CHECK (length(btrim("agencia"."nombre")) > 0)
);
--> statement-breakpoint
CREATE TABLE "asiento" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"operacion_id" uuid NOT NULL,
	"tipo" text NOT NULL,
	"clase" text NOT NULL,
	"devolucion_id" uuid,
	"incidencia_id" uuid,
	"asiento_inverso_de" uuid,
	"creado_en" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "asiento_tipo" CHECK ("asiento"."tipo" IN ('envio_agencia', 'envio_app', 'pago_envio_agencia', 'pago_envio_app', 'anulacion_envio_agente', 'anulacion_envio_central', 'anulacion_envio_app', 'devolver_comision_agencia', 'devolver_comision_app', 'recarga_monedero', 'retiro_reserva', 'retiro_pago', 'entrega_devolucion', 'incidencia_abrir', 'incidencia_completar', 'incidencia_a_favor_de_quien_reclama', 'incidencia_a_favor_de_la_agencia', 'recarga_master_banco', 'recarga_tesoreria', 'recarga_agente', 'retirada_agente', 'recogida_comision', 'comision_a_saldo', 'reembolso_peticion', 'reembolso_aprobacion', 'transferencia_devuelta', 'compensacion_reclamacion', 'reinversion', 'aportacion_capital', 'salida_central_peticion', 'salida_central_transferencia', 'inverso')),
	CONSTRAINT "asiento_inverso" CHECK (("asiento"."tipo" = 'inverso') = ("asiento"."asiento_inverso_de" IS NOT NULL)),
	CONSTRAINT "asiento_entrega" CHECK (("asiento"."tipo" = 'entrega_devolucion') = ("asiento"."devolucion_id" IS NOT NULL)),
	CONSTRAINT "asiento_incidencia" CHECK (("asiento"."tipo" LIKE 'incidencia\_%') = ("asiento"."incidencia_id" IS NOT NULL))
);
--> statement-breakpoint
CREATE TABLE "cuenta" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tipo" text NOT NULL,
	"master_id" uuid,
	"agencia_id" uuid,
	"cliente_id" uuid,
	"saldo" bigint DEFAULT 0 NOT NULL,
	"version" bigint DEFAULT 0 NOT NULL,
	"creada_en" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "cuenta_una_por_titular" UNIQUE NULLS NOT DISTINCT("tipo","master_id","agencia_id","cliente_id"),
	CONSTRAINT "cuenta_titular" CHECK (CASE
        WHEN "cuenta"."tipo" IN ('banco_respaldo', 'tesoreria_central', 'salidas_reservadas', 'envios_pendientes', 'devoluciones_pendientes', 'por_repartir', 'iva_por_pagar', 'ingresos_send')
          THEN num_nonnulls("cuenta"."master_id", "cuenta"."agencia_id", "cuenta"."cliente_id") = 0
        WHEN "cuenta"."tipo" IN ('master', 'comision_master', 'reembolsos_reservados', 'fondos_por_devolver')
          THEN "cuenta"."master_id" IS NOT NULL AND num_nonnulls("cuenta"."agencia_id", "cuenta"."cliente_id") = 0
        WHEN "cuenta"."tipo" IN ('agente', 'comision_agencia', 'incidencias_reservadas')
          THEN "cuenta"."agencia_id" IS NOT NULL AND num_nonnulls("cuenta"."master_id", "cuenta"."cliente_id") = 0
        WHEN "cuenta"."tipo" IN ('cliente')
          THEN "cuenta"."cliente_id" IS NOT NULL AND num_nonnulls("cuenta"."master_id", "cuenta"."agencia_id") = 0
        ELSE false
      END),
	CONSTRAINT "cuenta_saldo_no_negativo" CHECK ("cuenta"."saldo" >= 0 OR "cuenta"."tipo" IN ('banco_respaldo', 'ingresos_send')),
	CONSTRAINT "cuenta_version" CHECK ("cuenta"."version" >= 0)
);
--> statement-breakpoint
CREATE TABLE "movimiento" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"asiento_id" uuid NOT NULL,
	"cuenta_id" uuid NOT NULL,
	"importe" bigint NOT NULL,
	CONSTRAINT "movimiento_una_cuenta_por_asiento" UNIQUE("asiento_id","cuenta_id"),
	CONSTRAINT "movimiento_importe" CHECK ("movimiento"."importe" <> 0)
);
--> statement-breakpoint
CREATE TABLE "master" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"nombre" text NOT NULL,
	"es_empresa" boolean DEFAULT false NOT NULL,
	"estado" text DEFAULT 'invitada' NOT NULL,
	"limite_puntos" integer NOT NULL,
	"creado_en" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "master_estado" CHECK ("master"."estado" IN ('invitada', 'activa', 'bloqueada', 'en_liquidacion', 'desactivada')),
	CONSTRAINT "master_limite_puntos" CHECK ("master"."limite_puntos" >= 0),
	CONSTRAINT "master_nombre" CHECK (length(btrim("master"."nombre")) > 0)
);
--> statement-breakpoint
CREATE TABLE "operacion" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tipo" text NOT NULL,
	"creada_en" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "operacion_tipo" CHECK ("operacion"."tipo" IN ('envio_agencia', 'envio_app', 'recarga_monedero', 'retiro_monedero', 'recarga_master', 'recarga_interna', 'recarga_agente', 'retirada_agente', 'recogida_comision', 'comision_a_saldo', 'reembolso_master', 'comision_efectivo', 'reinversion', 'aportacion_capital', 'devolucion_capital', 'retirada_ganancias', 'pago_iva', 'devolucion_fondos', 'compensacion_reclamacion'))
);
--> statement-breakpoint
CREATE TABLE "idempotencia" (
	"usuario_id" uuid NOT NULL,
	"clave" uuid NOT NULL,
	"huella" text NOT NULL,
	"estado" text NOT NULL,
	"intento" uuid NOT NULL,
	"reservada_en" timestamp with time zone NOT NULL,
	"codigo_http" smallint,
	"respuesta" "bytea",
	"clave_cifrado_id" smallint,
	"completada_en" timestamp with time zone,
	"caduca_en" timestamp with time zone,
	CONSTRAINT "idempotencia_pk" PRIMARY KEY("usuario_id","clave"),
	CONSTRAINT "idempotencia_estado" CHECK ("idempotencia"."estado" IN ('en_curso', 'completada')),
	CONSTRAINT "idempotencia_huella" CHECK ("idempotencia"."huella" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "idempotencia_completada" CHECK (num_nonnulls("idempotencia"."codigo_http", "idempotencia"."respuesta", "idempotencia"."clave_cifrado_id", "idempotencia"."completada_en", "idempotencia"."caduca_en")
        = CASE WHEN "idempotencia"."estado" = 'completada' THEN 5 ELSE 0 END),
	CONSTRAINT "idempotencia_codigo_2xx" CHECK ("idempotencia"."codigo_http" BETWEEN 200 AND 299)
);
--> statement-breakpoint
ALTER TABLE "agencia" ADD CONSTRAINT "agencia_master_id_master_id_fk" FOREIGN KEY ("master_id") REFERENCES "public"."master"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "asiento" ADD CONSTRAINT "asiento_operacion_id_operacion_id_fk" FOREIGN KEY ("operacion_id") REFERENCES "public"."operacion"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "asiento" ADD CONSTRAINT "asiento_asiento_inverso_de_asiento_id_fk" FOREIGN KEY ("asiento_inverso_de") REFERENCES "public"."asiento"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cuenta" ADD CONSTRAINT "cuenta_master_id_master_id_fk" FOREIGN KEY ("master_id") REFERENCES "public"."master"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cuenta" ADD CONSTRAINT "cuenta_agencia_id_agencia_id_fk" FOREIGN KEY ("agencia_id") REFERENCES "public"."agencia"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "movimiento" ADD CONSTRAINT "movimiento_asiento_id_asiento_id_fk" FOREIGN KEY ("asiento_id") REFERENCES "public"."asiento"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "movimiento" ADD CONSTRAINT "movimiento_cuenta_id_cuenta_id_fk" FOREIGN KEY ("cuenta_id") REFERENCES "public"."cuenta"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "agencia_master" ON "agencia" USING btree ("master_id");--> statement-breakpoint
CREATE UNIQUE INDEX "asiento_una_clase_por_operacion" ON "asiento" USING btree ("operacion_id","clase") WHERE "asiento"."devolucion_id" IS NULL AND "asiento"."incidencia_id" IS NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "asiento_una_entrega_por_devolucion" ON "asiento" USING btree ("devolucion_id","clase");--> statement-breakpoint
CREATE UNIQUE INDEX "asiento_un_paso_por_incidencia" ON "asiento" USING btree ("incidencia_id","clase");--> statement-breakpoint
CREATE UNIQUE INDEX "asiento_un_inverso" ON "asiento" USING btree ("asiento_inverso_de");--> statement-breakpoint
CREATE INDEX "asiento_operacion" ON "asiento" USING btree ("operacion_id");--> statement-breakpoint
CREATE INDEX "cuenta_master" ON "cuenta" USING btree ("master_id");--> statement-breakpoint
CREATE INDEX "cuenta_agencia" ON "cuenta" USING btree ("agencia_id");--> statement-breakpoint
CREATE INDEX "movimiento_cuenta" ON "movimiento" USING btree ("cuenta_id");--> statement-breakpoint
CREATE UNIQUE INDEX "master_una_empresa" ON "master" USING btree ("es_empresa") WHERE "master"."es_empresa";--> statement-breakpoint
CREATE INDEX "idempotencia_caduca" ON "idempotencia" USING btree ("caduca_en");