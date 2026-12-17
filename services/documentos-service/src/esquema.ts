/** Cada versión del archivo se conserva: 0 = original, 1 = preparado para firmar, 1+n = tras la firma n. */
export const ESQUEMA = `
CREATE TABLE IF NOT EXISTS documento (
  id uuid PRIMARY KEY,
  propietario_id uuid NOT NULL,
  nombre varchar(200) NOT NULL,
  estado varchar(12) NOT NULL CHECK (estado IN ('PREPARACION','BLOQUEADO','CONCLUIDO','DERIVADA')),
  protegido boolean NOT NULL DEFAULT false,
  tramite_id uuid UNIQUE,
  derivado_de uuid REFERENCES documento(id),
  campos jsonb,
  version_actual integer NOT NULL DEFAULT 0,
  creado_en timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ix_documento_propietario ON documento (propietario_id, creado_en DESC);
CREATE TABLE IF NOT EXISTS documento_version (
  documento_id uuid NOT NULL REFERENCES documento(id),
  numero integer NOT NULL,
  clave varchar(120) NOT NULL UNIQUE,
  sha256 char(64) NOT NULL,
  tamano integer NOT NULL,
  paginas integer NOT NULL,
  firmante_orden integer,
  creado_en timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (documento_id, numero)
);
-- Intentos de usar funciones o recursos ajenos (RNF-02)
CREATE TABLE IF NOT EXISTS acceso_denegado (
  id bigserial PRIMARY KEY,
  usuario varchar(160) NOT NULL,
  metodo varchar(10) NOT NULL,
  ruta varchar(200) NOT NULL,
  fecha timestamptz NOT NULL DEFAULT now()
);
`;
