import { buildSchema } from 'graphql';

export const schema = buildSchema(`
  enum RolUsuario {
    admin
    miembro
  }

  enum EstadoCliente {
    prospecto
    activo
    pausado
    finalizado
  }

  enum Plataforma {
    instagram
    facebook
    tiktok
    linkedin
    x
    youtube
    pinterest
    threads
    google_business
  }

  enum EstadoCuentaSocial {
    activa
    pendiente_acceso
    desconectada
    archivada
  }

  enum EstadoPublicacion {
    planificada
    en_produccion
    en_revision
    cambios_solicitados
    aprobada
    publicada
  }

  enum AutorTipo {
    equipo
    cliente
  }

  enum EstadoRecurso {
    pendiente
    aprobado
    aprobado_con_observaciones
    no_aprobado
  }

  enum DestinoArchivo {
    recursos
    contenido
  }

  type ClienteRef {
    id: ID!
    nombre: String!
  }

  type Carpeta {
    id: ID!
    parentId: ID
    nombre: String!
    creadoPor: String
    createdAt: String!
  }

  type Archivo {
    id: ID!
    carpetaId: ID
    # solo en recursos vinculados: "Carpeta / Subcarpeta" donde vive
    carpetaRuta: String
    nombre: String!
    contentType: String!
    tamano: Float!
    subidoPor: String
    autorTipo: AutorTipo!
    url: String!
    urlDescarga: String!
    # revisión (solo recursos; null en archivos de contenido de publicaciones)
    estado: EstadoRecurso
    estadoObservaciones: String
    estadoPor: String
    estadoEn: String
    createdAt: String!
  }

  type ExploradorRecursos {
    carpeta: Carpeta
    ruta: [Carpeta!]!
    carpetas: [Carpeta!]!
    archivos: [Archivo!]!
  }

  type SubidaFirmada {
    key: String!
    uploadUrl: String!
    contentType: String!
  }

  type Comentario {
    id: ID!
    autorNombre: String!
    autorTipo: AutorTipo!
    texto: String!
    evento: String
    createdAt: String!
  }

  type Publicacion {
    id: ID!
    clienteId: ID!
    titulo: String!
    copy: String
    plataformas: [Plataforma!]!
    fecha: String!
    hora: String
    estado: EstadoPublicacion!
    aprobadaPor: String
    aprobadaEn: String
    archivos: [Archivo!]!
    # archivos de Recursos (carpetas del cliente) elegidos para producirla
    recursos: [Archivo!]!
    comentarios: [Comentario!]!
    createdAt: String!
    updatedAt: String!
  }

  input PublicacionInput {
    titulo: String
    copy: String
    plataformas: [Plataforma!]
    fecha: String
    hora: String
    estado: EstadoPublicacion
  }

  type TarjetaFiscal {
    nombre: String!
    contentType: String!
    tamano: Float!
    url: String!
    urlDescarga: String!
  }

  type DatosFiscales {
    nombre: String
    nrc: String
    nit: String
    giro: String
    direccion: String
    correoFactura: String
    telefono: String
    tarjeta: TarjetaFiscal
    actualizadoPor: String
    updatedAt: String!
  }

  # tarjetaKey: key devuelta por solicitarSubidaTarjeta (ya subida a S3)
  input DatosFiscalesInput {
    nombre: String
    nrc: String
    nit: String
    giro: String
    direccion: String
    correoFactura: String
    telefono: String
    tarjetaKey: String
    tarjetaNombre: String
    quitarTarjeta: Boolean
  }

  # log de actividad; detalle = JSON ({ cambios: [{ campo, de, a }] , ... })
  type Actividad {
    id: ID!
    clienteId: ID
    clienteNombre: String
    actorNombre: String!
    actorEmail: String
    actorTipo: AutorTipo!
    accion: String!
    entidad: String!
    entidadId: ID
    descripcion: String!
    detalle: String
    createdAt: String!
    # pásalo como antesDe para la página siguiente
    cursor: String!
  }

  type Tenant {
    id: ID!
    slug: String!
    nombre: String!
    activo: Boolean!
    createdAt: String!
  }

  type Yo {
    sub: String!
    email: String
    groups: [String!]!
    esPlatformAdmin: Boolean!
    esTenantAdmin: Boolean!
    esCliente: Boolean!
    # puede aprobar recursos/publicaciones (portal: aprobador; equipo: admin)
    puedeAprobar: Boolean!
    cliente: ClienteRef
    tenant: Tenant
  }

  type Usuario {
    id: ID!
    email: String!
    nombre: String!
    rol: RolUsuario!
    activo: Boolean!
    clienteId: ID
    puedeAprobar: Boolean!
    createdAt: String!
  }

  type CuentaSocial {
    id: ID!
    clienteId: ID!
    plataforma: Plataforma!
    handle: String!
    url: String
    seguidores: Int
    estado: EstadoCuentaSocial!
    accesoNotas: String
    updatedAt: String!
  }

  type Cliente {
    id: ID!
    nombre: String!
    razonSocial: String
    industria: String
    contactoNombre: String
    contactoEmail: String
    contactoTelefono: String
    sitioWeb: String
    estado: EstadoCliente!
    plan: String
    feeMensual: Float!
    moneda: String!
    fechaInicio: String
    responsable: Usuario
    notas: String
    cuentasSociales: [CuentaSocial!]!
    createdAt: String!
    updatedAt: String!
  }

  type ConteoPlataforma {
    plataforma: Plataforma!
    cuentas: Int!
  }

  type ConteoEstado {
    estado: EstadoCliente!
    clientes: Int!
  }

  type Resumen {
    totalClientes: Int!
    clientesActivos: Int!
    totalCuentas: Int!
    cuentasPendientes: Int!
    ingresoMensual: Float!
    porPlataforma: [ConteoPlataforma!]!
    porEstado: [ConteoEstado!]!
  }

  input ClienteInput {
    nombre: String
    razonSocial: String
    industria: String
    contactoNombre: String
    contactoEmail: String
    contactoTelefono: String
    sitioWeb: String
    estado: EstadoCliente
    plan: String
    feeMensual: Float
    moneda: String
    fechaInicio: String
    responsableId: ID
    notas: String
  }

  input CuentaSocialInput {
    plataforma: Plataforma
    handle: String
    url: String
    seguidores: Int
    estado: EstadoCuentaSocial
    accesoNotas: String
  }

  type Query {
    yo: Yo!
    tenants: [Tenant!]!
    resumen: Resumen!
    clientes(estado: EstadoCliente, busqueda: String): [Cliente!]!
    cliente(id: ID!): Cliente
    usuarios: [Usuario!]!
    accesosCliente(clienteId: ID!): [Usuario!]!

    # portal: para usuarios del cliente, clienteId se ignora (siempre el suyo)
    recursos(clienteId: ID, carpetaId: ID): ExploradorRecursos!
    publicaciones(clienteId: ID, desde: String, hasta: String, estados: [EstadoPublicacion!]): [Publicacion!]!
    publicacion(id: ID!): Publicacion!

    # datos fiscales: del tenant (equipo) y del cliente (portal: siempre el suyo)
    datosFiscalesTenant: DatosFiscales
    datosFiscalesCliente(clienteId: ID): DatosFiscales

    # equipo: clienteId opcional (sin él, todo el tenant); portal: el suyo
    actividad(clienteId: ID, antesDe: String, limite: Int): [Actividad!]!
  }

  type Mutation {
    crearTenant(slug: String!, nombre: String!): Tenant!
    actualizarTenant(id: ID!, nombre: String, activo: Boolean): Tenant!

    crearCliente(input: ClienteInput!): Cliente!
    actualizarCliente(id: ID!, input: ClienteInput!): Cliente!
    eliminarCliente(id: ID!): Boolean!

    crearCuentaSocial(clienteId: ID!, input: CuentaSocialInput!): CuentaSocial!
    actualizarCuentaSocial(id: ID!, input: CuentaSocialInput!): CuentaSocial!
    eliminarCuentaSocial(id: ID!): Boolean!

    invitarUsuario(email: String!, nombre: String!, rol: RolUsuario!): Usuario!
    # puedeAprobar: solo para usuarios del portal
    actualizarUsuario(id: ID!, nombre: String, rol: RolUsuario, activo: Boolean, puedeAprobar: Boolean): Usuario!

    crearAccesoCliente(clienteId: ID!, email: String!, nombre: String!, password: String, puedeAprobar: Boolean): Usuario!

    crearCarpeta(clienteId: ID, parentId: ID, nombre: String!): Carpeta!
    renombrarCarpeta(id: ID!, nombre: String!): Carpeta!
    eliminarCarpeta(id: ID!): Boolean!
    # destinoId / carpetaId null = mover a la raíz de Recursos
    moverCarpeta(id: ID!, destinoId: ID): Carpeta!
    moverRecurso(id: ID!, carpetaId: ID): Archivo!
    solicitarSubida(
      clienteId: ID
      destino: DestinoArchivo!
      nombre: String!
      contentType: String
      tamano: Float
      publicacionId: ID
    ): SubidaFirmada!
    registrarRecurso(clienteId: ID, carpetaId: ID, key: String!, nombre: String!): Archivo!
    eliminarRecurso(id: ID!): Boolean!
    # observaciones obligatorias para aprobado_con_observaciones y no_aprobado
    cambiarEstadoRecurso(id: ID!, estado: EstadoRecurso!, observaciones: String): Archivo!

    crearPublicacion(clienteId: ID!, input: PublicacionInput!): Publicacion!
    actualizarPublicacion(id: ID!, input: PublicacionInput!): Publicacion!
    eliminarPublicacion(id: ID!): Boolean!
    agregarArchivoPublicacion(publicacionId: ID!, key: String!, nombre: String!): Publicacion!
    eliminarArchivoPublicacion(id: ID!): Publicacion!
    vincularRecursosPublicacion(publicacionId: ID!, recursoIds: [ID!]!): Publicacion!
    desvincularRecursoPublicacion(publicacionId: ID!, recursoId: ID!): Publicacion!
    comentarPublicacion(id: ID!, texto: String!): Publicacion!
    aprobarPublicacion(id: ID!, comentario: String): Publicacion!
    solicitarCambiosPublicacion(id: ID!, comentario: String!): Publicacion!

    guardarDatosFiscalesTenant(input: DatosFiscalesInput!): DatosFiscales!
    guardarDatosFiscalesCliente(clienteId: ID, input: DatosFiscalesInput!): DatosFiscales!
    solicitarSubidaTarjeta(
      paraTenant: Boolean
      clienteId: ID
      nombre: String!
      contentType: String!
      tamano: Float
    ): SubidaFirmada!
  }
`);
