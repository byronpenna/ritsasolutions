import { NextRequest, NextResponse } from 'next/server';
import {
  CognitoIdentityProviderClient,
  InitiateAuthCommand,
  RespondToAuthChallengeCommand,
  type AuthenticationResultType,
} from '@aws-sdk/client-cognito-identity-provider';
import { SESSION_COOKIE, TENANT_COOKIE } from '@/lib/auth';

// InitiateAuth (USER_PASSWORD_AUTH) no requiere credenciales AWS, solo el
// ClientId del user pool de Ritsa.
const cognitoClient = new CognitoIdentityProviderClient({ region: process.env.COGNITO_REGION || 'us-east-1' });
const CLIENT_ID = process.env.COGNITO_CLIENT_ID || '';

function conSesion(result: AuthenticationResultType | undefined) {
  const idToken = result?.IdToken;
  if (!idToken) {
    return NextResponse.json({ error: 'Usuario o contraseña incorrectos' }, { status: 401 });
  }
  const response = NextResponse.json({ ok: true });
  response.cookies.set(SESSION_COOKIE, idToken, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: result?.ExpiresIn || 3600,
  });
  // un login nuevo nunca hereda el tenant elegido en una sesión anterior
  response.cookies.delete(TENANT_COOKIE);
  return response;
}

export async function POST(req: NextRequest) {
  const { username, password, newPassword, challengeSession } = await req.json();

  if (!username) {
    return NextResponse.json({ error: 'Completa tu email' }, { status: 400 });
  }

  try {
    // 2º paso: usuario invitado definiendo su contraseña definitiva
    if (challengeSession) {
      if (!newPassword) return NextResponse.json({ error: 'Escribe tu nueva contraseña' }, { status: 400 });
      const res = await cognitoClient.send(
        new RespondToAuthChallengeCommand({
          ClientId: CLIENT_ID,
          ChallengeName: 'NEW_PASSWORD_REQUIRED',
          Session: challengeSession,
          ChallengeResponses: { USERNAME: username, NEW_PASSWORD: newPassword },
        })
      );
      return conSesion(res.AuthenticationResult);
    }

    if (!password) return NextResponse.json({ error: 'Completa email y contraseña' }, { status: 400 });

    const res = await cognitoClient.send(
      new InitiateAuthCommand({
        AuthFlow: 'USER_PASSWORD_AUTH',
        ClientId: CLIENT_ID,
        AuthParameters: { USERNAME: username, PASSWORD: password },
      })
    );

    if (res.ChallengeName === 'NEW_PASSWORD_REQUIRED') {
      return NextResponse.json({ challenge: 'NEW_PASSWORD_REQUIRED', challengeSession: res.Session });
    }
    return conSesion(res.AuthenticationResult);
  } catch (err) {
    const name = (err as { name?: string }).name;
    console.error('login error', name);
    if (name === 'InvalidPasswordException') {
      return NextResponse.json(
        { error: 'La contraseña no cumple la política (10+ caracteres, mayúscula, minúscula, número y símbolo)' },
        { status: 400 }
      );
    }
    return NextResponse.json({ error: 'Usuario o contraseña incorrectos' }, { status: 401 });
  }
}
