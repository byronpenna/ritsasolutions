import { NextRequest, NextResponse } from 'next/server';
import { GROUP_PLATFORM_ADMIN, GROUP_TENANT_ADMIN, getSessionContext } from '@/lib/auth';

export async function GET(req: NextRequest) {
  const ctx = await getSessionContext(req.cookies);
  if (!ctx) {
    return NextResponse.json({ error: 'Sesión expirada, inicia sesión de nuevo' }, { status: 401 });
  }
  const esPlatformAdmin = ctx.groups.includes(GROUP_PLATFORM_ADMIN);
  return NextResponse.json({
    email: ctx.email,
    groups: ctx.groups,
    tenantId: ctx.tenantId,
    esPlatformAdmin,
    esTenantAdmin: esPlatformAdmin || ctx.groups.includes(GROUP_TENANT_ADMIN),
  });
}
