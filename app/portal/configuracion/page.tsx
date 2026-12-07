'use client';

import DatosFiscales from '@/components/DatosFiscales';

export default function PortalConfiguracion() {
  return (
    <>
      <div className="cabecera-pagina">
        <div>
          <h1>Configuración</h1>
          <p className="subtitulo">Tus datos fiscales para la facturación</p>
        </div>
      </div>
      <div className="tarjeta-media">
        <DatosFiscales ambito="cliente" puedeEditar />
      </div>
    </>
  );
}
