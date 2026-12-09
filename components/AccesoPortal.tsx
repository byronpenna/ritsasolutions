'use client';

import { useEffect, useState } from 'react';
import { gqlRequest } from '@/lib/graphql-client';
import { MUTATION_ACTUALIZAR_USUARIO, MUTATION_CREAR_ACCESO_CLIENTE, QUERY_ACCESOS_CLIENTE } from '@/lib/queries';
import type { Usuario } from '@/lib/types';

// Usuarios del portal de un cliente: ven calendario, recursos y contenido
// SOLO de este cliente. Se pueden crear con contraseña definida (sin correo).
export default function AccesoPortal({ clienteId, puedeGestionar }: { clienteId: string; puedeGestionar: boolean }) {
  const [accesos, setAccesos] = useState<Usuario[] | null>(null);
  const [error, setError] = useState('');
  const [ok, setOk] = useState('');
  const [email, setEmail] = useState('');
  const [nombre, setNombre] = useState('');
  const [password, setPassword] = useState('');
  const [enviarCorreo, setEnviarCorreo] = useState(false);
  const [aprobador, setAprobador] = useState(false);
  const [guardando, setGuardando] = useState(false);

  useEffect(() => {
    gqlRequest<{ accesosCliente: Usuario[] }>(QUERY_ACCESOS_CLIENTE, { clienteId })
      .then((d) => setAccesos(d.accesosCliente))
      .catch((e) => setError(e.message));
  }, [clienteId]);

  async function crear(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setOk('');
    if (!enviarCorreo && !password) return setError('Define una contraseña o marca “Enviar invitación por correo”');
    setGuardando(true);
    try {
      const d = await gqlRequest<{ crearAccesoCliente: Usuario }>(MUTATION_CREAR_ACCESO_CLIENTE, {
        clienteId,
        email: email.trim(),
        nombre: nombre.trim(),
        password: enviarCorreo ? null : password,
        puedeAprobar: aprobador,
      });
      setAccesos((prev) => [...(prev ?? []), d.crearAccesoCliente]);
      setOk(
        enviarCorreo
          ? `Invitación enviada a ${d.crearAccesoCliente.email}.`
          : `Acceso creado para ${d.crearAccesoCliente.email}. No se envió ningún correo.`
      );
      setEmail('');
      setNombre('');
      setPassword('');
      setAprobador(false);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setGuardando(false);
    }
  }

  async function actualizar(u: Usuario, cambios: { activo?: boolean; puedeAprobar?: boolean }) {
    setError('');
    try {
      const d = await gqlRequest<{ actualizarUsuario: Usuario }>(MUTATION_ACTUALIZAR_USUARIO, { id: u.id, ...cambios });
      setAccesos((prev) => prev?.map((x) => (x.id === u.id ? d.actualizarUsuario : x)) ?? null);
    } catch (e) {
      setError((e as Error).message);
    }
  }

  return (
    <div className="dos-columnas">
      <section className="tarjeta">
        <h3>Usuarios con acceso al portal</h3>
        <p className="texto-suave">
          Ven solo el calendario, los recursos y el contenido de este cliente. Pueden subir material y comentar.
          Solo los <strong>aprobadores</strong> cambian el estado de los recursos y aprueban o piden cambios en las
          publicaciones.
        </p>
        {error && <div className="aviso aviso-error">{error}</div>}
        {accesos && accesos.length === 0 && <p className="texto-suave">Aún no hay accesos.</p>}
        <ul className="lista-simple">
          {accesos?.map((u) => (
            <li key={u.id} className={u.activo ? '' : 'fila-inactiva'}>
              <span>
                <strong>{u.nombre}</strong>
                <br />
                <span className="texto-suave">{u.email}</span>
                {u.puedeAprobar && (
                  <>
                    {' '}
                    <span className="pill pill-violeta">aprobador</span>
                  </>
                )}
              </span>
              {puedeGestionar ? (
                <span className="acceso-acciones">
                  <label className="check" title="Puede aprobar recursos y publicaciones">
                    <input
                      type="checkbox"
                      checked={u.puedeAprobar}
                      onChange={(e) => actualizar(u, { puedeAprobar: e.target.checked })}
                    />
                    Aprobador
                  </label>
                  <button className="btn btn-secundario btn-chico" onClick={() => actualizar(u, { activo: !u.activo })}>
                    {u.activo ? 'Desactivar' : 'Reactivar'}
                  </button>
                </span>
              ) : (
                <span className="texto-suave">{u.activo ? 'Activo' : 'Inactivo'}</span>
              )}
            </li>
          ))}
        </ul>
      </section>

      {puedeGestionar && (
        <section className="tarjeta">
          <h3>Nuevo acceso</h3>
          <form className="form-grid" onSubmit={crear}>
            <div className="campo span-2">
              <label>Nombre</label>
              <input value={nombre} onChange={(e) => setNombre(e.target.value)} placeholder="Ej.: María (PetCare360)" />
            </div>
            <div className="campo span-2">
              <label>Email</label>
              <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
            </div>
            <label className="check span-2">
              <input type="checkbox" checked={aprobador} onChange={(e) => setAprobador(e.target.checked)} />
              Aprobador: puede aprobar recursos y publicaciones
            </label>
            <label className="check span-2">
              <input type="checkbox" checked={enviarCorreo} onChange={(e) => setEnviarCorreo(e.target.checked)} />
              Enviar invitación por correo (Cognito genera una contraseña temporal)
            </label>
            {!enviarCorreo && (
              <div className="campo span-2">
                <label>Contraseña</label>
                <input type="text" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="off" />
                <small>Queda definitiva. El cliente puede cambiarla luego en “Mi cuenta”.</small>
              </div>
            )}
            {ok && <div className="aviso aviso-ok span-2">{ok}</div>}
            <div className="acciones span-2">
              <button type="submit" className="btn btn-primario" disabled={guardando || !email.trim() || !nombre.trim()}>
                {guardando ? 'Creando…' : 'Crear acceso'}
              </button>
            </div>
          </form>
        </section>
      )}
    </div>
  );
}
