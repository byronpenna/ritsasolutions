import type { PoolClient } from 'pg';
import { diferencias, esUuid, registrarActividad, requireTenantAdmin, withTenant, type Actor, type ResolverContext } from './core';
import { borrarObjetos, construirKeyFiscal, inspeccionar, prefijoFiscal, urlSubida, urlsLectura } from './s3';

type Args = Record<string, any>;

// Datos fiscales del tenant (la agencia que factura) y de cada cliente (a
// quién se le factura). Permisos:
//  - tenant: lo ve todo el equipo; solo el admin del tenant lo edita. El
//    portal no lo ve (withTenant sin { portal: true } + RLS).
//  - cliente: lo ve/edita el equipo y el propio cliente desde el portal.

export const TARJETA_TAMANO_MAXIMO = 10 * 1024 ** 2; // 10 MB
const TARJETA_TIPOS = ['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif', 'application/pdf'];

const CAMPOS_TEXTO: Record<string, { columna: string; max: number }> = {
  nombre: { columna: 'nombre', max: 200 },
  nrc: { columna: 'nrc', max: 20 },
  nit: { columna: 'nit', max: 20 },
  giro: { columna: 'giro', max: 200 },
  direccion: { columna: 'direccion', max: 500 },
  correoFactura: { columna: 'correo_factura', max: 254 },
  telefono: { columna: 'telefono', max: 30 },
};

const ETIQUETAS_FISCAL: Record<string, string> = {
  nombre: 'Nombre',
  nrc: 'NRC',
  nit: 'NIT',
  giro: 'Giro',
  direccion: 'Dirección',
  correo_factura: 'Correo de factura',
  telefono: 'Teléfono',
  tarjeta_nombre: 'Imagen de la tarjeta',
};

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

interface FiscalRow {
  id: string;
  cliente_id: string | null;
  nombre: string | null;
  nrc: string | null;
  nit: string | null;
  giro: string | null;
  direccion: string | null;
  correo_factura: string | null;
  telefono: string | null;
  tarjeta_s3_key: string | null;
  tarjeta_nombre: string | null;
  tarjeta_content_type: string | null;
  tarjeta_tamano: string | null;
  actualizado_por: string | null;
  updated_at: Date | string;
}

async function shapeFiscal(r: FiscalRow | undefined) {
  if (!r) return null;
  let tarjeta = null;
  if (r.tarjeta_s3_key) {
    const nombre = r.tarjeta_nombre || 'tarjeta';
    const { url, urlDescarga } = await urlsLectura(r.tarjeta_s3_key, nombre);
    tarjeta = {
      nombre,
      contentType: r.tarjeta_content_type || 'application/octet-stream',
      tamano: Number(r.tarjeta_tamano || 0),
      url,
      urlDescarga,
    };
  }
  return {
    nombre: r.nombre,
    nrc: r.nrc,
    nit: r.nit,
    giro: r.giro,
    direccion: r.direccion,
    correoFactura: r.correo_factura,
    telefono: r.telefono,
    tarjeta,
    actualizadoPor: r.actualizado_por,
    updatedAt: new Date(r.updated_at).toISOString(),
  };
}

function requireId(id: unknown, que: string): string {
  if (!esUuid(id)) throw new Error(`${que} inválido`);
  return id;
}

// portal: siempre su cliente; equipo: el que indique
function clienteObjetivo(actor: Actor, clienteIdArg: unknown): string {
  if (actor.clienteId) return actor.clienteId;
  return requireId(clienteIdArg, 'Cliente');
}

async function asegurarCliente(c: PoolClient, clienteId: string) {
  const r = await c.query('SELECT 1 FROM clientes WHERE id = $1', [clienteId]);
  if (r.rowCount === 0) throw new Error('Cliente no encontrado');
}

async function leer(c: PoolClient, clienteId: string | null) {
  const r = clienteId
    ? await c.query<FiscalRow>('SELECT * FROM datos_fiscales WHERE cliente_id = $1', [clienteId])
    : await c.query<FiscalRow>('SELECT * FROM datos_fiscales WHERE cliente_id IS NULL');
  return r.rows[0];
}

// normaliza y valida el input; devuelve columnas → valor (null = limpiar)
function validar(input: Args) {
  const valores: Record<string, string | null> = {};
  for (const [campo, { columna, max }] of Object.entries(CAMPOS_TEXTO)) {
    if (!Object.prototype.hasOwnProperty.call(input, campo)) continue;
    const v = input[campo] == null ? '' : String(input[campo]).trim();
    if (v.length > max) throw new Error(`El campo ${campo} supera ${max} caracteres`);
    valores[columna] = v || null;
  }
  const nit = valores.nit;
  if (nit) {
    if (!/^[0-9-]+$/.test(nit)) throw new Error('El NIT solo admite números y guiones');
    const digitos = nit.replace(/-/g, '').length;
    // 14 dígitos (NIT tradicional) o 9 (DUI homologado como NIT)
    if (digitos !== 14 && digitos !== 9) throw new Error('El NIT debe tener 14 dígitos (o 9 si es el DUI)');
  }
  const nrc = valores.nrc;
  if (nrc && !/^[0-9]+(-[0-9])?$/.test(nrc)) throw new Error('El NRC debe tener el formato 123456-7');
  const correo = valores.correo_factura;
  if (correo && !EMAIL_RE.test(correo)) throw new Error('El correo de factura no es válido');
  const telefono = valores.telefono;
  if (telefono && !/^[0-9+()\s-]{7,30}$/.test(telefono)) throw new Error('El teléfono no es válido');
  return valores;
}

async function guardar(c: PoolClient, tenantId: string, clienteId: string | null, actor: Actor, input: Args) {
  const valores = validar(input || {});
  const actual = await leer(c, clienteId);
  const keysABorrar: string[] = [];

  // tarjeta: nueva (key ya subida a S3) o quitar la actual
  if (input?.tarjetaKey) {
    const key = String(input.tarjetaKey);
    if (!key.startsWith(prefijoFiscal(tenantId, clienteId))) throw new Error('Archivo inválido');
    const info = await inspeccionar(key);
    if (!info) throw new Error('La imagen de la tarjeta no terminó de subirse');
    if (info.tamano > TARJETA_TAMANO_MAXIMO || !TARJETA_TIPOS.includes(info.contentType)) {
      await borrarObjetos([key]);
      throw new Error('La tarjeta debe ser una imagen o PDF de máximo 10 MB');
    }
    Object.assign(valores, {
      tarjeta_s3_key: key,
      tarjeta_nombre: String(input.tarjetaNombre || 'tarjeta').slice(0, 255),
      tarjeta_content_type: info.contentType,
      tarjeta_tamano: String(info.tamano),
    });
    if (actual?.tarjeta_s3_key && actual.tarjeta_s3_key !== key) keysABorrar.push(actual.tarjeta_s3_key);
  } else if (input?.quitarTarjeta && actual?.tarjeta_s3_key) {
    Object.assign(valores, { tarjeta_s3_key: null, tarjeta_nombre: null, tarjeta_content_type: null, tarjeta_tamano: null });
    keysABorrar.push(actual.tarjeta_s3_key);
  }
  valores.actualizado_por = actor.nombre;

  const columnas = Object.keys(valores);
  const datos = Object.values(valores);
  let fila: FiscalRow;
  if (actual) {
    const r = await c.query<FiscalRow>(
      `UPDATE datos_fiscales SET ${columnas.map((col, i) => `${col} = $${i + 2}`).join(', ')}
        WHERE id = $1 RETURNING *`,
      [actual.id, ...datos]
    );
    fila = r.rows[0];
  } else {
    const r = await c.query<FiscalRow>(
      `INSERT INTO datos_fiscales (tenant_id, cliente_id, ${columnas.join(', ')})
       VALUES ($1, $2, ${columnas.map((_, i) => `$${i + 3}`).join(', ')}) RETURNING *`,
      [tenantId, clienteId, ...datos]
    );
    fila = r.rows[0];
  }
  const cambios = diferencias(
    actual as unknown as Record<string, unknown>,
    fila as unknown as Record<string, unknown>,
    ETIQUETAS_FISCAL
  );
  // reemplazo de tarjeta con el mismo nombre de archivo: igual es un cambio
  if (actual?.tarjeta_s3_key && fila.tarjeta_s3_key && actual.tarjeta_s3_key !== fila.tarjeta_s3_key
      && !cambios.some((x) => x.campo === 'Imagen de la tarjeta')) {
    cambios.push({ campo: 'Imagen de la tarjeta', de: actual.tarjeta_nombre, a: `${fila.tarjeta_nombre} (reemplazada)` });
  }
  if (cambios.length) {
    await registrarActividad(c, tenantId, actor, {
      clienteId,
      accion: clienteId ? 'fiscal_cliente.actualizado' : 'fiscal_tenant.actualizado',
      entidad: 'datos_fiscales',
      entidadId: fila.id,
      descripcion: `${actual ? 'Editó' : 'Registró'} los datos fiscales${clienteId ? '' : ' de la organización'} (${cambios
        .map((x) => x.campo)
        .join(', ')})`,
      detalle: { cambios },
      visibleCliente: !!clienteId,
    });
  }
  // se borra en S3 solo después de que la fila ya no apunta a la key vieja
  if (keysABorrar.length) await borrarObjetos(keysABorrar);
  return shapeFiscal(fila);
}

export const fiscalResolvers = {
  datosFiscalesTenant: async (_: Args, ctx: ResolverContext) =>
    withTenant(ctx, async (c) => shapeFiscal(await leer(c, null))),

  datosFiscalesCliente: async ({ clienteId }: Args, ctx: ResolverContext) =>
    withTenant(
      ctx,
      async (c, _t, actor) => {
        const cliente = clienteObjetivo(actor, clienteId);
        await asegurarCliente(c, cliente);
        return shapeFiscal(await leer(c, cliente));
      },
      { portal: true }
    ),

  guardarDatosFiscalesTenant: async ({ input }: Args, ctx: ResolverContext) => {
    requireTenantAdmin(ctx);
    return withTenant(ctx, async (c, tenantId, actor) => guardar(c, tenantId, null, actor, input));
  },

  guardarDatosFiscalesCliente: async ({ clienteId, input }: Args, ctx: ResolverContext) =>
    withTenant(
      ctx,
      async (c, tenantId, actor) => {
        const cliente = clienteObjetivo(actor, clienteId);
        await asegurarCliente(c, cliente);
        return guardar(c, tenantId, cliente, actor, input);
      },
      { portal: true }
    ),

  // URL PUT firmada para la imagen de la tarjeta. paraTenant = la del
  // tenant (solo admin); si no, la del cliente (equipo o portal).
  solicitarSubidaTarjeta: async ({ paraTenant, clienteId, nombre, contentType, tamano }: Args, ctx: ResolverContext) => {
    if (paraTenant) requireTenantAdmin(ctx);
    return withTenant(
      ctx,
      async (c, tenantId, actor) => {
        const tipo = String(contentType || '');
        if (!TARJETA_TIPOS.includes(tipo)) throw new Error('La tarjeta debe ser una imagen (JPG, PNG, WEBP, HEIC) o PDF');
        if (typeof tamano === 'number' && tamano > TARJETA_TAMANO_MAXIMO) {
          throw new Error('La imagen de la tarjeta supera el máximo de 10 MB');
        }
        let cliente: string | null = null;
        if (paraTenant) {
          if (actor.clienteId) throw new Error('No tienes acceso a esta sección');
        } else {
          cliente = clienteObjetivo(actor, clienteId);
          await asegurarCliente(c, cliente);
        }
        const key = construirKeyFiscal(tenantId, cliente, String(nombre || 'tarjeta'));
        return { key, uploadUrl: await urlSubida(key, tipo), contentType: tipo };
      },
      { portal: !paraTenant }
    );
  },
};
