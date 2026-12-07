'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { gqlRequest } from '@/lib/graphql-client';
import { QUERY_RESUMEN } from '@/lib/queries';
import { etiquetaEstadoCliente, etiquetaPlataforma, formatoMoneda } from '@/lib/constants';
import type { Resumen } from '@/lib/types';
import { useYo } from '@/components/AppShell';

export default function ResumenPage() {
  const { yo } = useYo();
  const [resumen, setResumen] = useState<Resumen | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    gqlRequest<{ resumen: Resumen }>(QUERY_RESUMEN)
      .then((d) => setResumen(d.resumen))
      .catch((e) => setError(e.message));
  }, []);

  if (error) return <div className="aviso aviso-error">{error}</div>;
  if (!resumen) return <div className="cargando">Cargando…</div>;

  const maxPlataforma = Math.max(1, ...resumen.porPlataforma.map((p) => p.cuentas));

  return (
    <>
      <div className="cabecera-pagina">
        <div>
          <h1>Resumen</h1>
          <p className="subtitulo">{yo?.tenant?.nombre}</p>
        </div>
        <Link href="/clientes?nuevo=1" className="btn btn-primario">
          + Nuevo cliente
        </Link>
      </div>

      <div className="kpis">
        <div className="kpi">
          <span className="kpi-etiqueta">Clientes activos</span>
          <span className="kpi-valor">{resumen.clientesActivos}</span>
          <span className="kpi-detalle">de {resumen.totalClientes} en total</span>
        </div>
        <div className="kpi">
          <span className="kpi-etiqueta">Ingreso mensual recurrente</span>
          <span className="kpi-valor">{formatoMoneda(resumen.ingresoMensual)}</span>
          <span className="kpi-detalle">suma de fees de clientes activos</span>
        </div>
        <div className="kpi">
          <span className="kpi-etiqueta">Cuentas sociales</span>
          <span className="kpi-valor">{resumen.totalCuentas}</span>
          <span className="kpi-detalle">sin contar archivadas</span>
        </div>
        <div className={resumen.cuentasPendientes > 0 ? 'kpi kpi-alerta' : 'kpi'}>
          <span className="kpi-etiqueta">Requieren atención</span>
          <span className="kpi-valor">{resumen.cuentasPendientes}</span>
          <span className="kpi-detalle">pendientes de acceso o desconectadas</span>
        </div>
      </div>

      <div className="dos-columnas">
        <section className="tarjeta">
          <h3>Cuentas por plataforma</h3>
          {resumen.porPlataforma.length === 0 && <p className="texto-suave">Aún no hay cuentas registradas.</p>}
          <ul className="barras">
            {resumen.porPlataforma.map((p) => (
              <li key={p.plataforma}>
                <span className="barra-etiqueta">{etiquetaPlataforma(p.plataforma)}</span>
                <span className="barra-pista">
                  <span className="barra-relleno" style={{ width: `${(p.cuentas / maxPlataforma) * 100}%` }} />
                </span>
                <span className="barra-valor">{p.cuentas}</span>
              </li>
            ))}
          </ul>
        </section>
        <section className="tarjeta">
          <h3>Clientes por estado</h3>
          {resumen.porEstado.length === 0 && <p className="texto-suave">Aún no hay clientes.</p>}
          <ul className="lista-simple">
            {resumen.porEstado.map((e) => (
              <li key={e.estado}>
                <Link href={`/clientes?estado=${e.estado}`}>
                  <span className={`estado estado-${e.estado}`}>{etiquetaEstadoCliente(e.estado)}</span>
                </Link>
                <strong>{e.clientes}</strong>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </>
  );
}
