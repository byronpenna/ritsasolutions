'use client';

import { useCallback, useEffect, useState } from 'react';
import { gqlRequest } from '@/lib/graphql-client';
import { QUERY_PUBLICACIONES } from '@/lib/queries';
import { esImagen, esVideo, etiquetaEstadoPublicacion, etiquetaPlataforma, formatoFecha } from '@/lib/constants';
import type { EstadoPublicacion, Publicacion } from '@/lib/types';
import PublicacionModal from './PublicacionModal';

interface Props {
  clienteId?: string | null;
  esEquipo: boolean;
  puedeAprobar: boolean;
}

const PESTANAS: { clave: string; etiqueta: string; estados: EstadoPublicacion[] }[] = [
  { clave: 'revision', etiqueta: 'Por revisar', estados: ['en_revision'] },
  { clave: 'cambios', etiqueta: 'Cambios solicitados', estados: ['cambios_solicitados'] },
  { clave: 'aprobadas', etiqueta: 'Aprobadas', estados: ['aprobada'] },
  { clave: 'publicadas', etiqueta: 'Publicadas', estados: ['publicada'] },
];

// "Contenido producido": lo que el equipo ya subió y el cliente revisa.
export default function Contenido({ clienteId, esEquipo, puedeAprobar }: Props) {
  const [pestana, setPestana] = useState(PESTANAS[0].clave);
  const [pubs, setPubs] = useState<Publicacion[] | null>(null);
  const [error, setError] = useState('');
  const [abierta, setAbierta] = useState<Publicacion | null>(null);

  const cargar = useCallback(async () => {
    try {
      const d = await gqlRequest<{ publicaciones: Publicacion[] }>(QUERY_PUBLICACIONES, {
        clienteId: clienteId ?? null,
        estados: PESTANAS.flatMap((p) => p.estados),
      });
      setPubs(d.publicaciones);
      setError('');
    } catch (e) {
      setError((e as Error).message);
    }
  }, [clienteId]);

  useEffect(() => {
    cargar();
  }, [cargar]);

  const actual = PESTANAS.find((p) => p.clave === pestana)!;
  const visibles = (pubs ?? []).filter((p) => actual.estados.includes(p.estado));
  const conteo = (estados: EstadoPublicacion[]) => (pubs ?? []).filter((p) => estados.includes(p.estado)).length;

  function alCambiar(p: Publicacion) {
    setPubs((prev) => {
      const lista = prev ?? [];
      const existe = lista.some((x) => x.id === p.id);
      return existe ? lista.map((x) => (x.id === p.id ? p : x)) : [...lista, p];
    });
    setAbierta(p);
  }

  return (
    <div>
      <div className="chips pestanas">
        {PESTANAS.map((p) => (
          <button key={p.clave} className={pestana === p.clave ? 'chip activo' : 'chip'} onClick={() => setPestana(p.clave)}>
            {p.etiqueta}
            <span className="chip-conteo">{conteo(p.estados)}</span>
          </button>
        ))}
      </div>

      {error && <div className="aviso aviso-error">{error}</div>}
      {!pubs && !error && <div className="cargando">Cargando…</div>}

      {pubs && visibles.length === 0 && (
        <div className="vacio">
          <h2>Nada por aquí</h2>
          <p>
            {pestana === 'revision'
              ? esEquipo
                ? 'Cuando subas contenido y lo envíes a revisión, aparecerá aquí para el cliente.'
                : 'No tienes contenido pendiente de revisar.'
              : `No hay publicaciones en “${actual.etiqueta}”.`}
          </p>
        </div>
      )}

      <div className="tarjetas-contenido">
        {visibles.map((p) => {
          const portada = p.archivos.find((a) => esImagen(a.contentType) || esVideo(a.contentType));
          return (
            <button key={p.id} className="tarjeta-contenido" onClick={() => setAbierta(p)}>
              <div className="tarjeta-contenido-portada">
                {portada && esImagen(portada.contentType) && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={portada.url} alt="" loading="lazy" />
                )}
                {portada && esVideo(portada.contentType) && <video src={portada.url} preload="metadata" muted />}
                {!portada && <span className="texto-suave">Sin vista previa</span>}
                {p.archivos.length > 1 && <span className="contador-archivos">+{p.archivos.length - 1}</span>}
              </div>
              <div className="tarjeta-contenido-cuerpo">
                <span className={`estado-pub estado-pub-${p.estado}`}>{etiquetaEstadoPublicacion(p.estado)}</span>
                <strong>{p.titulo}</strong>
                <span className="texto-suave">
                  {formatoFecha(p.fecha)}
                  {p.hora && ` · ${p.hora}`}
                  {p.plataformas.length > 0 && ` · ${p.plataformas.map(etiquetaPlataforma).join(', ')}`}
                </span>
                <span className="texto-suave">💬 {p.comentarios.length}</span>
              </div>
            </button>
          );
        })}
      </div>

      {abierta && (
        <PublicacionModal
          publicacion={abierta}
          clienteId={clienteId}
          esEquipo={esEquipo}
          puedeAprobar={puedeAprobar}
          onCambio={alCambiar}
          onEliminada={(id) => setPubs((prev) => prev?.filter((x) => x.id !== id) ?? null)}
          onCerrar={() => setAbierta(null)}
        />
      )}
    </div>
  );
}
