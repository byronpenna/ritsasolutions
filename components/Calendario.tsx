'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { gqlRequest } from '@/lib/graphql-client';
import { QUERY_PUBLICACIONES } from '@/lib/queries';
import { ESTADOS_PUBLICACION, etiquetaPlataforma } from '@/lib/constants';
import type { Publicacion } from '@/lib/types';
import PublicacionModal from './PublicacionModal';

interface Props {
  clienteId?: string | null; // equipo: cliente elegido; portal: se ignora
  esEquipo: boolean;
  puedeAprobar: boolean;
}

const DIAS = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];
const pad = (n: number) => String(n).padStart(2, '0');
const iso = (y: number, m: number, d: number) => `${y}-${pad(m + 1)}-${pad(d)}`;

// Todo con aritmética UTC sobre 'YYYY-MM-DD': el día de una publicación no
// depende de la zona horaria del navegador.
function hoyIso() {
  const ahora = new Date();
  return iso(ahora.getFullYear(), ahora.getMonth(), ahora.getDate());
}

export default function Calendario({ clienteId, esEquipo, puedeAprobar }: Props) {
  const hoy = hoyIso();
  const [anio, setAnio] = useState(Number(hoy.slice(0, 4)));
  const [mes, setMes] = useState(Number(hoy.slice(5, 7)) - 1);
  const [pubs, setPubs] = useState<Publicacion[] | null>(null);
  const [error, setError] = useState('');
  const [abierta, setAbierta] = useState<Publicacion | null>(null);
  const [nuevaEn, setNuevaEn] = useState<string | null>(null);

  // celdas del mes empezando en lunes
  const celdas = useMemo(() => {
    const primero = new Date(Date.UTC(anio, mes, 1));
    const offset = (primero.getUTCDay() + 6) % 7;
    const inicio = Date.UTC(anio, mes, 1 - offset);
    return Array.from({ length: 42 }, (_, i) => {
      const d = new Date(inicio + i * 86400000);
      return { fecha: iso(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()), delMes: d.getUTCMonth() === mes, dia: d.getUTCDate() };
    });
  }, [anio, mes]);

  const cargar = useCallback(async () => {
    try {
      const d = await gqlRequest<{ publicaciones: Publicacion[] }>(QUERY_PUBLICACIONES, {
        clienteId: clienteId ?? null,
        desde: celdas[0].fecha,
        hasta: celdas[celdas.length - 1].fecha,
      });
      setPubs(d.publicaciones);
      setError('');
    } catch (e) {
      setError((e as Error).message);
    }
  }, [clienteId, celdas]);

  useEffect(() => {
    cargar();
  }, [cargar]);

  const porDia = useMemo(() => {
    const m = new Map<string, Publicacion[]>();
    for (const p of pubs ?? []) m.set(p.fecha, [...(m.get(p.fecha) ?? []), p]);
    return m;
  }, [pubs]);

  function mover(delta: number) {
    const d = new Date(Date.UTC(anio, mes + delta, 1));
    setAnio(d.getUTCFullYear());
    setMes(d.getUTCMonth());
  }

  function alCambiar(p: Publicacion) {
    setPubs((prev) => {
      const lista = prev ?? [];
      return lista.some((x) => x.id === p.id) ? lista.map((x) => (x.id === p.id ? p : x)) : [...lista, p];
    });
  }

  const tituloMes = new Intl.DateTimeFormat('es', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(
    new Date(Date.UTC(anio, mes, 1))
  );

  return (
    <div className="calendario">
      <div className="calendario-barra">
        <div className="acciones">
          <button className="btn btn-secundario btn-chico" onClick={() => mover(-1)} aria-label="Mes anterior">
            ←
          </button>
          <h2 className="calendario-mes">{tituloMes}</h2>
          <button className="btn btn-secundario btn-chico" onClick={() => mover(1)} aria-label="Mes siguiente">
            →
          </button>
          <button
            className="btn btn-secundario btn-chico"
            onClick={() => {
              setAnio(Number(hoy.slice(0, 4)));
              setMes(Number(hoy.slice(5, 7)) - 1);
            }}
          >
            Hoy
          </button>
        </div>
        <div className="leyenda">
          {ESTADOS_PUBLICACION.map((e) => (
            <span key={e.valor} className={`leyenda-item estado-pub-${e.valor}`}>
              {e.etiqueta}
            </span>
          ))}
        </div>
        {esEquipo && (
          <button className="btn btn-primario" onClick={() => setNuevaEn(hoy)}>
            + Publicación
          </button>
        )}
      </div>

      {error && <div className="aviso aviso-error">{error}</div>}

      <div className="calendario-grid">
        {DIAS.map((d) => (
          <div key={d} className="calendario-dia-nombre">
            {d}
          </div>
        ))}
        {celdas.map((c) => (
          <div
            key={c.fecha}
            className={`calendario-celda${c.delMes ? '' : ' fuera-mes'}${c.fecha === hoy ? ' hoy' : ''}${esEquipo ? ' editable' : ''}`}
            onClick={() => esEquipo && setNuevaEn(c.fecha)}
          >
            <span className="calendario-numero">{c.dia}</span>
            {(porDia.get(c.fecha) ?? []).map((p) => (
              <button
                key={p.id}
                className={`calendario-pub estado-pub-${p.estado}`}
                onClick={(e) => {
                  e.stopPropagation();
                  setAbierta(p);
                }}
                title={`${p.titulo}${p.plataformas.length ? ` · ${p.plataformas.map(etiquetaPlataforma).join(', ')}` : ''}`}
              >
                {p.hora && <span className="calendario-hora">{p.hora}</span>}
                {p.titulo}
              </button>
            ))}
          </div>
        ))}
      </div>
      {pubs && pubs.length === 0 && (
        <p className="texto-suave calendario-vacio">
          {esEquipo ? 'Sin publicaciones este mes. Haz clic en un día para planificar una.' : 'Aún no hay publicaciones planificadas para este mes.'}
        </p>
      )}

      {(abierta || nuevaEn) && (
        <PublicacionModal
          publicacion={abierta}
          clienteId={clienteId}
          fechaInicial={nuevaEn ?? undefined}
          esEquipo={esEquipo}
          puedeAprobar={puedeAprobar}
          onCambio={alCambiar}
          onEliminada={(id) => setPubs((prev) => prev?.filter((x) => x.id !== id) ?? null)}
          onCerrar={() => {
            setAbierta(null);
            setNuevaEn(null);
          }}
        />
      )}
    </div>
  );
}
