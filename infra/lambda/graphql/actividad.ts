import { esUuid, withTenant, type ResolverContext } from './core';

type Args = Record<string, any>;

interface ActividadRow {
  id: string;
  cliente_id: string | null;
  cliente_nombre: string | null;
  actor_nombre: string;
  actor_email: string | null;
  actor_tipo: string;
  accion: string;
  entidad: string;
  entidad_id: string | null;
  descripcion: string;
  detalle: unknown;
  created_at: Date;
  cursor: string;
}

// Log de actividad. Equipo: un cliente (clienteId) o todo el tenant (sin
// clienteId). Portal: siempre su cliente y solo eventos visibles (RLS).
export const actividadResolvers = {
  actividad: async ({ clienteId, antesDe, limite }: Args, ctx: ResolverContext) =>
    withTenant(
      ctx,
      async (c, _t, actor) => {
        const where: string[] = [];
        const values: unknown[] = [];
        const cliente = actor.clienteId ?? (clienteId ? clienteId : null);
        if (cliente) {
          if (!esUuid(cliente)) throw new Error('Cliente inválido');
          values.push(cliente);
          where.push(`a.cliente_id = $${values.length}`);
        }
        // cursor opaco "<timestamp con µs>|<id>" (el `cursor` del último
        // evento recibido): orden estable aunque varios compartan timestamp
        if (antesDe) {
          const [ts, id] = String(antesDe).split('|');
          if (!ts || Number.isNaN(Date.parse(ts)) || !esUuid(id)) throw new Error('Cursor inválido');
          values.push(ts, id);
          where.push(`(a.created_at, a.id) < ($${values.length - 1}::timestamptz, $${values.length}::uuid)`);
        }
        const n = Math.min(Math.max(Number(limite) || 50, 1), 200);
        values.push(n);
        const r = await c.query<ActividadRow>(
          `SELECT a.*, cl.nombre AS cliente_nombre,
                  to_char(a.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') || '|' || a.id AS cursor
             FROM actividad a
             LEFT JOIN clientes cl ON cl.id = a.cliente_id
            ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
            ORDER BY a.created_at DESC, a.id DESC
            LIMIT $${values.length}`,
          values
        );
        const esPortal = actor.tipo === 'cliente';
        return r.rows.map((a) => ({
          id: a.id,
          clienteId: a.cliente_id,
          clienteNombre: a.cliente_nombre,
          actorNombre: a.actor_nombre,
          // el email del autor solo lo ve el equipo
          actorEmail: esPortal ? null : a.actor_email,
          actorTipo: a.actor_tipo,
          accion: a.accion,
          entidad: a.entidad,
          entidadId: a.entidad_id,
          descripcion: a.descripcion,
          detalle: a.detalle ? JSON.stringify(a.detalle) : null,
          createdAt: new Date(a.created_at).toISOString(),
          cursor: a.cursor,
        }));
      },
      { portal: true }
    ),
};
