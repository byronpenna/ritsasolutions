import type { PoolClient } from 'pg';
import {
  GROUP_TENANT_ADMIN,
  construirSets,
  diferencias,
  esPlatformAdmin,
  esTenantAdmin,
  esUuid,
  requireAuth,
  requirePlatformAdmin,
  requireTenantAdmin,
  withGlobal,
  withTenant,
  registrarActividad,
  type ResolverContext,
} from './core';
import { portalResolvers } from './portal';
import { fiscalResolvers } from './fiscal';
import { actividadResolvers } from './actividad';
import {
  CognitoIdentityProviderClient,
  AdminCreateUserCommand,
  AdminAddUserToGroupCommand,
  AdminRemoveUserFromGroupCommand,
  AdminDisableUserCommand,
  AdminEnableUserCommand,
} from '@aws-sdk/client-cognito-identity-provider';

const cognito = new CognitoIdentityProviderClient({});
const USER_POOL_ID = process.env.USER_POOL_ID!;

const COLUMNAS_CLIENTE: Record<string, string> = {
  nombre: 'nombre',
  razonSocial: 'razon_social',
  industria: 'industria',
  contactoNombre: 'contacto_nombre',
  contactoEmail: 'contacto_email',
  contactoTelefono: 'contacto_telefono',
  sitioWeb: 'sitio_web',
  estado: 'estado',
  plan: 'plan',
  feeMensual: 'fee_mensual',
  moneda: 'moneda',
  fechaInicio: 'fecha_inicio',
  responsableId: 'responsable_id',
  notas: 'notas',
};

// columna → etiqueta para el log de actividad
const ETIQUETAS_CLIENTE: Record<string, string> = {
  nombre: 'Nombre',
  razon_social: 'Razón social',
  industria: 'Industria',
  contacto_nombre: 'Contacto',
  contacto_email: 'Email de contacto',
  contacto_telefono: 'Teléfono de contacto',
  sitio_web: 'Sitio web',
  estado: 'Estado',
  plan: 'Plan',
  fee_mensual: 'Fee mensual',
  moneda: 'Moneda',
  fecha_inicio: 'Fecha de inicio',
  responsable_id: 'Responsable',
  notas: 'Notas',
};

const ETIQUETAS_CUENTA: Record<string, string> = {
  plataforma: 'Plataforma',
  handle: 'Usuario',
  url: 'URL',
  seguidores: 'Seguidores',
  estado: 'Estado',
  acceso_notas: 'Notas de acceso',
};

const ETIQUETAS_USUARIO: Record<string, string> = {
  nombre: 'Nombre',
  rol: 'Rol',
  activo: 'Activo',
  puede_aprobar: 'Aprobador',
};

const COLUMNAS_CUENTA: Record<string, string> = {
  plataforma: 'plataforma',
  handle: 'handle',
  url: 'url',
  seguidores: 'seguidores',
  estado: 'estado',
  accesoNotas: 'acceso_notas',
};

// ── Shapers ─────────────────────────────────────────────────────────────
interface TenantRow {
  id: string;
  slug: string;
  nombre: string;
  activo: boolean;
  created_at: Date;
}
export const shapeTenant = (r: TenantRow) => ({
  id: r.id,
  slug: r.slug,
  nombre: r.nombre,
  activo: r.activo,
  createdAt: r.created_at.toISOString(),
});

export interface UsuarioRow {
  id: string;
  email: string;
  nombre: string;
  rol: string;
  activo: boolean;
  cognito_sub: string | null;
  cliente_id?: string | null;
  puede_aprobar?: boolean;
  created_at: Date;
}
export const shapeUsuario = (r: UsuarioRow) => ({
  id: r.id,
  email: r.email,
  nombre: r.nombre,
  rol: r.rol,
  activo: r.activo,
  clienteId: r.cliente_id ?? null,
  puedeAprobar: !!r.cliente_id && !!r.puede_aprobar,
  createdAt: new Date(r.created_at).toISOString(),
});

interface CuentaRow {
  id: string;
  cliente_id: string;
  plataforma: string;
  handle: string;
  url: string | null;
  seguidores: number | null;
  estado: string;
  acceso_notas: string | null;
  updated_at: Date | string;
}
const shapeCuenta = (r: CuentaRow) => ({
  id: r.id,
  clienteId: r.cliente_id,
  plataforma: r.plataforma,
  handle: r.handle,
  url: r.url,
  seguidores: r.seguidores,
  estado: r.estado,
  accesoNotas: r.acceso_notas,
  updatedAt: new Date(r.updated_at).toISOString(),
});

interface ClienteRow {
  id: string;
  nombre: string;
  razon_social: string | null;
  industria: string | null;
  contacto_nombre: string | null;
  contacto_email: string | null;
  contacto_telefono: string | null;
  sitio_web: string | null;
  estado: string;
  plan: string | null;
  fee_mensual: string;
  moneda: string;
  fecha_inicio: string | null;
  notas: string | null;
  created_at: Date;
  updated_at: Date;
  responsable: UsuarioRow | null;
  cuentas: CuentaRow[];
}
const shapeCliente = (r: ClienteRow) => ({
  id: r.id,
  nombre: r.nombre,
  razonSocial: r.razon_social,
  industria: r.industria,
  contactoNombre: r.contacto_nombre,
  contactoEmail: r.contacto_email,
  contactoTelefono: r.contacto_telefono,
  sitioWeb: r.sitio_web,
  estado: r.estado,
  plan: r.plan,
  feeMensual: Number(r.fee_mensual),
  moneda: r.moneda,
  fechaInicio: r.fecha_inicio,
  notas: r.notas,
  createdAt: r.created_at.toISOString(),
  updatedAt: r.updated_at.toISOString(),
  responsable: r.responsable
    ? shapeUsuario({ ...r.responsable, created_at: new Date(r.responsable.created_at) })
    : null,
  cuentasSociales: (r.cuentas || []).map(shapeCuenta),
});

// cliente + responsable + cuentas en una sola consulta (RLS filtra todo)
const SELECT_CLIENTE = `
  SELECT c.*,
         CASE WHEN u.id IS NULL THEN NULL ELSE to_jsonb(u) END AS responsable,
         COALESCE(
           (SELECT json_agg(cs ORDER BY cs.plataforma, cs.handle)
              FROM cuentas_sociales cs WHERE cs.cliente_id = c.id),
           '[]'
         ) AS cuentas
    FROM clientes c
    LEFT JOIN usuarios u ON u.id = c.responsable_id
`;

async function cargarCliente(client: PoolClient, id: string) {
  const res = await client.query<ClienteRow>(`${SELECT_CLIENTE} WHERE c.id = $1`, [id]);
  return res.rows[0] ? shapeCliente(res.rows[0]) : null;
}

function requireId(id: unknown): string {
  if (!esUuid(id)) throw new Error('ID inválido');
  return id;
}

// ── Resolvers ───────────────────────────────────────────────────────────
type Args = Record<string, any>;

export const rootValue = {
  ...portalResolvers,
  ...fiscalResolvers,
  ...actividadResolvers,

  // ── Sesión
  yo: async (_: Args, ctx: ResolverContext) => {
    requireAuth(ctx);
    let tenant = null;
    if (esUuid(ctx.tenantId)) {
      tenant = await withGlobal(async (c) => {
        const r = await c.query<TenantRow>('SELECT * FROM tenants WHERE id = $1', [ctx.tenantId]);
        return r.rows[0] ? shapeTenant(r.rows[0]) : null;
      });
    }
    // usuario del portal: se resuelve contra la base (usuarios.cliente_id)
    let cliente: { id: string; nombre: string } | null = null;
    let puedeAprobar = false;
    if (tenant) {
      cliente = await withTenant(
        ctx,
        async (c, _t, actor) => {
          if (!actor.clienteId) return null;
          puedeAprobar = actor.puedeAprobar;
          const r = await c.query<{ id: string; nombre: string }>('SELECT id, nombre FROM clientes WHERE id = $1', [
            actor.clienteId,
          ]);
          return r.rows[0] ?? null;
        },
        { portal: true }
      );
    }
    return {
      sub: ctx.sub,
      email: ctx.email ?? null,
      groups: ctx.groups ?? [],
      esPlatformAdmin: esPlatformAdmin(ctx),
      esTenantAdmin: !cliente && esTenantAdmin(ctx),
      esCliente: !!cliente,
      // portal: permiso de aprobador; equipo: el admin del tenant aprueba
      puedeAprobar: cliente ? puedeAprobar : esTenantAdmin(ctx),
      cliente,
      tenant,
    };
  },

  // ── Tenants (solo platform_admin)
  tenants: async (_: Args, ctx: ResolverContext) => {
    requirePlatformAdmin(ctx);
    return withGlobal(async (c) => {
      const r = await c.query<TenantRow>('SELECT * FROM tenants ORDER BY nombre');
      return r.rows.map(shapeTenant);
    });
  },

  crearTenant: async ({ slug, nombre }: Args, ctx: ResolverContext) => {
    requirePlatformAdmin(ctx);
    if (!String(nombre).trim()) throw new Error('El nombre es obligatorio');
    return withGlobal(async (c) => {
      const r = await c.query<TenantRow>('INSERT INTO tenants (slug, nombre) VALUES ($1, $2) RETURNING *', [
        String(slug).trim().toLowerCase(),
        String(nombre).trim(),
      ]);
      return shapeTenant(r.rows[0]);
    });
  },

  actualizarTenant: async (args: Args, ctx: ResolverContext) => {
    requirePlatformAdmin(ctx);
    const id = requireId(args.id);
    const { sets, values } = construirSets(args, { nombre: 'nombre', activo: 'activo' }, 2);
    return withGlobal(async (c) => {
      const r = sets.length
        ? await c.query<TenantRow>(`UPDATE tenants SET ${sets.join(', ')} WHERE id = $1 RETURNING *`, [id, ...values])
        : await c.query<TenantRow>('SELECT * FROM tenants WHERE id = $1', [id]);
      if (!r.rows[0]) throw new Error('Tenant no encontrado');
      return shapeTenant(r.rows[0]);
    });
  },

  // ── Dashboard
  resumen: async (_: Args, ctx: ResolverContext) =>
    withTenant(ctx, async (c) => {
      const totales = await c.query<{
        total_clientes: number;
        clientes_activos: number;
        ingreso_mensual: string;
      }>(`
        SELECT count(*)::int AS total_clientes,
               count(*) FILTER (WHERE estado = 'activo')::int AS clientes_activos,
               COALESCE(sum(fee_mensual) FILTER (WHERE estado = 'activo'), 0) AS ingreso_mensual
          FROM clientes
      `);
      const cuentas = await c.query<{ total: number; pendientes: number }>(`
        SELECT count(*)::int AS total,
               count(*) FILTER (WHERE estado IN ('pendiente_acceso', 'desconectada'))::int AS pendientes
          FROM cuentas_sociales WHERE estado <> 'archivada'
      `);
      const porPlataforma = await c.query<{ plataforma: string; cuentas: number }>(`
        SELECT plataforma, count(*)::int AS cuentas
          FROM cuentas_sociales WHERE estado <> 'archivada'
         GROUP BY plataforma ORDER BY cuentas DESC
      `);
      const porEstado = await c.query<{ estado: string; clientes: number }>(`
        SELECT estado, count(*)::int AS clientes FROM clientes GROUP BY estado ORDER BY estado
      `);
      const t = totales.rows[0];
      return {
        totalClientes: t.total_clientes,
        clientesActivos: t.clientes_activos,
        ingresoMensual: Number(t.ingreso_mensual),
        totalCuentas: cuentas.rows[0].total,
        cuentasPendientes: cuentas.rows[0].pendientes,
        porPlataforma: porPlataforma.rows,
        porEstado: porEstado.rows,
      };
    }),

  // ── Clientes
  clientes: async ({ estado, busqueda }: Args, ctx: ResolverContext) =>
    withTenant(ctx, async (c) => {
      const where: string[] = [];
      const values: unknown[] = [];
      if (estado) {
        values.push(estado);
        where.push(`c.estado = $${values.length}`);
      }
      if (busqueda && String(busqueda).trim()) {
        values.push(`%${String(busqueda).trim()}%`);
        where.push(`(c.nombre ILIKE $${values.length} OR c.industria ILIKE $${values.length}
                     OR c.contacto_nombre ILIKE $${values.length})`);
      }
      const r = await c.query<ClienteRow>(
        `${SELECT_CLIENTE} ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY c.nombre`,
        values
      );
      return r.rows.map(shapeCliente);
    }),

  cliente: async ({ id }: Args, ctx: ResolverContext) =>
    withTenant(ctx, async (c) => cargarCliente(c, requireId(id))),

  crearCliente: async ({ input }: Args, ctx: ResolverContext) =>
    withTenant(ctx, async (c, tenantId, actor) => {
      if (!input?.nombre || !String(input.nombre).trim()) throw new Error('El nombre del cliente es obligatorio');
      if (input.responsableId) requireId(input.responsableId);
      const { sets, values } = construirSets(input, COLUMNAS_CLIENTE, 2);
      const columnas = sets.map((s) => s.split(' = ')[0]);
      const r = await c.query<{ id: string }>(
        `INSERT INTO clientes (tenant_id, ${columnas.join(', ')})
         VALUES ($1, ${columnas.map((_, i) => `$${i + 2}`).join(', ')}) RETURNING id`,
        [tenantId, ...values]
      );
      await registrarActividad(c, tenantId, actor, {
        clienteId: r.rows[0].id,
        accion: 'cliente.creado',
        entidad: 'cliente',
        entidadId: r.rows[0].id,
        descripcion: `Creó el cliente "${String(input.nombre).trim()}"`,
        visibleCliente: false,
      });
      return cargarCliente(c, r.rows[0].id);
    }),

  actualizarCliente: async ({ id, input }: Args, ctx: ResolverContext) =>
    withTenant(ctx, async (c, tenantId, actor) => {
      const clienteId = requireId(id);
      if (input?.responsableId) requireId(input.responsableId);
      if (Object.prototype.hasOwnProperty.call(input, 'nombre') && !String(input.nombre ?? '').trim()) {
        throw new Error('El nombre del cliente es obligatorio');
      }
      const { sets, values } = construirSets(input, COLUMNAS_CLIENTE, 2);
      if (sets.length) {
        const antes = await c.query('SELECT * FROM clientes WHERE id = $1', [clienteId]);
        const r = await c.query(`UPDATE clientes SET ${sets.join(', ')} WHERE id = $1 RETURNING *`, [clienteId, ...values]);
        if (r.rowCount === 0) throw new Error('Cliente no encontrado');
        const cambios = diferencias(antes.rows[0], r.rows[0], ETIQUETAS_CLIENTE);
        if (cambios.length) {
          await registrarActividad(c, tenantId, actor, {
            clienteId,
            accion: 'cliente.actualizado',
            entidad: 'cliente',
            entidadId: clienteId,
            descripcion: `Editó los datos del cliente "${r.rows[0].nombre}" (${cambios.map((x) => x.campo).join(', ')})`,
            detalle: { cambios },
            visibleCliente: false,
          });
        }
      }
      const cliente = await cargarCliente(c, clienteId);
      if (!cliente) throw new Error('Cliente no encontrado');
      return cliente;
    }),

  eliminarCliente: async ({ id }: Args, ctx: ResolverContext) => {
    requireTenantAdmin(ctx);
    return withTenant(ctx, async (c, tenantId, actor) => {
      const r = await c.query<{ nombre: string }>('DELETE FROM clientes WHERE id = $1 RETURNING nombre', [requireId(id)]);
      if (r.rows[0]) {
        await registrarActividad(c, tenantId, actor, {
          clienteId: id,
          accion: 'cliente.eliminado',
          entidad: 'cliente',
          entidadId: id,
          descripcion: `Eliminó el cliente "${r.rows[0].nombre}"`,
          visibleCliente: false,
        });
      }
      return (r.rowCount ?? 0) > 0;
    });
  },

  // ── Cuentas sociales
  crearCuentaSocial: async ({ clienteId, input }: Args, ctx: ResolverContext) =>
    withTenant(ctx, async (c, tenantId, actor) => {
      if (!input?.plataforma) throw new Error('La plataforma es obligatoria');
      if (!input?.handle || !String(input.handle).trim()) throw new Error('El usuario/handle es obligatorio');
      const { sets, values } = construirSets(input, COLUMNAS_CUENTA, 3);
      const columnas = sets.map((s) => s.split(' = ')[0]);
      const r = await c.query<CuentaRow>(
        `INSERT INTO cuentas_sociales (tenant_id, cliente_id, ${columnas.join(', ')})
         VALUES ($1, $2, ${columnas.map((_, i) => `$${i + 3}`).join(', ')}) RETURNING *`,
        [tenantId, requireId(clienteId), ...values]
      );
      const cuenta = r.rows[0];
      await registrarActividad(c, tenantId, actor, {
        clienteId: cuenta.cliente_id,
        accion: 'cuenta_social.creada',
        entidad: 'cuenta_social',
        entidadId: cuenta.id,
        descripcion: `Agregó la cuenta ${cuenta.plataforma} @${cuenta.handle}`,
        visibleCliente: false,
      });
      return shapeCuenta(cuenta);
    }),

  actualizarCuentaSocial: async ({ id, input }: Args, ctx: ResolverContext) =>
    withTenant(ctx, async (c, tenantId, actor) => {
      const cuentaId = requireId(id);
      const { sets, values } = construirSets(input, COLUMNAS_CUENTA, 2);
      const antes = await c.query<CuentaRow>('SELECT * FROM cuentas_sociales WHERE id = $1', [cuentaId]);
      const r = sets.length
        ? await c.query<CuentaRow>(`UPDATE cuentas_sociales SET ${sets.join(', ')} WHERE id = $1 RETURNING *`, [
            cuentaId,
            ...values,
          ])
        : await c.query<CuentaRow>('SELECT * FROM cuentas_sociales WHERE id = $1', [cuentaId]);
      if (!r.rows[0]) throw new Error('Cuenta no encontrada');
      const cambios = diferencias(
        antes.rows[0] as unknown as Record<string, unknown>,
        r.rows[0] as unknown as Record<string, unknown>,
        ETIQUETAS_CUENTA
      );
      if (cambios.length) {
        await registrarActividad(c, tenantId, actor, {
          clienteId: r.rows[0].cliente_id,
          accion: 'cuenta_social.actualizada',
          entidad: 'cuenta_social',
          entidadId: cuentaId,
          descripcion: `Editó la cuenta ${r.rows[0].plataforma} @${r.rows[0].handle} (${cambios.map((x) => x.campo).join(', ')})`,
          detalle: { cambios },
          visibleCliente: false,
        });
      }
      return shapeCuenta(r.rows[0]);
    }),

  eliminarCuentaSocial: async ({ id }: Args, ctx: ResolverContext) =>
    withTenant(ctx, async (c, tenantId, actor) => {
      const r = await c.query<CuentaRow>('DELETE FROM cuentas_sociales WHERE id = $1 RETURNING *', [requireId(id)]);
      const cuenta = r.rows[0];
      if (cuenta) {
        await registrarActividad(c, tenantId, actor, {
          clienteId: cuenta.cliente_id,
          accion: 'cuenta_social.eliminada',
          entidad: 'cuenta_social',
          entidadId: cuenta.id,
          descripcion: `Eliminó la cuenta ${cuenta.plataforma} @${cuenta.handle}`,
          visibleCliente: false,
        });
      }
      return (r.rowCount ?? 0) > 0;
    }),

  // ── Equipo del tenant
  usuarios: async (_: Args, ctx: ResolverContext) =>
    withTenant(ctx, async (c) => {
      const r = await c.query<UsuarioRow>('SELECT * FROM usuarios WHERE cliente_id IS NULL ORDER BY activo DESC, nombre');
      return r.rows.map(shapeUsuario);
    }),

  // Crea el usuario en Cognito con custom:tenant_id = tenant actual (Cognito
  // le manda el correo con contraseña temporal) y su espejo en la base. Todo
  // dentro de la transacción: si Cognito falla, no queda la fila huérfana.
  invitarUsuario: async ({ email, nombre, rol }: Args, ctx: ResolverContext) => {
    requireTenantAdmin(ctx);
    return withTenant(ctx, async (c, tenantId, actor) => {
      const emailNorm = String(email).trim().toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailNorm)) throw new Error('Email inválido');
      if (!String(nombre).trim()) throw new Error('El nombre es obligatorio');

      const ins = await c.query<UsuarioRow>(
        'INSERT INTO usuarios (tenant_id, email, nombre, rol) VALUES ($1, $2, $3, $4) RETURNING *',
        [tenantId, emailNorm, String(nombre).trim(), rol]
      );

      let sub: string | undefined;
      try {
        const res = await cognito.send(
          new AdminCreateUserCommand({
            UserPoolId: USER_POOL_ID,
            Username: emailNorm,
            DesiredDeliveryMediums: ['EMAIL'],
            UserAttributes: [
              { Name: 'email', Value: emailNorm },
              { Name: 'email_verified', Value: 'true' },
              { Name: 'name', Value: String(nombre).trim() },
              { Name: 'custom:tenant_id', Value: tenantId },
            ],
          })
        );
        sub = res.User?.Attributes?.find((a) => a.Name === 'sub')?.Value;
      } catch (err) {
        if ((err as { name?: string }).name === 'UsernameExistsException') {
          throw new Error('Ese email ya tiene una cuenta (posiblemente en otro tenant)');
        }
        throw err;
      }
      if (!sub) throw new Error('Cognito no devolvió el identificador del usuario');

      if (rol === 'admin') {
        await cognito.send(
          new AdminAddUserToGroupCommand({ UserPoolId: USER_POOL_ID, Username: sub, GroupName: GROUP_TENANT_ADMIN })
        );
      }

      const upd = await c.query<UsuarioRow>('UPDATE usuarios SET cognito_sub = $2 WHERE id = $1 RETURNING *', [
        ins.rows[0].id,
        sub,
      ]);
      await registrarActividad(c, tenantId, actor, {
        clienteId: null,
        accion: 'usuario.invitado',
        entidad: 'usuario',
        entidadId: upd.rows[0].id,
        descripcion: `Invitó a ${emailNorm} al equipo como ${rol}`,
        visibleCliente: false,
      });
      return shapeUsuario(upd.rows[0]);
    });
  },

  actualizarUsuario: async (args: Args, ctx: ResolverContext) => {
    requireTenantAdmin(ctx);
    return withTenant(ctx, async (c, tenantId, actor) => {
      const id = requireId(args.id);
      const actual = await c.query<UsuarioRow>('SELECT * FROM usuarios WHERE id = $1', [id]);
      const u = actual.rows[0];
      if (!u) throw new Error('Usuario no encontrado');

      if (u.cliente_id && args.rol && args.rol !== u.rol) {
        throw new Error('Un acceso de cliente no puede cambiar de rol');
      }
      if (args.puedeAprobar === null) delete args.puedeAprobar;
      if (typeof args.puedeAprobar === 'boolean' && !u.cliente_id) {
        throw new Error('El permiso de aprobador es solo para usuarios del portal');
      }
      const esUnoMismo = u.cognito_sub === ctx.sub;
      if (esUnoMismo && (args.activo === false || args.rol === 'miembro')) {
        throw new Error('No puedes quitarte el rol de admin ni desactivarte a ti mismo');
      }

      const { sets, values } = construirSets(
        args,
        { nombre: 'nombre', rol: 'rol', activo: 'activo', puedeAprobar: 'puede_aprobar' },
        2
      );
      const r = sets.length
        ? await c.query<UsuarioRow>(`UPDATE usuarios SET ${sets.join(', ')} WHERE id = $1 RETURNING *`, [id, ...values])
        : actual;

      // sincronizar Cognito (grupo de rol y habilitado) con lo guardado
      if (u.cognito_sub) {
        const Username = u.cognito_sub;
        if (args.rol && args.rol !== u.rol) {
          const Cmd = args.rol === 'admin' ? AdminAddUserToGroupCommand : AdminRemoveUserFromGroupCommand;
          await cognito.send(new Cmd({ UserPoolId: USER_POOL_ID, Username, GroupName: GROUP_TENANT_ADMIN }));
        }
        if (typeof args.activo === 'boolean' && args.activo !== u.activo) {
          const Cmd = args.activo ? AdminEnableUserCommand : AdminDisableUserCommand;
          await cognito.send(new Cmd({ UserPoolId: USER_POOL_ID, Username }));
        }
      }
      const cambios = diferencias(
        u as unknown as Record<string, unknown>,
        r.rows[0] as unknown as Record<string, unknown>,
        ETIQUETAS_USUARIO
      );
      if (cambios.length) {
        await registrarActividad(c, tenantId, actor, {
          clienteId: u.cliente_id ?? null,
          accion: 'usuario.actualizado',
          entidad: 'usuario',
          entidadId: id,
          descripcion: `Editó el usuario ${u.email} (${cambios.map((x) => x.campo).join(', ')})`,
          detalle: { cambios },
          visibleCliente: false,
        });
      }
      return shapeUsuario(r.rows[0]);
    });
  },
};
