const USUARIO_FIELDS = `id email nombre rol activo clienteId puedeAprobar createdAt`;
const CUENTA_FIELDS = `id clienteId plataforma handle url seguidores estado accesoNotas updatedAt`;
const CLIENTE_FIELDS = `
  id nombre razonSocial industria contactoNombre contactoEmail contactoTelefono sitioWeb
  estado plan feeMensual moneda fechaInicio notas createdAt updatedAt
  responsable { ${USUARIO_FIELDS} }
  cuentasSociales { ${CUENTA_FIELDS} }
`;
const TENANT_FIELDS = `id slug nombre activo createdAt`;

export const QUERY_YO = `query {
  yo { sub email groups esPlatformAdmin esTenantAdmin esCliente puedeAprobar cliente { id nombre } tenant { ${TENANT_FIELDS} } }
}`;

export const QUERY_TENANTS = `query { tenants { ${TENANT_FIELDS} } }`;
export const MUTATION_CREAR_TENANT = `mutation($slug: String!, $nombre: String!) {
  crearTenant(slug: $slug, nombre: $nombre) { ${TENANT_FIELDS} }
}`;
export const MUTATION_ACTUALIZAR_TENANT = `mutation($id: ID!, $nombre: String, $activo: Boolean) {
  actualizarTenant(id: $id, nombre: $nombre, activo: $activo) { ${TENANT_FIELDS} }
}`;

export const QUERY_RESUMEN = `query {
  resumen {
    totalClientes clientesActivos totalCuentas cuentasPendientes ingresoMensual
    porPlataforma { plataforma cuentas }
    porEstado { estado clientes }
  }
}`;

export const QUERY_CLIENTES = `query($estado: EstadoCliente, $busqueda: String) {
  clientes(estado: $estado, busqueda: $busqueda) { ${CLIENTE_FIELDS} }
}`;
export const QUERY_CLIENTE = `query($id: ID!) { cliente(id: $id) { ${CLIENTE_FIELDS} } }`;
export const MUTATION_CREAR_CLIENTE = `mutation($input: ClienteInput!) { crearCliente(input: $input) { ${CLIENTE_FIELDS} } }`;
export const MUTATION_ACTUALIZAR_CLIENTE = `mutation($id: ID!, $input: ClienteInput!) {
  actualizarCliente(id: $id, input: $input) { ${CLIENTE_FIELDS} }
}`;
export const MUTATION_ELIMINAR_CLIENTE = `mutation($id: ID!) { eliminarCliente(id: $id) }`;

export const MUTATION_CREAR_CUENTA = `mutation($clienteId: ID!, $input: CuentaSocialInput!) {
  crearCuentaSocial(clienteId: $clienteId, input: $input) { ${CUENTA_FIELDS} }
}`;
export const MUTATION_ACTUALIZAR_CUENTA = `mutation($id: ID!, $input: CuentaSocialInput!) {
  actualizarCuentaSocial(id: $id, input: $input) { ${CUENTA_FIELDS} }
}`;
export const MUTATION_ELIMINAR_CUENTA = `mutation($id: ID!) { eliminarCuentaSocial(id: $id) }`;

export const QUERY_USUARIOS = `query { usuarios { ${USUARIO_FIELDS} } }`;
export const MUTATION_INVITAR_USUARIO = `mutation($email: String!, $nombre: String!, $rol: RolUsuario!) {
  invitarUsuario(email: $email, nombre: $nombre, rol: $rol) { ${USUARIO_FIELDS} }
}`;
export const MUTATION_ACTUALIZAR_USUARIO = `mutation(
  $id: ID!, $nombre: String, $rol: RolUsuario, $activo: Boolean, $puedeAprobar: Boolean
) {
  actualizarUsuario(id: $id, nombre: $nombre, rol: $rol, activo: $activo, puedeAprobar: $puedeAprobar) { ${USUARIO_FIELDS} }
}`;

// ── Portal: accesos, recursos, publicaciones
const ARCHIVO_FIELDS = `id carpetaId carpetaRuta nombre contentType tamano subidoPor autorTipo url urlDescarga
  estado estadoObservaciones estadoPor estadoEn createdAt`;
const CARPETA_FIELDS = `id parentId nombre creadoPor createdAt`;
const PUBLICACION_FIELDS = `
  id clienteId titulo copy plataformas fecha hora estado aprobadaPor aprobadaEn createdAt updatedAt
  archivos { ${ARCHIVO_FIELDS} }
  recursos { ${ARCHIVO_FIELDS} }
  comentarios { id autorNombre autorTipo texto evento createdAt }
`;

export const QUERY_ACCESOS_CLIENTE = `query($clienteId: ID!) { accesosCliente(clienteId: $clienteId) { ${USUARIO_FIELDS} } }`;
export const MUTATION_CREAR_ACCESO_CLIENTE = `mutation(
  $clienteId: ID!, $email: String!, $nombre: String!, $password: String, $puedeAprobar: Boolean
) {
  crearAccesoCliente(
    clienteId: $clienteId, email: $email, nombre: $nombre, password: $password, puedeAprobar: $puedeAprobar
  ) { ${USUARIO_FIELDS} }
}`;

export const QUERY_RECURSOS = `query($clienteId: ID, $carpetaId: ID) {
  recursos(clienteId: $clienteId, carpetaId: $carpetaId) {
    carpeta { ${CARPETA_FIELDS} }
    ruta { ${CARPETA_FIELDS} }
    carpetas { ${CARPETA_FIELDS} }
    archivos { ${ARCHIVO_FIELDS} }
  }
}`;
export const MUTATION_CREAR_CARPETA = `mutation($clienteId: ID, $parentId: ID, $nombre: String!) {
  crearCarpeta(clienteId: $clienteId, parentId: $parentId, nombre: $nombre) { ${CARPETA_FIELDS} }
}`;
export const MUTATION_RENOMBRAR_CARPETA = `mutation($id: ID!, $nombre: String!) {
  renombrarCarpeta(id: $id, nombre: $nombre) { ${CARPETA_FIELDS} }
}`;
export const MUTATION_ELIMINAR_CARPETA = `mutation($id: ID!) { eliminarCarpeta(id: $id) }`;
export const MUTATION_MOVER_CARPETA = `mutation($id: ID!, $destinoId: ID) { moverCarpeta(id: $id, destinoId: $destinoId) { ${CARPETA_FIELDS} } }`;
export const MUTATION_MOVER_RECURSO = `mutation($id: ID!, $carpetaId: ID) { moverRecurso(id: $id, carpetaId: $carpetaId) { id } }`;
export const MUTATION_SOLICITAR_SUBIDA = `mutation(
  $clienteId: ID, $destino: DestinoArchivo!, $nombre: String!, $contentType: String, $tamano: Float, $publicacionId: ID
) {
  solicitarSubida(
    clienteId: $clienteId, destino: $destino, nombre: $nombre, contentType: $contentType,
    tamano: $tamano, publicacionId: $publicacionId
  ) { key uploadUrl contentType }
}`;
export const MUTATION_REGISTRAR_RECURSO = `mutation($clienteId: ID, $carpetaId: ID, $key: String!, $nombre: String!) {
  registrarRecurso(clienteId: $clienteId, carpetaId: $carpetaId, key: $key, nombre: $nombre) { ${ARCHIVO_FIELDS} }
}`;
export const MUTATION_ELIMINAR_RECURSO = `mutation($id: ID!) { eliminarRecurso(id: $id) }`;

export const QUERY_PUBLICACIONES = `query($clienteId: ID, $desde: String, $hasta: String, $estados: [EstadoPublicacion!]) {
  publicaciones(clienteId: $clienteId, desde: $desde, hasta: $hasta, estados: $estados) { ${PUBLICACION_FIELDS} }
}`;
export const QUERY_PUBLICACION = `query($id: ID!) { publicacion(id: $id) { ${PUBLICACION_FIELDS} } }`;
export const MUTATION_CREAR_PUBLICACION = `mutation($clienteId: ID!, $input: PublicacionInput!) {
  crearPublicacion(clienteId: $clienteId, input: $input) { ${PUBLICACION_FIELDS} }
}`;
export const MUTATION_ACTUALIZAR_PUBLICACION = `mutation($id: ID!, $input: PublicacionInput!) {
  actualizarPublicacion(id: $id, input: $input) { ${PUBLICACION_FIELDS} }
}`;
export const MUTATION_ELIMINAR_PUBLICACION = `mutation($id: ID!) { eliminarPublicacion(id: $id) }`;
export const MUTATION_AGREGAR_ARCHIVO_PUBLICACION = `mutation($publicacionId: ID!, $key: String!, $nombre: String!) {
  agregarArchivoPublicacion(publicacionId: $publicacionId, key: $key, nombre: $nombre) { ${PUBLICACION_FIELDS} }
}`;
export const MUTATION_ELIMINAR_ARCHIVO_PUBLICACION = `mutation($id: ID!) {
  eliminarArchivoPublicacion(id: $id) { ${PUBLICACION_FIELDS} }
}`;
export const MUTATION_VINCULAR_RECURSOS = `mutation($publicacionId: ID!, $recursoIds: [ID!]!) {
  vincularRecursosPublicacion(publicacionId: $publicacionId, recursoIds: $recursoIds) { ${PUBLICACION_FIELDS} }
}`;
export const MUTATION_DESVINCULAR_RECURSO = `mutation($publicacionId: ID!, $recursoId: ID!) {
  desvincularRecursoPublicacion(publicacionId: $publicacionId, recursoId: $recursoId) { ${PUBLICACION_FIELDS} }
}`;
export const MUTATION_COMENTAR_PUBLICACION = `mutation($id: ID!, $texto: String!) {
  comentarPublicacion(id: $id, texto: $texto) { ${PUBLICACION_FIELDS} }
}`;
export const MUTATION_APROBAR_PUBLICACION = `mutation($id: ID!, $comentario: String) {
  aprobarPublicacion(id: $id, comentario: $comentario) { ${PUBLICACION_FIELDS} }
}`;
export const MUTATION_SOLICITAR_CAMBIOS = `mutation($id: ID!, $comentario: String!) {
  solicitarCambiosPublicacion(id: $id, comentario: $comentario) { ${PUBLICACION_FIELDS} }
}`;

// ── Datos fiscales (tenant y cliente)
const FISCAL_FIELDS = `
  nombre nrc nit giro direccion correoFactura telefono actualizadoPor updatedAt
  tarjeta { nombre contentType tamano url urlDescarga }
`;
export const QUERY_DATOS_FISCALES_TENANT = `query { datosFiscalesTenant { ${FISCAL_FIELDS} } }`;
export const QUERY_DATOS_FISCALES_CLIENTE = `query($clienteId: ID) {
  datosFiscalesCliente(clienteId: $clienteId) { ${FISCAL_FIELDS} }
}`;
export const MUTATION_GUARDAR_FISCALES_TENANT = `mutation($input: DatosFiscalesInput!) {
  guardarDatosFiscalesTenant(input: $input) { ${FISCAL_FIELDS} }
}`;
export const MUTATION_GUARDAR_FISCALES_CLIENTE = `mutation($clienteId: ID, $input: DatosFiscalesInput!) {
  guardarDatosFiscalesCliente(clienteId: $clienteId, input: $input) { ${FISCAL_FIELDS} }
}`;
export const MUTATION_SOLICITAR_SUBIDA_TARJETA = `mutation(
  $paraTenant: Boolean, $clienteId: ID, $nombre: String!, $contentType: String!, $tamano: Float
) {
  solicitarSubidaTarjeta(
    paraTenant: $paraTenant, clienteId: $clienteId, nombre: $nombre, contentType: $contentType, tamano: $tamano
  ) { key uploadUrl contentType }
}`;

// ── Log de actividad
export const QUERY_ACTIVIDAD = `query($clienteId: ID, $antesDe: String, $limite: Int) {
  actividad(clienteId: $clienteId, antesDe: $antesDe, limite: $limite) {
    id clienteId clienteNombre actorNombre actorEmail actorTipo accion entidad entidadId
    descripcion detalle createdAt cursor
  }
}`;

export const MUTATION_CAMBIAR_ESTADO_RECURSO = `mutation($id: ID!, $estado: EstadoRecurso!, $observaciones: String) {
  cambiarEstadoRecurso(id: $id, estado: $estado, observaciones: $observaciones) { ${ARCHIVO_FIELDS} }
}`;
