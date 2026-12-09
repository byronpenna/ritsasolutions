import type { EstadoCliente, EstadoCuentaSocial, EstadoPublicacion, Plataforma } from './types';

export const PLATAFORMAS: { valor: Plataforma; etiqueta: string }[] = [
  { valor: 'instagram', etiqueta: 'Instagram' },
  { valor: 'facebook', etiqueta: 'Facebook' },
  { valor: 'tiktok', etiqueta: 'TikTok' },
  { valor: 'linkedin', etiqueta: 'LinkedIn' },
  { valor: 'x', etiqueta: 'X' },
  { valor: 'youtube', etiqueta: 'YouTube' },
  { valor: 'pinterest', etiqueta: 'Pinterest' },
  { valor: 'threads', etiqueta: 'Threads' },
  { valor: 'google_business', etiqueta: 'Google Business' },
];

export const etiquetaPlataforma = (p: Plataforma) => PLATAFORMAS.find((x) => x.valor === p)?.etiqueta ?? p;

export const ESTADOS_CLIENTE: { valor: EstadoCliente; etiqueta: string }[] = [
  { valor: 'prospecto', etiqueta: 'Prospecto' },
  { valor: 'activo', etiqueta: 'Activo' },
  { valor: 'pausado', etiqueta: 'Pausado' },
  { valor: 'finalizado', etiqueta: 'Finalizado' },
];

export const ESTADOS_CUENTA: { valor: EstadoCuentaSocial; etiqueta: string }[] = [
  { valor: 'activa', etiqueta: 'Activa' },
  { valor: 'pendiente_acceso', etiqueta: 'Pendiente de acceso' },
  { valor: 'desconectada', etiqueta: 'Desconectada' },
  { valor: 'archivada', etiqueta: 'Archivada' },
];

export const etiquetaEstadoCliente = (e: EstadoCliente) => ESTADOS_CLIENTE.find((x) => x.valor === e)?.etiqueta ?? e;
export const etiquetaEstadoCuenta = (e: EstadoCuentaSocial) => ESTADOS_CUENTA.find((x) => x.valor === e)?.etiqueta ?? e;

export function formatoMoneda(monto: number, moneda = 'USD') {
  try {
    return new Intl.NumberFormat('es', { style: 'currency', currency: moneda, maximumFractionDigits: 0 }).format(monto);
  } catch {
    return `${moneda} ${monto.toFixed(0)}`;
  }
}

export const formatoNumero = (n: number | null) => (n == null ? '—' : new Intl.NumberFormat('es').format(n));

export const ESTADOS_PUBLICACION: { valor: EstadoPublicacion; etiqueta: string }[] = [
  { valor: 'planificada', etiqueta: 'Planificada' },
  { valor: 'en_produccion', etiqueta: 'En producción' },
  { valor: 'en_revision', etiqueta: 'Por revisar' },
  { valor: 'cambios_solicitados', etiqueta: 'Cambios solicitados' },
  { valor: 'aprobada', etiqueta: 'Aprobada' },
  { valor: 'publicada', etiqueta: 'Publicada' },
];
export const etiquetaEstadoPublicacion = (e: EstadoPublicacion) =>
  ESTADOS_PUBLICACION.find((x) => x.valor === e)?.etiqueta ?? e;

export function formatoTamano(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  const u = ['KB', 'MB', 'GB'];
  let v = bytes / 1024;
  let i = 0;
  while (v >= 1024 && i < u.length - 1) {
    v /= 1024;
    i++;
  }
  return `${v.toFixed(v < 10 ? 1 : 0)} ${u[i]}`;
}

export const esImagen = (ct: string) => ct.startsWith('image/');
export const esVideo = (ct: string) => ct.startsWith('video/');

// fechas 'YYYY-MM-DD' sin pasar por la zona horaria del navegador
export function formatoFecha(fecha: string, opciones: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short', year: 'numeric' }) {
  const [y, m, d] = fecha.split('-').map(Number);
  return new Intl.DateTimeFormat('es', { ...opciones, timeZone: 'UTC' }).format(new Date(Date.UTC(y, m - 1, d)));
}

export const formatoFechaHora = (iso: string) =>
  new Intl.DateTimeFormat('es', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(iso));

export const ESTADOS_RECURSO: { valor: import('./types').EstadoRecurso; etiqueta: string; requiereObservaciones: boolean }[] = [
  { valor: 'pendiente', etiqueta: 'Pendiente', requiereObservaciones: false },
  { valor: 'aprobado', etiqueta: 'Aprobado', requiereObservaciones: false },
  { valor: 'aprobado_con_observaciones', etiqueta: 'Aprobado con observaciones', requiereObservaciones: true },
  { valor: 'no_aprobado', etiqueta: 'No aprobado', requiereObservaciones: true },
];
export const etiquetaEstadoRecurso = (e: string | null | undefined) =>
  ESTADOS_RECURSO.find((x) => x.valor === e)?.etiqueta ?? 'Pendiente';
