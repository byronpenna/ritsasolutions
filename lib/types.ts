export type RolUsuario = 'admin' | 'miembro';
export type EstadoCliente = 'prospecto' | 'activo' | 'pausado' | 'finalizado';
export type Plataforma =
  | 'instagram'
  | 'facebook'
  | 'tiktok'
  | 'linkedin'
  | 'x'
  | 'youtube'
  | 'pinterest'
  | 'threads'
  | 'google_business';
export type EstadoCuentaSocial = 'activa' | 'pendiente_acceso' | 'desconectada' | 'archivada';

export interface Tenant {
  id: string;
  slug: string;
  nombre: string;
  activo: boolean;
  createdAt: string;
}

export interface Yo {
  sub: string;
  email: string | null;
  groups: string[];
  esPlatformAdmin: boolean;
  esTenantAdmin: boolean;
  esCliente: boolean;
  puedeAprobar: boolean;
  cliente: { id: string; nombre: string } | null;
  tenant: Tenant | null;
}

export interface Usuario {
  id: string;
  email: string;
  nombre: string;
  rol: RolUsuario;
  activo: boolean;
  clienteId: string | null;
  puedeAprobar: boolean;
  createdAt: string;
}

export interface CuentaSocial {
  id: string;
  clienteId: string;
  plataforma: Plataforma;
  handle: string;
  url: string | null;
  seguidores: number | null;
  estado: EstadoCuentaSocial;
  accesoNotas: string | null;
  updatedAt: string;
}

export interface Cliente {
  id: string;
  nombre: string;
  razonSocial: string | null;
  industria: string | null;
  contactoNombre: string | null;
  contactoEmail: string | null;
  contactoTelefono: string | null;
  sitioWeb: string | null;
  estado: EstadoCliente;
  plan: string | null;
  feeMensual: number;
  moneda: string;
  fechaInicio: string | null;
  responsable: Usuario | null;
  notas: string | null;
  cuentasSociales: CuentaSocial[];
  createdAt: string;
  updatedAt: string;
}

export interface Resumen {
  totalClientes: number;
  clientesActivos: number;
  totalCuentas: number;
  cuentasPendientes: number;
  ingresoMensual: number;
  porPlataforma: { plataforma: Plataforma; cuentas: number }[];
  porEstado: { estado: EstadoCliente; clientes: number }[];
}

export type ClienteInput = Partial<
  Omit<Cliente, 'id' | 'responsable' | 'cuentasSociales' | 'createdAt' | 'updatedAt'> & { responsableId: string | null }
>;
export type CuentaSocialInput = Partial<Omit<CuentaSocial, 'id' | 'clienteId' | 'updatedAt'>>;

export type EstadoPublicacion =
  | 'planificada'
  | 'en_produccion'
  | 'en_revision'
  | 'cambios_solicitados'
  | 'aprobada'
  | 'publicada';

export interface Carpeta {
  id: string;
  parentId: string | null;
  nombre: string;
  creadoPor: string | null;
  createdAt: string;
}

export interface Archivo {
  id: string;
  carpetaId: string | null;
  carpetaRuta?: string | null;
  nombre: string;
  contentType: string;
  tamano: number;
  subidoPor: string | null;
  autorTipo: 'equipo' | 'cliente';
  url: string;
  urlDescarga: string;
  estado: EstadoRecurso | null;
  estadoObservaciones: string | null;
  estadoPor: string | null;
  estadoEn: string | null;
  createdAt: string;
}

export type EstadoRecurso = 'pendiente' | 'aprobado' | 'aprobado_con_observaciones' | 'no_aprobado';

export interface ExploradorRecursos {
  carpeta: Carpeta | null;
  ruta: Carpeta[];
  carpetas: Carpeta[];
  archivos: Archivo[];
}

export interface Comentario {
  id: string;
  autorNombre: string;
  autorTipo: 'equipo' | 'cliente';
  texto: string;
  evento: string | null;
  createdAt: string;
}

export interface Publicacion {
  id: string;
  clienteId: string;
  titulo: string;
  copy: string | null;
  plataformas: Plataforma[];
  fecha: string;
  hora: string | null;
  estado: EstadoPublicacion;
  aprobadaPor: string | null;
  aprobadaEn: string | null;
  archivos: Archivo[];
  recursos: Archivo[];
  comentarios: Comentario[];
  createdAt: string;
  updatedAt: string;
}

export type PublicacionInput = Partial<Pick<Publicacion, 'titulo' | 'copy' | 'plataformas' | 'fecha' | 'hora' | 'estado'>>;

export interface TarjetaFiscal {
  nombre: string;
  contentType: string;
  tamano: number;
  url: string;
  urlDescarga: string;
}

export interface DatosFiscales {
  nombre: string | null;
  nrc: string | null;
  nit: string | null;
  giro: string | null;
  direccion: string | null;
  correoFactura: string | null;
  telefono: string | null;
  tarjeta: TarjetaFiscal | null;
  actualizadoPor: string | null;
  updatedAt: string;
}

export interface DatosFiscalesInput {
  nombre?: string;
  nrc?: string;
  nit?: string;
  giro?: string;
  direccion?: string;
  correoFactura?: string;
  telefono?: string;
  tarjetaKey?: string;
  tarjetaNombre?: string;
  quitarTarjeta?: boolean;
}

export interface Actividad {
  id: string;
  clienteId: string | null;
  clienteNombre: string | null;
  actorNombre: string;
  actorEmail: string | null;
  actorTipo: 'equipo' | 'cliente';
  accion: string;
  entidad: string;
  entidadId: string | null;
  descripcion: string;
  detalle: string | null; // JSON
  createdAt: string;
  cursor: string;
}
