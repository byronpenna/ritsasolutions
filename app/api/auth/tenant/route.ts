import { NextRequest, NextResponse } from 'next/server';
import { GROUP_PLATFORM_ADMIN, TENANT_COOKIE, getSessionContext } from '@/lib/auth';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Cambia el tenant activo. Solo platform_admin; la Lambda igual valida que
// el tenant exista en cada request (withTenant).
export async function POST(req: NextRequest) {
  const ctx = await getSessionContext(req.cookies);
  if (!ctx) return NextResponse.json({ error: 'Sesión expirada' }, { status: 401 });
  if (!ctx.groups.includes(GROUP_PLATFORM_ADMIN)) {
    return NextResponse.json({ error: 'Solo platform_admin puede cambiar de tenant' }, { status: 403 });
  }

  const { tenantId } = await req.json();
  const response = NextResponse.json({ ok: true });
  if (!tenantId) {
    response.cookies.delete(TENANT_COOKIE);
    return response;
  }
  if (!UUID_RE.test(tenantId)) return NextResponse.json({ error: 'Tenant inválido' }, { status: 400 });

  response.cookies.set(TENANT_COOKIE, tenantId, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: 60 * 60 * 12,
  });
  return response;
}
