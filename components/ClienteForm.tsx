'use client';

import { useState } from 'react';
import { ESTADOS_CLIENTE } from '@/lib/constants';
import type { Cliente, ClienteInput, Usuario } from '@/lib/types';

interface Props {
  inicial?: Cliente | null;
  usuarios: Usuario[];
  onGuardar: (input: ClienteInput) => Promise<void>;
  onCancelar: () => void;
}

export default function ClienteForm({ inicial, usuarios, onGuardar, onCancelar }: Props) {
  const [f, setF] = useState({
    nombre: inicial?.nombre ?? '',
    razonSocial: inicial?.razonSocial ?? '',
    industria: inicial?.industria ?? '',
    contactoNombre: inicial?.contactoNombre ?? '',
    contactoEmail: inicial?.contactoEmail ?? '',
    contactoTelefono: inicial?.contactoTelefono ?? '',
    sitioWeb: inicial?.sitioWeb ?? '',
    estado: inicial?.estado ?? 'prospecto',
    plan: inicial?.plan ?? '',
    feeMensual: String(inicial?.feeMensual ?? 0),
    moneda: inicial?.moneda ?? 'USD',
    fechaInicio: inicial?.fechaInicio ?? '',
    responsableId: inicial?.responsable?.id ?? '',
    notas: inicial?.notas ?? '',
  });
  const [error, setError] = useState('');
  const [guardando, setGuardando] = useState(false);

  const set = (campo: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
    setF((prev) => ({ ...prev, [campo]: e.target.value }));

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!f.nombre.trim()) return setError('El nombre es obligatorio');
    const fee = Number(f.feeMensual);
    if (Number.isNaN(fee) || fee < 0) return setError('El fee mensual debe ser un número ≥ 0');
    setError('');
    setGuardando(true);
    try {
      await onGuardar({
        ...f,
        nombre: f.nombre.trim(),
        estado: f.estado as ClienteInput['estado'],
        feeMensual: fee,
        moneda: f.moneda.trim().toUpperCase() || 'USD',
        fechaInicio: f.fechaInicio || null,
        responsableId: f.responsableId || null,
      });
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setGuardando(false);
    }
  }

  return (
    <form className="form-grid" onSubmit={submit}>
      <div className="campo span-2">
        <label>Nombre comercial *</label>
        <input value={f.nombre} onChange={set('nombre')} autoFocus />
      </div>
      <div className="campo">
        <label>Razón social</label>
        <input value={f.razonSocial} onChange={set('razonSocial')} />
      </div>
      <div className="campo">
        <label>Industria</label>
        <input value={f.industria} onChange={set('industria')} placeholder="Restaurante, retail, salud…" />
      </div>
      <div className="campo">
        <label>Estado</label>
        <select value={f.estado} onChange={set('estado')}>
          {ESTADOS_CLIENTE.map((e) => (
            <option key={e.valor} value={e.valor}>
              {e.etiqueta}
            </option>
          ))}
        </select>
      </div>
      <div className="campo">
        <label>Responsable</label>
        <select value={f.responsableId} onChange={set('responsableId')}>
          <option value="">— Sin asignar —</option>
          {usuarios
            .filter((u) => u.activo || u.id === f.responsableId)
            .map((u) => (
              <option key={u.id} value={u.id}>
                {u.nombre}
              </option>
            ))}
        </select>
      </div>
      <div className="campo">
        <label>Plan</label>
        <input value={f.plan} onChange={set('plan')} placeholder="Básico, Pro, a medida…" />
      </div>
      <div className="campo campo-fila">
        <div>
          <label>Fee mensual</label>
          <input type="number" min="0" step="0.01" value={f.feeMensual} onChange={set('feeMensual')} />
        </div>
        <div className="campo-moneda">
          <label>Moneda</label>
          <input value={f.moneda} maxLength={3} onChange={set('moneda')} />
        </div>
      </div>
      <div className="campo">
        <label>Fecha de inicio</label>
        <input type="date" value={f.fechaInicio} onChange={set('fechaInicio')} />
      </div>
      <div className="campo">
        <label>Sitio web</label>
        <input value={f.sitioWeb} onChange={set('sitioWeb')} placeholder="https://" />
      </div>
      <div className="campo">
        <label>Contacto</label>
        <input value={f.contactoNombre} onChange={set('contactoNombre')} />
      </div>
      <div className="campo">
        <label>Email de contacto</label>
        <input type="email" value={f.contactoEmail} onChange={set('contactoEmail')} />
      </div>
      <div className="campo">
        <label>Teléfono de contacto</label>
        <input value={f.contactoTelefono} onChange={set('contactoTelefono')} />
      </div>
      <div className="campo span-2">
        <label>Notas</label>
        <textarea rows={3} value={f.notas} onChange={set('notas')} />
      </div>

      {error && <div className="aviso aviso-error span-2">{error}</div>}

      <div className="acciones span-2">
        <button type="button" className="btn btn-secundario" onClick={onCancelar}>
          Cancelar
        </button>
        <button type="submit" className="btn btn-primario" disabled={guardando}>
          {guardando ? 'Guardando…' : 'Guardar'}
        </button>
      </div>
    </form>
  );
}
