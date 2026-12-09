import * as cdk from 'aws-cdk-lib';
import * as cognito from 'aws-cdk-lib/aws-cognito';
import * as ec2 from 'aws-cdk-lib/aws-ec2';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as s3 from 'aws-cdk-lib/aws-s3';
import * as secretsmanager from 'aws-cdk-lib/aws-secretsmanager';
import { NodejsFunction } from 'aws-cdk-lib/aws-lambda-nodejs';
import * as lambda from 'aws-cdk-lib/aws-lambda';
import { Construct } from 'constructs';
import * as path from 'path';

// Misma instancia RDS / VPC que ya usa pedidos-cancha (compartida con
// "aula"), pero con una BASE PROPIA (ritsasolutions), un SCHEMA PROPIO
// (ritsa) y un ROL PROPIO de bajo privilegio. Nada de pedidos_cancha se toca.
const EXISTING_VPC_ID = 'vpc-094df1dd2d4dedde1';
const EXISTING_DB_SG_ID = 'sg-06e7140901c841def';
const EXISTING_DB_ENDPOINT = 'aula-dev-data-databaseb269d8bb-yosamgnfda8m.c6z6usswkrab.us-east-1.rds.amazonaws.com';
const EXISTING_DB_PORT = 5432;

const APP_DB_NAME = 'ritsasolutions';
const APP_DB_SCHEMA = 'ritsa';
const APP_DB_ROLE = 'ritsasolutions_app';

// Credenciales MASTER de la instancia (proyecto "aula"). Solo las lee la
// Lambda de migración para crear base/rol/schema; este stack no las gestiona.
const MASTER_SECRET_NAME = 'aula/dev/db-credentials';

// Grupos de Cognito. El tenant del usuario NO es un grupo: viaja como el
// atributo inmutable custom:tenant_id en el id token.
export const GROUP_PLATFORM_ADMIN = 'platform_admin';
export const GROUP_TENANT_ADMIN = 'tenant_admin';

export class RitsaSolutionsStack extends cdk.Stack {
  constructor(scope: Construct, id: string, props?: cdk.StackProps) {
    super(scope, id, props);

    const vpc = ec2.Vpc.fromLookup(this, 'ExistingVpc', { vpcId: EXISTING_VPC_ID });

    const dbSecurityGroup = ec2.SecurityGroup.fromSecurityGroupId(this, 'ExistingDbSg', EXISTING_DB_SG_ID, {
      mutable: true,
    });

    const lambdaSecurityGroup = new ec2.SecurityGroup(this, 'LambdaSg', {
      vpc,
      description: 'Lambdas de ritsasolutions (migracion + API)',
      allowAllOutbound: true,
    });

    dbSecurityGroup.addIngressRule(
      lambdaSecurityGroup,
      ec2.Port.tcp(EXISTING_DB_PORT),
      'Acceso desde Lambdas de ritsasolutions'
    );

    const appSecret = new secretsmanager.Secret(this, 'AppDbSecret', {
      secretName: 'ritsasolutions/db-app',
      description: `Credenciales del rol ${APP_DB_ROLE} en la base ${APP_DB_NAME}`,
      generateSecretString: {
        secretStringTemplate: JSON.stringify({ username: APP_DB_ROLE }),
        generateStringKey: 'password',
        excludePunctuation: true,
        passwordLength: 32,
      },
    });

    const masterSecret = secretsmanager.Secret.fromSecretNameV2(this, 'MasterDbSecret', MASTER_SECRET_NAME);

    // ── Cognito: user pool PROPIO (distinto al de pedidos-cancha).
    // Multitenant: cada usuario lleva custom:tenant_id (inmutable, y fuera de
    // writeAttributes del client) → el usuario no puede cambiarse de tenant.
    // Lo fija la Lambda GraphQL al invitar (AdminCreateUser).
    const userPool = new cognito.UserPool(this, 'UserPool', {
      userPoolName: 'ritsasolutions-usuarios',
      selfSignUpEnabled: false,
      signInAliases: { email: true },
      standardAttributes: {
        email: { required: true, mutable: true },
        fullname: { required: false, mutable: true },
      },
      customAttributes: {
        tenant_id: new cognito.StringAttribute({ minLen: 36, maxLen: 36, mutable: false }),
      },
      passwordPolicy: {
        minLength: 10,
        requireLowercase: true,
        requireUppercase: true,
        requireDigits: true,
        requireSymbols: true,
        tempPasswordValidity: cdk.Duration.days(7),
      },
      userInvitation: {
        emailSubject: 'Tu acceso al admin de Ritsa Solutions',
        emailBody:
          'Hola, te dieron acceso al admin de Ritsa Solutions.<br/>Usuario: {username}<br/>Contraseña temporal: {####}<br/>Al entrar se te pedirá definir una nueva.',
      },
      accountRecovery: cognito.AccountRecovery.EMAIL_ONLY,
      removalPolicy: cdk.RemovalPolicy.RETAIN,
    });

    const clientReadAttributes = new cognito.ClientAttributes()
      .withStandardAttributes({ email: true, emailVerified: true, fullname: true })
      .withCustomAttributes('tenant_id');
    // Cognito exige que writeAttributes incluya todos los atributos
    // requeridos (email). custom:tenant_id queda FUERA a propósito (y además
    // es inmutable): el usuario nunca puede cambiarse de tenant.
    const clientWriteAttributes = new cognito.ClientAttributes().withStandardAttributes({
      email: true,
      fullname: true,
    });

    const userPoolClient = new cognito.UserPoolClient(this, 'UserPoolClient', {
      userPool,
      userPoolClientName: 'ritsasolutions-web',
      generateSecret: false,
      authFlows: { userPassword: true },
      readAttributes: clientReadAttributes,
      writeAttributes: clientWriteAttributes,
      preventUserExistenceErrors: true,
      idTokenValidity: cdk.Duration.hours(8),
      accessTokenValidity: cdk.Duration.hours(8),
      refreshTokenValidity: cdk.Duration.days(30),
    });

    new cognito.CfnUserPoolGroup(this, 'PlatformAdminGroup', {
      userPoolId: userPool.userPoolId,
      groupName: GROUP_PLATFORM_ADMIN,
      description: 'Equipo interno de Ritsa: crea tenants y puede operar dentro de cualquiera',
      precedence: 0,
    });

    new cognito.CfnUserPoolGroup(this, 'TenantAdminGroup', {
      userPoolId: userPool.userPoolId,
      groupName: GROUP_TENANT_ADMIN,
      description: 'Administrador de un tenant: gestiona su equipo (invitar, roles, desactivar)',
      precedence: 10,
    });

    const lambdaEnv = {
      DB_HOST: EXISTING_DB_ENDPOINT,
      DB_PORT: String(EXISTING_DB_PORT),
      DB_NAME: APP_DB_NAME,
      DB_SCHEMA: APP_DB_SCHEMA,
      APP_DB_ROLE: APP_DB_ROLE,
      APP_SECRET_ARN: appSecret.secretArn,
    };

    const migrateFn = new NodejsFunction(this, 'MigrateFn', {
      functionName: 'ritsasolutions-migrate',
      entry: path.join(__dirname, '../lambda/migrate/index.ts'),
      handler: 'handler',
      runtime: lambda.Runtime.NODEJS_24_X,
      timeout: cdk.Duration.seconds(60),
      memorySize: 256,
      vpc,
      vpcSubnets: { subnetType: ec2.SubnetType.PRIVATE_WITH_EGRESS },
      securityGroups: [lambdaSecurityGroup],
      environment: {
        ...lambdaEnv,
        MASTER_SECRET_ARN: masterSecret.secretArn,
      },
      bundling: {
        externalModules: [],
        commandHooks: {
          beforeBundling(): string[] {
            return [];
          },
          afterBundling(_inputDir: string, outputDir: string): string[] {
            const schemaPath = path.resolve(__dirname, '../../db/schema.sql');
            return [`cp "${schemaPath}" "${outputDir}"`];
          },
          beforeInstall(): string[] {
            return [];
          },
        },
      },
    });

    appSecret.grantRead(migrateFn);
    masterSecret.grantRead(migrateFn);

    // Lambda GraphQL: solo la invoca el backend de Next.js vía SDK (sin API
    // Gateway ni Function URL). Recibe el contexto ya verificado
    // { sub, email, groups, tenantId }.
    const graphqlFn = new NodejsFunction(this, 'GraphqlFn', {
      functionName: 'ritsasolutions-graphql',
      entry: path.join(__dirname, '../lambda/graphql/index.ts'),
      handler: 'handler',
      runtime: lambda.Runtime.NODEJS_24_X,
      timeout: cdk.Duration.seconds(15),
      memorySize: 256,
      vpc,
      vpcSubnets: { subnetType: ec2.SubnetType.PRIVATE_WITH_EGRESS },
      securityGroups: [lambdaSecurityGroup],
      environment: {
        ...lambdaEnv,
        USER_POOL_ID: userPool.userPoolId,
        GROUP_PLATFORM_ADMIN,
        GROUP_TENANT_ADMIN,
      },
      bundling: { externalModules: [] },
    });
    appSecret.grantRead(graphqlFn);

    // invitar/desactivar usuarios y cambiarles el rol desde el admin
    graphqlFn.addToRolePolicy(
      new iam.PolicyStatement({
        actions: [
          'cognito-idp:AdminCreateUser',
          'cognito-idp:AdminGetUser',
          'cognito-idp:AdminDisableUser',
          'cognito-idp:AdminEnableUser',
          'cognito-idp:AdminAddUserToGroup',
          'cognito-idp:AdminRemoveUserFromGroup',
          // crear accesos sin correo de invitación, con contraseña definida
          'cognito-idp:AdminSetUserPassword',
        ],
        resources: [userPool.userPoolArn],
      })
    );

    // ── Archivos del portal: recursos que sube el cliente y contenido
    // producido. PRIVADO: la Lambda GraphQL (que ya sabe tenant/cliente y
    // permisos) firma URLs PUT/GET de pocos minutos; el binario va directo
    // navegador ↔ S3, nunca pasa por la Lambda ni por Next.js.
    const archivosBucket = new s3.Bucket(this, 'ArchivosBucket', {
      bucketName: `ritsasolutions-archivos-${cdk.Stack.of(this).account}`,
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
      encryption: s3.BucketEncryption.S3_MANAGED,
      enforceSSL: true,
      cors: [
        {
          allowedMethods: [s3.HttpMethods.PUT, s3.HttpMethods.GET],
          allowedOrigins: [
            'http://localhost:*',
            'https://*.amplifyapp.com',
            'https://ritsasolutions.com',
            'https://www.ritsasolutions.com',
          ],
          allowedHeaders: ['*'],
          // rangos: el lector de PDF (pdf.js) baja PDFs grandes por partes
          exposedHeaders: ['ETag', 'Accept-Ranges', 'Content-Range', 'Content-Length'],
          maxAge: 3000,
        },
      ],
      lifecycleRules: [{ abortIncompleteMultipartUploadAfter: cdk.Duration.days(1) }],
      removalPolicy: cdk.RemovalPolicy.RETAIN,
    });
    archivosBucket.grantReadWrite(graphqlFn);
    archivosBucket.grantDelete(graphqlFn);
    graphqlFn.addEnvironment('ARCHIVOS_BUCKET', archivosBucket.bucketName);

    // Compute role del SSR de Next.js en Amplify Hosting.
    const amplifySsrRole = new iam.Role(this, 'AmplifySsrComputeRole', {
      roleName: 'ritsasolutions-amplify-ssr',
      assumedBy: new iam.ServicePrincipal('amplify.amazonaws.com'),
      description: 'Compute role del SSR de Next.js (admin Ritsa) para invocar el Lambda GraphQL',
    });
    graphqlFn.grantInvoke(amplifySsrRole);

    new cdk.CfnOutput(this, 'UserPoolId', { value: userPool.userPoolId });
    new cdk.CfnOutput(this, 'UserPoolClientId', { value: userPoolClient.userPoolClientId });
    new cdk.CfnOutput(this, 'MigrateFunctionName', { value: migrateFn.functionName });
    new cdk.CfnOutput(this, 'GraphqlFunctionName', { value: graphqlFn.functionName });
    new cdk.CfnOutput(this, 'GraphqlFunctionArn', { value: graphqlFn.functionArn });
    new cdk.CfnOutput(this, 'AmplifySsrComputeRoleArn', { value: amplifySsrRole.roleArn });
    new cdk.CfnOutput(this, 'ArchivosBucketName', { value: archivosBucket.bucketName });
    new cdk.CfnOutput(this, 'AppSecretArn', { value: appSecret.secretArn });
    new cdk.CfnOutput(this, 'DbEndpoint', {
      value: `${EXISTING_DB_ENDPOINT}:${EXISTING_DB_PORT}/${APP_DB_NAME} (schema ${APP_DB_SCHEMA})`,
    });
  }
}
