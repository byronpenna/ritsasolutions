'use client';

import { useEffect, useState } from 'react';
import { gqlRequest } from '@/lib/graphql-client';
import { MUTATION_ACTUALIZAR_USUARIO, MUTATION_INVITAR_USUARIO, QUERY_USUARIOS } from '@/lib/queries';
import type { RolUsuario, Usuario } from '@/lib/types';
import Modal from '@/components/Modal';
import { useYo } from '@/components/AppShell';

export default function UsuariosPage() {
  const { yo } = useYo();
  const [usuarios, setUsuarios] = useState<Usuario[] | null>(null);
  const [invitando, setInvitando] = useState(false);
  const [error, setError] = useState('');
  const [aviso, setAviso] = useState('');
  const puedeGestionar = !!yo?.esTenantAdmin;

  useEffect(() => {
    gqlRequest<{ usuarios: Usuario[] }>(QUERY_USUARIOS)
      .then((d) => setUsuarios(d.usuarios))
      .catch((e) => setError(e.message));
  }, []);

  async function actualizar(u: Usuario, cambios: { rol?: RolUsuario; activo?: boolean }) {
    if (!usuarios) return;
    const anterior = usuarios;
    setUsuarios(usuarios.map((x) => (x.id === u.id ? { ...x, ...cambios } : x)));
    setError('');
    try {
      const d = await gqlRequest<{ actualizarUsuario: Usuario }>(MUTATION_ACTUALIZAR_USUARIO, { id: u.id, ...cambios });
      setUsuarios((prev) => prev?.map((x) => (x.id === u.id ? d.actualizarUsuario : x)) ?? null);
    } catch (e) {
      setUsuarios(anterior);
      setError((e as Error).message);
    }
  }

  return (
    <>
      <div className="cabecera-pagina">
        <div>
          <h1>Equipo</h1>
          <p className="subtitulo">Personas con acceso a {yo?.tenant?.nombre}</p>
        </div>
        {puedeGestionar && (
          <button className="btn btn-primario" onClick={() => setInvitando(true)}>
            + Invitar
          </button>
        )}
      </div>

      {aviso && <div className="aviso aviso-ok">{aviso}</div>}
      {error && <div className="aviso aviso-error">{error}</div>}
      {!usuarios && !error && <div className="cargando">Cargando…</div>}

      {usuarios && usuarios.length === 0 && (
        <div className="vacio">
          <h2>Sin usuarios</h2>
          <p>Invita al primer administrador de este tenant.</p>
        </div>
      )}

      {usuarios && usuarios.length > 0 && (
        <div className="tabla-contenedor">
          <table className="tabla">
            <thead>
              <tr>
                <th>Nombre</th>
                <th>Email</th>
                <th>Rol</th>
                <th>Estado</th>
              </tr>
            </thead>
            <tbody>
              {usuarios.map((u) => {
                const soyYo = u.email === yo?.email;
                return (
                  <tr key={u.id} className={u.activo ? '' : 'fila-inactiva'}>
                    <td className="celda-principal">
                      {u.nombre} {soyYo && <span className="pill">tú</span>}
                    </td>
                    <td>{u.email}</td>
                    <td>
                      {puedeGestionar && !soyYo ? (
                        <select value={u.rol} onChange={(e) => actualizar(u, { rol: e.target.value as RolUsuario })}>
                          <option value="admin">Admin</option>
                          <option value="miembro">Miembro</option>
                        </select>
                      ) : u.rol === 'admin' ? (
                        'Admin'
                      ) : (
                        'Miembro'
                      )}
                    </td>
                    <td>
                      {puedeGestionar && !soyYo ? (
                        <button
                          className={u.activo ? 'btn btn-secundario btn-chico' : 'btn btn-primario btn-chico'}
                          onClick={() => actualizar(u, { activo: !u.activo })}
                        >
                          {u.activo ? 'Desactivar' : 'Reactivar'}
                        </button>
                      ) : u.activo ? (
                        'Activo'
                      ) : (
                        'Inactivo'
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {invitando && (
        <Modal titulo="Invitar al equipo" onCerrar={() => setInvitando(false)}>
          <InvitarForm
            onCancelar={() => setInvitando(false)}
            onInvitado={(u) => {
              setUsuarios((prev) => [...(prev ?? []), u]);
              setInvitando(false);
              setAviso(`Invitación enviada a ${u.email}. Recibirá una contraseña temporal por correo.`);
            }}
          />
        </Modal>
      )}
    </>
  );
}

function InvitarForm({ onCancelar, onInvitado }: { onCancelar: () => void; onInvitado: (u: Usuario) => void }) {
  const [email, setEmail] = useState('');
  const [nombre, setNombre] = useState('');
  const [rol, setRol] = useState<RolUsuario>('miembro');
  const [error, setError] = useState('');
  const [enviando, setEnviando] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setEnviando(true);
    setError('');
    try {
      const d = await gqlRequest<{ invitarUsuario: Usuario }>(MUTATION_INVITAR_USUARIO, {
        email: email.trim(),
        nombre: nombre.trim(),
        rol,
      });
      onInvitado(d.invitarUsuario);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setEnviando(false);
    }
  }

  return (
    <form className="form-grid" onSubmit={submit}>
      <div className="campo span-2">
        <label>Nombre</label>
        <input value={nombre} onChange={(e) => setNombre(e.target.value)} autoFocus />
      </div>
      <div className="campo span-2">
        <label>Email</label>
        <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
      </div>
      <div className="campo span-2">
        <label>Rol</label>
        <select value={rol} onChange={(e) => setRol(e.target.value as RolUsuario)}>
          <option value="miembro">Miembro — gestiona clientes y cuentas</option>
          <option value="admin">Admin — además gestiona el equipo y puede eliminar clientes</option>
        </select>
      </div>
      {error && <div className="aviso aviso-error span-2">{error}</div>}
      <div className="acciones span-2">
        <button type="button" className="btn btn-secundario" onClick={onCancelar}>
          Cancelar
        </button>
        <button type="submit" className="btn btn-primario" disabled={enviando}>
          {enviando ? 'Enviando…' : 'Enviar invitación'}
        </button>
      </div>
    </form>
  );
}
