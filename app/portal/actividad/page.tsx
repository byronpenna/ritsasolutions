'use client';

import Actividad from '@/components/Actividad';

export default function PortalActividad() {
  return (
    <>
      <div className="cabecera-pagina">
        <div>
          <h1>Actividad</h1>
          <p className="subtitulo">Cambios en tus recursos, calendario y contenido, hechos por ti o por el equipo</p>
        </div>
      </div>
      <Actividad />
    </>
  );
}
