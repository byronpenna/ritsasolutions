'use client';

import Recursos from '@/components/Recursos';

export default function PortalRecursos() {
  return (
    <>
      <div className="cabecera-pagina">
        <div>
          <h1>Recursos</h1>
          <p className="subtitulo">Sube fotos, videos y material para que el equipo produzca tus publicaciones</p>
        </div>
      </div>
      <Recursos esEquipo={false} />
    </>
  );
}
