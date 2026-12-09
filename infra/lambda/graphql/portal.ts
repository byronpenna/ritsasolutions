import type { PoolClient } from 'pg';
import {
  CognitoIdentityProviderClient,
  AdminCreateUserCommand,
  AdminSetUserPasswordCommand,
} from '@aws-sdk/client-cognito-identity-provider';
import {
  construirSets,
  diferencias,
  esUuid,
  registrarActividad,
  requireAprobador,
  requireTenantAdmin,
  withTenant,
  type Actor,
  type ResolverContext,
} from './core';
import {
  TAMANO_MAXIMO,
  borrarObjetos,
  construirKey,
  inspeccionar,
  prefijoCliente,
  urlSubida,
  urlsLectura,
  type DestinoArchivo,
} from './s3';

const cognito = new CognitoIdentityProviderClient({});
const USER_POOL_ID = process.env.USER_POOL_ID!;

type Args = Record<string, any>;

// ── Helpers ─────────────────────────────────────────────────────────────
function requireId(id: unknown, que = 'ID'): string {
  if (!esUuid(id)) throw new Error(`${que} inválido`);
  return id;
}

// Portal: el cliente SIEMPRE es el del usuario (se ignora lo que mande).
// Equipo: debe indicar con qué cliente trabaja.
function clienteObjetivo(actor: Actor, clienteIdArg: unknown): string {
  if (actor.clienteId) return actor.clienteId;
  return requireId(clienteIdArg, 'Cliente');
}

function soloEquipo(actor: Actor) {
  if (actor.tipo !== 'equipo') throw new Error('Solo el equipo puede hacer esto');
}

async function asegurarCliente(c: PoolClient, clienteId: string) {
  const r = await c.query('SELECT 1 FROM clientes WHERE id = $1', [clienteId]);
  if (r.rowCount === 0) throw new Error('Cliente no encontrado');
}

// para el log: "la carpeta "Fotos"" o "la raíz de Recursos"
async function nombreCarpeta(c: PoolClient, carpetaId: string | null | undefined) {
  if (!carpetaId) return 'la raíz de Recursos';
  const r = await c.query<{ nombre: string }>('SELECT nombre FROM recurso_carpetas WHERE id = $1', [carpetaId]);
  return r.rows[0] ? `la carpeta "${r.rows[0].nombre}"` : 'una carpeta';
}

const ETIQUETAS_PUBLICACION: Record<string, string> = {
  titulo: 'Título',
  copy: 'Copy',
  plataformas: 'Plataformas',
  fecha: 'Fecha',
  hora: 'Hora',
  estado: 'Estado',
};

// ── Shapers ─────────────────────────────────────────────────────────────
interface CarpetaRow {
  id: string;
  parent_id: string | null;
  nombre: string;
  creado_por: string | null;
  created_at: Date | string;
}
const shapeCarpeta = (r: CarpetaRow) => ({
  id: r.id,
  parentId: r.parent_id,
  nombre: r.nombre,
  creadoPor: r.creado_por,
  createdAt: new Date(r.created_at).toISOString(),
});

interface ArchivoRow {
  id: string;
  nombre: string;
  s3_key: string;
  content_type: string;
  tamano: string | number;
  subido_por: string | null;
  autor_tipo?: string;
  carpeta_id?: string | null;
  carpeta_ruta?: string | null;
  // solo recursos (los archivos de contenido de una publicación no tienen)
  estado?: string;
  estado_observaciones?: string | null;
  estado_por?: string | null;
  estado_en?: Date | string | null;
  created_at: Date | string;
}
async function shapeArchivo(r: ArchivoRow) {
  const { url, urlDescarga } = await urlsLectura(r.s3_key, r.nombre);
  return {
    id: r.id,
    carpetaId: r.carpeta_id ?? null,
    carpetaRuta: r.carpeta_ruta ?? null,
    nombre: r.nombre,
    contentType: r.content_type,
    tamano: Number(r.tamano),
    subidoPor: r.subido_por,
    autorTipo: r.autor_tipo ?? 'equipo',
    url,
    urlDescarga,
    estado: r.estado ?? null,
    estadoObservaciones: r.estado_observaciones ?? null,
    estadoPor: r.estado_por ?? null,
    estadoEn: r.estado_en ? new Date(r.estado_en).toISOString() : null,
    createdAt: new Date(r.created_at).toISOString(),
  };
}

const ESTADOS_RECURSO: Record<string, string> = {
  pendiente: 'Pendiente',
  aprobado: 'Aprobado',
  aprobado_con_observaciones: 'Aprobado con observaciones',
  no_aprobado: 'No aprobado',
};

interface ComentarioRow {
  id: string;
  autor_nombre: string;
  autor_tipo: string;
  texto: string;
  evento: string | null;
  created_at: Date | string;
}
const shapeComentario = (r: ComentarioRow) => ({
  id: r.id,
  autorNombre: r.autor_nombre,
  autorTipo: r.autor_tipo,
  texto: r.texto,
  evento: r.evento,
  createdAt: new Date(r.created_at).toISOString(),
});

interface PublicacionRow {
  id: string;
  cliente_id: string;
  titulo: string;
  copy: string | null;
  plataformas: string[] | string;
  fecha: string;
  hora: string | null;
  estado: string;
  aprobada_por: string | null;
  aprobada_en: Date | null;
  created_at: Date;
  updated_at: Date;
  archivos: ArchivoRow[];
  recursos: ArchivoRow[];
  comentarios: ComentarioRow[];
}

// pg devuelve arrays de enums como '{instagram,facebook}' (string)
function parseArrayPg(v: string[] | string): string[] {
  if (Array.isArray(v)) return v;
  return v.replace(/^\{|\}$/g, '').split(',').filter(Boolean);
}

async function shapePublicacion(r: PublicacionRow) {
  return {
    id: r.id,
    clienteId: r.cliente_id,
    titulo: r.titulo,
    copy: r.copy,
    plataformas: parseArrayPg(r.plataformas),
    fecha: r.fecha,
    hora: r.hora ? r.hora.slice(0, 5) : null,
    estado: r.estado,
    aprobadaPor: r.aprobada_por,
    aprobadaEn: r.aprobada_en ? new Date(r.aprobada_en).toISOString() : null,
    createdAt: new Date(r.created_at).toISOString(),
    updatedAt: new Date(r.updated_at).toISOString(),
    archivos: await Promise.all((r.archivos || []).map(shapeArchivo)),
    recursos: await Promise.all((r.recursos || []).map(shapeArchivo)),
    comentarios: (r.comentarios || []).map(shapeComentario),
  };
}

const SELECT_PUBLICACION = `
  SELECT p.*,
         COALESCE((SELECT json_agg(a ORDER BY a.orden, a.created_at)
                     FROM publicacion_archivos a WHERE a.publicacion_id = p.id), '[]') AS archivos,
         COALESCE((SELECT json_agg(v ORDER BY v.orden, v.vinculado_en)
                     FROM (SELECT r.*, pr.orden, pr.created_at AS vinculado_en,
                                  (WITH RECURSIVE ruta AS (
                                     SELECT id, parent_id, nombre, 0 AS nivel FROM recurso_carpetas WHERE id = r.carpeta_id
                                     UNION ALL
                                     SELECT rc.id, rc.parent_id, rc.nombre, ruta.nivel + 1
                                       FROM recurso_carpetas rc JOIN ruta ON rc.id = ruta.parent_id
                                   ) SELECT string_agg(nombre, ' / ' ORDER BY nivel DESC) FROM ruta) AS carpeta_ruta
                             FROM publicacion_recursos pr JOIN recursos r ON r.id = pr.recurso_id
                            WHERE pr.publicacion_id = p.id) v), '[]') AS recursos,
         COALESCE((SELECT json_agg(m ORDER BY m.created_at)
                     FROM publicacion_comentarios m WHERE m.publicacion_id = p.id), '[]') AS comentarios
    FROM publicaciones p
`;

async function cargarPublicacion(c: PoolClient, id: string) {
  const r = await c.query<PublicacionRow>(`${SELECT_PUBLICACION} WHERE p.id = $1`, [id]);
  if (!r.rows[0]) throw new Error('Publicación no encontrada');
  return shapePublicacion(r.rows[0]);
}

async function comentar(
  c: PoolClient,
  tenantId: string,
  actor: Actor,
  pub: { id: string; cliente_id: string },
  texto: string,
  evento: string | null = null
) {
  await c.query(
    `INSERT INTO publicacion_comentarios
       (tenant_id, cliente_id, publicacion_id, autor_usuario_id, autor_nombre, autor_tipo, texto, evento)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [tenantId, pub.cliente_id, pub.id, actor.usuarioId, actor.nombre, actor.tipo, texto, evento]
  );
}

const COLUMNAS_PUBLICACION: Record<string, string> = {
  titulo: 'titulo',
  copy: 'copy',
  plataformas: 'plataformas',
  fecha: 'fecha',
  hora: 'hora',
  estado: 'estado',
};

// el equipo no puede auto-aprobar: "aprobada" la marca el cliente (o un
// admin del tenant en su nombre, con aprobarPublicacion)
const ESTADOS_EQUIPO = ['planificada', 'en_produccion', 'en_revision', 'publicada'];

const PORTAL = { portal: true };

// ── Resolvers ───────────────────────────────────────────────────────────
export const portalResolvers = {
  // ── Accesos de cliente (portal)
  accesosCliente: async ({ clienteId }: Args, ctx: ResolverContext) =>
    withTenant(ctx, async (c) => {
      const r = await c.query(
        'SELECT * FROM usuarios WHERE cliente_id = $1 ORDER BY activo DESC, nombre',
        [requireId(clienteId, 'Cliente')]
      );
      return r.rows.map((u) => ({
        id: u.id,
        email: u.email,
        nombre: u.nombre,
        rol: u.rol,
        activo: u.activo,
        clienteId: u.cliente_id,
        puedeAprobar: !!u.puede_aprobar,
        createdAt: new Date(u.created_at).toISOString(),
      }));
    }),

  // Crea el usuario del portal. Con `password`: NO se envía correo y la
  // contraseña queda definitiva (AdminSetUserPassword Permanent). Sin
  // `password`: Cognito envía la invitación con contraseña temporal.
  crearAccesoCliente: async ({ clienteId, email, nombre, password, puedeAprobar }: Args, ctx: ResolverContext) => {
    requireTenantAdmin(ctx);
    return withTenant(ctx, async (c, tenantId, actor) => {
      const cliente = requireId(clienteId, 'Cliente');
      await asegurarCliente(c, cliente);
      const emailNorm = String(email).trim().toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailNorm)) throw new Error('Email inválido');
      if (!String(nombre).trim()) throw new Error('El nombre es obligatorio');

      const ins = await c.query(
        `INSERT INTO usuarios (tenant_id, email, nombre, rol, cliente_id, puede_aprobar)
         VALUES ($1, $2, $3, 'miembro', $4, $5) RETURNING *`,
        [tenantId, emailNorm, String(nombre).trim(), cliente, puedeAprobar === true]
      );

      let sub: string | undefined;
      try {
        const res = await cognito.send(
          new AdminCreateUserCommand({
            UserPoolId: USER_POOL_ID,
            Username: emailNorm,
            ...(password ? { MessageAction: 'SUPPRESS' as const } : { DesiredDeliveryMediums: ['EMAIL' as const] }),
            UserAttributes: [
              { Name: 'email', Value: emailNorm },
              { Name: 'email_verified', Value: 'true' },
              { Name: 'name', Value: String(nombre).trim() },
              { Name: 'custom:tenant_id', Value: tenantId },
            ],
          })
        );
        sub = res.User?.Attributes?.find((a) => a.Name === 'sub')?.Value;
        if (password) {
          await cognito.send(
            new AdminSetUserPasswordCommand({
              UserPoolId: USER_POOL_ID,
              Username: emailNorm,
              Password: String(password),
              Permanent: true,
            })
          );
        }
      } catch (err) {
        const name = (err as { name?: string }).name;
        if (name === 'UsernameExistsException') throw new Error('Ese email ya tiene una cuenta');
        if (name === 'InvalidPasswordException') {
          throw new Error('La contraseña no cumple la política (10+ caracteres, mayúscula, minúscula, número y símbolo)');
        }
        throw err;
      }
      if (!sub) throw new Error('Cognito no devolvió el identificador del usuario');

      const upd = await c.query('UPDATE usuarios SET cognito_sub = $2 WHERE id = $1 RETURNING *', [ins.rows[0].id, sub]);
      const u = upd.rows[0];
      await registrarActividad(c, tenantId, actor, {
        clienteId: cliente,
        accion: 'acceso.creado',
        entidad: 'usuario',
        entidadId: u.id,
        descripcion: `Dio acceso al portal a ${emailNorm}${u.puede_aprobar ? ' como aprobador' : ''}${
          password ? ' (contraseña definida, sin correo)' : ' (invitación por correo)'
        }`,
        visibleCliente: false,
      });
      return {
        id: u.id,
        email: u.email,
        nombre: u.nombre,
        rol: u.rol,
        activo: u.activo,
        clienteId: u.cliente_id,
        puedeAprobar: !!u.puede_aprobar,
        createdAt: new Date(u.created_at).toISOString(),
      };
    });
  },

  // ── Recursos (carpetas + archivos)
  recursos: async ({ clienteId, carpetaId }: Args, ctx: ResolverContext) =>
    withTenant(
      ctx,
      async (c, _t, actor) => {
        const cliente = clienteObjetivo(actor, clienteId);
        await asegurarCliente(c, cliente);
        let carpeta = null;
        let ruta: ReturnType<typeof shapeCarpeta>[] = [];
        if (carpetaId) {
          const id = requireId(carpetaId, 'Carpeta');
          // ruta desde la raíz (RLS ya limita al tenant/cliente)
          const r = await c.query<CarpetaRow & { nivel: number }>(
            `WITH RECURSIVE ruta AS (
               SELECT *, 0 AS nivel FROM recurso_carpetas WHERE id = $1 AND cliente_id = $2
               UNION ALL
               SELECT rc.*, ruta.nivel + 1 FROM recurso_carpetas rc JOIN ruta ON rc.id = ruta.parent_id
             ) SELECT * FROM ruta ORDER BY nivel DESC`,
            [id, cliente]
          );
          if (r.rowCount === 0) throw new Error('Carpeta no encontrada');
          ruta = r.rows.map(shapeCarpeta);
          carpeta = ruta[ruta.length - 1];
        }
        const carpetas = await c.query<CarpetaRow>(
          `SELECT * FROM recurso_carpetas WHERE cliente_id = $1 AND parent_id IS NOT DISTINCT FROM $2 ORDER BY lower(nombre)`,
          [cliente, carpeta?.id ?? null]
        );
        const archivos = await c.query<ArchivoRow>(
          `SELECT * FROM recursos WHERE cliente_id = $1 AND carpeta_id IS NOT DISTINCT FROM $2 ORDER BY created_at DESC`,
          [cliente, carpeta?.id ?? null]
        );
        return {
          carpeta,
          ruta,
          carpetas: carpetas.rows.map(shapeCarpeta),
          archivos: await Promise.all(archivos.rows.map(shapeArchivo)),
        };
      },
      PORTAL
    ),

  crearCarpeta: async ({ clienteId, parentId, nombre }: Args, ctx: ResolverContext) =>
    withTenant(
      ctx,
      async (c, tenantId, actor) => {
        const cliente = clienteObjetivo(actor, clienteId);
        await asegurarCliente(c, cliente);
        const limpio = String(nombre ?? '').trim();
        if (!limpio) throw new Error('El nombre de la carpeta es obligatorio');
        if (parentId) {
          const p = await c.query('SELECT 1 FROM recurso_carpetas WHERE id = $1 AND cliente_id = $2', [
            requireId(parentId, 'Carpeta'),
            cliente,
          ]);
          if (p.rowCount === 0) throw new Error('Carpeta padre no encontrada');
        }
        const r = await c.query<CarpetaRow>(
          `INSERT INTO recurso_carpetas (tenant_id, cliente_id, parent_id, nombre, creado_por)
           VALUES ($1, $2, $3, $4, $5) RETURNING *`,
          [tenantId, cliente, parentId || null, limpio, actor.nombre]
        );
        await registrarActividad(c, tenantId, actor, {
          clienteId: cliente,
          accion: 'carpeta.creada',
          entidad: 'carpeta',
          entidadId: r.rows[0].id,
          descripcion: `Creó la carpeta "${limpio}" en ${await nombreCarpeta(c, parentId || null)}`,
        });
        return shapeCarpeta(r.rows[0]);
      },
      PORTAL
    ),

  renombrarCarpeta: async ({ id, nombre }: Args, ctx: ResolverContext) =>
    withTenant(
      ctx,
      async (c, tenantId, actor) => {
        const limpio = String(nombre ?? '').trim();
        if (!limpio) throw new Error('El nombre de la carpeta es obligatorio');
        const antes = await c.query<{ nombre: string }>('SELECT nombre FROM recurso_carpetas WHERE id = $1', [
          requireId(id, 'Carpeta'),
        ]);
        const r = await c.query<CarpetaRow & { cliente_id: string }>(
          'UPDATE recurso_carpetas SET nombre = $2 WHERE id = $1 RETURNING *',
          [id, limpio]
        );
        if (!r.rows[0]) throw new Error('Carpeta no encontrada');
        if (antes.rows[0]?.nombre !== limpio) {
          await registrarActividad(c, tenantId, actor, {
            clienteId: r.rows[0].cliente_id,
            accion: 'carpeta.renombrada',
            entidad: 'carpeta',
            entidadId: r.rows[0].id,
            descripcion: `Renombró la carpeta "${antes.rows[0]?.nombre}" a "${limpio}"`,
            detalle: { cambios: [{ campo: 'Nombre', de: antes.rows[0]?.nombre ?? null, a: limpio }] },
          });
        }
        return shapeCarpeta(r.rows[0]);
      },
      PORTAL
    ),

  // Mueve una carpeta (con todo su contenido) dentro de otra, o a la raíz
  // con destinoId = null. Valida mismo cliente y que no se cree un ciclo;
  // el trigger recurso_carpetas_validar_padre lo vuelve a exigir en la base.
  moverCarpeta: async ({ id, destinoId }: Args, ctx: ResolverContext) =>
    withTenant(
      ctx,
      async (c, tenantId, actor) => {
        const carpetaId = requireId(id, 'Carpeta');
        const actual = await c.query<{ cliente_id: string; nombre: string; parent_id: string | null }>(
          'SELECT cliente_id, nombre, parent_id FROM recurso_carpetas WHERE id = $1',
          [carpetaId]
        );
        if (!actual.rows[0]) throw new Error('Carpeta no encontrada');
        let destino: string | null = null;
        if (destinoId) {
          destino = requireId(destinoId, 'Carpeta destino');
          if (destino === carpetaId) throw new Error('No puedes mover una carpeta dentro de sí misma');
          const ancestros = await c.query<{ id: string; cliente_id: string }>(
            `WITH RECURSIVE ancestros AS (
               SELECT id, parent_id, cliente_id FROM recurso_carpetas WHERE id = $1
               UNION ALL
               SELECT rc.id, rc.parent_id, rc.cliente_id FROM recurso_carpetas rc JOIN ancestros a ON rc.id = a.parent_id
             ) SELECT id, cliente_id FROM ancestros`,
            [destino]
          );
          if (ancestros.rowCount === 0) throw new Error('Carpeta destino no encontrada');
          if (ancestros.rows[0].cliente_id !== actual.rows[0].cliente_id) {
            throw new Error('La carpeta destino no pertenece a este cliente');
          }
          if (ancestros.rows.some((a) => a.id === carpetaId)) {
            throw new Error('No puedes mover una carpeta dentro de una de sus subcarpetas');
          }
        }
        const origen = await nombreCarpeta(c, actual.rows[0].parent_id);
        const r = await c.query<CarpetaRow>('UPDATE recurso_carpetas SET parent_id = $2 WHERE id = $1 RETURNING *', [
          carpetaId,
          destino,
        ]);
        if (actual.rows[0].parent_id !== destino) {
          await registrarActividad(c, tenantId, actor, {
            clienteId: actual.rows[0].cliente_id,
            accion: 'carpeta.movida',
            entidad: 'carpeta',
            entidadId: carpetaId,
            descripcion: `Movió la carpeta "${actual.rows[0].nombre}" de ${origen} a ${await nombreCarpeta(c, destino)}`,
          });
        }
        return shapeCarpeta(r.rows[0]);
      },
      PORTAL
    ),

  // mueve un archivo a otra carpeta (o a la raíz con carpetaId = null)
  moverRecurso: async ({ id, carpetaId }: Args, ctx: ResolverContext) =>
    withTenant(
      ctx,
      async (c, tenantId, actor) => {
        const recursoId = requireId(id, 'Archivo');
        const actual = await c.query<{ cliente_id: string; nombre: string; carpeta_id: string | null }>(
          'SELECT cliente_id, nombre, carpeta_id FROM recursos WHERE id = $1',
          [recursoId]
        );
        if (!actual.rows[0]) throw new Error('Archivo no encontrado');
        if (carpetaId) {
          const p = await c.query('SELECT 1 FROM recurso_carpetas WHERE id = $1 AND cliente_id = $2', [
            requireId(carpetaId, 'Carpeta'),
            actual.rows[0].cliente_id,
          ]);
          if (p.rowCount === 0) throw new Error('Carpeta destino no encontrada');
        }
        const origen = await nombreCarpeta(c, actual.rows[0].carpeta_id);
        const r = await c.query<ArchivoRow>('UPDATE recursos SET carpeta_id = $2 WHERE id = $1 RETURNING *', [
          recursoId,
          carpetaId || null,
        ]);
        if ((actual.rows[0].carpeta_id ?? null) !== (carpetaId || null)) {
          await registrarActividad(c, tenantId, actor, {
            clienteId: actual.rows[0].cliente_id,
            accion: 'recurso.movido',
            entidad: 'recurso',
            entidadId: recursoId,
            descripcion: `Movió "${actual.rows[0].nombre}" de ${origen} a ${await nombreCarpeta(c, carpetaId || null)}`,
          });
        }
        return shapeArchivo(r.rows[0]);
      },
      PORTAL
    ),

  // borra la carpeta, sus subcarpetas y archivos (base + S3)
  eliminarCarpeta: async ({ id }: Args, ctx: ResolverContext) =>
    withTenant(
      ctx,
      async (c, tenantId, actor) => {
        const carpetaId = requireId(id, 'Carpeta');
        const keys = await c.query<{ s3_key: string }>(
          `WITH RECURSIVE arbol AS (
             SELECT id FROM recurso_carpetas WHERE id = $1
             UNION ALL
             SELECT rc.id FROM recurso_carpetas rc JOIN arbol ON rc.parent_id = arbol.id
           ) SELECT r.s3_key FROM recursos r JOIN arbol ON r.carpeta_id = arbol.id`,
          [carpetaId]
        );
        const r = await c.query<{ nombre: string; cliente_id: string }>(
          'DELETE FROM recurso_carpetas WHERE id = $1 RETURNING nombre, cliente_id',
          [carpetaId]
        );
        if (r.rowCount === 0) throw new Error('Carpeta no encontrada');
        await registrarActividad(c, tenantId, actor, {
          clienteId: r.rows[0].cliente_id,
          accion: 'carpeta.eliminada',
          entidad: 'carpeta',
          entidadId: carpetaId,
          descripcion: `Eliminó la carpeta "${r.rows[0].nombre}"${keys.rowCount ? ` con ${keys.rowCount} archivo(s)` : ''}`,
        });
        await borrarObjetos(keys.rows.map((k) => k.s3_key));
        return true;
      },
      PORTAL
    ),

  // Paso 1 de toda subida: URL PUT firmada (15 min). El navegador sube
  // directo a S3 y luego llama registrarRecurso / agregarArchivoPublicacion.
  solicitarSubida: async ({ clienteId, destino, nombre, contentType, tamano, publicacionId }: Args, ctx: ResolverContext) =>
    withTenant(
      ctx,
      async (c, tenantId, actor) => {
        const dest = destino as DestinoArchivo;
        if (dest !== 'recursos' && dest !== 'contenido') throw new Error('Destino inválido');
        if (dest === 'contenido') soloEquipo(actor);
        if (typeof tamano === 'number' && tamano > TAMANO_MAXIMO) throw new Error('El archivo supera el máximo de 2 GB');
        // contenido: el cliente sale de la publicación; recursos: del actor/arg
        let cliente: string;
        if (dest === 'contenido') {
          const p = await c.query<{ cliente_id: string }>('SELECT cliente_id FROM publicaciones WHERE id = $1', [
            requireId(publicacionId, 'Publicación'),
          ]);
          if (!p.rows[0]) throw new Error('Publicación no encontrada');
          cliente = p.rows[0].cliente_id;
        } else {
          cliente = clienteObjetivo(actor, clienteId);
        }
        await asegurarCliente(c, cliente);
        const tipo = String(contentType || 'application/octet-stream');
        const key = construirKey(tenantId, cliente, dest, String(nombre || 'archivo'));
        return { key, uploadUrl: await urlSubida(key, tipo), contentType: tipo };
      },
      PORTAL
    ),

  registrarRecurso: async ({ clienteId, carpetaId, key, nombre }: Args, ctx: ResolverContext) =>
    withTenant(
      ctx,
      async (c, tenantId, actor) => {
        const cliente = clienteObjetivo(actor, clienteId);
        await asegurarCliente(c, cliente);
        if (typeof key !== 'string' || !key.startsWith(prefijoCliente(tenantId, cliente, 'recursos'))) {
          throw new Error('Archivo inválido');
        }
        if (carpetaId) {
          const p = await c.query('SELECT 1 FROM recurso_carpetas WHERE id = $1 AND cliente_id = $2', [
            requireId(carpetaId, 'Carpeta'),
            cliente,
          ]);
          if (p.rowCount === 0) throw new Error('Carpeta no encontrada');
        }
        const info = await inspeccionar(key);
        if (!info) throw new Error('El archivo no terminó de subirse');
        if (info.tamano > TAMANO_MAXIMO) {
          await borrarObjetos([key]);
          throw new Error('El archivo supera el máximo de 2 GB');
        }
        const r = await c.query<ArchivoRow>(
          `INSERT INTO recursos (tenant_id, cliente_id, carpeta_id, nombre, s3_key, content_type, tamano, subido_por, autor_tipo)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING *`,
          [
            tenantId,
            cliente,
            carpetaId || null,
            String(nombre || 'archivo').slice(0, 255),
            key,
            info.contentType,
            info.tamano,
            actor.nombre,
            actor.tipo,
          ]
        );
        await registrarActividad(c, tenantId, actor, {
          clienteId: cliente,
          accion: 'recurso.subido',
          entidad: 'recurso',
          entidadId: r.rows[0].id,
          descripcion: `Subió "${r.rows[0].nombre}" a ${await nombreCarpeta(c, carpetaId || null)}`,
          detalle: { tamano: info.tamano, contentType: info.contentType },
        });
        return shapeArchivo(r.rows[0]);
      },
      PORTAL
    ),

  // el cliente solo puede borrar lo que subió el cliente; el equipo, todo
  eliminarRecurso: async ({ id }: Args, ctx: ResolverContext) =>
    withTenant(
      ctx,
      async (c, tenantId, actor) => {
        const r = await c.query<{ s3_key: string; autor_tipo: string; nombre: string; cliente_id: string }>(
          'SELECT s3_key, autor_tipo, nombre, cliente_id FROM recursos WHERE id = $1',
          [requireId(id, 'Archivo')]
        );
        const fila = r.rows[0];
        if (!fila) throw new Error('Archivo no encontrado');
        if (actor.tipo === 'cliente' && fila.autor_tipo !== 'cliente') {
          throw new Error('Solo puedes eliminar archivos que subiste tú');
        }
        await c.query('DELETE FROM recursos WHERE id = $1', [id]);
        await registrarActividad(c, tenantId, actor, {
          clienteId: fila.cliente_id,
          accion: 'recurso.eliminado',
          entidad: 'recurso',
          entidadId: id,
          descripcion: `Eliminó el archivo "${fila.nombre}"`,
        });
        await borrarObjetos([fila.s3_key]);
        return true;
      },
      PORTAL
    ),

  // Estado de revisión de un recurso. Lo cambia el aprobador del cliente
  // (portal con puede_aprobar) o un admin del tenant en su nombre.
  cambiarEstadoRecurso: async ({ id, estado, observaciones }: Args, ctx: ResolverContext) =>
    withTenant(
      ctx,
      async (c, tenantId, actor) => {
        requireAprobador(ctx, actor);
        if (!ESTADOS_RECURSO[estado]) throw new Error('Estado inválido');
        const obs = String(observaciones ?? '').trim();
        if ((estado === 'aprobado_con_observaciones' || estado === 'no_aprobado') && !obs) {
          throw new Error('Escribe las observaciones para este estado');
        }
        if (obs.length > 2000) throw new Error('Las observaciones superan 2000 caracteres');
        const recursoId = requireId(id, 'Archivo');
        const antes = await c.query<ArchivoRow & { cliente_id: string }>('SELECT * FROM recursos WHERE id = $1', [recursoId]);
        const previo = antes.rows[0];
        if (!previo) throw new Error('Archivo no encontrado');
        const pendiente = estado === 'pendiente';
        const r = await c.query<ArchivoRow>(
          `UPDATE recursos
              SET estado = $2, estado_observaciones = $3, estado_por = $4, estado_en = $5
            WHERE id = $1 RETURNING *`,
          [recursoId, estado, obs || null, pendiente ? null : actor.nombre, pendiente ? null : new Date()]
        );
        const cambios = diferencias(
          { estado: ESTADOS_RECURSO[previo.estado ?? 'pendiente'], obs: previo.estado_observaciones },
          { estado: ESTADOS_RECURSO[estado], obs: obs || null },
          { estado: 'Estado', obs: 'Observaciones' }
        );
        if (cambios.length) {
          await registrarActividad(c, tenantId, actor, {
            clienteId: previo.cliente_id,
            accion: `recurso.${estado}`,
            entidad: 'recurso',
            entidadId: recursoId,
            descripcion: `Marcó "${previo.nombre}" como ${ESTADOS_RECURSO[estado].toLowerCase()}${
              actor.tipo === 'equipo' ? ' en nombre del cliente' : ''
            }${obs ? `: "${obs.slice(0, 140)}${obs.length > 140 ? '…' : ''}"` : ''}`,
            detalle: { cambios },
          });
        }
        return shapeArchivo(r.rows[0]);
      },
      PORTAL
    ),

  // ── Publicaciones (calendario + contenido)
  publicaciones: async ({ clienteId, desde, hasta, estados }: Args, ctx: ResolverContext) =>
    withTenant(
      ctx,
      async (c, _t, actor) => {
        const cliente = clienteObjetivo(actor, clienteId);
        const where = ['p.cliente_id = $1'];
        const values: unknown[] = [cliente];
        if (desde) {
          values.push(desde);
          where.push(`p.fecha >= $${values.length}`);
        }
        if (hasta) {
          values.push(hasta);
          where.push(`p.fecha <= $${values.length}`);
        }
        if (Array.isArray(estados) && estados.length) {
          values.push(estados);
          where.push(`p.estado = ANY($${values.length}::estado_publicacion[])`);
        }
        const r = await c.query<PublicacionRow>(
          `${SELECT_PUBLICACION} WHERE ${where.join(' AND ')} ORDER BY p.fecha, p.hora NULLS LAST, p.created_at`,
          values
        );
        return Promise.all(r.rows.map(shapePublicacion));
      },
      PORTAL
    ),

  publicacion: async ({ id }: Args, ctx: ResolverContext) =>
    withTenant(ctx, async (c) => cargarPublicacion(c, requireId(id, 'Publicación')), PORTAL),

  crearPublicacion: async ({ clienteId, input }: Args, ctx: ResolverContext) =>
    withTenant(ctx, async (c, tenantId, actor) => {
      soloEquipo(actor);
      const cliente = requireId(clienteId, 'Cliente');
      await asegurarCliente(c, cliente);
      if (!input?.titulo || !String(input.titulo).trim()) throw new Error('El título es obligatorio');
      if (!input?.fecha) throw new Error('La fecha es obligatoria');
      if (input.estado && !ESTADOS_EQUIPO.includes(input.estado)) throw new Error('Estado no permitido');
      const { sets, values } = construirSets(input, COLUMNAS_PUBLICACION, 3);
      const columnas = sets.map((s) => s.split(' = ')[0]);
      const r = await c.query<{ id: string }>(
        `INSERT INTO publicaciones (tenant_id, cliente_id, ${columnas.join(', ')})
         VALUES ($1, $2, ${columnas.map((col, i) => (col === 'plataformas' ? `$${i + 3}::plataforma_social[]` : `$${i + 3}`)).join(', ')})
         RETURNING id`,
        [tenantId, cliente, ...values]
      );
      await registrarActividad(c, tenantId, actor, {
        clienteId: cliente,
        accion: 'publicacion.creada',
        entidad: 'publicacion',
        entidadId: r.rows[0].id,
        descripcion: `Planificó "${String(input.titulo).trim()}" para el ${input.fecha}${input.hora ? ` a las ${input.hora}` : ''}`,
      });
      return cargarPublicacion(c, r.rows[0].id);
    }),

  actualizarPublicacion: async ({ id, input }: Args, ctx: ResolverContext) =>
    withTenant(ctx, async (c, tenantId, actor) => {
      soloEquipo(actor);
      const pubId = requireId(id, 'Publicación');
      const actual = await c.query<{ id: string; cliente_id: string; estado: string; titulo: string }>(
        'SELECT * FROM publicaciones WHERE id = $1',
        [pubId]
      );
      const pub = actual.rows[0];
      if (!pub) throw new Error('Publicación no encontrada');
      if (input?.estado && !ESTADOS_EQUIPO.includes(input.estado)) {
        throw new Error('La aprobación la hace el cliente desde su portal');
      }
      if (Object.prototype.hasOwnProperty.call(input, 'titulo') && !String(input.titulo ?? '').trim()) {
        throw new Error('El título es obligatorio');
      }
      const { sets, values } = construirSets(input, COLUMNAS_PUBLICACION, 2);
      const setsTipados = sets.map((s) => (s.startsWith('plataformas =') ? `${s}::plataforma_social[]` : s));
      if (setsTipados.length) {
        const upd = await c.query(`UPDATE publicaciones SET ${setsTipados.join(', ')} WHERE id = $1 RETURNING *`, [
          pubId,
          ...values,
        ]);
        const cambios = diferencias(pub as unknown as Record<string, unknown>, upd.rows[0], ETIQUETAS_PUBLICACION);
        if (cambios.length) {
          await registrarActividad(c, tenantId, actor, {
            clienteId: pub.cliente_id,
            accion: 'publicacion.actualizada',
            entidad: 'publicacion',
            entidadId: pubId,
            descripcion: `Editó la publicación "${upd.rows[0].titulo}" (${cambios.map((x) => x.campo).join(', ')})`,
            detalle: { cambios },
          });
        }
      }
      if (input?.estado === 'en_revision' && pub.estado !== 'en_revision') {
        await comentar(c, tenantId, actor, pub, 'Contenido listo para revisión', 'en_revision');
      }
      return cargarPublicacion(c, pubId);
    }),

  eliminarPublicacion: async ({ id }: Args, ctx: ResolverContext) =>
    withTenant(ctx, async (c, tenantId, actor) => {
      soloEquipo(actor);
      const pubId = requireId(id, 'Publicación');
      const keys = await c.query<{ s3_key: string }>('SELECT s3_key FROM publicacion_archivos WHERE publicacion_id = $1', [
        pubId,
      ]);
      const r = await c.query<{ titulo: string; fecha: string; cliente_id: string }>(
        'DELETE FROM publicaciones WHERE id = $1 RETURNING titulo, fecha, cliente_id',
        [pubId]
      );
      if (r.rowCount === 0) throw new Error('Publicación no encontrada');
      await registrarActividad(c, tenantId, actor, {
        clienteId: r.rows[0].cliente_id,
        accion: 'publicacion.eliminada',
        entidad: 'publicacion',
        entidadId: pubId,
        descripcion: `Eliminó la publicación "${r.rows[0].titulo}" del ${r.rows[0].fecha}`,
      });
      await borrarObjetos(keys.rows.map((k) => k.s3_key));
      return true;
    }),

  agregarArchivoPublicacion: async ({ publicacionId, key, nombre }: Args, ctx: ResolverContext) =>
    withTenant(ctx, async (c, tenantId, actor) => {
      soloEquipo(actor);
      const pubId = requireId(publicacionId, 'Publicación');
      const p = await c.query<{ cliente_id: string; titulo: string }>(
        'SELECT cliente_id, titulo FROM publicaciones WHERE id = $1',
        [pubId]
      );
      if (!p.rows[0]) throw new Error('Publicación no encontrada');
      const cliente = p.rows[0].cliente_id;
      if (typeof key !== 'string' || !key.startsWith(prefijoCliente(tenantId, cliente, 'contenido'))) {
        throw new Error('Archivo inválido');
      }
      const info = await inspeccionar(key);
      if (!info) throw new Error('El archivo no terminó de subirse');
      const orden = await c.query<{ siguiente: number }>(
        'SELECT COALESCE(max(orden), -1) + 1 AS siguiente FROM publicacion_archivos WHERE publicacion_id = $1',
        [pubId]
      );
      await c.query(
        `INSERT INTO publicacion_archivos
           (tenant_id, cliente_id, publicacion_id, nombre, s3_key, content_type, tamano, orden, subido_por)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
        [
          tenantId,
          cliente,
          pubId,
          String(nombre || 'archivo').slice(0, 255),
          key,
          info.contentType,
          info.tamano,
          orden.rows[0].siguiente,
          actor.nombre,
        ]
      );
      await registrarActividad(c, tenantId, actor, {
        clienteId: cliente,
        accion: 'publicacion.archivo_agregado',
        entidad: 'publicacion',
        entidadId: pubId,
        descripcion: `Subió "${String(nombre || 'archivo').slice(0, 255)}" al contenido de "${p.rows[0].titulo}"`,
        detalle: { tamano: info.tamano, contentType: info.contentType },
      });
      return cargarPublicacion(c, pubId);
    }),

  eliminarArchivoPublicacion: async ({ id }: Args, ctx: ResolverContext) =>
    withTenant(ctx, async (c, tenantId, actor) => {
      soloEquipo(actor);
      const r = await c.query<{ s3_key: string; publicacion_id: string; nombre: string; cliente_id: string }>(
        'DELETE FROM publicacion_archivos WHERE id = $1 RETURNING s3_key, publicacion_id, nombre, cliente_id',
        [requireId(id, 'Archivo')]
      );
      if (!r.rows[0]) throw new Error('Archivo no encontrado');
      await registrarActividad(c, tenantId, actor, {
        clienteId: r.rows[0].cliente_id,
        accion: 'publicacion.archivo_eliminado',
        entidad: 'publicacion',
        entidadId: r.rows[0].publicacion_id,
        descripcion: `Quitó "${r.rows[0].nombre}" del contenido de una publicación`,
      });
      await borrarObjetos([r.rows[0].s3_key]);
      return cargarPublicacion(c, r.rows[0].publicacion_id);
    }),

  // ── Recursos vinculados: equipo y cliente pueden elegir, de las carpetas
  // de Recursos, qué archivos se usan para esta publicación.
  vincularRecursosPublicacion: async ({ publicacionId, recursoIds }: Args, ctx: ResolverContext) =>
    withTenant(
      ctx,
      async (c, tenantId, actor) => {
        const pubId = requireId(publicacionId, 'Publicación');
        if (!Array.isArray(recursoIds) || recursoIds.length === 0) throw new Error('Elige al menos un recurso');
        if (recursoIds.length > 100) throw new Error('Máximo 100 recursos por vez');
        const ids = [...new Set(recursoIds.map((id) => requireId(id, 'Recurso')))];
        const p = await c.query<{ cliente_id: string }>('SELECT cliente_id FROM publicaciones WHERE id = $1', [pubId]);
        if (!p.rows[0]) throw new Error('Publicación no encontrada');
        const cliente = p.rows[0].cliente_id;
        const validos = await c.query('SELECT 1 FROM recursos WHERE id = ANY($1::uuid[]) AND cliente_id = $2', [ids, cliente]);
        if (validos.rowCount !== ids.length) throw new Error('Algún recurso no existe o no es de este cliente');
        // se agregan al final, en el orden elegido; los ya vinculados se ignoran
        await c.query(
          `INSERT INTO publicacion_recursos (tenant_id, cliente_id, publicacion_id, recurso_id, orden, vinculado_por)
           SELECT $1, $2, $3, x.id,
                  (SELECT COALESCE(max(orden), -1) FROM publicacion_recursos WHERE publicacion_id = $3) + x.n::int,
                  $5
             FROM unnest($4::uuid[]) WITH ORDINALITY AS x(id, n)
           ON CONFLICT (publicacion_id, recurso_id) DO NOTHING`,
          [tenantId, cliente, pubId, ids, actor.nombre]
        );
        const nombres = await c.query<{ nombre: string }>('SELECT nombre FROM recursos WHERE id = ANY($1::uuid[])', [ids]);
        await registrarActividad(c, tenantId, actor, {
          clienteId: cliente,
          accion: 'publicacion.recursos_vinculados',
          entidad: 'publicacion',
          entidadId: pubId,
          descripcion: `Vinculó ${ids.length} recurso(s) a una publicación: ${nombres.rows.map((n) => `"${n.nombre}"`).join(', ')}`,
          detalle: { recursoIds: ids },
        });
        return cargarPublicacion(c, pubId);
      },
      PORTAL
    ),

  desvincularRecursoPublicacion: async ({ publicacionId, recursoId }: Args, ctx: ResolverContext) =>
    withTenant(
      ctx,
      async (c, tenantId, actor) => {
        const pubId = requireId(publicacionId, 'Publicación');
        const r = await c.query<{ cliente_id: string }>(
          'DELETE FROM publicacion_recursos WHERE publicacion_id = $1 AND recurso_id = $2 RETURNING cliente_id',
          [pubId, requireId(recursoId, 'Recurso')]
        );
        if (r.rowCount === 0) throw new Error('Ese recurso no está vinculado');
        const rec = await c.query<{ nombre: string }>('SELECT nombre FROM recursos WHERE id = $1', [recursoId]);
        await registrarActividad(c, tenantId, actor, {
          clienteId: r.rows[0].cliente_id,
          accion: 'publicacion.recurso_desvinculado',
          entidad: 'publicacion',
          entidadId: pubId,
          descripcion: `Desvinculó "${rec.rows[0]?.nombre ?? 'un recurso'}" de una publicación`,
        });
        return cargarPublicacion(c, pubId);
      },
      PORTAL
    ),

  // ── Revisión: comentarios y aprobación
  comentarPublicacion: async ({ id, texto }: Args, ctx: ResolverContext) =>
    withTenant(
      ctx,
      async (c, tenantId, actor) => {
        const limpio = String(texto ?? '').trim();
        if (!limpio) throw new Error('Escribe un comentario');
        const p = await c.query<{ id: string; cliente_id: string }>('SELECT id, cliente_id FROM publicaciones WHERE id = $1', [
          requireId(id, 'Publicación'),
        ]);
        if (!p.rows[0]) throw new Error('Publicación no encontrada');
        await comentar(c, tenantId, actor, p.rows[0], limpio);
        await registrarActividad(c, tenantId, actor, {
          clienteId: p.rows[0].cliente_id,
          accion: 'publicacion.comentada',
          entidad: 'publicacion',
          entidadId: p.rows[0].id,
          descripcion: `Comentó en una publicación: "${limpio.slice(0, 140)}${limpio.length > 140 ? '…' : ''}"`,
        });
        return cargarPublicacion(c, p.rows[0].id);
      },
      PORTAL
    ),

  aprobarPublicacion: async ({ id, comentario }: Args, ctx: ResolverContext) =>
    withTenant(
      ctx,
      async (c, tenantId, actor) => {
        requireAprobador(ctx, actor);
        const p = await c.query<{ id: string; cliente_id: string; estado: string }>(
          'SELECT id, cliente_id, estado FROM publicaciones WHERE id = $1',
          [requireId(id, 'Publicación')]
        );
        const pub = p.rows[0];
        if (!pub) throw new Error('Publicación no encontrada');
        if (!['en_revision', 'cambios_solicitados'].includes(pub.estado)) {
          throw new Error('Solo se puede aprobar contenido que está en revisión');
        }
        await c.query(
          `UPDATE publicaciones SET estado = 'aprobada', aprobada_por = $2, aprobada_en = now() WHERE id = $1`,
          [pub.id, actor.nombre]
        );
        const texto = String(comentario ?? '').trim() || 'Aprobado para publicar';
        await comentar(c, tenantId, actor, pub, texto, 'aprobada');
        await registrarActividad(c, tenantId, actor, {
          clienteId: pub.cliente_id,
          accion: 'publicacion.aprobada',
          entidad: 'publicacion',
          entidadId: pub.id,
          descripcion: `Aprobó una publicación${actor.tipo === 'equipo' ? ' en nombre del cliente' : ''}`,
          detalle: { comentario: texto },
        });
        return cargarPublicacion(c, pub.id);
      },
      PORTAL
    ),

  solicitarCambiosPublicacion: async ({ id, comentario }: Args, ctx: ResolverContext) =>
    withTenant(
      ctx,
      async (c, tenantId, actor) => {
        requireAprobador(ctx, actor);
        const texto = String(comentario ?? '').trim();
        if (!texto) throw new Error('Describe qué cambios necesitas');
        const p = await c.query<{ id: string; cliente_id: string; estado: string }>(
          'SELECT id, cliente_id, estado FROM publicaciones WHERE id = $1',
          [requireId(id, 'Publicación')]
        );
        const pub = p.rows[0];
        if (!pub) throw new Error('Publicación no encontrada');
        if (!['en_revision', 'aprobada'].includes(pub.estado)) {
          throw new Error('Solo se pueden pedir cambios sobre contenido en revisión o aprobado');
        }
        await c.query(
          `UPDATE publicaciones SET estado = 'cambios_solicitados', aprobada_por = NULL, aprobada_en = NULL WHERE id = $1`,
          [pub.id]
        );
        await comentar(c, tenantId, actor, pub, texto, 'cambios_solicitados');
        await registrarActividad(c, tenantId, actor, {
          clienteId: pub.cliente_id,
          accion: 'publicacion.cambios_solicitados',
          entidad: 'publicacion',
          entidadId: pub.id,
          descripcion: `Pidió cambios en una publicación${actor.tipo === 'equipo' ? ' en nombre del cliente' : ''}`,
          detalle: { comentario: texto },
        });
        return cargarPublicacion(c, pub.id);
      },
      PORTAL
    ),
};
