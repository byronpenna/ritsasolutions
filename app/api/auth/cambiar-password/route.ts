import { NextRequest, NextResponse } from 'next/server';
import {
  CognitoIdentityProviderClient,
  InitiateAuthCommand,
  ChangePasswordCommand,
} from '@aws-sdk/client-cognito-identity-provider';
import { SESSION_COOKIE, verifySessionToken } from '@/lib/auth';

const cognitoClient = new CognitoIdentityProviderClient({ region: process.env.COGNITO_REGION || 'us-east-1' });
const CLIENT_ID = process.env.COGNITO_CLIENT_ID || '';

// Cambio de contraseña self-service. La sesión solo guarda el id token, así
// que se re-autentica con la contraseña actual para obtener un access token
// de un solo uso y llamar ChangePassword. Ventajas: no hace falta guardar el
// access token en cookie, confirma la contraseña actual, y no requiere
// ningún permiso IAM (solo el ClientId, igual que el login).
export async function POST(req: NextRequest) {
  const session = await verifySessionToken(req.cookies.get(SESSION_COOKIE)?.value);
  if (!session) {
    return NextResponse.json({ error: 'Sesión expirada, inicia sesión de nuevo' }, { status: 401 });
  }
  const email = session.email as string | undefined;
  if (!email) return NextResponse.json({ error: 'Tu sesión no tiene email asociado' }, { status: 400 });

  const { actual, nueva } = await req.json();
  if (!actual || !nueva) {
    return NextResponse.json({ error: 'Completa la contraseña actual y la nueva' }, { status: 400 });
  }
  if (actual === nueva) {
    return NextResponse.json({ error: 'La nueva contraseña debe ser distinta a la actual' }, { status: 400 });
  }

  try {
    const auth = await cognitoClient.send(
      new InitiateAuthCommand({
        AuthFlow: 'USER_PASSWORD_AUTH',
        ClientId: CLIENT_ID,
        AuthParameters: { USERNAME: email, PASSWORD: actual },
      })
    );
    const accessToken = auth.AuthenticationResult?.AccessToken;
    if (!accessToken) {
      return NextResponse.json({ error: 'No se pudo verificar la contraseña actual' }, { status: 400 });
    }

    await cognitoClient.send(
      new ChangePasswordCommand({ AccessToken: accessToken, PreviousPassword: actual, ProposedPassword: nueva })
    );
    return NextResponse.json({ ok: true });
  } catch (err) {
    const name = (err as { name?: string }).name;
    console.error('cambiar-password error', name);
    if (name === 'NotAuthorizedException') {
      return NextResponse.json({ error: 'La contraseña actual no es correcta' }, { status: 400 });
    }
    if (name === 'InvalidPasswordException' || name === 'InvalidParameterException') {
      return NextResponse.json(
        { error: 'La nueva contraseña no cumple la política (10+ caracteres, mayúscula, minúscula, número y símbolo)' },
        { status: 400 }
      );
    }
    if (name === 'LimitExceededException' || name === 'TooManyRequestsException') {
      return NextResponse.json({ error: 'Demasiados intentos. Espera unos minutos.' }, { status: 429 });
    }
    return NextResponse.json({ error: 'No se pudo cambiar la contraseña' }, { status: 500 });
  }
}
