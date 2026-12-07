@AGENTS.md

- Todo comando AWS/CDK de este proyecto usa el perfil `aula` (cuenta 861418247819, us-east-1).
- Multitenant: toda tabla de negocio lleva `tenant_id` + RLS; los resolvers usan `withTenant`.
