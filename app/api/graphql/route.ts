import { NextRequest, NextResponse } from 'next/server';
import { LambdaClient, InvokeCommand } from '@aws-sdk/client-lambda';
import { getSessionContext } from '@/lib/auth';

// En local usa AWS_PROFILE=aula (ver .env.local.example); en Amplify, el
// compute role ritsasolutions-amplify-ssr.
const lambdaClient = new LambdaClient({ region: process.env.GRAPHQL_LAMBDA_REGION || 'us-east-1' });
const FUNCTION_NAME = process.env.GRAPHQL_LAMBDA_NAME || 'ritsasolutions-graphql';

export async function POST(req: NextRequest) {
  // El contexto multitenant SOLO se arma aquí, desde el token verificado:
  // nunca se acepta un tenantId que venga en el body del navegador.
  const context = await getSessionContext(req.cookies);
  if (!context) {
    return NextResponse.json({ errors: [{ message: 'Sesión expirada, inicia sesión de nuevo' }] }, { status: 401 });
  }

  const body = await req.json();

  const command = new InvokeCommand({
    FunctionName: FUNCTION_NAME,
    Payload: Buffer.from(JSON.stringify({ query: body.query, variables: body.variables, context })),
  });

  try {
    const res = await lambdaClient.send(command);
    const payload = res.Payload ? Buffer.from(res.Payload).toString('utf-8') : '{}';

    if (res.FunctionError) {
      console.error('ritsasolutions-graphql FunctionError', payload);
      return NextResponse.json({ errors: [{ message: 'Error interno del backend' }] }, { status: 502 });
    }

    return new NextResponse(payload, { headers: { 'Content-Type': 'application/json' } });
  } catch (err) {
    console.error('Error invocando ritsasolutions-graphql', err);
    return NextResponse.json({ errors: [{ message: 'No se pudo conectar con el backend' }] }, { status: 502 });
  }
}
