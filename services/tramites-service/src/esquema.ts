export const ESQUEMA = `
CREATE TABLE IF NOT EXISTS parametro (clave varchar(30) PRIMARY KEY, valor integer NOT NULL);
INSERT INTO parametro VALUES ('vigencia_minutos', 2880), ('max_firmantes', 5), ('max_mb', 20) ON CONFLICT DO NOTHING;

CREATE TABLE IF NOT EXISTS tramite (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  solicitante_id uuid NOT NULL,
  solicitante_nombre varchar(170) NOT NULL,
  solicitante_correo varchar(160) NOT NULL,
  titulo varchar(150) NOT NULL,
  documento_id uuid NOT NULL,
  documento_nombre varchar(200) NOT NULL,
  tipo varchar(10) NOT NULL CHECK (tipo IN ('P12','MANUSCRITA')),
  estado varchar(10) NOT NULL DEFAULT 'BORRADOR' CHECK (estado IN ('BORRADOR','EN_CURSO','RECHAZADO','VENCIDO','CANCELADO','CONCLUIDO')),
  turno integer NOT NULL DEFAULT 0,
  huella_original char(64),
  huella_firmada char(64),
  creado_en timestamptz NOT NULL DEFAULT now(),
  iniciado_en timestamptz,
  concluido_en timestamptz,
  actualizado_en timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ix_tramite_solicitante ON tramite (solicitante_id, actualizado_en DESC);

CREATE TABLE IF NOT EXISTS firmante (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tramite_id uuid NOT NULL REFERENCES tramite(id) ON DELETE CASCADE,
  orden integer NOT NULL,
  nombre varchar(120) NOT NULL,
  correo varchar(160) NOT NULL,
  estado varchar(10) NOT NULL DEFAULT 'PENDIENTE' CHECK (estado IN ('PENDIENTE','TURNO','FIRMADO','RECHAZADO','VENCIDO')),
  motivo varchar(500),
  actualizado_en timestamptz,
  UNIQUE (tramite_id, orden),
  UNIQUE (tramite_id, correo)
);

-- Del enlace solo se guarda su huella: quien lea la base no puede usarlo
CREATE TABLE IF NOT EXISTS enlace (
  id uuid PRIMARY KEY,
  tramite_id uuid NOT NULL REFERENCES tramite(id),
  firmante_id uuid NOT NULL REFERENCES firmante(id),
  token_hash char(64) NOT NULL UNIQUE,
  creado_en timestamptz NOT NULL DEFAULT now(),
  vence_en timestamptz NOT NULL,
  recordar_en timestamptz NOT NULL,
  recordatorio_enviado boolean NOT NULL DEFAULT false,
  usado_en timestamptz,
  revocado boolean NOT NULL DEFAULT false
);
-- Nunca hay dos enlaces activos en un mismo trámite
CREATE UNIQUE INDEX IF NOT EXISTS ux_enlace_activo ON enlace (tramite_id) WHERE usado_en IS NULL AND NOT revocado;

-- Bandeja de salida: el correo se registra en la misma transacción que el cambio que lo origina
CREATE TABLE IF NOT EXISTS correo (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tramite_id uuid NOT NULL REFERENCES tramite(id),
  tipo varchar(15) NOT NULL,
  destino varchar(160) NOT NULL,
  asunto varchar(250) NOT NULL,
  html text,
  estado varchar(10) NOT NULL DEFAULT 'PENDIENTE' CHECK (estado IN ('PENDIENTE','ENVIADO','FALLIDO')),
  intentos integer NOT NULL DEFAULT 0,
  ultimo_error varchar(120),
  proximo_intento timestamptz NOT NULL DEFAULT now(),
  creado_en timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS bitacora (
  id bigserial PRIMARY KEY,
  tramite_id uuid NOT NULL REFERENCES tramite(id),
  actor varchar(170) NOT NULL,
  accion varchar(30) NOT NULL,
  detalle varchar(600),
  fecha timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ix_bitacora_tramite ON bitacora (tramite_id, id);

-- Intentos de usar funciones o recursos ajenos (RNF-02)
CREATE TABLE IF NOT EXISTS acceso_denegado (
  id bigserial PRIMARY KEY,
  usuario varchar(160) NOT NULL,
  metodo varchar(10) NOT NULL,
  ruta varchar(200) NOT NULL,
  fecha timestamptz NOT NULL DEFAULT now()
);
`;
