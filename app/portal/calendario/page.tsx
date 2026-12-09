'use client';

import Calendario from '@/components/Calendario';
import { useYo } from '@/components/AppShell';

export default function PortalCalendario() {
  const { yo } = useYo();
  return (
    <>
      <div className="cabecera-pagina">
        <div>
          <h1>Calendario de publicaciones</h1>
          <p className="subtitulo">Lo que tenemos planificado para {yo?.cliente?.nombre}</p>
        </div>
      </div>
      <Calendario esEquipo={false} puedeAprobar={!!yo?.puedeAprobar} />
    </>
  );
}
