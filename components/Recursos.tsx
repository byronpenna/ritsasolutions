'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { gqlRequest } from '@/lib/graphql-client';
import {
  MUTATION_CAMBIAR_ESTADO_RECURSO,
  MUTATION_CREAR_CARPETA,
  MUTATION_ELIMINAR_CARPETA,
  MUTATION_MOVER_CARPETA,
  MUTATION_MOVER_RECURSO,
  MUTATION_ELIMINAR_RECURSO,
  MUTATION_REGISTRAR_RECURSO,
  MUTATION_RENOMBRAR_CARPETA,
  QUERY_RECURSOS,
} from '@/lib/queries';
import { ESTADOS_RECURSO, esImagen, esVideo, etiquetaEstadoRecurso, formatoFechaHora, formatoTamano } from '@/lib/constants';
import { subirArchivo } from '@/lib/subida';
import type { Archivo, Carpeta, EstadoRecurso, ExploradorRecursos } from '@/lib/types';
import Modal from './Modal';
import VisorPdf from './VisorPdf';

interface Props {
  clienteId?: string | null; // equipo: cliente elegido; portal: se ignora
  esEquipo: boolean;
  // aprobador del cliente (portal) o admin del tenant (equipo)
  puedeAprobar?: boolean;
}

// tipo MIME propio para distinguir "mover un item" de "soltar archivos del
// sistema" (que sube). Así arrastrar una carpeta nunca dispara una subida.
const TIPO_ITEM = 'application/x-ritsa-item';
type ItemArrastrado = { tipo: 'carpeta' | 'archivo'; id: string };
const RAIZ = '__raiz__';
const esItemInterno = (e: React.DragEvent) => Array.from(e.dataTransfer.types).includes(TIPO_ITEM);

interface Subida {
  id: string;
  nombre: string;
  progreso: number;
  error?: string;
}

export default function Recursos({ clienteId, esEquipo, puedeAprobar = false }: Props) {
  const [carpetaId, setCarpetaId] = useState<string | null>(null);
  const [datos, setDatos] = useState<ExploradorRecursos | null>(null);
  const [error, setError] = useState('');
  const [subidas, setSubidas] = useState<Subida[]>([]);
  const [arrastrando, setArrastrando] = useState(false);
  const [carpetaModal, setCarpetaModal] = useState<{ modo: 'nueva' } | { modo: 'renombrar'; carpeta: Carpeta } | null>(null);
  const [vista, setVista] = useState<Archivo | null>(null);
  const [confirmar, setConfirmar] = useState<string | null>(null);
  const [arrastrado, setArrastrado] = useState<ItemArrastrado | null>(null);
  const [destinoActivo, setDestinoActivo] = useState<string | null>(null);
  const [aviso, setAviso] = useState('');
  const inputArchivos = useRef<HTMLInputElement>(null);

  const cargar = useCallback(async () => {
    try {
      const d = await gqlRequest<{ recursos: ExploradorRecursos }>(QUERY_RECURSOS, {
        clienteId: clienteId ?? null,
        carpetaId,
      });
      setDatos(d.recursos);
      setError('');
    } catch (e) {
      setError((e as Error).message);
    }
  }, [clienteId, carpetaId]);

  useEffect(() => {
    cargar();
  }, [cargar]);

  async function subir(files: FileList | File[]) {
    const lista = Array.from(files);
    if (!lista.length) return;
    const nuevas = lista.map((f) => ({ id: `${f.name}-${f.size}-${Math.random()}`, nombre: f.name, progreso: 0 }));
    setSubidas((prev) => [...prev, ...nuevas]);
    // de a 3 en paralelo para no saturar la conexión
    const cola = lista.map((f, i) => ({ file: f, id: nuevas[i].id }));
    const trabajador = async () => {
      while (cola.length) {
        const { file, id } = cola.shift()!;
        try {
          const key = await subirArchivo(file, {
            destino: 'recursos',
            clienteId,
            onProgreso: (p) => setSubidas((prev) => prev.map((s) => (s.id === id ? { ...s, progreso: p } : s))),
          });
          const d = await gqlRequest<{ registrarRecurso: Archivo }>(MUTATION_REGISTRAR_RECURSO, {
            clienteId: clienteId ?? null,
            carpetaId,
            key,
            nombre: file.name,
          });
          setDatos((prev) => (prev ? { ...prev, archivos: [d.registrarRecurso, ...prev.archivos] } : prev));
          setSubidas((prev) => prev.filter((s) => s.id !== id));
        } catch (e) {
          setSubidas((prev) => prev.map((s) => (s.id === id ? { ...s, error: (e as Error).message } : s)));
        }
      }
    };
    await Promise.all([trabajador(), trabajador(), trabajador()]);
    if (inputArchivos.current) inputArchivos.current.value = '';
  }

  async function eliminarArchivo(a: Archivo) {
    if (confirmar !== a.id) return setConfirmar(a.id);
    setConfirmar(null);
    try {
      await gqlRequest(MUTATION_ELIMINAR_RECURSO, { id: a.id });
      setDatos((prev) => (prev ? { ...prev, archivos: prev.archivos.filter((x) => x.id !== a.id) } : prev));
      setVista(null);
    } catch (e) {
      setError((e as Error).message);
    }
  }

  async function eliminarCarpeta(c: Carpeta) {
    if (confirmar !== c.id) return setConfirmar(c.id);
    setConfirmar(null);
    try {
      await gqlRequest(MUTATION_ELIMINAR_CARPETA, { id: c.id });
      setDatos((prev) => (prev ? { ...prev, carpetas: prev.carpetas.filter((x) => x.id !== c.id) } : prev));
    } catch (e) {
      setError((e as Error).message);
    }
  }

  // ── Mover (arrastrar y soltar) ──────────────────────────────────────
  async function mover(item: ItemArrastrado, destinoId: string | null) {
    if (destinoId === carpetaId) return; // ya está aquí
    if (item.tipo === 'carpeta' && item.id === destinoId) return;
    setError('');
    try {
      if (item.tipo === 'carpeta') {
        await gqlRequest(MUTATION_MOVER_CARPETA, { id: item.id, destinoId });
      } else {
        await gqlRequest(MUTATION_MOVER_RECURSO, { id: item.id, carpetaId: destinoId });
      }
      const nombreDestino =
        destinoId === null
          ? 'Recursos'
          : (datos?.carpetas.find((c) => c.id === destinoId) ?? datos?.ruta.find((c) => c.id === destinoId))?.nombre;
      const nombreItem =
        item.tipo === 'carpeta'
          ? datos?.carpetas.find((c) => c.id === item.id)?.nombre
          : datos?.archivos.find((a) => a.id === item.id)?.nombre;
      // sale de la vista actual (se fue a otra carpeta)
      setDatos((prev) =>
        prev
          ? item.tipo === 'carpeta'
            ? { ...prev, carpetas: prev.carpetas.filter((c) => c.id !== item.id) }
            : { ...prev, archivos: prev.archivos.filter((a) => a.id !== item.id) }
          : prev
      );
      setAviso(`“${nombreItem ?? 'Elemento'}” se movió a “${nombreDestino ?? 'carpeta'}”.`);
      setTimeout(() => setAviso(''), 3500);
    } catch (e) {
      setError((e as Error).message);
    }
  }

  function iniciarArrastre(e: React.DragEvent, item: ItemArrastrado) {
    e.dataTransfer.setData(TIPO_ITEM, JSON.stringify(item));
    e.dataTransfer.effectAllowed = 'move';
    setArrastrado(item);
  }

  function terminarArrastre() {
    setArrastrado(null);
    setDestinoActivo(null);
  }

  // props para que una carpeta (o una miga de la ruta) acepte items soltados
  function destino(destinoId: string | null) {
    const clave = destinoId ?? RAIZ;
    const valido = (e: React.DragEvent) =>
      esItemInterno(e) && !(arrastrado?.tipo === 'carpeta' && arrastrado.id === destinoId) && destinoId !== carpetaId;
    return {
      onDragOver: (e: React.DragEvent) => {
        if (!valido(e)) return;
        e.preventDefault();
        e.stopPropagation();
        e.dataTransfer.dropEffect = 'move';
        if (destinoActivo !== clave) setDestinoActivo(clave);
      },
      onDragLeave: (e: React.DragEvent) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
          setDestinoActivo((d) => (d === clave ? null : d));
        }
      },
      onDrop: (e: React.DragEvent) => {
        if (!esItemInterno(e)) return;
        e.preventDefault();
        e.stopPropagation();
        const item = JSON.parse(e.dataTransfer.getData(TIPO_ITEM)) as ItemArrastrado;
        terminarArrastre();
        mover(item, destinoId);
      },
    };
  }

  const claseDestino = (destinoId: string | null) => (destinoActivo === (destinoId ?? RAIZ) ? ' destino-activo' : '');

  // el cliente solo borra lo que subió él; el equipo, todo
  const puedeBorrar = (a: Archivo) => esEquipo || a.autorTipo === 'cliente';

  return (
    <div
      className={`recursos${arrastrando ? ' arrastrando' : ''}`}
      onDragOver={(e) => {
        if (esItemInterno(e)) return; // mover, no subir
        e.preventDefault();
        setArrastrando(true);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setArrastrando(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        setArrastrando(false);
        if (esItemInterno(e)) return terminarArrastre();
        subir(e.dataTransfer.files);
      }}
    >
      <div className="recursos-barra">
        <nav className="migas">
          <button
            className={`${carpetaId ? 'miga' : 'miga actual'}${claseDestino(null)}`}
            onClick={() => setCarpetaId(null)}
            {...destino(null)}
          >
            Recursos
          </button>
          {datos?.ruta.map((c) => (
            <span key={c.id}>
              <span className="miga-sep">/</span>
              <button
                className={`${c.id === carpetaId ? 'miga actual' : 'miga'}${claseDestino(c.id)}`}
                onClick={() => setCarpetaId(c.id)}
                {...destino(c.id)}
              >
                {c.nombre}
              </button>
            </span>
          ))}
        </nav>
        <div className="acciones">
          <button className="btn btn-secundario" onClick={() => setCarpetaModal({ modo: 'nueva' })}>
            + Carpeta
          </button>
          <input ref={inputArchivos} type="file" multiple hidden onChange={(e) => e.target.files && subir(e.target.files)} />
          <button className="btn btn-primario" onClick={() => inputArchivos.current?.click()}>
            ↑ Subir archivos
          </button>
        </div>
      </div>

      {error && <div className="aviso aviso-error">{error}</div>}
      {aviso && <div className="aviso aviso-ok">{aviso}</div>}
      {arrastrado && (
        <div className="ayuda-mover">
          Suelta sobre una carpeta para moverlo{datos?.carpeta ? ', o sobre la ruta de arriba para subirlo de nivel' : ''}.
        </div>
      )}

      {subidas.length > 0 && (
        <div className="subidas">
          {subidas.map((s) => (
            <div key={s.id} className={s.error ? 'subida subida-error' : 'subida'}>
              <span className="subida-nombre">{s.nombre}</span>
              {s.error ? (
                <>
                  <span>{s.error}</span>
                  <button className="link-peligro" onClick={() => setSubidas((prev) => prev.filter((x) => x.id !== s.id))}>
                    Cerrar
                  </button>
                </>
              ) : (
                <>
                  <span className="barra-pista">
                    <span className="barra-relleno" style={{ width: `${s.progreso}%` }} />
                  </span>
                  <span className="barra-valor">{s.progreso}%</span>
                </>
              )}
            </div>
          ))}
        </div>
      )}

      {!datos && !error && <div className="cargando">Cargando…</div>}

      {datos && datos.carpetas.length === 0 && datos.archivos.length === 0 && subidas.length === 0 && (
        <div className="vacio zona-soltar">
          <h2>{datos.carpeta ? 'Carpeta vacía' : 'Aún no hay recursos'}</h2>
          <p>
            Arrastra aquí fotos, videos o documentos, o usa “Subir archivos”.
            {!esEquipo && ' El equipo los tomará para producir tus publicaciones.'}
          </p>
        </div>
      )}

      {datos && (datos.carpetas.length > 0 || datos.archivos.length > 0) && (
        <div className="explorador">
          {datos.carpetas.map((c) => (
            <div
              key={c.id}
              className={`item-carpeta${arrastrado?.id === c.id ? ' arrastrandose' : ''}${claseDestino(c.id)}`}
              onDoubleClick={() => setCarpetaId(c.id)}
              draggable
              onDragStart={(e) => iniciarArrastre(e, { tipo: 'carpeta', id: c.id })}
              onDragEnd={terminarArrastre}
              {...destino(c.id)}
              title="Arrastra para mover dentro de otra carpeta"
            >
              <button className="item-carpeta-abrir" onClick={() => setCarpetaId(c.id)}>
                <span className="icono-carpeta" aria-hidden />
                <span className="item-nombre" title={c.nombre}>
                  {c.nombre}
                </span>
              </button>
              <div className="item-acciones">
                <button onClick={() => setCarpetaModal({ modo: 'renombrar', carpeta: c })}>Renombrar</button>
                <button className="link-peligro" onClick={() => eliminarCarpeta(c)}>
                  {confirmar === c.id ? '¿Borrar todo?' : 'Eliminar'}
                </button>
              </div>
            </div>
          ))}
          {datos.archivos.map((a) => (
            <div
              key={a.id}
              className={`item-archivo${arrastrado?.id === a.id ? ' arrastrandose' : ''}`}
              draggable
              onDragStart={(e) => iniciarArrastre(e, { tipo: 'archivo', id: a.id })}
              onDragEnd={terminarArrastre}
            >
              <button className="item-miniatura" onClick={() => setVista(a)}>
                {esImagen(a.contentType) ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={a.url} alt={a.nombre} loading="lazy" draggable={false} />
                ) : esVideo(a.contentType) ? (
                  <>
                    <video src={a.url} preload="metadata" muted draggable={false} />
                    <span className="icono-play" aria-hidden>
                      ▶
                    </span>
                  </>
                ) : (
                  <span className="archivo-generico">{a.nombre.split('.').pop()?.toUpperCase() || 'ARCHIVO'}</span>
                )}
              </button>
              <div className="item-info">
                <span className="item-nombre" title={a.nombre}>
                  {a.nombre}
                </span>
                <span className="texto-suave">
                  {formatoTamano(a.tamano)} · {a.autorTipo === 'cliente' ? 'cliente' : 'equipo'}
                </span>
                <EstadoBadge archivo={a} />
              </div>
              <div className="item-acciones">
                <a href={a.urlDescarga}>Descargar</a>
                {puedeBorrar(a) && (
                  <button className="link-peligro" onClick={() => eliminarArchivo(a)}>
                    {confirmar === a.id ? '¿Seguro?' : 'Eliminar'}
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {arrastrando && <div className="soltar-overlay">Suelta los archivos para subirlos aquí</div>}

      {carpetaModal && (
        <CarpetaModal
          inicial={carpetaModal.modo === 'renombrar' ? carpetaModal.carpeta.nombre : ''}
          titulo={carpetaModal.modo === 'nueva' ? 'Nueva carpeta' : 'Renombrar carpeta'}
          onCerrar={() => setCarpetaModal(null)}
          onGuardar={async (nombre) => {
            if (carpetaModal.modo === 'nueva') {
              const d = await gqlRequest<{ crearCarpeta: Carpeta }>(MUTATION_CREAR_CARPETA, {
                clienteId: clienteId ?? null,
                parentId: carpetaId,
                nombre,
              });
              setDatos((prev) =>
                prev
                  ? { ...prev, carpetas: [...prev.carpetas, d.crearCarpeta].sort((a, b) => a.nombre.localeCompare(b.nombre)) }
                  : prev
              );
            } else {
              const d = await gqlRequest<{ renombrarCarpeta: Carpeta }>(MUTATION_RENOMBRAR_CARPETA, {
                id: carpetaModal.carpeta.id,
                nombre,
              });
              setDatos((prev) =>
                prev ? { ...prev, carpetas: prev.carpetas.map((c) => (c.id === d.renombrarCarpeta.id ? d.renombrarCarpeta : c)) } : prev
              );
            }
            setCarpetaModal(null);
          }}
        />
      )}

      {vista && (
        <Modal titulo={vista.nombre} onCerrar={() => setVista(null)} ancho>
          <div className="visor">
            {esImagen(vista.contentType) ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={vista.url} alt={vista.nombre} />
            ) : esVideo(vista.contentType) ? (
              <video src={vista.url} controls autoPlay />
            ) : esPdf(vista) ? (
              <VisorPdf url={vista.url} urlDescarga={vista.urlDescarga} nombre={vista.nombre} />
            ) : (
              <p className="texto-suave">Este tipo de archivo no tiene vista previa.</p>
            )}
          </div>
          <RevisionRecurso
            archivo={vista}
            puedeAprobar={puedeAprobar}
            esEquipo={esEquipo}
            onCambio={(a) => {
              setVista(a);
              setDatos((prev) => (prev ? { ...prev, archivos: prev.archivos.map((x) => (x.id === a.id ? a : x)) } : prev));
            }}
          />
          <div className="acciones visor-pie">
            <span className="texto-suave empuja-izquierda">
              {formatoTamano(vista.tamano)} · subido por {vista.subidoPor ?? '—'} · {formatoFechaHora(vista.createdAt)}
            </span>
            {puedeBorrar(vista) && (
              <button className="btn btn-peligro" onClick={() => eliminarArchivo(vista)}>
                {confirmar === vista.id ? '¿Seguro? Clic de nuevo' : 'Eliminar'}
              </button>
            )}
            <a className="btn btn-primario" href={vista.urlDescarga}>
              Descargar
            </a>
          </div>
        </Modal>
      )}
    </div>
  );
}

function CarpetaModal({
  inicial,
  titulo,
  onGuardar,
  onCerrar,
}: {
  inicial: string;
  titulo: string;
  onGuardar: (nombre: string) => Promise<void>;
  onCerrar: () => void;
}) {
  const [nombre, setNombre] = useState(inicial);
  const [error, setError] = useState('');
  const [guardando, setGuardando] = useState(false);
  return (
    <Modal titulo={titulo} onCerrar={onCerrar}>
      <form
        className="form-grid"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!nombre.trim()) return setError('Escribe un nombre');
          setGuardando(true);
          try {
            await onGuardar(nombre.trim());
          } catch (err) {
            setError((err as Error).message);
          } finally {
            setGuardando(false);
          }
        }}
      >
        <div className="campo span-2">
          <label>Nombre</label>
          <input value={nombre} onChange={(e) => setNombre(e.target.value)} autoFocus placeholder="Ej.: Fotos de la clínica" />
        </div>
        {error && <div className="aviso aviso-error span-2">{error}</div>}
        <div className="acciones span-2">
          <button type="button" className="btn btn-secundario" onClick={onCerrar}>
            Cancelar
          </button>
          <button type="submit" className="btn btn-primario" disabled={guardando}>
            Guardar
          </button>
        </div>
      </form>
    </Modal>
  );
}

export function EstadoBadge({ archivo }: { archivo: Archivo }) {
  if (!archivo.estado) return null;
  return (
    <span
      className={`estado-recurso estado-recurso-${archivo.estado}`}
      title={archivo.estadoObservaciones ?? undefined}
    >
      {etiquetaEstadoRecurso(archivo.estado)}
    </span>
  );
}

// Estado de revisión del recurso + formulario para cambiarlo (aprobador)
function RevisionRecurso({
  archivo,
  puedeAprobar,
  esEquipo,
  onCambio,
}: {
  archivo: Archivo;
  puedeAprobar: boolean;
  esEquipo: boolean;
  onCambio: (a: Archivo) => void;
}) {
  const [estado, setEstado] = useState<EstadoRecurso>(archivo.estado ?? 'pendiente');
  const [observaciones, setObservaciones] = useState(archivo.estadoObservaciones ?? '');
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    setEstado(archivo.estado ?? 'pendiente');
    setObservaciones(archivo.estadoObservaciones ?? '');
    setError('');
  }, [archivo]);

  const requiere = ESTADOS_RECURSO.find((e) => e.valor === estado)?.requiereObservaciones ?? false;
  const sinCambios = estado === (archivo.estado ?? 'pendiente') && observaciones.trim() === (archivo.estadoObservaciones ?? '');

  async function guardar() {
    setError('');
    if (requiere && !observaciones.trim()) return setError('Escribe las observaciones para este estado');
    setGuardando(true);
    try {
      const d = await gqlRequest<{ cambiarEstadoRecurso: Archivo }>(MUTATION_CAMBIAR_ESTADO_RECURSO, {
        id: archivo.id,
        estado,
        observaciones: observaciones.trim() || null,
      });
      onCambio(d.cambiarEstadoRecurso);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setGuardando(false);
    }
  }

  return (
    <div className="revision-recurso">
      <div className="revision-actual">
        <EstadoBadge archivo={archivo} />
        {archivo.estadoPor && (
          <span className="texto-suave">
            por {archivo.estadoPor}
            {archivo.estadoEn ? ` · ${formatoFechaHora(archivo.estadoEn)}` : ''}
          </span>
        )}
      </div>
      {archivo.estadoObservaciones && <p className="notas revision-obs">{archivo.estadoObservaciones}</p>}

      {puedeAprobar ? (
        <div className="revision-form">
          <div className="chips" role="radiogroup" aria-label="Estado del recurso">
            {ESTADOS_RECURSO.map((e) => (
              <button
                key={e.valor}
                type="button"
                role="radio"
                aria-checked={estado === e.valor}
                className={`chip estado-chip-${e.valor}${estado === e.valor ? ' activo' : ''}`}
                onClick={() => setEstado(e.valor)}
              >
                {e.etiqueta}
              </button>
            ))}
          </div>
          {(requiere || observaciones) && (
            <textarea
              rows={3}
              value={observaciones}
              onChange={(e) => setObservaciones(e.target.value)}
              maxLength={2000}
              placeholder={requiere ? 'Observaciones (obligatorias)' : 'Observaciones (opcional)'}
            />
          )}
          {error && <div className="aviso aviso-error">{error}</div>}
          <div className="revision-acciones">
            {esEquipo && <small className="texto-suave">Como admin, cambias el estado en nombre del cliente.</small>}
            <button className="btn btn-primario btn-chico" onClick={guardar} disabled={guardando || sinCambios}>
              {guardando ? 'Guardando…' : 'Guardar estado'}
            </button>
          </div>
        </div>
      ) : (
        !esEquipo && (
          <small className="texto-suave">Solo los aprobadores de tu empresa pueden cambiar el estado.</small>
        )
      )}
    </div>
  );
}

// algunos navegadores suben PDFs como octet-stream: se mira también la extensión
const esPdf = (a: Archivo) => a.contentType === 'application/pdf' || /\.pdf$/i.test(a.nombre);
