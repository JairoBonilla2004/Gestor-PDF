CREATE TABLE IF NOT EXISTS cuenta (
  id uuid PRIMARY KEY,
  nombres varchar(80) NOT NULL,
  apellidos varchar(80) NOT NULL,
  cedula varchar(10) UNIQUE,
  correo varchar(160) NOT NULL UNIQUE,
  clave_hash varchar(100) NOT NULL,
  rol varchar(10) NOT NULL CHECK (rol IN ('USUARIO','ADMIN')),
  estado varchar(12) NOT NULL CHECK (estado IN ('INACTIVA','ACTIVA','SUSPENDIDA')),
  correo_verificado boolean NOT NULL DEFAULT false,
  intentos_fallidos integer NOT NULL DEFAULT 0,
  bloqueada_hasta timestamptz,
  debe_cambiar_clave boolean NOT NULL DEFAULT false,
  certificado_sha256 varchar(64),
  ultimo_ingreso timestamptz,
  creada_en timestamptz NOT NULL
);
CREATE TABLE IF NOT EXISTS codigo_verificacion (
  id uuid PRIMARY KEY,
  cuenta_id uuid NOT NULL REFERENCES cuenta(id),
  proposito varchar(15) NOT NULL,
  correo_destino varchar(160) NOT NULL,
  codigo_hash varchar(64) NOT NULL,
  vence_en timestamptz NOT NULL,
  intentos integer NOT NULL DEFAULT 0,
  usado boolean NOT NULL DEFAULT false,
  creado_en timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_codigo_cuenta ON codigo_verificacion (cuenta_id, proposito, creado_en DESC);
CREATE TABLE IF NOT EXISTS evento_cuenta (
  id uuid PRIMARY KEY,
  cuenta_id uuid,
  actor varchar(160) NOT NULL,
  accion varchar(40) NOT NULL,
  detalle varchar(300),
  fecha timestamptz NOT NULL
);
