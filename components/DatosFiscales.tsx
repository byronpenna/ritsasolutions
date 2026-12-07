'use client';

import { useEffect, useState } from 'react';
import { gqlRequest } from '@/lib/graphql-client';
import {
  MUTATION_GUARDAR_FISCALES_CLIENTE,
  MUTATION_GUARDAR_FISCALES_TENANT,
  QUERY_DATOS_FISCALES_CLIENTE,
  QUERY_DATOS_FISCALES_TENANT,
} from '@/lib/queries';
import { TARJETA_TIPOS, subirTarjeta } from '@/lib/subida';
import type { DatosFiscales as Fiscales, DatosFiscalesInput } from '@/lib/types';

interface Props {
  // tenant: la agencia que factura; cliente: a quién se le factura
  ambito: 'tenant' | 'cliente';
  // equipo: id del cliente; portal: se omite (siempre el suyo)
  clienteId?: string;
  puedeEditar: boolean;
}

const CAMPOS = ['nombre', 'nrc', 'nit', 'giro', 'direccion', 'correoFactura', 'telefono'] as const;
type Campo = (typeof CAMPOS)[number];
type Formulario = Record<Campo, string>;

const vacio = (d: Fiscales | null): Formulario =>
  Object.fromEntries(CAMPOS.map((c) => [c, d?.[c] ?? ''])) as Formulario;

const esImagenVisible = (tipo: string) => tipo.startsWith('image/') && !tipo.includes('heic') && !tipo.includes('heif');

export default function DatosFiscales({ ambito, clienteId, puedeEditar }: Props) {
  const paraTenant = ambito === 'tenant';
  const [datos, setDatos] = useState<Fiscales | null>(null);
  const [cargado, setCargado] = useState(false);
  const [editando, setEditando] = useState(false);
  const [f, setF] = useState<Formulario>(vacio(null));
  const [archivo, setArchivo] = useState<File | null>(null);
  const [vistaPrevia, setVistaPrevia] = useState('');
  const [quitarTarjeta, setQuitarTarjeta] = useState(false);
  const [error, setError] = useState('');
  const [ok, setOk] = useState('');
  const [guardando, setGuardando] = useState(false);

  useEffect(() => {
    const req = paraTenant
      ? gqlRequest<{ datosFiscalesTenant: Fiscales | null }>(QUERY_DATOS_FISCALES_TENANT).then((d) => d.datosFiscalesTenant)
      : gqlRequest<{ datosFiscalesCliente: Fiscales | null }>(QUERY_DATOS_FISCALES_CLIENTE, {
          clienteId: clienteId ?? null,
        }).then((d) => d.datosFiscalesCliente);
    req
      .then((d) => {
        setDatos(d);
        setF(vacio(d));
        // sin datos aún: directo al formulario
        if (!d && puedeEditar) setEditando(true);
      })
      .catch((e) => setError(e.message))
      .finally(() => setCargado(true));
  }, [paraTenant, clienteId, puedeEditar]);

  useEffect(() => {
    if (!archivo) return setVistaPrevia('');
    const url = URL.createObjectURL(archivo);
    setVistaPrevia(url);
    return () => URL.revokeObjectURL(url);
  }, [archivo]);

  const set = (campo: Campo) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    setF({ ...f, [campo]: e.target.value });

  function elegirArchivo(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0] ?? null;
    e.target.value = '';
    setError('');
    if (!file) return;
    if (!TARJETA_TIPOS.includes(file.type)) return setError('La tarjeta debe ser una imagen (JPG, PNG, WEBP, HEIC) o PDF');
    if (file.size > 10 * 1024 ** 2) return setError('La imagen de la tarjeta supera el máximo de 10 MB');
    setArchivo(file);
    setQuitarTarjeta(false);
  }

  function cancelar() {
    setF(vacio(datos));
    setArchivo(null);
    setQuitarTarjeta(false);
    setError('');
    setEditando(false);
  }

  async function guardar(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setOk('');
    setGuardando(true);
    try {
      const input: DatosFiscalesInput = { ...f };
      if (archivo) {
        input.tarjetaKey = await subirTarjeta(archivo, { paraTenant, clienteId });
        input.tarjetaNombre = archivo.name;
      } else if (quitarTarjeta) {
        input.quitarTarjeta = true;
      }
      const nuevos = paraTenant
        ? (await gqlRequest<{ guardarDatosFiscalesTenant: Fiscales }>(MUTATION_GUARDAR_FISCALES_TENANT, { input }))
            .guardarDatosFiscalesTenant
        : (
            await gqlRequest<{ guardarDatosFiscalesCliente: Fiscales }>(MUTATION_GUARDAR_FISCALES_CLIENTE, {
              clienteId: clienteId ?? null,
              input,
            })
          ).guardarDatosFiscalesCliente;
      setDatos(nuevos);
      setF(vacio(nuevos));
      setArchivo(null);
      setQuitarTarjeta(false);
      setEditando(false);
      setOk('Datos fiscales guardados');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setGuardando(false);
    }
  }

  if (!cargado) return <div className="cargando">Cargando…</div>;

  const tarjetaActual = quitarTarjeta ? null : datos?.tarjeta ?? null;

  if (!editando) {
    return (
      <section className="tarjeta fiscal">
        <div className="tarjeta-cabecera">
          <h3>Datos fiscales</h3>
          {puedeEditar && (
            <button className="btn btn-secundario btn-chico" onClick={() => { setOk(''); setEditando(true); }}>
              Editar
            </button>
          )}
        </div>
        {ok && <div className="aviso aviso-ok">{ok}</div>}
        {error && <div className="aviso aviso-error">{error}</div>}
        {!datos ? (
          <p className="texto-suave">Aún no se han registrado datos fiscales.</p>
        ) : (
          <div className="fiscal-cuerpo">
            <dl className="datos">
              <dt>Nombre</dt>
              <dd>{datos.nombre || '—'}</dd>
              <dt>NRC</dt>
              <dd>{datos.nrc || '—'}</dd>
              <dt>NIT</dt>
              <dd>{datos.nit || '—'}</dd>
              <dt>Giro</dt>
              <dd>{datos.giro || '—'}</dd>
              <dt>Dirección</dt>
              <dd className="pre">{datos.direccion || '—'}</dd>
              <dt>Correo factura</dt>
              <dd>{datos.correoFactura ? <a href={`mailto:${datos.correoFactura}`}>{datos.correoFactura}</a> : '—'}</dd>
              <dt>Teléfono</dt>
              <dd>{datos.telefono || '—'}</dd>
            </dl>
            <Tarjeta tarjeta={datos.tarjeta} />
          </div>
        )}
        {datos?.actualizadoPor && (
          <p className="texto-suave fiscal-pie">
            Actualizado por {datos.actualizadoPor} · {new Date(datos.updatedAt).toLocaleString('es-SV')}
          </p>
        )}
      </section>
    );
  }

  return (
    <section className="tarjeta fiscal">
      <h3>Datos fiscales</h3>
      <form className="form-grid" onSubmit={guardar}>
        <div className="campo span-2">
          <label htmlFor="fNombre">Nombre / razón social</label>
          <input id="fNombre" value={f.nombre} onChange={set('nombre')} maxLength={200} autoFocus />
        </div>
        <div className="campo">
          <label htmlFor="fNrc">NRC</label>
          <input id="fNrc" value={f.nrc} onChange={set('nrc')} placeholder="123456-7" maxLength={20} />
        </div>
        <div className="campo">
          <label htmlFor="fNit">NIT</label>
          <input id="fNit" value={f.nit} onChange={set('nit')} placeholder="0614-010190-101-1" maxLength={20} />
        </div>
        <div className="campo span-2">
          <label htmlFor="fGiro">Giro</label>
          <input id="fGiro" value={f.giro} onChange={set('giro')} placeholder="Actividad económica" maxLength={200} />
        </div>
        <div className="campo span-2">
          <label htmlFor="fDireccion">Dirección</label>
          <textarea id="fDireccion" rows={2} value={f.direccion} onChange={set('direccion')} maxLength={500} />
        </div>
        <div className="campo">
          <label htmlFor="fCorreo">Correo electrónico de factura</label>
          <input id="fCorreo" type="email" value={f.correoFactura} onChange={set('correoFactura')} maxLength={254} />
        </div>
        <div className="campo">
          <label htmlFor="fTelefono">Número de teléfono</label>
          <input id="fTelefono" type="tel" value={f.telefono} onChange={set('telefono')} placeholder="+503 2222-3333" maxLength={30} />
        </div>

        <div className="campo span-2">
          <label htmlFor="fTarjeta">Imagen de la tarjeta (opcional)</label>
          <div className="fiscal-tarjeta-editar">
            {archivo ? (
              vistaPrevia && esImagenVisible(archivo.type) ? (
                <img src={vistaPrevia} alt="Vista previa de la tarjeta" className="fiscal-tarjeta-img" />
              ) : (
                <div className="archivo-generico fiscal-tarjeta-img">{archivo.type === 'application/pdf' ? 'PDF' : 'IMAGEN'}</div>
              )
            ) : (
              tarjetaActual && <Tarjeta tarjeta={tarjetaActual} />
            )}
            <div className="fiscal-tarjeta-acciones">
              <label className="btn btn-secundario btn-chico">
                {archivo || tarjetaActual ? 'Reemplazar' : 'Subir imagen'}
                <input id="fTarjeta" type="file" accept={TARJETA_TIPOS.join(',')} onChange={elegirArchivo} hidden />
              </label>
              {archivo && (
                <button type="button" className="link-peligro" onClick={() => setArchivo(null)}>
                  Descartar “{archivo.name}”
                </button>
              )}
              {!archivo && tarjetaActual && (
                <button type="button" className="link-peligro" onClick={() => setQuitarTarjeta(true)}>
                  Quitar tarjeta
                </button>
              )}
              {quitarTarjeta && <small>La tarjeta se eliminará al guardar.</small>}
              <small>JPG, PNG, WEBP, HEIC o PDF · máximo 10 MB</small>
            </div>
          </div>
        </div>

        {error && <div className="aviso aviso-error span-2">{error}</div>}

        <div className="acciones span-2">
          {datos && (
            <button type="button" className="btn btn-secundario" onClick={cancelar} disabled={guardando}>
              Cancelar
            </button>
          )}
          <button type="submit" className="btn btn-primario" disabled={guardando}>
            {guardando ? 'Guardando…' : 'Guardar'}
          </button>
        </div>
      </form>
    </section>
  );
}

function Tarjeta({ tarjeta }: { tarjeta: Fiscales['tarjeta'] }) {
  if (!tarjeta) return null;
  return (
    <figure className="galeria-item fiscal-tarjeta">
      {esImagenVisible(tarjeta.contentType) ? (
        <a href={tarjeta.url} target="_blank" rel="noreferrer">
          <img src={tarjeta.url} alt="Tarjeta fiscal" />
        </a>
      ) : (
        <div className="archivo-generico">{tarjeta.contentType === 'application/pdf' ? 'PDF' : 'IMAGEN'}</div>
      )}
      <figcaption>
        <span>{tarjeta.nombre}</span>
        <span className="galeria-acciones">
          <a href={tarjeta.url} target="_blank" rel="noreferrer">
            Ver
          </a>
          <a href={tarjeta.urlDescarga}>Descargar</a>
        </span>
      </figcaption>
    </figure>
  );
}
