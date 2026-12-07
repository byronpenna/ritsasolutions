import { CognitoJwtVerifier } from 'aws-jwt-verify';

export const SESSION_COOKIE = 'ritsa_session';
// tenant elegido por un platform_admin en el selector del header. Para
// cualquier otro usuario se ignora: manda el claim custom:tenant_id.
export const TENANT_COOKIE = 'ritsa_tenant';

export const GROUP_PLATFORM_ADMIN = 'platform_admin';
export const GROUP_TENANT_ADMIN = 'tenant_admin';

let verifier: ReturnType<typeof CognitoJwtVerifier.create> | undefined;

function getVerifier() {
  if (!verifier) {
    verifier = CognitoJwtVerifier.create({
      userPoolId: process.env.COGNITO_USER_POOL_ID!,
      tokenUse: 'id',
      clientId: process.env.COGNITO_CLIENT_ID!,
    });
  }
  return verifier;
}

export async function verifySessionToken(token: string | undefined) {
  if (!token) return null;
  try {
    return await getVerifier().verify(token);
  } catch {
    return null;
  }
}

export interface SessionContext {
  sub: string;
  email?: string;
  groups: string[];
  tenantId: string | null;
}

interface CookieReader {
  get(name: string): { value: string } | undefined;
}

// Única fuente del contexto multitenant que viaja a la Lambda.
export async function getSessionContext(cookies: CookieReader): Promise<SessionContext | null> {
  const claims = await verifySessionToken(cookies.get(SESSION_COOKIE)?.value);
  if (!claims) return null;

  const groups = (claims['cognito:groups'] as string[] | undefined) ?? [];
  const tenantClaim = (claims['custom:tenant_id'] as string | undefined) ?? null;
  const esPlatformAdmin = groups.includes(GROUP_PLATFORM_ADMIN);

  return {
    sub: claims.sub,
    email: claims.email as string | undefined,
    groups,
    tenantId: esPlatformAdmin ? cookies.get(TENANT_COOKIE)?.value || tenantClaim : tenantClaim,
  };
}
