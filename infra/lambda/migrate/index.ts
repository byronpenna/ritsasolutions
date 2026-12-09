import * as fs from 'fs';
import * as path from 'path';
import { SecretsManagerClient, GetSecretValueCommand } from '@aws-sdk/client-secrets-manager';
import { Client } from 'pg';

const secretsClient = new SecretsManagerClient({});

interface DbSecret {
  username: string;
  password: string;
}

async function getSecret(arn: string): Promise<DbSecret> {
  const res = await secretsClient.send(new GetSecretValueCommand({ SecretId: arn }));
  return JSON.parse(res.SecretString!);
}

function quoteLiteral(value: string) {
  return `'${value.replace(/'/g, "''")}'`;
}

export const handler = async () => {
  const host = process.env.DB_HOST!;
  const port = Number(process.env.DB_PORT || '5432');
  const dbName = process.env.DB_NAME!;
  const dbSchema = process.env.DB_SCHEMA || 'ritsa';
  const appRole = process.env.APP_DB_ROLE!;

  const master = await getSecret(process.env.MASTER_SECRET_ARN!);
  const app = await getSecret(process.env.APP_SECRET_ARN!);

  // 1. Como master en "postgres": base + rol de la app.
  const adminClient = new Client({
    host,
    port,
    user: master.username,
    password: master.password,
    database: 'postgres',
    ssl: { rejectUnauthorized: false },
  });
  await adminClient.connect();
  try {
    const role = adminClient.escapeIdentifier(appRole);
    const db = adminClient.escapeIdentifier(dbName);

    const exists = await adminClient.query('SELECT 1 FROM pg_database WHERE datname = $1', [dbName]);
    if (exists.rowCount === 0) {
      await adminClient.query(`CREATE DATABASE ${db}`);
      console.log(`Base ${dbName} creada.`);
    } else {
      console.log(`Base ${dbName} ya existía.`);
    }

    // NOBYPASSRLS explícito: el aislamiento por tenant depende de que este
    // rol NUNCA se salte las políticas de Row-Level Security.
    const roleExists = await adminClient.query('SELECT 1 FROM pg_roles WHERE rolname = $1', [appRole]);
    if (roleExists.rowCount === 0) {
      await adminClient.query(
        `CREATE ROLE ${role} WITH LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS PASSWORD ${quoteLiteral(app.password)}`
      );
      console.log(`Rol ${appRole} creado.`);
    } else {
      // En RDS el master no es superusuario: no puede re-afirmar
      // NOSUPERUSER/NOBYPASSRLS sobre un rol existente. Solo se sincroniza
      // el password y se VERIFICA que el rol siga sin poder saltarse RLS.
      await adminClient.query(`ALTER ROLE ${role} WITH LOGIN PASSWORD ${quoteLiteral(app.password)}`);
      const attrs = await adminClient.query<{ rolsuper: boolean; rolbypassrls: boolean }>(
        'SELECT rolsuper, rolbypassrls FROM pg_roles WHERE rolname = $1',
        [appRole]
      );
      if (attrs.rows[0]?.rolsuper || attrs.rows[0]?.rolbypassrls) {
        throw new Error(`El rol ${appRole} puede saltarse RLS (superuser/bypassrls): el aislamiento por tenant no es seguro`);
      }
      console.log(`Rol ${appRole} ya existía, password sincronizado (sin BYPASSRLS).`);
    }

    await adminClient.query(`GRANT CONNECT ON DATABASE ${db} TO ${role}`);
  } finally {
    await adminClient.end();
  }

  // 2. Como master dentro de la base: schema.sql + privilegios mínimos.
  //    Las tablas quedan con dueño = master, así el rol de la app solo
  //    tiene DML y siempre pasa por RLS.
  const dbClient = new Client({
    host,
    port,
    user: master.username,
    password: master.password,
    database: dbName,
    ssl: { rejectUnauthorized: false },
  });
  await dbClient.connect();
  try {
    const role = dbClient.escapeIdentifier(appRole);
    const schema = dbClient.escapeIdentifier(dbSchema);
    const db = dbClient.escapeIdentifier(dbName);

    const schemaSql = fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf-8');
    await dbClient.query(schemaSql);
    console.log('schema.sql aplicado.');

    await dbClient.query(`REVOKE CREATE ON SCHEMA public FROM PUBLIC`);
    await dbClient.query(`GRANT USAGE ON SCHEMA ${schema} TO ${role}`);
    await dbClient.query(`GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA ${schema} TO ${role}`);
    await dbClient.query(`GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA ${schema} TO ${role}`);
    await dbClient.query(`GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA ${schema} TO ${role}`);
    // log de actividad: append-only para la app (además de las políticas RLS)
    await dbClient.query(`REVOKE UPDATE, DELETE, TRUNCATE ON ${schema}.actividad FROM ${role}`);
    await dbClient.query(
      `ALTER DEFAULT PRIVILEGES IN SCHEMA ${schema} GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO ${role}`
    );
    await dbClient.query(`ALTER DEFAULT PRIVILEGES IN SCHEMA ${schema} GRANT USAGE, SELECT ON SEQUENCES TO ${role}`);
    await dbClient.query(`ALTER ROLE ${role} IN DATABASE ${db} SET search_path = ${schema}, public`);
    console.log(`Privilegios otorgados a ${appRole} sobre ${dbName}.${dbSchema}.`);
  } finally {
    await dbClient.end();
  }

  return { ok: true };
};
