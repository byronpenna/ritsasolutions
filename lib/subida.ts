import { gqlRequest } from './graphql-client';
import { MUTATION_SOLICITAR_SUBIDA, MUTATION_SOLICITAR_SUBIDA_TARJETA } from './queries';

export const TAMANO_MAXIMO = 2 * 1024 ** 3;

interface Opciones {
  destino: 'recursos' | 'contenido';
  clienteId?: string | null;
  publicacionId?: string;
  onProgreso?: (porcentaje: number) => void;
}

// 1) pide a la API una URL PUT firmada, 2) sube el archivo DIRECTO a S3 (el
// binario no pasa por Next.js ni por la Lambda), 3) devuelve la key para
// registrarla con registrarRecurso / agregarArchivoPublicacion.
export async function subirArchivo(file: File, { destino, clienteId, publicacionId, onProgreso }: Opciones) {
  if (file.size > TAMANO_MAXIMO) throw new Error(`"${file.name}" supera el máximo de 2 GB`);
  const { solicitarSubida } = await gqlRequest<{
    solicitarSubida: { key: string; uploadUrl: string; contentType: string };
  }>(MUTATION_SOLICITAR_SUBIDA, {
    clienteId: clienteId ?? null,
    destino,
    nombre: file.name,
    contentType: file.type || 'application/octet-stream',
    tamano: file.size,
    publicacionId: publicacionId ?? null,
  });

  await putFirmado(file, solicitarSubida.uploadUrl, solicitarSubida.contentType, onProgreso);

  return solicitarSubida.key;
}

// PUT directo a S3 con la URL firmada (progreso vía XHR)
function putFirmado(file: File, uploadUrl: string, contentType: string, onProgreso?: (p: number) => void) {
  return new Promise<void>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', uploadUrl);
    xhr.setRequestHeader('Content-Type', contentType);
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onProgreso?.(Math.round((e.loaded / e.total) * 100));
    };
    xhr.onload = () => (xhr.status >= 200 && xhr.status < 300 ? resolve() : reject(new Error(`Error subiendo "${file.name}"`)));
    xhr.onerror = () => reject(new Error(`Error de red subiendo "${file.name}"`));
    xhr.send(file);
  });
}

export const TARJETA_TAMANO_MAXIMO = 10 * 1024 ** 2;
export const TARJETA_TIPOS = ['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif', 'application/pdf'];

// imagen (o PDF) de la tarjeta fiscal: devuelve la key para guardarla con
// guardarDatosFiscalesTenant / guardarDatosFiscalesCliente
export async function subirTarjeta(file: File, { paraTenant, clienteId }: { paraTenant: boolean; clienteId?: string | null }) {
  if (!TARJETA_TIPOS.includes(file.type)) throw new Error('La tarjeta debe ser una imagen (JPG, PNG, WEBP, HEIC) o PDF');
  if (file.size > TARJETA_TAMANO_MAXIMO) throw new Error('La imagen de la tarjeta supera el máximo de 10 MB');
  const { solicitarSubidaTarjeta: s } = await gqlRequest<{
    solicitarSubidaTarjeta: { key: string; uploadUrl: string; contentType: string };
  }>(MUTATION_SOLICITAR_SUBIDA_TARJETA, {
    paraTenant,
    clienteId: clienteId ?? null,
    nombre: file.name,
    contentType: file.type,
    tamano: file.size,
  });
  await putFirmado(file, s.uploadUrl, s.contentType);
  return s.key;
}
