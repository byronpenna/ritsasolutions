'use client';

import { useCallback, useEffect, useState } from 'react';
import { gqlRequest } from '@/lib/graphql-client';
import { QUERY_ACTIVIDAD } from '@/lib/queries';
import type { Actividad as Evento } from '@/lib/types';

interface Props {
  // equipo: un cliente o (sin clienteId) todo el tenant; portal: se omite
  clienteId?: string;
  // muestra la columna del cliente (vista general del tenant)
  mostrarCliente?: boolean;
}

const POR_PAGINA = 50;

interface Cambio {
  campo: string;
  de: string | null;
  a: string | null;
}

function cambiosDe(e: Evento): Cambio[] {
  if (!e.detalle) return [];
  try {
    const d = JSON.parse(e.detalle);
    return Array.isArray(d?.cambios) ? d.cambios : [];
  } catch {
    return [];
  }
}

const recortar = (v: string | null) => (v == null ? '—' : v.length > 120 ? `${v.slice(0, 120)}…` : v);

const formatoFecha = (iso: string) =>
  new Date(iso).toLocaleString('es-SV', { dateStyle: 'medium', timeStyle: 'short' });

export default function Actividad({ clienteId, mostrarCliente = false }: Props) {
  const [eventos, setEventos] = useState<Evento[]>([]);
  const [hayMas, setHayMas] = useState(false);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState('');
  const [abiertos, setAbiertos] = useState<Set<string>>(new Set());

  const cargar = useCallback(
    async (antesDe?: string) => {
      setCargando(true);
      setError('');
      try {
        const d = await gqlRequest<{ actividad: Evento[] }>(QUERY_ACTIVIDAD, {
          clienteId: clienteId ?? null,
          antesDe: antesDe ?? null,
          limite: POR_PAGINA,
        });
        setEventos((prev) => (antesDe ? [...prev, ...d.actividad] : d.actividad));
        setHayMas(d.actividad.length === POR_PAGINA);
      } catch (e) {
        setError((e as Error).message);
      } finally {
        setCargando(false);
      }
    },
    [clienteId]
  );

  useEffect(() => {
    cargar();
  }, [cargar]);

  const alternar = (id: string) =>
    setAbiertos((prev) => {
      const s = new Set(prev);
      if (s.has(id)) s.delete(id);
      else s.add(id);
      return s;
    });

  return (
    <section className="tarjeta actividad">
      <div className="tarjeta-cabecera">
        <h3>Actividad</h3>
        <button className="btn btn-secundario btn-chico" onClick={() => cargar()} disabled={cargando}>
          Actualizar
        </button>
      </div>
      {error && <div className="aviso aviso-error">{error}</div>}
      {!cargando && !error && eventos.length === 0 && <p className="texto-suave">Aún no hay actividad registrada.</p>}
      <ol className="actividad-lista">
        {eventos.map((e) => {
          const cambios = cambiosDe(e);
          const abierto = abiertos.has(e.id);
          return (
            <li key={e.id} className={`actividad-item actividad-por-${e.actorTipo}`}>
              <div className="actividad-linea">
                <span className="actividad-fecha">{formatoFecha(e.createdAt)}</span>
                <span className="actividad-actor" title={e.actorEmail ?? undefined}>
                  {e.actorNombre}
                  <span className={e.actorTipo === 'cliente' ? 'pill pill-violeta' : 'pill'}>{e.actorTipo}</span>
                </span>
                {mostrarCliente && e.clienteNombre && <span className="actividad-cliente">{e.clienteNombre}</span>}
              </div>
              <p className="actividad-descripcion">{e.descripcion}</p>
              {cambios.length > 0 && (
                <>
                  <button className="link-detalle" onClick={() => alternar(e.id)}>
                    {abierto ? 'Ocultar cambios' : `Ver cambios (${cambios.length})`}
                  </button>
                  {abierto && (
                    <table className="actividad-cambios">
                      <thead>
                        <tr>
                          <th>Campo</th>
                          <th>Antes</th>
                          <th>Después</th>
                        </tr>
                      </thead>
                      <tbody>
                        {cambios.map((c, i) => (
                          <tr key={i}>
                            <td>{c.campo}</td>
                            <td className="antes">{recortar(c.de)}</td>
                            <td>{recortar(c.a)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </>
              )}
            </li>
          );
        })}
      </ol>
      {cargando && <div className="cargando">Cargando…</div>}
      {hayMas && !cargando && (
        <button className="btn btn-secundario btn-chico" onClick={() => cargar(eventos[eventos.length - 1]?.cursor)}>
          Cargar más
        </button>
      )}
    </section>
  );
}
