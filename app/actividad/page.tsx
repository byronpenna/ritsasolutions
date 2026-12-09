'use client';

import Actividad from '@/components/Actividad';

export default function ActividadPage() {
  return (
    <>
      <div className="cabecera-pagina">
        <div>
          <h1>Actividad</h1>
          <p className="subtitulo">Registro de cambios de todo el equipo y los clientes</p>
        </div>
      </div>
      <Actividad mostrarCliente />
    </>
  );
}
