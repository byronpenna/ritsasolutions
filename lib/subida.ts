import { gqlRequest } from './graphql-client';
import { MUTATION_SOLICITAR_SUBIDA } from './queries';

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

  await new Promise<void>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', solicitarSubida.uploadUrl);
    xhr.setRequestHeader('Content-Type', solicitarSubida.contentType);
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onProgreso?.(Math.round((e.loaded / e.total) * 100));
    };
    xhr.onload = () => (xhr.status >= 200 && xhr.status < 300 ? resolve() : reject(new Error(`Error subiendo "${file.name}"`)));
    xhr.onerror = () => reject(new Error(`Error de red subiendo "${file.name}"`));
    xhr.send(file);
  });

  return solicitarSubida.key;
}
