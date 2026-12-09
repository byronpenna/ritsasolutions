'use client';

import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { gqlRequest } from '@/lib/graphql-client';
import {
  MUTATION_ACTUALIZAR_CLIENTE,
  MUTATION_ACTUALIZAR_CUENTA,
  MUTATION_CREAR_CUENTA,
  MUTATION_ELIMINAR_CLIENTE,
  MUTATION_ELIMINAR_CUENTA,
  QUERY_CLIENTE,
  QUERY_USUARIOS,
} from '@/lib/queries';
import {
  ESTADOS_CUENTA,
  PLATAFORMAS,
  etiquetaEstadoCliente,
  etiquetaEstadoCuenta,
  etiquetaPlataforma,
  formatoMoneda,
  formatoNumero,
} from '@/lib/constants';
import type { Cliente, ClienteInput, CuentaSocial, CuentaSocialInput, Usuario } from '@/lib/types';
import ClienteForm from '@/components/ClienteForm';
import Modal from '@/components/Modal';
import { useYo } from '@/components/AppShell';
import Calendario from '@/components/Calendario';
import Recursos from '@/components/Recursos';
import Contenido from '@/components/Contenido';
import AccesoPortal from '@/components/AccesoPortal';
import DatosFiscales from '@/components/DatosFiscales';
import Actividad from '@/components/Actividad';

const PESTANAS = [
  { clave: 'datos', etiqueta: 'Datos' },
  { clave: 'fiscal', etiqueta: 'Datos fiscales' },
  { clave: 'calendario', etiqueta: 'Calendario' },
  { clave: 'recursos', etiqueta: 'Recursos' },
  { clave: 'contenido', etiqueta: 'Contenido' },
  { clave: 'acceso', etiqueta: 'Acceso al portal' },
  { clave: 'actividad', etiqueta: 'Actividad' },
] as const;
type Pestana = (typeof PESTANAS)[number]['clave'];

export default function ClienteDetallePage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const { yo } = useYo();
  const [cliente, setCliente] = useState<Cliente | null>(null);
  const [usuarios, setUsuarios] = useState<Usuario[]>([]);
  const [editando, setEditando] = useState(false);
  const [cuentaEditando, setCuentaEditando] = useState<CuentaSocial | 'nueva' | null>(null);
  const [error, setError] = useState('');
  const [noEncontrado, setNoEncontrado] = useState(false);
  const [pestana, setPestana] = useState<Pestana>('datos');

  useEffect(() => {
    gqlRequest<{ cliente: Cliente | null }>(QUERY_CLIENTE, { id })
      .then((d) => (d.cliente ? setCliente(d.cliente) : setNoEncontrado(true)))
      .catch((e) => setError(e.message));
    gqlRequest<{ usuarios: Usuario[] }>(QUERY_USUARIOS)
      .then((d) => setUsuarios(d.usuarios))
      .catch(() => undefined);
  }, [id]);

  async function guardarCliente(input: ClienteInput) {
    const d = await gqlRequest<{ actualizarCliente: Cliente }>(MUTATION_ACTUALIZAR_CLIENTE, { id, input });
    setCliente(d.actualizarCliente);
    setEditando(false);
  }

  // eliminación en dos clics (sin window.confirm): el primero arma, el segundo confirma
  const [confirmarEliminar, setConfirmarEliminar] = useState(false);
  async function eliminarCliente() {
    if (!confirmarEliminar) {
      setConfirmarEliminar(true);
      setTimeout(() => setConfirmarEliminar(false), 4000);
      return;
    }
    try {
      await gqlRequest(MUTATION_ELIMINAR_CLIENTE, { id });
      router.push('/clientes');
    } catch (e) {
      setError((e as Error).message);
    }
  }

  async function guardarCuenta(input: CuentaSocialInput) {
    if (!cliente) return;
    if (cuentaEditando === 'nueva') {
      const d = await gqlRequest<{ crearCuentaSocial: CuentaSocial }>(MUTATION_CREAR_CUENTA, {
        clienteId: id,
        input,
      });
      setCliente({ ...cliente, cuentasSociales: [...cliente.cuentasSociales, d.crearCuentaSocial] });
    } else if (cuentaEditando) {
      const d = await gqlRequest<{ actualizarCuentaSocial: CuentaSocial }>(MUTATION_ACTUALIZAR_CUENTA, {
        id: cuentaEditando.id,
        input,
      });
      setCliente({
        ...cliente,
        cuentasSociales: cliente.cuentasSociales.map((c) =>
          c.id === d.actualizarCuentaSocial.id ? d.actualizarCuentaSocial : c
        ),
      });
    }
    setCuentaEditando(null);
  }

  async function eliminarCuenta(cuenta: CuentaSocial) {
    if (!cliente) return;
    const anterior = cliente;
    setCliente({ ...cliente, cuentasSociales: cliente.cuentasSociales.filter((c) => c.id !== cuenta.id) });
    setCuentaEditando(null);
    try {
      await gqlRequest(MUTATION_ELIMINAR_CUENTA, { id: cuenta.id });
    } catch (e) {
      setCliente(anterior);
      setError((e as Error).message);
    }
  }

  if (noEncontrado) {
    return (
      <div className="vacio">
        <h2>Cliente no encontrado</h2>
        <p>
          No existe o pertenece a otro tenant. <Link href="/clientes">Volver a clientes</Link>
        </p>
      </div>
    );
  }
  if (error && !cliente) return <div className="aviso aviso-error">{error}</div>;
  if (!cliente) return <div className="cargando">Cargando…</div>;

  return (
    <>
      <Link href="/clientes" className="volver">
        ← Clientes
      </Link>
      <div className="cabecera-pagina">
        <div>
          <h1>
            {cliente.nombre} <span className={`estado estado-${cliente.estado}`}>{etiquetaEstadoCliente(cliente.estado)}</span>
          </h1>
          <p className="subtitulo">{[cliente.industria, cliente.razonSocial].filter(Boolean).join(' · ') || '—'}</p>
        </div>
        <div className="acciones">
          {yo?.esTenantAdmin && (
            <button className="btn btn-peligro" onClick={eliminarCliente}>
              {confirmarEliminar ? '¿Seguro? Clic de nuevo' : 'Eliminar'}
            </button>
          )}
          <button className="btn btn-secundario" onClick={() => setEditando(true)}>
            Editar
          </button>
        </div>
      </div>

      {error && <div className="aviso aviso-error">{error}</div>}

      <div className="pestanas-pagina">
        {PESTANAS.map((p) => (
          <button key={p.clave} className={pestana === p.clave ? 'pestana activa' : 'pestana'} onClick={() => setPestana(p.clave)}>
            {p.etiqueta}
          </button>
        ))}
      </div>

      {pestana === 'calendario' && <Calendario clienteId={cliente.id} esEquipo puedeAprobar={!!yo?.esTenantAdmin} />}
      {pestana === 'recursos' && <Recursos clienteId={cliente.id} esEquipo puedeAprobar={!!yo?.esTenantAdmin} />}
      {pestana === 'contenido' && <Contenido clienteId={cliente.id} esEquipo puedeAprobar={!!yo?.esTenantAdmin} />}
      {pestana === 'fiscal' && (
        <div className="tarjeta-media">
          <DatosFiscales ambito="cliente" clienteId={cliente.id} puedeEditar />
        </div>
      )}
      {pestana === 'actividad' && <Actividad clienteId={cliente.id} />}
      {pestana === 'acceso' && <AccesoPortal clienteId={cliente.id} puedeGestionar={!!yo?.esTenantAdmin} />}

      {pestana === 'datos' && (
      <div className="dos-columnas dos-columnas-detalle">
        <section className="tarjeta">
          <h3>Datos de la cuenta</h3>
          <dl className="datos">
            <dt>Plan</dt>
            <dd>{cliente.plan || '—'}</dd>
            <dt>Fee mensual</dt>
            <dd>{formatoMoneda(cliente.feeMensual, cliente.moneda)}</dd>
            <dt>Inicio</dt>
            <dd>{cliente.fechaInicio || '—'}</dd>
            <dt>Responsable</dt>
            <dd>{cliente.responsable?.nombre || 'Sin asignar'}</dd>
            <dt>Contacto</dt>
            <dd>
              {cliente.contactoNombre || '—'}
              {cliente.contactoEmail && (
                <>
                  <br />
                  <a href={`mailto:${cliente.contactoEmail}`}>{cliente.contactoEmail}</a>
                </>
              )}
              {cliente.contactoTelefono && (
                <>
                  <br />
                  {cliente.contactoTelefono}
                </>
              )}
            </dd>
            <dt>Sitio web</dt>
            <dd>
              {cliente.sitioWeb ? (
                <a href={cliente.sitioWeb} target="_blank" rel="noreferrer">
                  {cliente.sitioWeb}
                </a>
              ) : (
                '—'
              )}
            </dd>
          </dl>
          {cliente.notas && <p className="notas">{cliente.notas}</p>}
        </section>

        <section className="tarjeta">
          <div className="tarjeta-cabecera">
            <h3>Cuentas sociales</h3>
            <button className="btn btn-primario btn-chico" onClick={() => setCuentaEditando('nueva')}>
              + Agregar
            </button>
          </div>
          {cliente.cuentasSociales.length === 0 && (
            <p className="texto-suave">Este cliente aún no tiene cuentas registradas.</p>
          )}
          <ul className="cuentas">
            {cliente.cuentasSociales.map((cs) => (
              <li key={cs.id} className="cuenta" onClick={() => setCuentaEditando(cs)}>
                <div className="cuenta-plataforma">{etiquetaPlataforma(cs.plataforma)}</div>
                <div className="cuenta-info">
                  <strong>@{cs.handle}</strong>
                  <span className="texto-suave">{formatoNumero(cs.seguidores)} seguidores</span>
                </div>
                <span className={`estado-cuenta estado-cuenta-${cs.estado}`}>{etiquetaEstadoCuenta(cs.estado)}</span>
              </li>
            ))}
          </ul>
        </section>
      </div>
      )}

      {editando && (
        <Modal titulo={`Editar ${cliente.nombre}`} onCerrar={() => setEditando(false)} ancho>
          <ClienteForm
            inicial={cliente}
            usuarios={usuarios}
            onGuardar={guardarCliente}
            onCancelar={() => setEditando(false)}
          />
        </Modal>
      )}

      {cuentaEditando && (
        <Modal
          titulo={cuentaEditando === 'nueva' ? 'Nueva cuenta social' : 'Editar cuenta social'}
          onCerrar={() => setCuentaEditando(null)}
        >
          <CuentaForm
            inicial={cuentaEditando === 'nueva' ? null : cuentaEditando}
            onGuardar={guardarCuenta}
            onEliminar={cuentaEditando === 'nueva' ? undefined : () => eliminarCuenta(cuentaEditando)}
            onCancelar={() => setCuentaEditando(null)}
          />
        </Modal>
      )}
    </>
  );
}

function CuentaForm({
  inicial,
  onGuardar,
  onEliminar,
  onCancelar,
}: {
  inicial: CuentaSocial | null;
  onGuardar: (input: CuentaSocialInput) => Promise<void>;
  onEliminar?: () => void;
  onCancelar: () => void;
}) {
  const [f, setF] = useState({
    plataforma: inicial?.plataforma ?? 'instagram',
    handle: inicial?.handle ?? '',
    url: inicial?.url ?? '',
    seguidores: inicial?.seguidores == null ? '' : String(inicial.seguidores),
    estado: inicial?.estado ?? 'pendiente_acceso',
    accesoNotas: inicial?.accesoNotas ?? '',
  });
  const [error, setError] = useState('');
  const [guardando, setGuardando] = useState(false);
  const [confirmar, setConfirmar] = useState(false);

  const set = (campo: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
    setF((prev) => ({ ...prev, [campo]: e.target.value }));

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const handle = f.handle.trim().replace(/^@/, '');
    if (!handle) return setError('El usuario/handle es obligatorio');
    const seguidores = f.seguidores === '' ? null : Number(f.seguidores);
    if (seguidores != null && (!Number.isInteger(seguidores) || seguidores < 0)) {
      return setError('Seguidores debe ser un entero ≥ 0');
    }
    setGuardando(true);
    setError('');
    try {
      await onGuardar({
        plataforma: f.plataforma as CuentaSocialInput['plataforma'],
        handle,
        url: f.url.trim() || null,
        seguidores,
        estado: f.estado as CuentaSocialInput['estado'],
        accesoNotas: f.accesoNotas.trim() || null,
      });
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setGuardando(false);
    }
  }

  return (
    <form className="form-grid" onSubmit={submit}>
      <div className="campo">
        <label>Plataforma</label>
        <select value={f.plataforma} onChange={set('plataforma')}>
          {PLATAFORMAS.map((p) => (
            <option key={p.valor} value={p.valor}>
              {p.etiqueta}
            </option>
          ))}
        </select>
      </div>
      <div className="campo">
        <label>Usuario / handle *</label>
        <input value={f.handle} onChange={set('handle')} placeholder="@marca" autoFocus />
      </div>
      <div className="campo span-2">
        <label>URL del perfil</label>
        <input value={f.url} onChange={set('url')} placeholder="https://" />
      </div>
      <div className="campo">
        <label>Seguidores</label>
        <input type="number" min="0" step="1" value={f.seguidores} onChange={set('seguidores')} />
      </div>
      <div className="campo">
        <label>Estado</label>
        <select value={f.estado} onChange={set('estado')}>
          {ESTADOS_CUENTA.map((e) => (
            <option key={e.valor} value={e.valor}>
              {e.etiqueta}
            </option>
          ))}
        </select>
      </div>
      <div className="campo span-2">
        <label>Notas de acceso</label>
        <textarea
          rows={2}
          value={f.accesoNotas}
          onChange={set('accesoNotas')}
          placeholder="Ej.: Business Manager, rol editor. Nunca guardes contraseñas aquí."
        />
      </div>

      {error && <div className="aviso aviso-error span-2">{error}</div>}

      <div className="acciones span-2">
        {onEliminar && (
          <button
            type="button"
            className="btn btn-peligro empuja-izquierda"
            onClick={() => (confirmar ? onEliminar() : setConfirmar(true))}
          >
            {confirmar ? '¿Seguro? Clic de nuevo' : 'Eliminar'}
          </button>
        )}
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
