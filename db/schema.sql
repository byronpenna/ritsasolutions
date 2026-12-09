-- Esquema Postgres del admin de Ritsa Solutions (gestión de cuentas de
-- clientes de administración de redes sociales).
--
-- Vive en su PROPIA base (ritsasolutions) dentro de la instancia RDS
-- existente, y todo cuelga del schema "ritsa" (no "public").
--
-- MULTITENANT: cada fila de negocio lleva tenant_id y está protegida con
-- Row-Level Security. La Lambda GraphQL abre una transacción por request y
-- fija `SET LOCAL app.tenant_id = '<uuid>'` (ver withTenant en
-- infra/lambda/graphql/resolvers.ts). Sin ese setting, el rol de la app no
-- ve ni puede escribir ninguna fila — aunque un resolver olvide un WHERE.
--
-- Idempotente: la Lambda de migración lo aplica completo en cada corrida.

CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE SCHEMA IF NOT EXISTS ritsa;

SET search_path = ritsa, public;

-- ── Helpers ─────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION ritsa.set_updated_at() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    NEW.updated_at := now();
    RETURN NEW;
END $$;

-- tenant activo de la transacción actual (NULL si no se fijó)
CREATE OR REPLACE FUNCTION ritsa.current_tenant() RETURNS uuid
LANGUAGE sql STABLE AS $$
    SELECT NULLIF(current_setting('app.tenant_id', true), '')::uuid
$$;

-- cliente al que está restringido un usuario del portal (NULL = equipo)
CREATE OR REPLACE FUNCTION ritsa.current_cliente() RETURNS uuid
LANGUAGE sql STABLE AS $$
    SELECT NULLIF(current_setting('app.cliente_id', true), '')::uuid
$$;

-- ── Enums ───────────────────────────────────────────────────────────────
DO $$ BEGIN
    CREATE TYPE ritsa.rol_usuario AS ENUM ('admin', 'miembro');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
    CREATE TYPE ritsa.estado_cliente AS ENUM ('prospecto', 'activo', 'pausado', 'finalizado');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
    CREATE TYPE ritsa.plataforma_social AS ENUM (
        'instagram', 'facebook', 'tiktok', 'linkedin', 'x', 'youtube', 'pinterest', 'threads', 'google_business'
    );
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
    CREATE TYPE ritsa.estado_publicacion AS ENUM (
        'planificada', 'en_produccion', 'en_revision', 'cambios_solicitados', 'aprobada', 'publicada'
    );
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
    CREATE TYPE ritsa.autor_tipo AS ENUM ('equipo', 'cliente');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
    CREATE TYPE ritsa.estado_cuenta_social AS ENUM ('activa', 'pendiente_acceso', 'desconectada', 'archivada');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- ── Tenants ─────────────────────────────────────────────────────────────
-- Cada tenant es una agencia/organización que usa el admin. SIN RLS: solo
-- la gestionan los resolvers de platform_admin (requirePlatformAdmin), y
-- withTenant la consulta para validar que el tenant del token esté activo.
CREATE TABLE IF NOT EXISTS ritsa.tenants (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    slug        TEXT NOT NULL,
    nombre      TEXT NOT NULL,
    activo      BOOLEAN NOT NULL DEFAULT true,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT tenants_slug_formato CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$')
);

CREATE UNIQUE INDEX IF NOT EXISTS tenants_slug_unique ON ritsa.tenants (slug);

DROP TRIGGER IF EXISTS tenants_set_updated_at ON ritsa.tenants;
CREATE TRIGGER tenants_set_updated_at BEFORE UPDATE ON ritsa.tenants
    FOR EACH ROW EXECUTE FUNCTION ritsa.set_updated_at();

-- ── Usuarios (espejo de Cognito por tenant) ─────────────────────────────
-- La autenticación vive en Cognito; esta tabla guarda el vínculo
-- sub ↔ tenant y datos para mostrar (responsables de clientes, equipo).
CREATE TABLE IF NOT EXISTS ritsa.usuarios (
    id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id    UUID NOT NULL REFERENCES ritsa.tenants(id) ON DELETE CASCADE,
    cognito_sub  TEXT,
    email        TEXT NOT NULL,
    nombre       TEXT NOT NULL,
    rol          ritsa.rol_usuario NOT NULL DEFAULT 'miembro',
    activo       BOOLEAN NOT NULL DEFAULT true,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT usuarios_tenant_id_id_unique UNIQUE (tenant_id, id)
);

CREATE UNIQUE INDEX IF NOT EXISTS usuarios_cognito_sub_unique ON ritsa.usuarios (cognito_sub) WHERE cognito_sub IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS usuarios_tenant_email_unique ON ritsa.usuarios (tenant_id, lower(email));

DROP TRIGGER IF EXISTS usuarios_set_updated_at ON ritsa.usuarios;
CREATE TRIGGER usuarios_set_updated_at BEFORE UPDATE ON ritsa.usuarios
    FOR EACH ROW EXECUTE FUNCTION ritsa.set_updated_at();

-- ── Clientes (marcas/empresas a las que se les administra redes) ───────
CREATE TABLE IF NOT EXISTS ritsa.clientes (
    id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id          UUID NOT NULL REFERENCES ritsa.tenants(id) ON DELETE CASCADE,
    nombre             TEXT NOT NULL,
    razon_social       TEXT,
    industria          TEXT,
    contacto_nombre    TEXT,
    contacto_email     TEXT,
    contacto_telefono  TEXT,
    sitio_web          TEXT,
    estado             ritsa.estado_cliente NOT NULL DEFAULT 'prospecto',
    plan               TEXT,
    fee_mensual        NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (fee_mensual >= 0),
    moneda             TEXT NOT NULL DEFAULT 'USD',
    fecha_inicio       DATE,
    responsable_id     UUID,
    notas              TEXT,
    created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT clientes_tenant_id_id_unique UNIQUE (tenant_id, id),
    -- FK compuesta: el responsable tiene que ser del MISMO tenant. Sin
    -- ON DELETE SET NULL porque anularía también tenant_id (y la variante
    -- por columna es solo PG15+): los usuarios no se borran, se desactivan.
    CONSTRAINT clientes_responsable_fk FOREIGN KEY (tenant_id, responsable_id)
        REFERENCES ritsa.usuarios (tenant_id, id)
);

CREATE UNIQUE INDEX IF NOT EXISTS clientes_tenant_nombre_unique ON ritsa.clientes (tenant_id, lower(trim(nombre)));
CREATE INDEX IF NOT EXISTS clientes_tenant_estado_idx ON ritsa.clientes (tenant_id, estado);

DROP TRIGGER IF EXISTS clientes_set_updated_at ON ritsa.clientes;
CREATE TRIGGER clientes_set_updated_at BEFORE UPDATE ON ritsa.clientes
    FOR EACH ROW EXECUTE FUNCTION ritsa.set_updated_at();

-- ── Cuentas sociales de cada cliente ────────────────────────────────────
-- Nunca guardar contraseñas aquí: acceso_notas es para indicar CÓMO se
-- accede (ej. "Business Manager, rol editor", "en 1Password: Cliente X").
CREATE TABLE IF NOT EXISTS ritsa.cuentas_sociales (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id       UUID NOT NULL REFERENCES ritsa.tenants(id) ON DELETE CASCADE,
    cliente_id      UUID NOT NULL,
    plataforma      ritsa.plataforma_social NOT NULL,
    handle          TEXT NOT NULL,
    url             TEXT,
    seguidores      INTEGER CHECK (seguidores IS NULL OR seguidores >= 0),
    estado          ritsa.estado_cuenta_social NOT NULL DEFAULT 'pendiente_acceso',
    acceso_notas    TEXT,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    -- la cuenta pertenece al cliente Y al mismo tenant que el cliente
    CONSTRAINT cuentas_sociales_cliente_fk FOREIGN KEY (tenant_id, cliente_id)
        REFERENCES ritsa.clientes (tenant_id, id) ON DELETE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS cuentas_sociales_cliente_plataforma_handle_unique
    ON ritsa.cuentas_sociales (cliente_id, plataforma, lower(handle));
CREATE INDEX IF NOT EXISTS cuentas_sociales_tenant_cliente_idx ON ritsa.cuentas_sociales (tenant_id, cliente_id);

DROP TRIGGER IF EXISTS cuentas_sociales_set_updated_at ON ritsa.cuentas_sociales;
CREATE TRIGGER cuentas_sociales_set_updated_at BEFORE UPDATE ON ritsa.cuentas_sociales
    FOR EACH ROW EXECUTE FUNCTION ritsa.set_updated_at();

-- ── Acceso de clientes (portal) ─────────────────────────────────────────
-- Un usuario con cliente_id es un usuario del PORTAL: solo ve calendario,
-- recursos y contenido de ESE cliente (RLS vía app.cliente_id). Sin
-- cliente_id es parte del equipo del tenant.
ALTER TABLE ritsa.usuarios ADD COLUMN IF NOT EXISTS cliente_id UUID;

DO $$ BEGIN
    ALTER TABLE ritsa.usuarios ADD CONSTRAINT usuarios_cliente_fk
        FOREIGN KEY (tenant_id, cliente_id) REFERENCES ritsa.clientes (tenant_id, id) ON DELETE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

CREATE INDEX IF NOT EXISTS usuarios_cliente_idx ON ritsa.usuarios (cliente_id) WHERE cliente_id IS NOT NULL;

-- ── Recursos: carpetas y archivos que sube el cliente (o el equipo) ─────
-- Los binarios viven en S3 (bucket privado); aquí solo la key. La key
-- siempre la arma el backend: tenants/<tenant>/clientes/<cliente>/...
CREATE TABLE IF NOT EXISTS ritsa.recurso_carpetas (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id   UUID NOT NULL REFERENCES ritsa.tenants(id) ON DELETE CASCADE,
    cliente_id  UUID NOT NULL,
    parent_id   UUID REFERENCES ritsa.recurso_carpetas(id) ON DELETE CASCADE,
    nombre      TEXT NOT NULL CHECK (length(trim(nombre)) > 0),
    creado_por  TEXT,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT recurso_carpetas_cliente_fk FOREIGN KEY (tenant_id, cliente_id)
        REFERENCES ritsa.clientes (tenant_id, id) ON DELETE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS recurso_carpetas_nombre_unique
    ON ritsa.recurso_carpetas (cliente_id, COALESCE(parent_id, '00000000-0000-0000-0000-000000000000'::uuid), lower(trim(nombre)));
CREATE INDEX IF NOT EXISTS recurso_carpetas_cliente_parent_idx ON ritsa.recurso_carpetas (cliente_id, parent_id);

DROP TRIGGER IF EXISTS recurso_carpetas_set_updated_at ON ritsa.recurso_carpetas;
CREATE TRIGGER recurso_carpetas_set_updated_at BEFORE UPDATE ON ritsa.recurso_carpetas
    FOR EACH ROW EXECUTE FUNCTION ritsa.set_updated_at();

-- Mover carpetas: el padre debe ser del MISMO cliente y nunca la propia
-- carpeta ni una de sus subcarpetas (evita ciclos que dejarían un árbol
-- inalcanzable). Respaldo en la base de la validación del resolver.
CREATE OR REPLACE FUNCTION ritsa.recurso_carpetas_validar_padre() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
    padre_cliente UUID;
    hay_ciclo BOOLEAN;
BEGIN
    IF NEW.parent_id IS NULL THEN
        RETURN NEW;
    END IF;
    SELECT cliente_id INTO padre_cliente FROM ritsa.recurso_carpetas WHERE id = NEW.parent_id;
    IF padre_cliente IS NULL OR padre_cliente <> NEW.cliente_id THEN
        RAISE EXCEPTION 'La carpeta destino no pertenece a este cliente' USING ERRCODE = 'check_violation',
            CONSTRAINT = 'recurso_carpetas_padre_cliente';
    END IF;
    IF TG_OP = 'UPDATE' THEN
        WITH RECURSIVE ancestros AS (
            SELECT id, parent_id FROM ritsa.recurso_carpetas WHERE id = NEW.parent_id
            UNION ALL
            SELECT rc.id, rc.parent_id FROM ritsa.recurso_carpetas rc JOIN ancestros a ON rc.id = a.parent_id
        )
        SELECT EXISTS (SELECT 1 FROM ancestros WHERE id = NEW.id) INTO hay_ciclo;
        IF hay_ciclo THEN
            RAISE EXCEPTION 'No puedes mover una carpeta dentro de sí misma' USING ERRCODE = 'check_violation',
                CONSTRAINT = 'recurso_carpetas_sin_ciclos';
        END IF;
    END IF;
    RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS recurso_carpetas_validar_padre ON ritsa.recurso_carpetas;
CREATE TRIGGER recurso_carpetas_validar_padre BEFORE INSERT OR UPDATE OF parent_id ON ritsa.recurso_carpetas
    FOR EACH ROW EXECUTE FUNCTION ritsa.recurso_carpetas_validar_padre();

CREATE TABLE IF NOT EXISTS ritsa.recursos (
    id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id     UUID NOT NULL REFERENCES ritsa.tenants(id) ON DELETE CASCADE,
    cliente_id    UUID NOT NULL,
    carpeta_id    UUID REFERENCES ritsa.recurso_carpetas(id) ON DELETE CASCADE,
    nombre        TEXT NOT NULL,
    s3_key        TEXT NOT NULL,
    content_type  TEXT NOT NULL DEFAULT 'application/octet-stream',
    tamano        BIGINT NOT NULL DEFAULT 0 CHECK (tamano >= 0),
    subido_por    TEXT,
    autor_tipo    ritsa.autor_tipo NOT NULL DEFAULT 'cliente',
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT recursos_cliente_fk FOREIGN KEY (tenant_id, cliente_id)
        REFERENCES ritsa.clientes (tenant_id, id) ON DELETE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS recursos_s3_key_unique ON ritsa.recursos (s3_key);
CREATE INDEX IF NOT EXISTS recursos_cliente_carpeta_idx ON ritsa.recursos (cliente_id, carpeta_id);

-- ── Publicaciones (calendario + contenido producido) ────────────────────
-- Una sola entidad: aparece en el calendario por su fecha y, cuando el
-- equipo sube el contenido y la pasa a en_revision, el cliente la comenta
-- y la aprueba (o pide cambios) desde "Contenido".
CREATE TABLE IF NOT EXISTS ritsa.publicaciones (
    id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id      UUID NOT NULL REFERENCES ritsa.tenants(id) ON DELETE CASCADE,
    cliente_id     UUID NOT NULL,
    titulo         TEXT NOT NULL CHECK (length(trim(titulo)) > 0),
    copy           TEXT,
    plataformas    ritsa.plataforma_social[] NOT NULL DEFAULT '{}',
    fecha          DATE NOT NULL,
    hora           TIME,
    estado         ritsa.estado_publicacion NOT NULL DEFAULT 'planificada',
    aprobada_por   TEXT,
    aprobada_en    TIMESTAMPTZ,
    created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT publicaciones_tenant_id_id_unique UNIQUE (tenant_id, id),
    CONSTRAINT publicaciones_cliente_fk FOREIGN KEY (tenant_id, cliente_id)
        REFERENCES ritsa.clientes (tenant_id, id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS publicaciones_cliente_fecha_idx ON ritsa.publicaciones (cliente_id, fecha);
CREATE INDEX IF NOT EXISTS publicaciones_cliente_estado_idx ON ritsa.publicaciones (cliente_id, estado);

DROP TRIGGER IF EXISTS publicaciones_set_updated_at ON ritsa.publicaciones;
CREATE TRIGGER publicaciones_set_updated_at BEFORE UPDATE ON ritsa.publicaciones
    FOR EACH ROW EXECUTE FUNCTION ritsa.set_updated_at();

CREATE TABLE IF NOT EXISTS ritsa.publicacion_archivos (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id       UUID NOT NULL REFERENCES ritsa.tenants(id) ON DELETE CASCADE,
    cliente_id      UUID NOT NULL,
    publicacion_id  UUID NOT NULL,
    nombre          TEXT NOT NULL,
    s3_key          TEXT NOT NULL,
    content_type    TEXT NOT NULL DEFAULT 'application/octet-stream',
    tamano          BIGINT NOT NULL DEFAULT 0 CHECK (tamano >= 0),
    orden           INTEGER NOT NULL DEFAULT 0,
    subido_por      TEXT,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT publicacion_archivos_publicacion_fk FOREIGN KEY (tenant_id, publicacion_id)
        REFERENCES ritsa.publicaciones (tenant_id, id) ON DELETE CASCADE,
    CONSTRAINT publicacion_archivos_cliente_fk FOREIGN KEY (tenant_id, cliente_id)
        REFERENCES ritsa.clientes (tenant_id, id) ON DELETE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS publicacion_archivos_s3_key_unique ON ritsa.publicacion_archivos (s3_key);
CREATE INDEX IF NOT EXISTS publicacion_archivos_publicacion_idx ON ritsa.publicacion_archivos (publicacion_id, orden);

-- snapshot del nombre del autor: el comentario sobrevive aunque el usuario
-- se desactive o se borre (autor_usuario_id ON DELETE SET NULL es seguro
-- aquí: es FK simple, no compuesta)
CREATE TABLE IF NOT EXISTS ritsa.publicacion_comentarios (
    id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id         UUID NOT NULL REFERENCES ritsa.tenants(id) ON DELETE CASCADE,
    cliente_id        UUID NOT NULL,
    publicacion_id    UUID NOT NULL,
    autor_usuario_id  UUID REFERENCES ritsa.usuarios(id) ON DELETE SET NULL,
    autor_nombre      TEXT NOT NULL,
    autor_tipo        ritsa.autor_tipo NOT NULL,
    texto             TEXT NOT NULL CHECK (length(trim(texto)) > 0),
    -- marca de evento (aprobó / pidió cambios) para pintarlo distinto
    evento            TEXT CHECK (evento IS NULL OR evento IN ('aprobada', 'cambios_solicitados', 'en_revision')),
    created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT publicacion_comentarios_publicacion_fk FOREIGN KEY (tenant_id, publicacion_id)
        REFERENCES ritsa.publicaciones (tenant_id, id) ON DELETE CASCADE,
    CONSTRAINT publicacion_comentarios_cliente_fk FOREIGN KEY (tenant_id, cliente_id)
        REFERENCES ritsa.clientes (tenant_id, id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS publicacion_comentarios_publicacion_idx ON ritsa.publicacion_comentarios (publicacion_id, created_at);

-- Recursos vinculados: archivos de "Recursos" (carpetas del cliente) que el
-- equipo usará para producir la publicación. Es un vínculo, no una copia:
-- si se borra el recurso, el vínculo desaparece (CASCADE).
-- Las FKs incluyen cliente_id, así la base garantiza que publicación y
-- recurso son del MISMO cliente.
CREATE UNIQUE INDEX IF NOT EXISTS recursos_tenant_cliente_id_unique ON ritsa.recursos (tenant_id, cliente_id, id);
CREATE UNIQUE INDEX IF NOT EXISTS publicaciones_tenant_cliente_id_unique ON ritsa.publicaciones (tenant_id, cliente_id, id);

CREATE TABLE IF NOT EXISTS ritsa.publicacion_recursos (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id       UUID NOT NULL REFERENCES ritsa.tenants(id) ON DELETE CASCADE,
    cliente_id      UUID NOT NULL,
    publicacion_id  UUID NOT NULL,
    recurso_id      UUID NOT NULL,
    orden           INTEGER NOT NULL DEFAULT 0,
    vinculado_por   TEXT,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT publicacion_recursos_unique UNIQUE (publicacion_id, recurso_id),
    CONSTRAINT publicacion_recursos_publicacion_fk FOREIGN KEY (tenant_id, cliente_id, publicacion_id)
        REFERENCES ritsa.publicaciones (tenant_id, cliente_id, id) ON DELETE CASCADE,
    CONSTRAINT publicacion_recursos_recurso_fk FOREIGN KEY (tenant_id, cliente_id, recurso_id)
        REFERENCES ritsa.recursos (tenant_id, cliente_id, id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS publicacion_recursos_recurso_idx ON ritsa.publicacion_recursos (recurso_id);

-- ── Datos fiscales (facturación) ────────────────────────────────────────
-- Una fila por tenant (cliente_id NULL: la agencia que emite las facturas)
-- y una por cliente (a quién se le factura). La imagen de la tarjeta
-- (NIT/NRC) es opcional y vive en S3; aquí solo la key, que arma el backend:
--   tenants/<tenant>/fiscal/...                    (tenant)
--   tenants/<tenant>/clientes/<cliente>/fiscal/... (cliente)
-- RLS por cliente_id: un usuario del portal solo ve la fila de SU cliente,
-- nunca la del tenant (cliente_id NULL no coincide con app.cliente_id).
CREATE TABLE IF NOT EXISTS ritsa.datos_fiscales (
    id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id             UUID NOT NULL REFERENCES ritsa.tenants(id) ON DELETE CASCADE,
    cliente_id            UUID,
    nombre                TEXT,
    nrc                   TEXT,
    nit                   TEXT,
    giro                  TEXT,
    direccion             TEXT,
    correo_factura        TEXT,
    telefono              TEXT,
    tarjeta_s3_key        TEXT,
    tarjeta_nombre        TEXT,
    tarjeta_content_type  TEXT,
    tarjeta_tamano        BIGINT CHECK (tarjeta_tamano IS NULL OR tarjeta_tamano >= 0),
    actualizado_por       TEXT,
    created_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT datos_fiscales_cliente_fk FOREIGN KEY (tenant_id, cliente_id)
        REFERENCES ritsa.clientes (tenant_id, id) ON DELETE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS datos_fiscales_tenant_unique ON ritsa.datos_fiscales (tenant_id) WHERE cliente_id IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS datos_fiscales_cliente_unique ON ritsa.datos_fiscales (cliente_id) WHERE cliente_id IS NOT NULL;

DROP TRIGGER IF EXISTS datos_fiscales_set_updated_at ON ritsa.datos_fiscales;
CREATE TRIGGER datos_fiscales_set_updated_at BEFORE UPDATE ON ritsa.datos_fiscales
    FOR EACH ROW EXECUTE FUNCTION ritsa.set_updated_at();

-- ── Aprobación de recursos y permiso de aprobador ───────────────────────
-- Cada recurso tiene un estado de revisión (por defecto pendiente). Lo
-- cambia un usuario del portal con puede_aprobar o, en su nombre, un admin
-- del tenant. Ese mismo permiso es el que aprueba/pide cambios en
-- publicaciones. observaciones es obligatoria para "aprobado con
-- observaciones" y "no aprobado" (lo exige el resolver).
DO $$ BEGIN
    CREATE TYPE ritsa.estado_recurso AS ENUM ('pendiente', 'aprobado', 'aprobado_con_observaciones', 'no_aprobado');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

ALTER TABLE ritsa.recursos ADD COLUMN IF NOT EXISTS estado ritsa.estado_recurso NOT NULL DEFAULT 'pendiente';
ALTER TABLE ritsa.recursos ADD COLUMN IF NOT EXISTS estado_observaciones TEXT;
ALTER TABLE ritsa.recursos ADD COLUMN IF NOT EXISTS estado_por TEXT;
ALTER TABLE ritsa.recursos ADD COLUMN IF NOT EXISTS estado_en TIMESTAMPTZ;
CREATE INDEX IF NOT EXISTS recursos_cliente_estado_idx ON ritsa.recursos (cliente_id, estado);

-- Permiso de aprobador para usuarios del portal (en el equipo no aplica:
-- ahí aprueba el admin del tenant). Al crear la columna por primera vez,
-- los accesos que YA existían conservan lo que podían hacer (aprobar);
-- los nuevos nacen sin el permiso.
DO $$ BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM information_schema.columns
         WHERE table_schema = 'ritsa' AND table_name = 'usuarios' AND column_name = 'puede_aprobar'
    ) THEN
        ALTER TABLE ritsa.usuarios ADD COLUMN puede_aprobar BOOLEAN NOT NULL DEFAULT false;
        -- FORCE RLS sin app.tenant_id fijado dejaría el UPDATE en 0 filas:
        -- se quita un momento (la migración es la dueña) y el bloque de
        -- RLS de abajo lo vuelve a forzar.
        ALTER TABLE ritsa.usuarios NO FORCE ROW LEVEL SECURITY;
        UPDATE ritsa.usuarios SET puede_aprobar = true WHERE cliente_id IS NOT NULL;
        ALTER TABLE ritsa.usuarios FORCE ROW LEVEL SECURITY;
    END IF;
END $$;

-- ── Log de actividad (auditoría) ────────────────────────────────────────
-- Quién hizo qué y cuándo sobre los datos del tenant/cliente. Lo escribe
-- registrarActividad (infra/lambda/graphql/core.ts) DENTRO de la misma
-- transacción del cambio: si el cambio se revierte, el log también.
-- Append-only para el rol de la app: solo hay políticas SELECT e INSERT
-- (sin UPDATE/DELETE) y la migración además revoca UPDATE/DELETE.
-- cliente_id SIN FK: el historial sobrevive aunque se elimine el cliente.
-- visible_cliente: el portal solo ve eventos de SU cliente marcados como
-- visibles (recursos, calendario, contenido, datos fiscales); lo interno
-- (fee, notas, cuentas, accesos) queda solo para el equipo.
CREATE TABLE IF NOT EXISTS ritsa.actividad (
    id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id         UUID NOT NULL REFERENCES ritsa.tenants(id) ON DELETE CASCADE,
    cliente_id        UUID,
    actor_usuario_id  UUID,
    actor_nombre      TEXT NOT NULL,
    actor_email       TEXT,
    actor_tipo        ritsa.autor_tipo NOT NULL,
    accion            TEXT NOT NULL,
    entidad           TEXT NOT NULL,
    entidad_id        UUID,
    descripcion       TEXT NOT NULL,
    detalle           JSONB,
    visible_cliente   BOOLEAN NOT NULL DEFAULT true,
    created_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS actividad_tenant_fecha_idx ON ritsa.actividad (tenant_id, created_at DESC);
CREATE INDEX IF NOT EXISTS actividad_cliente_fecha_idx ON ritsa.actividad (cliente_id, created_at DESC) WHERE cliente_id IS NOT NULL;

ALTER TABLE ritsa.actividad ENABLE ROW LEVEL SECURITY;
ALTER TABLE ritsa.actividad FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS actividad_select ON ritsa.actividad;
CREATE POLICY actividad_select ON ritsa.actividad FOR SELECT
    USING (tenant_id = ritsa.current_tenant()
           AND (ritsa.current_cliente() IS NULL
                OR (cliente_id = ritsa.current_cliente() AND visible_cliente)));
DROP POLICY IF EXISTS actividad_insert ON ritsa.actividad;
CREATE POLICY actividad_insert ON ritsa.actividad FOR INSERT
    WITH CHECK (tenant_id = ritsa.current_tenant()
                AND (ritsa.current_cliente() IS NULL OR cliente_id = ritsa.current_cliente()));

-- ── Row-Level Security ──────────────────────────────────────────────────
-- Dos niveles:
--   1. tenant: tenant_id = app.tenant_id (siempre).
--   2. cliente: si la request es de un usuario del portal, además se fija
--      app.cliente_id y solo ve filas de ese cliente. Para el equipo
--      app.cliente_id queda vacío y ve todo el tenant.
-- FORCE para que aplique incluso si algún día el rol de la app es dueño.
DO $$
DECLARE
    r RECORD;
BEGIN
    FOR r IN
        SELECT * FROM (VALUES
            ('usuarios',                'cliente_id'),
            ('clientes',                'id'),
            ('cuentas_sociales',        'cliente_id'),
            ('recurso_carpetas',        'cliente_id'),
            ('recursos',                'cliente_id'),
            ('publicaciones',           'cliente_id'),
            ('publicacion_archivos',    'cliente_id'),
            ('publicacion_comentarios', 'cliente_id'),
            ('publicacion_recursos',    'cliente_id'),
            ('datos_fiscales',          'cliente_id')
        ) AS t(tabla, col_cliente)
    LOOP
        EXECUTE format('ALTER TABLE ritsa.%I ENABLE ROW LEVEL SECURITY', r.tabla);
        EXECUTE format('ALTER TABLE ritsa.%I FORCE ROW LEVEL SECURITY', r.tabla);
        EXECUTE format('DROP POLICY IF EXISTS tenant_isolation ON ritsa.%I', r.tabla);
        EXECUTE format(
            'CREATE POLICY tenant_isolation ON ritsa.%I
                USING (tenant_id = ritsa.current_tenant()
                       AND (ritsa.current_cliente() IS NULL OR %I = ritsa.current_cliente()))
                WITH CHECK (tenant_id = ritsa.current_tenant()
                       AND (ritsa.current_cliente() IS NULL OR %I = ritsa.current_cliente()))',
            r.tabla, r.col_cliente, r.col_cliente
        );
    END LOOP;
END $$;
