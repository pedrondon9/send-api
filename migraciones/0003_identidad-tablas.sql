CREATE TABLE "agencia_usuario" (
	"agencia_id" uuid NOT NULL,
	"usuario_id" uuid NOT NULL,
	CONSTRAINT "agencia_usuario_pk" PRIMARY KEY("agencia_id","usuario_id")
);
--> statement-breakpoint
CREATE TABLE "ciudad" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"nombre" text NOT NULL,
	"region" text NOT NULL,
	"activa" boolean DEFAULT true NOT NULL,
	CONSTRAINT "ciudad_region" CHECK ("ciudad"."region" IN ('continental', 'insular')),
	CONSTRAINT "ciudad_nombre" CHECK (length("ciudad"."nombre") BETWEEN 2 AND 40)
);
--> statement-breakpoint
CREATE TABLE "alerta" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tipo" text NOT NULL,
	"gravedad" text NOT NULL,
	"texto" text NOT NULL,
	"objeto_tipo" text,
	"objeto_id" uuid,
	"autor_id" uuid,
	"unica" text,
	"creada_en" timestamp with time zone DEFAULT now() NOT NULL,
	"resuelta_en" timestamp with time zone,
	"resuelta_por" uuid,
	"nota" text,
	CONSTRAINT "alerta_gravedad" CHECK ("alerta"."gravedad" IN ('alta', 'media', 'baja')),
	CONSTRAINT "alerta_objeto" CHECK (num_nonnulls("alerta"."objeto_tipo", "alerta"."objeto_id") IN (0, 2)),
	CONSTRAINT "alerta_resuelta" CHECK ("alerta"."resuelta_por" IS NULL OR "alerta"."resuelta_en" IS NOT NULL)
);
--> statement-breakpoint
CREATE TABLE "auditoria" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"fecha" timestamp with time zone DEFAULT now() NOT NULL,
	"autor_id" uuid,
	"segunda_persona_id" uuid,
	"accion" text NOT NULL,
	"objeto_tipo" text,
	"objeto_id" uuid,
	"motivo" text,
	"antes" jsonb,
	"despues" jsonb,
	"ip" "inet"
);
--> statement-breakpoint
CREATE TABLE "codigo_recuperacion" (
	"usuario_id" uuid NOT NULL,
	"hash" "bytea" NOT NULL,
	"vigente" boolean DEFAULT false NOT NULL,
	"usado_en" timestamp with time zone,
	CONSTRAINT "codigo_recuperacion_pk" PRIMARY KEY("usuario_id","hash")
);
--> statement-breakpoint
CREATE TABLE "codigo_verificacion" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"proposito" text NOT NULL,
	"usuario_id" uuid,
	"telefono" text NOT NULL,
	"aplicacion" text NOT NULL,
	"hash" "bytea" NOT NULL,
	"ip" "inet" NOT NULL,
	"intentos" smallint DEFAULT 0 NOT NULL,
	"creado_en" timestamp with time zone DEFAULT now() NOT NULL,
	"caduca_en" timestamp with time zone NOT NULL,
	"usado_en" timestamp with time zone,
	"anulado_en" timestamp with time zone,
	CONSTRAINT "codigo_proposito" CHECK ("codigo_verificacion"."proposito" IN ('activacion', 'entrada', 'recuperacion')),
	CONSTRAINT "codigo_intentos" CHECK ("codigo_verificacion"."intentos" BETWEEN 0 AND 5)
);
--> statement-breakpoint
CREATE TABLE "credencial_pin" (
	"usuario_id" uuid PRIMARY KEY NOT NULL,
	"hash" text NOT NULL,
	"fallos" smallint DEFAULT 0 NOT NULL,
	"bloqueado_en" timestamp with time zone,
	"bloqueado_por_intento" uuid,
	"creado_en" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "credencial_pin_fallos" CHECK ("credencial_pin"."fallos" BETWEEN 0 AND 3),
	CONSTRAINT "credencial_pin_bloqueo" CHECK (("credencial_pin"."bloqueado_en" IS NULL) = ("credencial_pin"."fallos" < 3))
);
--> statement-breakpoint
CREATE TABLE "dispositivo" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"usuario_id" uuid NOT NULL,
	"hash" "bytea" NOT NULL,
	"reconocido_hasta" timestamp with time zone NOT NULL,
	"creado_en" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "entrada_pendiente" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"hash" "bytea" NOT NULL,
	"usuario_id" uuid NOT NULL,
	"aplicacion" text NOT NULL,
	"metodo" text NOT NULL,
	"codigo_id" uuid,
	"caduca_en" timestamp with time zone NOT NULL,
	"usada_en" timestamp with time zone,
	CONSTRAINT "entrada_aplicacion" CHECK ("entrada_pendiente"."aplicacion" IN ('cliente', 'agente', 'admin')),
	CONSTRAINT "entrada_metodo" CHECK ("entrada_pendiente"."metodo" IN ('totp', 'sms'))
);
--> statement-breakpoint
CREATE TABLE "espera_salidas" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"usuario_id" uuid NOT NULL,
	"causa" text NOT NULL,
	"desde" timestamp with time zone NOT NULL,
	"hasta" timestamp with time zone NOT NULL,
	"tope_envios" bigint,
	"terminada_en" timestamp with time zone,
	CONSTRAINT "espera_causa" CHECK ("espera_salidas"."causa" IN ('contrasena', 'pin', 'telefono')),
	CONSTRAINT "espera_plazo" CHECK ("espera_salidas"."hasta" > "espera_salidas"."desde"),
	CONSTRAINT "espera_tope" CHECK ("espera_salidas"."tope_envios" >= 0)
);
--> statement-breakpoint
CREATE TABLE "intento_acceso" (
	"ambito" text NOT NULL,
	"clave" text NOT NULL,
	"fallos" integer DEFAULT 0 NOT NULL,
	"desde" timestamp with time zone NOT NULL,
	"ultimo_fallo" timestamp with time zone NOT NULL,
	"espera_hasta" timestamp with time zone,
	"bloqueos" smallint DEFAULT 0 NOT NULL,
	"fin_bloqueo" timestamp with time zone,
	CONSTRAINT "intento_acceso_pk" PRIMARY KEY("ambito","clave"),
	CONSTRAINT "intento_ambito" CHECK ("intento_acceso"."ambito" IN ('ip', 'cuenta_ip', 'cuenta', 'dispositivo', 'sesion'))
);
--> statement-breakpoint
CREATE TABLE "invitacion" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"usuario_id" uuid NOT NULL,
	"hash" "bytea" NOT NULL,
	"caduca_en" timestamp with time zone NOT NULL,
	"usada_en" timestamp with time zone,
	"anulada_en" timestamp with time zone,
	"creada_por" uuid,
	"creada_en" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "segundo_factor" (
	"usuario_id" uuid PRIMARY KEY NOT NULL,
	"secreto" "bytea",
	"secreto_clave_id" smallint,
	"activado_en" timestamp with time zone,
	"ultimo_paso" bigint,
	"nuevo_secreto" "bytea",
	"nuevo_secreto_clave_id" smallint,
	CONSTRAINT "segundo_factor_activo" CHECK (num_nonnulls("segundo_factor"."secreto", "segundo_factor"."secreto_clave_id", "segundo_factor"."activado_en") IN (0, 3)),
	CONSTRAINT "segundo_factor_nuevo" CHECK (num_nonnulls("segundo_factor"."nuevo_secreto", "segundo_factor"."nuevo_secreto_clave_id") IN (0, 2))
);
--> statement-breakpoint
CREATE TABLE "sesion" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"hash" "bytea" NOT NULL,
	"usuario_id" uuid NOT NULL,
	"aplicacion" text NOT NULL,
	"dispositivo_id" uuid,
	"descripcion" text NOT NULL,
	"ip" "inet" NOT NULL,
	"limitada" boolean DEFAULT false NOT NULL,
	"reforzada_hasta" timestamp with time zone,
	"creada_en" timestamp with time zone DEFAULT now() NOT NULL,
	"ultima_actividad" timestamp with time zone DEFAULT now() NOT NULL,
	"inactiva_desde" timestamp with time zone NOT NULL,
	"caduca_en" timestamp with time zone,
	"cerrada_en" timestamp with time zone,
	CONSTRAINT "sesion_aplicacion" CHECK ("sesion"."aplicacion" IN ('cliente', 'agente', 'admin'))
);
--> statement-breakpoint
CREATE TABLE "usuario" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tipo" text NOT NULL,
	"nombre" text NOT NULL,
	"telefono_acceso" text NOT NULL,
	"nombre_usuario" text,
	"rol" text,
	"contrasena_hash" text,
	"estado" text DEFAULT 'invitada' NOT NULL,
	"creado_por" uuid,
	"creado_con_comando" boolean DEFAULT false NOT NULL,
	"creado_en" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "usuario_tipo" CHECK ("usuario"."tipo" IN ('cliente', 'agente', 'master', 'central')),
	CONSTRAINT "usuario_nombre" CHECK (length(btrim("usuario"."nombre")) > 0),
	CONSTRAINT "usuario_telefono" CHECK ("usuario"."telefono_acceso" ~ '^\+240[0-9]{9}$'),
	CONSTRAINT "usuario_nombre_usuario" CHECK ("usuario"."nombre_usuario" ~ '^[a-z0-9][a-z0-9._-]{2,59}$'),
	CONSTRAINT "usuario_central" CHECK (("usuario"."tipo" = 'central') = ("usuario"."rol" IS NOT NULL) AND ("usuario"."tipo" = 'central') = ("usuario"."nombre_usuario" IS NOT NULL)),
	CONSTRAINT "usuario_rol" CHECK ("usuario"."rol" IN ('superadmin', 'gestor', 'cajera_central', 'contable')),
	CONSTRAINT "usuario_estado" CHECK ("usuario"."estado" IN ('invitada', 'activa', 'desactivada')),
	CONSTRAINT "usuario_con_contrasena" CHECK ("usuario"."estado" <> 'activa' OR "usuario"."contrasena_hash" IS NOT NULL)
);
--> statement-breakpoint
CREATE TABLE "usuario_bloqueo" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"usuario_id" uuid NOT NULL,
	"origen" text NOT NULL,
	"motivo" text,
	"autor_id" uuid,
	"desde" timestamp with time zone DEFAULT now() NOT NULL,
	"hasta" timestamp with time zone,
	"quitado_en" timestamp with time zone,
	"quitado_por" uuid,
	"dispositivo_id" uuid,
	"solo_dispositivo" boolean DEFAULT false NOT NULL,
	CONSTRAINT "bloqueo_origen" CHECK ("usuario_bloqueo"."origen" IN ('automatico', 'master', 'central')),
	CONSTRAINT "bloqueo_plazo" CHECK (CASE WHEN "usuario_bloqueo"."origen" = 'automatico'
        THEN "usuario_bloqueo"."hasta" IS NOT NULL AND "usuario_bloqueo"."hasta" <= "usuario_bloqueo"."desde" + interval '24 hours 1 minute'
        ELSE "usuario_bloqueo"."hasta" IS NULL AND "usuario_bloqueo"."motivo" IS NOT NULL AND "usuario_bloqueo"."autor_id" IS NOT NULL END),
	CONSTRAINT "bloqueo_dispositivo" CHECK (NOT "usuario_bloqueo"."solo_dispositivo" OR "usuario_bloqueo"."origen" = 'automatico')
);
--> statement-breakpoint
CREATE TABLE "vinculo_cuentas" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"autor_id" uuid NOT NULL,
	"afectada_id" uuid NOT NULL,
	"tipo" text NOT NULL,
	"fecha" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "vinculo_tipo" CHECK ("vinculo_cuentas"."tipo" IN ('creacion', 'rol', 'restablecimiento', 'telefono')),
	CONSTRAINT "vinculo_dos_personas" CHECK ("vinculo_cuentas"."autor_id" <> "vinculo_cuentas"."afectada_id")
);
--> statement-breakpoint
CREATE TABLE "mensaje_salida" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"telefono" text NOT NULL,
	"plantilla" text NOT NULL,
	"contenido" "bytea",
	"clave_cifrado_id" smallint,
	"estado" text DEFAULT 'pendiente' NOT NULL,
	"intentos" smallint DEFAULT 0 NOT NULL,
	"proximo_intento" timestamp with time zone DEFAULT now() NOT NULL,
	"caduca_en" timestamp with time zone NOT NULL,
	"referencia_proveedor" text,
	"creado_en" timestamp with time zone DEFAULT now() NOT NULL,
	"terminado_en" timestamp with time zone,
	CONSTRAINT "mensaje_estado" CHECK ("mensaje_salida"."estado" IN ('pendiente', 'enviando', 'enviado', 'fallido', 'caducado')),
	CONSTRAINT "mensaje_contenido" CHECK (num_nonnulls("mensaje_salida"."contenido", "mensaje_salida"."clave_cifrado_id") = CASE WHEN "mensaje_salida"."estado" IN ('pendiente', 'enviando') THEN 2 ELSE 0 END)
);
--> statement-breakpoint
CREATE TABLE "sms_simulado" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"telefono" text NOT NULL,
	"texto" text NOT NULL,
	"enviado_en" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "agencia" ADD COLUMN "ciudad_id" uuid NOT NULL;--> statement-breakpoint
ALTER TABLE "agencia" ADD COLUMN "direccion" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "agencia" ADD COLUMN "horario" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "agencia" ADD COLUMN "telefono_publico" text;--> statement-breakpoint
ALTER TABLE "master" ADD COLUMN "titular" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "master" ADD COLUMN "usuario_id" uuid;--> statement-breakpoint
ALTER TABLE "agencia_usuario" ADD CONSTRAINT "agencia_usuario_agencia_id_agencia_id_fk" FOREIGN KEY ("agencia_id") REFERENCES "public"."agencia"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agencia_usuario" ADD CONSTRAINT "agencia_usuario_usuario_id_usuario_id_fk" FOREIGN KEY ("usuario_id") REFERENCES "public"."usuario"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "alerta" ADD CONSTRAINT "alerta_autor_id_usuario_id_fk" FOREIGN KEY ("autor_id") REFERENCES "public"."usuario"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "alerta" ADD CONSTRAINT "alerta_resuelta_por_usuario_id_fk" FOREIGN KEY ("resuelta_por") REFERENCES "public"."usuario"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "auditoria" ADD CONSTRAINT "auditoria_autor_id_usuario_id_fk" FOREIGN KEY ("autor_id") REFERENCES "public"."usuario"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "auditoria" ADD CONSTRAINT "auditoria_segunda_persona_id_usuario_id_fk" FOREIGN KEY ("segunda_persona_id") REFERENCES "public"."usuario"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "codigo_recuperacion" ADD CONSTRAINT "codigo_recuperacion_usuario_id_usuario_id_fk" FOREIGN KEY ("usuario_id") REFERENCES "public"."usuario"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "codigo_verificacion" ADD CONSTRAINT "codigo_verificacion_usuario_id_usuario_id_fk" FOREIGN KEY ("usuario_id") REFERENCES "public"."usuario"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "credencial_pin" ADD CONSTRAINT "credencial_pin_usuario_id_usuario_id_fk" FOREIGN KEY ("usuario_id") REFERENCES "public"."usuario"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "dispositivo" ADD CONSTRAINT "dispositivo_usuario_id_usuario_id_fk" FOREIGN KEY ("usuario_id") REFERENCES "public"."usuario"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "entrada_pendiente" ADD CONSTRAINT "entrada_pendiente_usuario_id_usuario_id_fk" FOREIGN KEY ("usuario_id") REFERENCES "public"."usuario"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "entrada_pendiente" ADD CONSTRAINT "entrada_pendiente_codigo_id_codigo_verificacion_id_fk" FOREIGN KEY ("codigo_id") REFERENCES "public"."codigo_verificacion"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "espera_salidas" ADD CONSTRAINT "espera_salidas_usuario_id_usuario_id_fk" FOREIGN KEY ("usuario_id") REFERENCES "public"."usuario"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invitacion" ADD CONSTRAINT "invitacion_usuario_id_usuario_id_fk" FOREIGN KEY ("usuario_id") REFERENCES "public"."usuario"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invitacion" ADD CONSTRAINT "invitacion_creada_por_usuario_id_fk" FOREIGN KEY ("creada_por") REFERENCES "public"."usuario"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "segundo_factor" ADD CONSTRAINT "segundo_factor_usuario_id_usuario_id_fk" FOREIGN KEY ("usuario_id") REFERENCES "public"."usuario"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sesion" ADD CONSTRAINT "sesion_usuario_id_usuario_id_fk" FOREIGN KEY ("usuario_id") REFERENCES "public"."usuario"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sesion" ADD CONSTRAINT "sesion_dispositivo_id_dispositivo_id_fk" FOREIGN KEY ("dispositivo_id") REFERENCES "public"."dispositivo"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "usuario" ADD CONSTRAINT "usuario_creado_por_usuario_id_fk" FOREIGN KEY ("creado_por") REFERENCES "public"."usuario"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "usuario_bloqueo" ADD CONSTRAINT "usuario_bloqueo_usuario_id_usuario_id_fk" FOREIGN KEY ("usuario_id") REFERENCES "public"."usuario"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "usuario_bloqueo" ADD CONSTRAINT "usuario_bloqueo_autor_id_usuario_id_fk" FOREIGN KEY ("autor_id") REFERENCES "public"."usuario"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "usuario_bloqueo" ADD CONSTRAINT "usuario_bloqueo_quitado_por_usuario_id_fk" FOREIGN KEY ("quitado_por") REFERENCES "public"."usuario"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "usuario_bloqueo" ADD CONSTRAINT "usuario_bloqueo_dispositivo_id_dispositivo_id_fk" FOREIGN KEY ("dispositivo_id") REFERENCES "public"."dispositivo"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vinculo_cuentas" ADD CONSTRAINT "vinculo_cuentas_autor_id_usuario_id_fk" FOREIGN KEY ("autor_id") REFERENCES "public"."usuario"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vinculo_cuentas" ADD CONSTRAINT "vinculo_cuentas_afectada_id_usuario_id_fk" FOREIGN KEY ("afectada_id") REFERENCES "public"."usuario"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "agencia_usuario_una_agencia" ON "agencia_usuario" USING btree ("usuario_id");--> statement-breakpoint
CREATE UNIQUE INDEX "ciudad_un_nombre" ON "ciudad" USING btree ("nombre");--> statement-breakpoint
CREATE UNIQUE INDEX "alerta_sin_repetir" ON "alerta" USING btree ("tipo","unica") WHERE "alerta"."resuelta_en" IS NULL;--> statement-breakpoint
CREATE INDEX "alerta_creada" ON "alerta" USING btree ("creada_en");--> statement-breakpoint
CREATE INDEX "auditoria_fecha" ON "auditoria" USING btree ("fecha");--> statement-breakpoint
CREATE INDEX "auditoria_autor" ON "auditoria" USING btree ("autor_id","fecha");--> statement-breakpoint
CREATE INDEX "auditoria_objeto" ON "auditoria" USING btree ("objeto_tipo","objeto_id");--> statement-breakpoint
CREATE INDEX "codigo_telefono" ON "codigo_verificacion" USING btree ("telefono","creado_en");--> statement-breakpoint
CREATE INDEX "codigo_ip" ON "codigo_verificacion" USING btree ("ip","creado_en");--> statement-breakpoint
CREATE INDEX "codigo_creado" ON "codigo_verificacion" USING btree ("creado_en");--> statement-breakpoint
CREATE UNIQUE INDEX "dispositivo_uno_por_cuenta" ON "dispositivo" USING btree ("usuario_id","hash");--> statement-breakpoint
CREATE UNIQUE INDEX "entrada_pendiente_hash" ON "entrada_pendiente" USING btree ("hash");--> statement-breakpoint
CREATE INDEX "entrada_pendiente_caduca" ON "entrada_pendiente" USING btree ("caduca_en");--> statement-breakpoint
CREATE INDEX "espera_usuario" ON "espera_salidas" USING btree ("usuario_id","hasta");--> statement-breakpoint
CREATE INDEX "intento_ultimo_fallo" ON "intento_acceso" USING btree ("ultimo_fallo");--> statement-breakpoint
CREATE UNIQUE INDEX "invitacion_hash" ON "invitacion" USING btree ("hash");--> statement-breakpoint
CREATE UNIQUE INDEX "invitacion_una_vigente" ON "invitacion" USING btree ("usuario_id") WHERE "invitacion"."usada_en" IS NULL AND "invitacion"."anulada_en" IS NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "sesion_hash" ON "sesion" USING btree ("hash");--> statement-breakpoint
CREATE INDEX "sesion_usuario" ON "sesion" USING btree ("usuario_id");--> statement-breakpoint
CREATE UNIQUE INDEX "usuario_un_telefono" ON "usuario" USING btree ("telefono_acceso") WHERE "usuario"."estado" <> 'desactivada';--> statement-breakpoint
CREATE UNIQUE INDEX "usuario_un_nombre" ON "usuario" USING btree ("nombre_usuario");--> statement-breakpoint
CREATE UNIQUE INDEX "bloqueo_uno_por_origen" ON "usuario_bloqueo" USING btree ("usuario_id","origen") WHERE "usuario_bloqueo"."quitado_en" IS NULL AND "usuario_bloqueo"."origen" <> 'automatico';--> statement-breakpoint
CREATE INDEX "bloqueo_usuario" ON "usuario_bloqueo" USING btree ("usuario_id");--> statement-breakpoint
CREATE INDEX "vinculo_autor" ON "vinculo_cuentas" USING btree ("autor_id","fecha");--> statement-breakpoint
CREATE INDEX "vinculo_afectada" ON "vinculo_cuentas" USING btree ("afectada_id","fecha");--> statement-breakpoint
CREATE INDEX "mensaje_por_enviar" ON "mensaje_salida" USING btree ("proximo_intento") WHERE "mensaje_salida"."estado" IN ('pendiente', 'enviando');--> statement-breakpoint
CREATE INDEX "sms_simulado_telefono" ON "sms_simulado" USING btree ("telefono","enviado_en");--> statement-breakpoint
ALTER TABLE "agencia" ADD CONSTRAINT "agencia_ciudad_id_ciudad_id_fk" FOREIGN KEY ("ciudad_id") REFERENCES "public"."ciudad"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "master" ADD CONSTRAINT "master_usuario_id_usuario_id_fk" FOREIGN KEY ("usuario_id") REFERENCES "public"."usuario"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "master_un_usuario" ON "master" USING btree ("usuario_id");--> statement-breakpoint
ALTER TABLE "agencia" ADD CONSTRAINT "agencia_telefono_publico" CHECK ("agencia"."telefono_publico" ~ '^\+240[0-9]{9}$');