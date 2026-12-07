import { NextResponse } from 'next/server';
import { SESSION_COOKIE, TENANT_COOKIE } from '@/lib/auth';

export async function POST() {
  const response = NextResponse.json({ ok: true });
  response.cookies.delete(SESSION_COOKIE);
  response.cookies.delete(TENANT_COOKIE);
  return response;
}
