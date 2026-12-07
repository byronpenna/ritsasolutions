import { randomUUID } from 'crypto';
import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  DeleteObjectsCommand,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';

const s3 = new S3Client({});
const BUCKET = process.env.ARCHIVOS_BUCKET!;

export const TAMANO_MAXIMO = 2 * 1024 ** 3; // 2 GB por archivo (videos)
export type DestinoArchivo = 'recursos' | 'contenido';

// prefijo que la Lambda exige al registrar: impide colgar en la base una
// key de otro tenant/cliente aunque alguien la conozca
export const prefijoCliente = (tenantId: string, clienteId: string, destino: DestinoArchivo) =>
  `tenants/${tenantId}/clientes/${clienteId}/${destino}/`;

function nombreSeguro(nombre: string) {
  const limpio = nombre
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^A-Za-z0-9._-]+/g, '-')
    .replace(/-+/g, '-')
    .slice(-80);
  return limpio || 'archivo';
}

// datos fiscales: prefijo propio del tenant o del cliente (fuera de recursos)
export const prefijoFiscal = (tenantId: string, clienteId: string | null) =>
  clienteId ? `tenants/${tenantId}/clientes/${clienteId}/fiscal/` : `tenants/${tenantId}/fiscal/`;

export function construirKeyFiscal(tenantId: string, clienteId: string | null, nombre: string) {
  return `${prefijoFiscal(tenantId, clienteId)}${randomUUID()}-${nombreSeguro(nombre)}`;
}

export function construirKey(tenantId: string, clienteId: string, destino: DestinoArchivo, nombre: string) {
  const mes = new Date().toISOString().slice(0, 7);
  return `${prefijoCliente(tenantId, clienteId, destino)}${mes}/${randomUUID()}-${nombreSeguro(nombre)}`;
}

export async function urlSubida(key: string, contentType: string) {
  return getSignedUrl(s3, new PutObjectCommand({ Bucket: BUCKET, Key: key, ContentType: contentType }), {
    expiresIn: 15 * 60,
  });
}

const disposicion = (tipo: 'inline' | 'attachment', nombre: string) =>
  `${tipo}; filename="${nombreSeguro(nombre)}"; filename*=UTF-8''${encodeURIComponent(nombre)}`;

// URLs de lectura de 1h: una para previsualizar y otra que fuerza descarga
export async function urlsLectura(key: string, nombre: string) {
  const [url, urlDescarga] = await Promise.all([
    getSignedUrl(
      s3,
      new GetObjectCommand({ Bucket: BUCKET, Key: key, ResponseContentDisposition: disposicion('inline', nombre) }),
      { expiresIn: 3600 }
    ),
    getSignedUrl(
      s3,
      new GetObjectCommand({ Bucket: BUCKET, Key: key, ResponseContentDisposition: disposicion('attachment', nombre) }),
      { expiresIn: 3600 }
    ),
  ]);
  return { url, urlDescarga };
}

// confirma que el navegador sí subió el archivo y devuelve tamaño/tipo reales
export async function inspeccionar(key: string) {
  try {
    const h = await s3.send(new HeadObjectCommand({ Bucket: BUCKET, Key: key }));
    return { tamano: h.ContentLength ?? 0, contentType: h.ContentType || 'application/octet-stream' };
  } catch {
    return null;
  }
}

export async function borrarObjetos(keys: string[]) {
  for (let i = 0; i < keys.length; i += 1000) {
    const lote = keys.slice(i, i + 1000);
    if (lote.length === 0) continue;
    await s3.send(
      new DeleteObjectsCommand({ Bucket: BUCKET, Delete: { Objects: lote.map((Key) => ({ Key })), Quiet: true } })
    );
  }
}
