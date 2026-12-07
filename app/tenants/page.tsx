'use client';

import { useEffect, useState } from 'react';
import { gqlRequest } from '@/lib/graphql-client';
import { MUTATION_ACTUALIZAR_TENANT, MUTATION_CREAR_TENANT, QUERY_TENANTS } from '@/lib/queries';
import type { Tenant } from '@/lib/types';
import Modal from '@/components/Modal';
import { useYo } from '@/components/AppShell';

const slugify = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');

export default function TenantsPage() {
  const { yo, recargarYo } = useYo();
  const [tenants, setTenants] = useState<Tenant[] | null>(null);
  const [creando, setCreando] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!yo?.esPlatformAdmin) return;
    gqlRequest<{ tenants: Tenant[] }>(QUERY_TENANTS)
      .then((d) => setTenants(d.tenants))
      .catch((e) => setError(e.message));
  }, [yo?.esPlatformAdmin]);

  if (yo && !yo.esPlatformAdmin) {
    return <div className="aviso aviso-error">Esta sección es solo para platform_admin.</div>;
  }

  async function toggle(t: Tenant) {
    setError('');
    try {
      const d = await gqlRequest<{ actualizarTenant: Tenant }>(MUTATION_ACTUALIZAR_TENANT, { id: t.id, activo: !t.activo });
      setTenants((prev) => prev?.map((x) => (x.id === t.id ? d.actualizarTenant : x)) ?? null);
      recargarYo();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  async function usar(t: Tenant) {
    await fetch('/api/auth/tenant', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ tenantId: t.id }),
    });
    window.location.href = '/';
  }

  return (
    <>
      <div className="cabecera-pagina">
        <div>
          <h1>Tenants</h1>
          <p className="subtitulo">Organizaciones que usan el admin. Los datos de cada una están aislados.</p>
        </div>
        <button className="btn btn-primario" onClick={() => setCreando(true)}>
          + Nuevo tenant
        </button>
      </div>

      {error && <div className="aviso aviso-error">{error}</div>}
      {!tenants && !error && <div className="cargando">Cargando…</div>}

      {tenants && (
        <div className="tabla-contenedor">
          <table className="tabla">
            <thead>
              <tr>
                <th>Nombre</th>
                <th>Slug</th>
                <th>Estado</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {tenants.map((t) => (
                <tr key={t.id} className={t.activo ? '' : 'fila-inactiva'}>
                  <td className="celda-principal">
                    {t.nombre} {yo?.tenant?.id === t.id && <span className="pill pill-violeta">en uso</span>}
                  </td>
                  <td>
                    <code>{t.slug}</code>
                  </td>
                  <td>
                    <button className="btn btn-secundario btn-chico" onClick={() => toggle(t)}>
                      {t.activo ? 'Desactivar' : 'Activar'}
                    </button>
                  </td>
                  <td className="num">
                    {yo?.tenant?.id !== t.id && (
                      <button className="btn btn-primario btn-chico" onClick={() => usar(t)}>
                        Trabajar aquí
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {creando && (
        <Modal titulo="Nuevo tenant" onCerrar={() => setCreando(false)}>
          <NuevoTenantForm
            onCancelar={() => setCreando(false)}
            onCreado={(t) => {
              setTenants((prev) => [...(prev ?? []), t].sort((a, b) => a.nombre.localeCompare(b.nombre)));
              setCreando(false);
              recargarYo();
            }}
          />
        </Modal>
      )}
    </>
  );
}

function NuevoTenantForm({ onCancelar, onCreado }: { onCancelar: () => void; onCreado: (t: Tenant) => void }) {
  const [nombre, setNombre] = useState('');
  const [slug, setSlug] = useState('');
  const [slugTocado, setSlugTocado] = useState(false);
  const [error, setError] = useState('');
  const [enviando, setEnviando] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setEnviando(true);
    setError('');
    try {
      const d = await gqlRequest<{ crearTenant: Tenant }>(MUTATION_CREAR_TENANT, { nombre: nombre.trim(), slug });
      onCreado(d.crearTenant);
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
        <input
          value={nombre}
          autoFocus
          onChange={(e) => {
            setNombre(e.target.value);
            if (!slugTocado) setSlug(slugify(e.target.value));
          }}
        />
      </div>
      <div className="campo span-2">
        <label>Slug</label>
        <input
          value={slug}
          onChange={(e) => {
            setSlugTocado(true);
            setSlug(slugify(e.target.value));
          }}
        />
        <small>Identificador único: minúsculas, números y guiones.</small>
      </div>
      {error && <div className="aviso aviso-error span-2">{error}</div>}
      <div className="acciones span-2">
        <button type="button" className="btn btn-secundario" onClick={onCancelar}>
          Cancelar
        </button>
        <button type="submit" className="btn btn-primario" disabled={enviando || !slug || !nombre.trim()}>
          {enviando ? 'Creando…' : 'Crear tenant'}
        </button>
      </div>
    </form>
  );
}
