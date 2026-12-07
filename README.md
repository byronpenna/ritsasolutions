# Ritsa Solutions · Admin

Admin multitenant para gestionar las cuentas de clientes de administración de
redes sociales: clientes (marcas), sus cuentas sociales, el equipo de cada
tenant y los propios tenants. Sigue el mismo patrón que `pedidos-cancha`
(Next.js 16 + Lambda GraphQL privada + RDS Postgres + Cognito), con recursos
propios.

> **Perfil AWS:** todo se hace con `AWS_PROFILE=aula` (cuenta 861418247819,
> us-east-1). Está fijado en `infra/cdk.json`, en los scripts de
> `infra/package.json`, en `npm run dev` y en `.env.local.example`.

## Qué es propio y qué se comparte

| Recurso | Ritsa | Compartido con pedidos-cancha |
|---|---|---|
| Instancia RDS / VPC | — | sí (la de "aula") |
| Base de datos | `ritsasolutions` | no |
| Schema | `ritsa` | no |
| Rol de BD | `ritsasolutions_app` (NOBYPASSRLS) | no |
| Cognito User Pool | `ritsasolutions-usuarios` | no |
| Lambdas | `ritsasolutions-migrate`, `ritsasolutions-graphql` | no |
| Stack CDK | `RitsaSolutionsStack` | no |

## Multitenant

- **Identidad del tenant:** atributo `custom:tenant_id` (inmutable, no
  editable por el usuario) en el id token de Cognito. Lo fija la Lambda al
  invitar a alguien (`AdminCreateUser`).
- **Roles (grupos de Cognito):**
  - `platform_admin`: equipo de Ritsa. Crea tenants y elige con cuál trabajar
    desde el selector del header (cookie `ritsa_tenant`, solo válida para este grupo).
  - `tenant_admin`: administra el equipo de su tenant y puede eliminar clientes.
  - sin grupo: miembro, gestiona clientes y cuentas.
- **Aislamiento en la base:** todas las tablas de negocio tienen `tenant_id`
  con **Row-Level Security** (`FORCE`). Cada request abre una transacción y
  hace `set_config('app.tenant_id', …, true)`; sin eso, el rol de la app no
  ve ninguna fila. Las FKs son compuestas `(tenant_id, id)` para que nada
  pueda referenciar datos de otro tenant.
- `/api/graphql` arma el contexto solo desde el token verificado; nunca
  acepta un `tenantId` enviado por el navegador.

## Portal de clientes

Un usuario con `usuarios.cliente_id` es un **usuario del portal**: al entrar
solo ve **Calendario**, **Recursos**, **Contenido** y **Mi cuenta**, y
solo de su cliente. Esto se aplica en tres capas:
`withTenant` rechaza a los usuarios del portal en cualquier resolver que no
esté marcado `{ portal: true }`, RLS fija `app.cliente_id` para que la base
solo devuelva filas de su cliente, y el frontend lo redirige a `/portal`.

- **Calendario de publicaciones:** el equipo planifica (título, fecha/hora,
  plataformas, copy) y el cliente ve el mes.
- **Recursos:** carpetas anidadas y subida múltiple (arrastrar y soltar,
  hasta 2 GB por archivo). El cliente sube fotos/videos; el equipo los toma
  desde la pestaña *Recursos* del cliente. El cliente solo puede borrar lo que subió él.
- **Recursos vinculados:** en cada publicación, *+ Vincular recursos* abre un
  explorador de las carpetas y permite elegir uno o varios archivos (equipo y
  cliente). Es un vínculo (`publicacion_recursos`), no una copia: si el recurso
  se borra, desaparece de la publicación. Las FKs incluyen `cliente_id`, así la
  base impide vincular recursos de otro cliente.
- **Contenido producido:** el equipo sube el contenido a una publicación y la
  pasa a *Por revisar*; el cliente comenta, **aprueba** o **pide cambios**.
  El equipo no puede auto-aprobar (sí un admin del tenant en nombre del cliente).
  Flujo: planificada → en producción → por revisar ⇄ cambios solicitados → aprobada → publicada.

Archivos en S3 privado (`ritsasolutions-archivos-861418247819`): la Lambda
firma URLs PUT (15 min) / GET (1 h) solo para el prefijo
`tenants/<tenant>/clientes/<cliente>/`; el binario va directo navegador ↔ S3.
CORS: `http://localhost:*`, `https://*.amplifyapp.com`, `https://ritsasolutions.com` y `https://www.ritsasolutions.com` — agrega otros dominios
en `infra/lib/ritsasolutions-stack.ts` si se usan.

**Dar acceso a un cliente:** ficha del cliente → pestaña *Acceso al portal*
(con contraseña definida y sin correo, o con invitación por correo).

## Despliegue

```bash
cd infra
npm install
npx tsc --noEmit
npm run diff        # cdk diff --profile aula
npm run deploy      # cdk deploy --profile aula
npm run migrate     # crea base, rol, schema ritsa y aplica db/schema.sql
```

Antes, aplica `db/iam-policy-ritsasolutions.json` al usuario IAM `aula`
(consola de AWS) para poder invocar las Lambdas nuevas y crear el primer admin.

### Frontend (Amplify Hosting)

App Amplify `ritsasolutions` (`d3omtw8rm5x5zw`, us-east-1, Next.js SSR /
WEB_COMPUTE) conectada a `github.com/byronpenna/ritsasolutions`, rama `main`
(producción, auto-build en cada push). Dominio: https://ritsasolutions.com y https://www.ritsasolutions.com (zona Route 53, certificado gestionado por Amplify); también https://main.d3omtw8rm5x5zw.amplifyapp.com

- Build: `amplify.yml` (vuelca `COGNITO_*` y `GRAPHQL_*` a `.env.production`).
- Compute role `ritsasolutions-amplify-ssr` (definido en el stack CDK): da al
  SSR permiso para invocar la Lambda `ritsasolutions-graphql`; no usa perfil.
- Variables de entorno de la app: `COGNITO_USER_POOL_ID`, `COGNITO_CLIENT_ID`,
  `COGNITO_REGION`, `GRAPHQL_LAMBDA_NAME`, `GRAPHQL_LAMBDA_REGION`.

### Primer platform_admin

Ya creados: `info@ritsasv.com` y `byronpenna@gmail.com` (grupo `platform_admin`), **sin correo de
invitación** (`MessageAction=SUPPRESS`) y con contraseña definitiva. La
contraseña está en `credenciales-admin.local.md` (excluido de git, permisos 600).

Para crear otro platform_admin a mano, igual sin enviar correo:

```bash
POOL_ID=us-east-1_ICXkpXA0k
AWS_PROFILE=aula aws cognito-idp admin-create-user --region us-east-1 \
  --user-pool-id "$POOL_ID" --username otro@email.com --message-action SUPPRESS \
  --temporary-password '<Temporal-123!>' \
  --user-attributes Name=email,Value=otro@email.com Name=email_verified,Value=true
AWS_PROFILE=aula aws cognito-idp admin-add-user-to-group --region us-east-1 \
  --user-pool-id "$POOL_ID" --username otro@email.com --group-name platform_admin
```

Al entrar con la temporal, la pantalla de login pide definir una nueva.

### Cambiar la contraseña

Desde el propio sistema: **Mi cuenta** (menú lateral o clic en tu email arriba
a la derecha) → contraseña actual + nueva. Funciona para cualquier usuario y no
requiere permisos IAM: `/api/auth/cambiar-password` se re-autentica con la
contraseña actual y llama `ChangePassword` de Cognito. Si cambias la del admin
inicial, actualiza o borra `credenciales-admin.local.md`.

## Desarrollo local

```bash
cp .env.local.example .env.local   # completa COGNITO_USER_POOL_ID / COGNITO_CLIENT_ID
npm install
npm run dev                         # AWS_PROFILE=aula next dev
```
