import type { PoolClient } from 'pg';
import { getPool } from './db';

export const GROUP_PLATFORM_ADMIN = process.env.GROUP_PLATFORM_ADMIN || 'platform_admin';
export const GROUP_TENANT_ADMIN = process.env.GROUP_TENANT_ADMIN || 'tenant_admin';

// Contexto que arma /api/graphql en Next.js DESPUÉS de verificar el id
// token. tenantId sale del claim inmutable custom:tenant_id; solo un
// platform_admin puede llegar con otro tenantId (el que eligió en el admin).
export interface ResolverContext {
  sub?: string;
  email?: string;
  groups?: string[];
  tenantId?: string | null;
}

export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const esUuid = (v: unknown): v is string => typeof v === 'string' && UUID_RE.test(v);

// ── Guards ──────────────────────────────────────────────────────────────
export function requireAuth(ctx: ResolverContext | undefined): asserts ctx is ResolverContext & { sub: string } {
  if (!ctx?.sub) throw new Error('Sesión inválida');
}

export function esPlatformAdmin(ctx: ResolverContext | undefined) {
  return !!ctx?.groups?.includes(GROUP_PLATFORM_ADMIN);
}

export function esTenantAdmin(ctx: ResolverContext | undefined) {
  return esPlatformAdmin(ctx) || !!ctx?.groups?.includes(GROUP_TENANT_ADMIN);
}

export function requirePlatformAdmin(ctx: ResolverContext | undefined) {
  requireAuth(ctx);
  if (!esPlatformAdmin(ctx)) throw new Error('Esta acción requiere el rol platform_admin');
}

export function requireTenantAdmin(ctx: ResolverContext | undefined) {
  requireAuth(ctx);
  if (!esTenantAdmin(ctx)) throw new Error('Esta acción requiere ser administrador del tenant');
}

// Quién hace la request, resuelto contra la base dentro de withTenant.
//  - equipo: platform_admin o usuario del tenant sin cliente_id.
//  - cliente: usuario del PORTAL (usuarios.cliente_id NOT NULL). Solo puede
//    entrar a resolvers marcados { portal: true } y RLS lo limita a su cliente.
export interface Actor {
  tipo: 'equipo' | 'cliente';
  usuarioId: string | null;
  nombre: string;
  email: string | null;
  clienteId: string | null;
  // usuario del portal con permiso de aprobador (recursos y publicaciones)
  puedeAprobar: boolean;
}

interface OpcionesTenant {
  // el resolver acepta usuarios del portal (por defecto NO: todo lo del
  // equipo queda cerrado para ellos aunque conozcan la query)
  portal?: boolean;
}

// ── Transacción con tenant fijado (RLS) ─────────────────────────────────
// Toda query sobre tablas de negocio pasa por aquí: abre BEGIN, valida el
// tenant, fija app.tenant_id (y app.cliente_id para el portal) con
// set_config(..., true) y deja que las políticas de RLS filtren. Si un
// resolver olvida un WHERE, igual no puede tocar datos de otro tenant/cliente.
export async function withTenant<T>(
  ctx: ResolverContext | undefined,
  fn: (client: PoolClient, tenantId: string, actor: Actor) => Promise<T>,
  opciones: OpcionesTenant = {}
): Promise<T> {
  requireAuth(ctx);
  const tenantId = ctx.tenantId;
  if (!esUuid(tenantId)) {
    throw new Error(
      esPlatformAdmin(ctx) ? 'Selecciona un tenant para continuar' : 'Tu usuario no tiene un tenant asignado'
    );
  }

  const pool = await getPool();
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const tenant = await client.query<{ activo: boolean }>('SELECT activo FROM tenants WHERE id = $1', [tenantId]);
    if (tenant.rowCount === 0) throw new Error('Tenant no encontrado');
    if (!tenant.rows[0].activo && !esPlatformAdmin(ctx)) throw new Error('Este tenant está desactivado');

    await client.query(`SELECT set_config('app.tenant_id', $1, true)`, [tenantId]);

    // un token sigue vivo hasta 8h aunque se desactive al usuario en
    // Cognito: se corta aquí también contra el espejo en la base
    const yo = await client.query<{
      id: string;
      nombre: string;
      activo: boolean;
      cliente_id: string | null;
      puede_aprobar: boolean;
    }>(
      'SELECT id, nombre, activo, cliente_id, puede_aprobar FROM usuarios WHERE cognito_sub = $1',
      [ctx.sub]
    );
    const fila = yo.rows[0];
    if (!esPlatformAdmin(ctx) && (!fila || !fila.activo)) {
      throw new Error('Tu usuario está desactivado en este tenant');
    }

    const actor: Actor = fila
      ? {
          tipo: fila.cliente_id ? 'cliente' : 'equipo',
          usuarioId: fila.id,
          nombre: fila.nombre,
          email: ctx.email ?? null,
          clienteId: fila.cliente_id,
          puedeAprobar: !!fila.cliente_id && fila.puede_aprobar,
        }
      : {
          tipo: 'equipo',
          usuarioId: null,
          nombre: ctx.email || 'Equipo',
          email: ctx.email ?? null,
          clienteId: null,
          puedeAprobar: false,
        };

    if (actor.clienteId) {
      if (!opciones.portal) throw new Error('No tienes acceso a esta sección');
      await client.query(`SELECT set_config('app.cliente_id', $1, true)`, [actor.clienteId]);
    }

    const result = await fn(client, tenantId, actor);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw traducirErrorPg(err);
  } finally {
    client.release();
  }
}

// operaciones globales (tenants) sin tenant fijado
export async function withGlobal<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
  const pool = await getPool();
  const client = await pool.connect();
  try {
    return await fn(client);
  } catch (err) {
    throw traducirErrorPg(err);
  } finally {
    client.release();
  }
}

export function traducirErrorPg(err: unknown): unknown {
  const e = err as { code?: string; constraint?: string; message?: string };
  if (e?.code === '23505') {
    const mensajes: Record<string, string> = {
      tenants_slug_unique: 'Ya existe un tenant con ese slug',
      clientes_tenant_nombre_unique: 'Ya existe un cliente con ese nombre',
      usuarios_tenant_email_unique: 'Ese email ya es parte del equipo',
      cuentas_sociales_cliente_plataforma_handle_unique: 'Ese cliente ya tiene esa cuenta en esa plataforma',
      recurso_carpetas_nombre_unique: 'Ya existe una carpeta con ese nombre aquí',
    };
    return new Error(mensajes[e.constraint || ''] || 'Registro duplicado');
  }
  if (e?.code === '23503') return new Error('Referencia inválida (registro relacionado no existe en este tenant)');
  if (e?.code === '23514') {
    if (e.constraint === 'tenants_slug_formato') return new Error('Slug inválido: solo minúsculas, números y guiones');
    if (e.constraint === 'recurso_carpetas_sin_ciclos') return new Error('No puedes mover una carpeta dentro de sí misma');
    if (e.constraint === 'recurso_carpetas_padre_cliente') return new Error('La carpeta destino no pertenece a este cliente');
    return new Error('Valor fuera de rango');
  }
  if (e?.code === '22P02') return new Error('Valor con formato inválido');
  return err;
}

// ── UPDATE parcial ──────────────────────────────────────────────────────
// hasOwnProperty, no truthiness: permite limpiar a null y mandar false/0.
export function construirSets(input: Record<string, unknown>, columnas: Record<string, string>, offset = 1) {
  const sets: string[] = [];
  const values: unknown[] = [];
  for (const [campo, columna] of Object.entries(columnas)) {
    if (Object.prototype.hasOwnProperty.call(input, campo)) {
      values.push(input[campo] === '' ? null : input[campo]);
      sets.push(`${columna} = $${offset + values.length - 1}`);
    }
  }
  return { sets, values };
}


// ── Log de actividad ────────────────────────────────────────────────────
// Se llama DENTRO de withTenant con el mismo client: el registro queda en
// la misma transacción que el cambio (si algo falla, no queda log falso).
export interface EventoActividad {
  clienteId: string | null;
  accion: string; // ej. 'recurso.subido', 'publicacion.actualizada'
  entidad: string; // ej. 'recurso', 'publicacion'
  entidadId?: string | null;
  descripcion: string; // texto legible: 'Subió "foto.jpg" a Recursos'
  detalle?: Record<string, unknown> | null;
  // false = solo el equipo lo ve (datos internos: fee, notas, accesos…)
  visibleCliente?: boolean;
}

export async function registrarActividad(c: PoolClient, tenantId: string, actor: Actor, ev: EventoActividad) {
  await c.query(
    `INSERT INTO actividad
       (tenant_id, cliente_id, actor_usuario_id, actor_nombre, actor_email, actor_tipo,
        accion, entidad, entidad_id, descripcion, detalle, visible_cliente)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
    [
      tenantId,
      ev.clienteId,
      actor.usuarioId,
      actor.nombre,
      actor.email,
      actor.tipo,
      ev.accion,
      ev.entidad,
      ev.entidadId ?? null,
      ev.descripcion.slice(0, 1000),
      ev.detalle ? JSON.stringify(ev.detalle) : null,
      ev.visibleCliente ?? true,
    ]
  );
}

export interface Cambio {
  campo: string;
  de: unknown;
  a: unknown;
}

// compara una fila antes/después (columnas de la base) y devuelve solo lo
// que cambió, con etiqueta legible. Normaliza fechas/números a texto.
export function diferencias(
  antes: Record<string, unknown> | null | undefined,
  despues: Record<string, unknown> | null | undefined,
  etiquetas: Record<string, string>
): Cambio[] {
  const norm = (v: unknown) => {
    if (v === undefined || v === null || v === '') return null;
    if (v instanceof Date) return v.toISOString().slice(0, 10);
    if (Array.isArray(v)) return v.join(', ');
    return String(v);
  };
  const cambios: Cambio[] = [];
  for (const [columna, etiqueta] of Object.entries(etiquetas)) {
    const de = norm(antes?.[columna]);
    const a = norm(despues?.[columna]);
    if (de !== a) cambios.push({ campo: etiqueta, de, a });
  }
  return cambios;
}

// Quién aprueba (recursos y publicaciones): en el portal, solo usuarios con
// permiso de aprobador; en el equipo, el admin del tenant (en nombre del
// cliente). Lanza error si no puede.
export function requireAprobador(ctx: ResolverContext | undefined, actor: Actor) {
  if (actor.tipo === 'cliente') {
    if (!actor.puedeAprobar) throw new Error('Tu usuario no tiene permiso de aprobador. Pídeselo al equipo.');
    return;
  }
  if (!esTenantAdmin(ctx)) throw new Error('Solo el aprobador del cliente (o un admin en su nombre) puede aprobar');
}
