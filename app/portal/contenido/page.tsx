'use client';

import Contenido from '@/components/Contenido';
import { useYo } from '@/components/AppShell';

export default function PortalContenido() {
  const { yo } = useYo();
  return (
    <>
      <div className="cabecera-pagina">
        <div>
          <h1>Contenido producido</h1>
          <p className="subtitulo">Revisa, comenta y aprueba lo que el equipo preparó antes de publicarlo</p>
        </div>
      </div>
      <Contenido esEquipo={false} puedeAprobar={!!yo?.puedeAprobar} />
    </>
  );
}
