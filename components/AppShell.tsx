'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { gqlRequest } from '@/lib/graphql-client';
import { QUERY_TENANTS, QUERY_YO } from '@/lib/queries';
import type { Tenant, Yo } from '@/lib/types';

interface ShellContextValue {
  yo: Yo | null;
  recargarYo: () => Promise<void>;
}

const ShellContext = createContext<ShellContextValue>({ yo: null, recargarYo: async () => undefined });
export const useYo = () => useContext(ShellContext);

// rutas que funcionan sin tenant seleccionado (gestión global)
const RUTAS_SIN_TENANT = ['/tenants', '/cuenta'];

export default function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const [yo, setYo] = useState<Yo | null>(null);
  const [tenants, setTenants] = useState<Tenant[]>([]);
  const [error, setError] = useState('');
  const esLogin = pathname === '/login';

  const recargarYo = useCallback(async () => {
    try {
      const data = await gqlRequest<{ yo: Yo }>(QUERY_YO);
      setYo(data.yo);
      if (data.yo.esPlatformAdmin) {
        const t = await gqlRequest<{ tenants: Tenant[] }>(QUERY_TENANTS);
        setTenants(t.tenants);
      }
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);

  useEffect(() => {
    if (!esLogin) recargarYo();
  }, [esLogin, recargarYo]);

  // un usuario del portal solo navega por /portal y /cuenta
  const esPortal = !!yo?.esCliente;
  const rutaPermitidaPortal = pathname.startsWith('/portal') || pathname.startsWith('/cuenta');
  useEffect(() => {
    if (esPortal && !rutaPermitidaPortal) router.replace('/portal/calendario');
  }, [esPortal, rutaPermitidaPortal, router]);

  if (esLogin) return <>{children}</>;

  async function cambiarTenant(tenantId: string) {
    await fetch('/api/auth/tenant', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ tenantId: tenantId || null }),
    });
    // recarga completa: cada página vuelve a pedir sus datos con el tenant nuevo
    window.location.href = pathname.startsWith('/clientes/') ? '/clientes' : pathname;
  }

  async function salir() {
    await fetch('/api/auth/logout', { method: 'POST' });
    router.push('/login');
    router.refresh();
  }

  const nav = esPortal
    ? [
        { href: '/portal/calendario', etiqueta: 'Calendario' },
        { href: '/portal/recursos', etiqueta: 'Recursos' },
        { href: '/portal/contenido', etiqueta: 'Contenido' },
        { href: '/portal/actividad', etiqueta: 'Actividad' },
        { href: '/portal/configuracion', etiqueta: 'Configuración' },
        { href: '/cuenta', etiqueta: 'Mi cuenta' },
      ]
    : [
    { href: '/', etiqueta: 'Resumen' },
    { href: '/clientes', etiqueta: 'Clientes' },
    { href: '/usuarios', etiqueta: 'Equipo' },
    { href: '/actividad', etiqueta: 'Actividad' },
    { href: '/configuracion', etiqueta: 'Configuración' },
    ...(yo?.esPlatformAdmin ? [{ href: '/tenants', etiqueta: 'Tenants' }] : []),
    { href: '/cuenta', etiqueta: 'Mi cuenta' },
  ];
  const activo = (href: string) => (href === '/' ? pathname === '/' : pathname.startsWith(href));
  const necesitaTenant = !RUTAS_SIN_TENANT.some((r) => pathname.startsWith(r));

  let contenido: React.ReactNode = children;
  if (error) {
    contenido = <div className="aviso aviso-error">{error}</div>;
  } else if (!yo || (esPortal && !rutaPermitidaPortal)) {
    contenido = <div className="cargando">Cargando…</div>;
  } else if (necesitaTenant && !yo.tenant) {
    contenido = (
      <div className="vacio">
        <h2>Selecciona un tenant</h2>
        <p>
          {yo.esPlatformAdmin
            ? 'Elige con qué tenant trabajar en el selector de arriba, o crea uno en Tenants.'
            : 'Tu usuario no tiene un tenant asignado. Pide acceso a un administrador.'}
        </p>
      </div>
    );
  }

  return (
    <ShellContext.Provider value={{ yo, recargarYo }}>
      <div className="shell">
        <aside className="sidebar">
          <div className="marca">
            <span className="marca-punto" />
            Ritsa<span className="marca-sub">Solutions</span>
          </div>
          <nav>
            {nav.map((n) => (
              <Link key={n.href} href={n.href} className={activo(n.href) ? 'nav-item activo' : 'nav-item'}>
                {n.etiqueta}
              </Link>
            ))}
          </nav>
        </aside>
        <div className="principal">
          <header className="topbar">
            <div className="tenant-actual">
              {yo?.esPlatformAdmin ? (
                <select
                  aria-label="Tenant activo"
                  value={yo.tenant?.id ?? ''}
                  onChange={(e) => cambiarTenant(e.target.value)}
                >
                  <option value="">— Sin tenant —</option>
                  {tenants.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.nombre}
                      {t.activo ? '' : ' (inactivo)'}
                    </option>
                  ))}
                </select>
              ) : (
                <span className="tenant-nombre">{yo?.cliente?.nombre ?? yo?.tenant?.nombre ?? ''}</span>
              )}
            </div>
            <div className="usuario-actual">
              <Link href="/cuenta" className="usuario-link" title="Mi cuenta · cambiar contraseña">
                {yo?.email}
              </Link>
              {yo?.esPlatformAdmin && <span className="pill pill-violeta">platform admin</span>}
              {!yo?.esPlatformAdmin && yo?.esTenantAdmin && <span className="pill">admin</span>}
              {yo?.esCliente && <span className="pill pill-violeta">cliente</span>}
              <button className="btn btn-secundario btn-chico" onClick={salir}>
                Salir
              </button>
            </div>
          </header>
          <main className="contenido">{contenido}</main>
        </div>
      </div>
    </ShellContext.Provider>
  );
}
