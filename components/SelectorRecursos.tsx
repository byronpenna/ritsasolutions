'use client';

import { useEffect, useState } from 'react';
import { gqlRequest } from '@/lib/graphql-client';
import { QUERY_RECURSOS } from '@/lib/queries';
import { esImagen, esVideo, formatoTamano } from '@/lib/constants';
import type { Archivo, ExploradorRecursos } from '@/lib/types';

interface Props {
  clienteId: string;
  yaVinculados: string[];
  ocupado: boolean;
  onVincular: (ids: string[]) => void;
  onCancelar: () => void;
}

// Explorador de las carpetas de Recursos para elegir archivos y vincularlos
// a una publicación. La selección se conserva al navegar entre carpetas.
export default function SelectorRecursos({ clienteId, yaVinculados, ocupado, onVincular, onCancelar }: Props) {
  const [carpetaId, setCarpetaId] = useState<string | null>(null);
  const [datos, setDatos] = useState<ExploradorRecursos | null>(null);
  const [error, setError] = useState('');
  const [elegidos, setElegidos] = useState<Map<string, Archivo>>(new Map());

  useEffect(() => {
    let vigente = true;
    setDatos(null);
    gqlRequest<{ recursos: ExploradorRecursos }>(QUERY_RECURSOS, { clienteId, carpetaId })
      .then((d) => {
        if (!vigente) return;
        setDatos(d.recursos);
        setError('');
      })
      .catch((e) => vigente && setError((e as Error).message));
    return () => {
      vigente = false;
    };
  }, [clienteId, carpetaId]);

  function alternar(a: Archivo) {
    setElegidos((prev) => {
      const sig = new Map(prev);
      if (sig.has(a.id)) sig.delete(a.id);
      else sig.set(a.id, a);
      return sig;
    });
  }

  const vinculables = (datos?.archivos ?? []).filter((a) => !yaVinculados.includes(a.id));
  const todosElegidos = vinculables.length > 0 && vinculables.every((a) => elegidos.has(a.id));

  function alternarTodos() {
    setElegidos((prev) => {
      const sig = new Map(prev);
      for (const a of vinculables) {
        if (todosElegidos) sig.delete(a.id);
        else sig.set(a.id, a);
      }
      return sig;
    });
  }

  return (
    <div className="selector-recursos">
      <div className="recursos-barra">
        <nav className="migas">
          <button className={carpetaId ? 'miga' : 'miga actual'} onClick={() => setCarpetaId(null)}>
            Recursos
          </button>
          {datos?.ruta.map((c) => (
            <span key={c.id}>
              <span className="miga-sep">/</span>
              <button className={c.id === carpetaId ? 'miga actual' : 'miga'} onClick={() => setCarpetaId(c.id)}>
                {c.nombre}
              </button>
            </span>
          ))}
        </nav>
        {vinculables.length > 0 && (
          <button className="btn btn-secundario btn-chico" onClick={alternarTodos}>
            {todosElegidos ? 'Quitar selección' : 'Elegir todos'}
          </button>
        )}
      </div>

      {error && <div className="aviso aviso-error">{error}</div>}
      {!datos && !error && <div className="cargando">Cargando…</div>}

      {datos && datos.carpetas.length === 0 && datos.archivos.length === 0 && (
        <p className="texto-suave">Esta carpeta está vacía.</p>
      )}

      {datos && (
        <div className="selector-grid">
          {datos.carpetas.map((c) => (
            <button key={c.id} className="selector-item selector-carpeta" onClick={() => setCarpetaId(c.id)}>
              <span className="selector-icono">📁</span>
              <span className="selector-nombre" title={c.nombre}>
                {c.nombre}
              </span>
            </button>
          ))}
          {datos.archivos.map((a) => {
            const vinculado = yaVinculados.includes(a.id);
            const elegido = vinculado || elegidos.has(a.id);
            return (
              <button
                key={a.id}
                className={`selector-item${elegido ? ' elegido' : ''}${vinculado ? ' vinculado' : ''}`}
                onClick={() => !vinculado && alternar(a)}
                disabled={vinculado}
                title={vinculado ? 'Ya está vinculado' : a.nombre}
              >
                <span className="selector-miniatura">
                  {esImagen(a.contentType) ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={a.url} alt="" loading="lazy" />
                  ) : esVideo(a.contentType) ? (
                    <video src={a.url} preload="metadata" muted />
                  ) : (
                    <span className="selector-ext">{a.nombre.split('.').pop()?.toUpperCase() || 'ARCHIVO'}</span>
                  )}
                  <span className="selector-check">{elegido ? '✓' : ''}</span>
                </span>
                <span className="selector-nombre">{a.nombre}</span>
                <span className="texto-suave">{vinculado ? 'Ya vinculado' : formatoTamano(a.tamano)}</span>
              </button>
            );
          })}
        </div>
      )}

      <div className="acciones">
        <span className="texto-suave empuja-izquierda">
          {elegidos.size === 0 ? 'Elige uno o más archivos' : `${elegidos.size} seleccionado${elegidos.size === 1 ? '' : 's'}`}
        </span>
        <button className="btn btn-secundario" onClick={onCancelar} disabled={ocupado}>
          Cancelar
        </button>
        <button className="btn btn-primario" onClick={() => onVincular([...elegidos.keys()])} disabled={ocupado || elegidos.size === 0}>
          {ocupado ? 'Vinculando…' : `Vincular${elegidos.size ? ` (${elegidos.size})` : ''}`}
        </button>
      </div>
    </div>
  );
}
