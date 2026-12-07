'use client';

import { useYo } from '@/components/AppShell';
import DatosFiscales from '@/components/DatosFiscales';

export default function ConfiguracionPage() {
  const { yo } = useYo();
  const puedeEditar = !!yo?.esTenantAdmin;
  return (
    <>
      <div className="cabecera-pagina">
        <div>
          <h1>Configuración</h1>
          <p className="subtitulo">
            Datos fiscales de {yo?.tenant?.nombre ?? 'la organización'}
            {puedeEditar ? '' : ' · solo un administrador puede editarlos'}
          </p>
        </div>
      </div>
      <div className="tarjeta-media">
        <DatosFiscales ambito="tenant" puedeEditar={puedeEditar} />
      </div>
    </>
  );
}
