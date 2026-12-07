'use client';

export default function Modal({
  titulo,
  onCerrar,
  children,
  ancho,
}: {
  titulo: string;
  onCerrar: () => void;
  children: React.ReactNode;
  ancho?: boolean;
}) {
  return (
    <div className="modal-overlay" onMouseDown={(e) => e.target === e.currentTarget && onCerrar()}>
      <div className={ancho ? 'modal modal-ancho' : 'modal'} role="dialog" aria-label={titulo}>
        <div className="modal-cabecera">
          <h2>{titulo}</h2>
          <button className="btn-icono" onClick={onCerrar} aria-label="Cerrar">
            ×
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}
