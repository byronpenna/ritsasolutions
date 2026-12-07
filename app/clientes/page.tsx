'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { gqlRequest } from '@/lib/graphql-client';
import { MUTATION_CREAR_CLIENTE, QUERY_CLIENTES, QUERY_USUARIOS } from '@/lib/queries';
import { ESTADOS_CLIENTE, etiquetaEstadoCliente, etiquetaPlataforma, formatoMoneda } from '@/lib/constants';
import type { Cliente, ClienteInput, EstadoCliente, Usuario } from '@/lib/types';
import ClienteForm from '@/components/ClienteForm';
import Modal from '@/components/Modal';

export default function ClientesPage() {
  const router = useRouter();
  const [clientes, setClientes] = useState<Cliente[] | null>(null);
  const [usuarios, setUsuarios] = useState<Usuario[]>([]);
  const [estado, setEstado] = useState<EstadoCliente | ''>('');
  const [busqueda, setBusqueda] = useState('');
  const [creando, setCreando] = useState(false);
  const [error, setError] = useState('');

  // filtros iniciales desde la URL (?estado=activo, ?nuevo=1), sin
  // useSearchParams para no forzar un Suspense boundary en la página
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const e = params.get('estado');
    if (e && ESTADOS_CLIENTE.some((x) => x.valor === e)) setEstado(e as EstadoCliente);
    if (params.get('nuevo')) setCreando(true);
    gqlRequest<{ usuarios: Usuario[] }>(QUERY_USUARIOS)
      .then((d) => setUsuarios(d.usuarios))
      .catch(() => undefined);
  }, []);

  const cargar = useCallback(async () => {
    try {
      const d = await gqlRequest<{ clientes: Cliente[] }>(QUERY_CLIENTES, {
        estado: estado || null,
        busqueda: busqueda.trim() || null,
      });
      setClientes(d.clientes);
      setError('');
    } catch (e) {
      setError((e as Error).message);
    }
  }, [estado, busqueda]);

  useEffect(() => {
    const t = setTimeout(cargar, busqueda ? 250 : 0);
    return () => clearTimeout(t);
  }, [cargar, busqueda]);

  async function crear(input: ClienteInput) {
    const d = await gqlRequest<{ crearCliente: Cliente }>(MUTATION_CREAR_CLIENTE, { input });
    setCreando(false);
    router.push(`/clientes/${d.crearCliente.id}`);
  }

  return (
    <>
      <div className="cabecera-pagina">
        <div>
          <h1>Clientes</h1>
          <p className="subtitulo">Marcas a las que se les administra redes sociales</p>
        </div>
        <button className="btn btn-primario" onClick={() => setCreando(true)}>
          + Nuevo cliente
        </button>
      </div>

      <div className="filtros">
        <input
          className="buscador"
          placeholder="Buscar por nombre, industria o contacto…"
          value={busqueda}
          onChange={(e) => setBusqueda(e.target.value)}
        />
        <div className="chips">
          <button className={estado === '' ? 'chip activo' : 'chip'} onClick={() => setEstado('')}>
            Todos
          </button>
          {ESTADOS_CLIENTE.map((e) => (
            <button
              key={e.valor}
              className={estado === e.valor ? 'chip activo' : 'chip'}
              onClick={() => setEstado(e.valor)}
            >
              {e.etiqueta}
            </button>
          ))}
        </div>
      </div>

      {error && <div className="aviso aviso-error">{error}</div>}
      {!clientes && !error && <div className="cargando">Cargando…</div>}

      {clientes && clientes.length === 0 && (
        <div className="vacio">
          <h2>Sin clientes</h2>
          <p>{busqueda || estado ? 'Ningún cliente coincide con el filtro.' : 'Agrega el primer cliente para empezar.'}</p>
        </div>
      )}

      {clientes && clientes.length > 0 && (
        <div className="tabla-contenedor">
          <table className="tabla">
            <thead>
              <tr>
                <th>Cliente</th>
                <th>Estado</th>
                <th>Redes</th>
                <th>Responsable</th>
                <th className="num">Fee mensual</th>
              </tr>
            </thead>
            <tbody>
              {clientes.map((c) => (
                <tr key={c.id} onClick={() => router.push(`/clientes/${c.id}`)} className="fila-click">
                  <td>
                    <Link href={`/clientes/${c.id}`} className="celda-principal" onClick={(e) => e.stopPropagation()}>
                      {c.nombre}
                    </Link>
                    <span className="texto-suave">{c.industria || '—'}</span>
                  </td>
                  <td>
                    <span className={`estado estado-${c.estado}`}>{etiquetaEstadoCliente(c.estado)}</span>
                  </td>
                  <td>
                    <div className="redes">
                      {c.cuentasSociales.length === 0 && <span className="texto-suave">—</span>}
                      {c.cuentasSociales.map((cs) => (
                        <span
                          key={cs.id}
                          className={`red red-${cs.estado}`}
                          title={`${etiquetaPlataforma(cs.plataforma)} · @${cs.handle}`}
                        >
                          {etiquetaPlataforma(cs.plataforma)}
                        </span>
                      ))}
                    </div>
                  </td>
                  <td>{c.responsable?.nombre ?? <span className="texto-suave">Sin asignar</span>}</td>
                  <td className="num">{formatoMoneda(c.feeMensual, c.moneda)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {creando && (
        <Modal titulo="Nuevo cliente" onCerrar={() => setCreando(false)} ancho>
          <ClienteForm usuarios={usuarios} onGuardar={crear} onCancelar={() => setCreando(false)} />
        </Modal>
      )}
    </>
  );
}
