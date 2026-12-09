'use client';

import { useRef, useState } from 'react';
import Modal from './Modal';
import { gqlRequest } from '@/lib/graphql-client';
import {
  MUTATION_ACTUALIZAR_PUBLICACION,
  MUTATION_AGREGAR_ARCHIVO_PUBLICACION,
  MUTATION_APROBAR_PUBLICACION,
  MUTATION_COMENTAR_PUBLICACION,
  MUTATION_CREAR_PUBLICACION,
  MUTATION_ELIMINAR_ARCHIVO_PUBLICACION,
  MUTATION_ELIMINAR_PUBLICACION,
  MUTATION_SOLICITAR_CAMBIOS,
  MUTATION_DESVINCULAR_RECURSO,
  MUTATION_VINCULAR_RECURSOS,
} from '@/lib/queries';
import {
  ESTADOS_PUBLICACION,
  PLATAFORMAS,
  esImagen,
  esVideo,
  etiquetaEstadoPublicacion,
  etiquetaPlataforma,
  formatoFecha,
  formatoFechaHora,
  formatoTamano,
} from '@/lib/constants';
import { subirArchivo } from '@/lib/subida';
import SelectorRecursos from './SelectorRecursos';
import { EstadoBadge } from './Recursos';
import type { Archivo, EstadoPublicacion, Plataforma, Publicacion, PublicacionInput } from '@/lib/types';

interface Props {
  publicacion: Publicacion | null; // null = nueva (solo equipo)
  clienteId?: string | null;
  fechaInicial?: string;
  esEquipo: boolean;
  puedeAprobar: boolean; // cliente, o admin del tenant en su nombre
  onCambio: (p: Publicacion) => void;
  onEliminada?: (id: string) => void;
  onCerrar: () => void;
}

const ESTADOS_EQUIPO: EstadoPublicacion[] = ['planificada', 'en_produccion', 'en_revision', 'publicada'];

export default function PublicacionModal(props: Props) {
  const { esEquipo, puedeAprobar, onCambio, onCerrar } = props;
  const [pub, setPub] = useState<Publicacion | null>(props.publicacion);
  const [editando, setEditando] = useState(!props.publicacion);
  const [error, setError] = useState('');

  function actualizar(p: Publicacion) {
    setPub(p);
    onCambio(p);
  }

  return (
    <Modal titulo={pub ? pub.titulo : 'Nueva publicación'} onCerrar={onCerrar} ancho>
      {error && <div className="aviso aviso-error">{error}</div>}
      {editando && esEquipo ? (
        <FormPublicacion
          pub={pub}
          clienteId={props.clienteId}
          fechaInicial={props.fechaInicial}
          onGuardada={(p) => {
            actualizar(p);
            setEditando(false);
          }}
          onCancelar={() => (pub ? setEditando(false) : onCerrar())}
        />
      ) : pub ? (
        <DetallePublicacion
          pub={pub}
          esEquipo={esEquipo}
          puedeAprobar={puedeAprobar}
          onActualizar={actualizar}
          onEditar={() => setEditando(true)}
          onEliminada={() => {
            props.onEliminada?.(pub.id);
            onCerrar();
          }}
          setError={setError}
        />
      ) : null}
    </Modal>
  );
}

// ── Formulario (equipo) ────────────────────────────────────────────────
function FormPublicacion({
  pub,
  clienteId,
  fechaInicial,
  onGuardada,
  onCancelar,
}: {
  pub: Publicacion | null;
  clienteId?: string | null;
  fechaInicial?: string;
  onGuardada: (p: Publicacion) => void;
  onCancelar: () => void;
}) {
  const [titulo, setTitulo] = useState(pub?.titulo ?? '');
  const [copy, setCopy] = useState(pub?.copy ?? '');
  const [fecha, setFecha] = useState(pub?.fecha ?? fechaInicial ?? '');
  const [hora, setHora] = useState(pub?.hora ?? '');
  const [estado, setEstado] = useState<EstadoPublicacion>(pub?.estado ?? 'planificada');
  const [plataformas, setPlataformas] = useState<Plataforma[]>(pub?.plataformas ?? []);
  const [error, setError] = useState('');
  const [guardando, setGuardando] = useState(false);

  const opcionesEstado = ESTADOS_PUBLICACION.filter(
    (e) => ESTADOS_EQUIPO.includes(e.valor) || e.valor === pub?.estado
  );

  function togglePlataforma(p: Plataforma) {
    setPlataformas((prev) => (prev.includes(p) ? prev.filter((x) => x !== p) : [...prev, p]));
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!titulo.trim()) return setError('El título es obligatorio');
    if (!fecha) return setError('La fecha es obligatoria');
    setGuardando(true);
    setError('');
    const input: PublicacionInput = { titulo: titulo.trim(), copy: copy.trim() || null, fecha, hora: hora || null, plataformas };
    // estados que solo marca el cliente no se reenvían
    if (ESTADOS_EQUIPO.includes(estado)) input.estado = estado;
    try {
      if (pub) {
        const d = await gqlRequest<{ actualizarPublicacion: Publicacion }>(MUTATION_ACTUALIZAR_PUBLICACION, {
          id: pub.id,
          input,
        });
        onGuardada(d.actualizarPublicacion);
      } else {
        const d = await gqlRequest<{ crearPublicacion: Publicacion }>(MUTATION_CREAR_PUBLICACION, { clienteId, input });
        onGuardada(d.crearPublicacion);
      }
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setGuardando(false);
    }
  }

  return (
    <form className="form-grid" onSubmit={submit}>
      <div className="campo span-2">
        <label>Título *</label>
        <input value={titulo} onChange={(e) => setTitulo(e.target.value)} autoFocus placeholder="Ej.: Tips de cuidado dental" />
      </div>
      <div className="campo">
        <label>Fecha *</label>
        <input type="date" value={fecha} onChange={(e) => setFecha(e.target.value)} />
      </div>
      <div className="campo">
        <label>Hora</label>
        <input type="time" value={hora} onChange={(e) => setHora(e.target.value)} />
      </div>
      <div className="campo span-2">
        <label>Plataformas</label>
        <div className="chips">
          {PLATAFORMAS.map((p) => (
            <button
              type="button"
              key={p.valor}
              className={plataformas.includes(p.valor) ? 'chip activo' : 'chip'}
              onClick={() => togglePlataforma(p.valor)}
            >
              {p.etiqueta}
            </button>
          ))}
        </div>
      </div>
      <div className="campo span-2">
        <label>Copy / texto de la publicación</label>
        <textarea rows={4} value={copy} onChange={(e) => setCopy(e.target.value)} />
      </div>
      <div className="campo span-2">
        <label>Estado</label>
        <select value={estado} onChange={(e) => setEstado(e.target.value as EstadoPublicacion)}>
          {opcionesEstado.map((e) => (
            <option key={e.valor} value={e.valor} disabled={!ESTADOS_EQUIPO.includes(e.valor)}>
              {e.etiqueta}
            </option>
          ))}
        </select>
        <small>Pásala a “Por revisar” cuando el contenido esté listo para que el cliente lo apruebe.</small>
      </div>
      {error && <div className="aviso aviso-error span-2">{error}</div>}
      <div className="acciones span-2">
        <button type="button" className="btn btn-secundario" onClick={onCancelar}>
          Cancelar
        </button>
        <button type="submit" className="btn btn-primario" disabled={guardando}>
          {guardando ? 'Guardando…' : 'Guardar'}
        </button>
      </div>
    </form>
  );
}

// ── Detalle + revisión ─────────────────────────────────────────────────
function DetallePublicacion({
  pub,
  esEquipo,
  puedeAprobar,
  onActualizar,
  onEditar,
  onEliminada,
  setError,
}: {
  pub: Publicacion;
  esEquipo: boolean;
  puedeAprobar: boolean;
  onActualizar: (p: Publicacion) => void;
  onEditar: () => void;
  onEliminada: () => void;
  setError: (e: string) => void;
}) {
  const [comentario, setComentario] = useState('');
  const [modoCambios, setModoCambios] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [subiendo, setSubiendo] = useState<{ nombre: string; progreso: number } | null>(null);
  const [confirmarEliminar, setConfirmarEliminar] = useState(false);
  const [eligiendoRecursos, setEligiendoRecursos] = useState(false);
  const inputArchivos = useRef<HTMLInputElement>(null);

  const enRevision = pub.estado === 'en_revision' || pub.estado === 'cambios_solicitados';

  async function ejecutar<T>(fn: () => Promise<T>) {
    setOcupado(true);
    setError('');
    try {
      return await fn();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setOcupado(false);
    }
  }

  async function enviarComentario(e: React.FormEvent) {
    e.preventDefault();
    if (!comentario.trim()) return;
    await ejecutar(async () => {
      if (modoCambios) {
        const d = await gqlRequest<{ solicitarCambiosPublicacion: Publicacion }>(MUTATION_SOLICITAR_CAMBIOS, {
          id: pub.id,
          comentario: comentario.trim(),
        });
        onActualizar(d.solicitarCambiosPublicacion);
        setModoCambios(false);
      } else {
        const d = await gqlRequest<{ comentarPublicacion: Publicacion }>(MUTATION_COMENTAR_PUBLICACION, {
          id: pub.id,
          texto: comentario.trim(),
        });
        onActualizar(d.comentarPublicacion);
      }
      setComentario('');
    });
  }

  async function aprobar() {
    await ejecutar(async () => {
      const d = await gqlRequest<{ aprobarPublicacion: Publicacion }>(MUTATION_APROBAR_PUBLICACION, {
        id: pub.id,
        comentario: comentario.trim() || null,
      });
      onActualizar(d.aprobarPublicacion);
      setComentario('');
    });
  }

  async function cambiarEstado(estado: EstadoPublicacion) {
    await ejecutar(async () => {
      const d = await gqlRequest<{ actualizarPublicacion: Publicacion }>(MUTATION_ACTUALIZAR_PUBLICACION, {
        id: pub.id,
        input: { estado },
      });
      onActualizar(d.actualizarPublicacion);
    });
  }

  async function subir(files: FileList | null) {
    if (!files?.length) return;
    setError('');
    let actual = pub;
    for (const file of Array.from(files)) {
      try {
        setSubiendo({ nombre: file.name, progreso: 0 });
        const key = await subirArchivo(file, {
          destino: 'contenido',
          publicacionId: pub.id,
          onProgreso: (p) => setSubiendo({ nombre: file.name, progreso: p }),
        });
        const d = await gqlRequest<{ agregarArchivoPublicacion: Publicacion }>(MUTATION_AGREGAR_ARCHIVO_PUBLICACION, {
          publicacionId: pub.id,
          key,
          nombre: file.name,
        });
        actual = d.agregarArchivoPublicacion;
        onActualizar(actual);
      } catch (e) {
        setError((e as Error).message);
      }
    }
    setSubiendo(null);
    if (inputArchivos.current) inputArchivos.current.value = '';
  }

  async function quitarArchivo(a: Archivo) {
    await ejecutar(async () => {
      const d = await gqlRequest<{ eliminarArchivoPublicacion: Publicacion }>(MUTATION_ELIMINAR_ARCHIVO_PUBLICACION, {
        id: a.id,
      });
      onActualizar(d.eliminarArchivoPublicacion);
    });
  }

  async function vincular(ids: string[]) {
    await ejecutar(async () => {
      const d = await gqlRequest<{ vincularRecursosPublicacion: Publicacion }>(MUTATION_VINCULAR_RECURSOS, {
        publicacionId: pub.id,
        recursoIds: ids,
      });
      onActualizar(d.vincularRecursosPublicacion);
      setEligiendoRecursos(false);
    });
  }

  async function desvincular(r: Archivo) {
    await ejecutar(async () => {
      const d = await gqlRequest<{ desvincularRecursoPublicacion: Publicacion }>(MUTATION_DESVINCULAR_RECURSO, {
        publicacionId: pub.id,
        recursoId: r.id,
      });
      onActualizar(d.desvincularRecursoPublicacion);
    });
  }

  async function eliminar() {
    if (!confirmarEliminar) return setConfirmarEliminar(true);
    await ejecutar(async () => {
      await gqlRequest(MUTATION_ELIMINAR_PUBLICACION, { id: pub.id });
      onEliminada();
    });
  }

  return (
    <div className="pub-detalle">
      <div className="pub-meta">
        <span className={`estado-pub estado-pub-${pub.estado}`}>{etiquetaEstadoPublicacion(pub.estado)}</span>
        <span>
          {formatoFecha(pub.fecha, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}
          {pub.hora && ` · ${pub.hora}`}
        </span>
        {pub.plataformas.map((p) => (
          <span key={p} className="red">
            {etiquetaPlataforma(p)}
          </span>
        ))}
      </div>

      {pub.aprobadaPor && pub.estado === 'aprobada' && (
        <div className="aviso aviso-ok">
          Aprobada por {pub.aprobadaPor}
          {pub.aprobadaEn && ` el ${formatoFechaHora(pub.aprobadaEn)}`}
        </div>
      )}

      {pub.copy && <p className="pub-copy">{pub.copy}</p>}

      <div className="pub-seccion">
        <div className="tarjeta-cabecera">
          <h4>Contenido ({pub.archivos.length})</h4>
          {esEquipo && (
            <>
              <input
                ref={inputArchivos}
                type="file"
                multiple
                accept="image/*,video/*,application/pdf"
                hidden
                onChange={(e) => subir(e.target.files)}
              />
              <button className="btn btn-secundario btn-chico" onClick={() => inputArchivos.current?.click()} disabled={!!subiendo}>
                + Subir contenido
              </button>
            </>
          )}
        </div>
        {subiendo && (
          <div className="progreso">
            <span>
              Subiendo {subiendo.nombre}… {subiendo.progreso}%
            </span>
            <span className="barra-pista">
              <span className="barra-relleno" style={{ width: `${subiendo.progreso}%` }} />
            </span>
          </div>
        )}
        {pub.archivos.length === 0 && !subiendo && (
          <p className="texto-suave">{esEquipo ? 'Aún no se subió el contenido producido.' : 'El equipo aún no sube el contenido.'}</p>
        )}
        <div className="galeria">
          {pub.archivos.map((a) => (
            <figure key={a.id} className="galeria-item">
              {esImagen(a.contentType) ? (
                <a href={a.url} target="_blank" rel="noreferrer">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={a.url} alt={a.nombre} loading="lazy" />
                </a>
              ) : esVideo(a.contentType) ? (
                <video src={a.url} controls preload="metadata" />
              ) : (
                <a className="archivo-generico" href={a.url} target="_blank" rel="noreferrer">
                  {a.nombre.split('.').pop()?.toUpperCase() || 'ARCHIVO'}
                </a>
              )}
              <figcaption>
                <span title={a.nombre}>{a.nombre}</span>
                <span className="galeria-acciones">
                  <a href={a.urlDescarga}>Descargar</a>
                  {esEquipo && (
                    <button className="link-peligro" onClick={() => quitarArchivo(a)} disabled={ocupado}>
                      Quitar
                    </button>
                  )}
                </span>
                <span className="texto-suave">{formatoTamano(a.tamano)}</span>
              </figcaption>
            </figure>
          ))}
        </div>
      </div>

      <div className="pub-seccion">
        <div className="tarjeta-cabecera">
          <h4>Recursos vinculados ({pub.recursos.length})</h4>
          {!eligiendoRecursos && (
            <button className="btn btn-secundario btn-chico" onClick={() => setEligiendoRecursos(true)} disabled={ocupado}>
              + Vincular recursos
            </button>
          )}
        </div>
        {eligiendoRecursos ? (
          <SelectorRecursos
            clienteId={pub.clienteId}
            yaVinculados={pub.recursos.map((r) => r.id)}
            ocupado={ocupado}
            onVincular={vincular}
            onCancelar={() => setEligiendoRecursos(false)}
          />
        ) : (
          <>
            {pub.recursos.length === 0 && (
              <p className="texto-suave">
                Elige imágenes o videos de las carpetas de Recursos para producir esta publicación.
              </p>
            )}
            <div className="galeria">
              {pub.recursos.map((r) => (
                <figure key={r.id} className="galeria-item">
                  {esImagen(r.contentType) ? (
                    <a href={r.url} target="_blank" rel="noreferrer">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={r.url} alt={r.nombre} loading="lazy" />
                    </a>
                  ) : esVideo(r.contentType) ? (
                    <video src={r.url} controls preload="metadata" />
                  ) : (
                    <a className="archivo-generico" href={r.url} target="_blank" rel="noreferrer">
                      {r.nombre.split('.').pop()?.toUpperCase() || 'ARCHIVO'}
                    </a>
                  )}
                  <figcaption>
                    <span title={r.nombre}>{r.nombre}</span>
                    <span className="texto-suave" title={r.carpetaRuta ?? 'Recursos'}>
                      📁 {r.carpetaRuta ?? 'Recursos'}
                    </span>
                    <EstadoBadge archivo={r} />
                    <span className="galeria-acciones">
                      <a href={r.urlDescarga}>Descargar</a>
                      <button className="link-peligro" onClick={() => desvincular(r)} disabled={ocupado}>
                        Desvincular
                      </button>
                    </span>
                  </figcaption>
                </figure>
              ))}
            </div>
          </>
        )}
      </div>

      <div className="pub-seccion">
        <h4>Comentarios</h4>
        {pub.comentarios.length === 0 && <p className="texto-suave">Sin comentarios todavía.</p>}
        <ul className="comentarios">
          {pub.comentarios.map((c) => (
            <li key={c.id} className={`comentario comentario-${c.autorTipo}${c.evento ? ` comentario-evento-${c.evento}` : ''}`}>
              <div className="comentario-cabecera">
                <strong>{c.autorNombre}</strong>
                <span className="pill">{c.autorTipo === 'cliente' ? 'cliente' : 'equipo'}</span>
                {c.evento === 'aprobada' && <span className="estado-pub estado-pub-aprobada">Aprobó</span>}
                {c.evento === 'cambios_solicitados' && (
                  <span className="estado-pub estado-pub-cambios_solicitados">Pidió cambios</span>
                )}
                {c.evento === 'en_revision' && <span className="estado-pub estado-pub-en_revision">Enviado a revisión</span>}
                <span className="texto-suave">{formatoFechaHora(c.createdAt)}</span>
              </div>
              <p>{c.texto}</p>
            </li>
          ))}
        </ul>

        <form className="comentar" onSubmit={enviarComentario}>
          <textarea
            rows={2}
            placeholder={modoCambios ? 'Describe qué cambios necesitas…' : 'Escribe un comentario…'}
            value={comentario}
            onChange={(e) => setComentario(e.target.value)}
          />
          <div className="acciones">
            {modoCambios && (
              <button type="button" className="btn btn-secundario btn-chico" onClick={() => setModoCambios(false)}>
                Cancelar
              </button>
            )}
            <button type="submit" className="btn btn-secundario btn-chico" disabled={ocupado || !comentario.trim()}>
              {modoCambios ? 'Enviar solicitud de cambios' : 'Comentar'}
            </button>
          </div>
        </form>
      </div>

      <div className="acciones pub-acciones">
        {esEquipo && (
          <button className="btn btn-peligro empuja-izquierda" onClick={eliminar} disabled={ocupado}>
            {confirmarEliminar ? '¿Seguro? Clic de nuevo' : 'Eliminar'}
          </button>
        )}
        {esEquipo && (
          <button className="btn btn-secundario" onClick={onEditar}>
            Editar
          </button>
        )}
        {esEquipo && pub.estado !== 'en_revision' && pub.estado !== 'aprobada' && pub.estado !== 'publicada' && (
          <button className="btn btn-secundario" onClick={() => cambiarEstado('en_revision')} disabled={ocupado || pub.archivos.length === 0} title={pub.archivos.length === 0 ? 'Sube el contenido primero' : ''}>
            Enviar a revisión
          </button>
        )}
        {esEquipo && pub.estado === 'aprobada' && (
          <button className="btn btn-primario" onClick={() => cambiarEstado('publicada')} disabled={ocupado}>
            Marcar como publicada
          </button>
        )}
        {puedeAprobar && (enRevision || pub.estado === 'aprobada') && pub.estado !== 'cambios_solicitados' && !modoCambios && (
          <button className="btn btn-secundario" onClick={() => setModoCambios(true)} disabled={ocupado}>
            Solicitar cambios
          </button>
        )}
        {puedeAprobar && enRevision && (
          <button className="btn btn-aprobar" onClick={aprobar} disabled={ocupado}>
            ✓ Aprobar para publicar
          </button>
        )}
      </div>
    </div>
  );
}
