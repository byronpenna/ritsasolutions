'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';

export default function PortalInicio() {
  const router = useRouter();
  useEffect(() => router.replace('/portal/calendario'), [router]);
  return <div className="cargando">Cargando…</div>;
}
