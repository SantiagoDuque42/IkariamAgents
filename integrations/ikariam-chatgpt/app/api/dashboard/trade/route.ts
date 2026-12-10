import { env } from 'cloudflare:workers';
import { getChatGPTUser } from '../../../chatgpt-auth';
import { runTool, ToolError } from '../../../../lib/icariam/service';

export const dynamic = 'force-dynamic';
const headers = { 'Cache-Control': 'private, no-store' };

function failure(error: unknown) {
  if (error instanceof ToolError) {
    const codes: Record<string, number> = { revision_conflict: 409, not_found: 404, storage_unavailable: 503 };
    return Response.json({ message: error.message }, { headers, status: codes[error.code] ?? 400 });
  }
  if (error instanceof SyntaxError) return Response.json({ message: 'Solicitud de comercio inválida.' }, { headers, status: 400 });
  console.error('Ikariam trade request failed', error instanceof Error ? error.name : 'runtime error');
  return Response.json({ message: 'No se ha podido abrir o guardar el comercio.' }, { headers, status: 500 });
}

export async function GET(request: Request) {
  const user = await getChatGPTUser();
  if (!user) return Response.json({ message: 'Inicia sesión para consultar el comercio.' }, { headers, status: 401 });
  const params = new URL(request.url).searchParams;
  const query: Record<string, string | number | boolean> = {};
  for (const key of ['account_id', 'view', 'player_key', 'search', 'channel']) {
    const value = params.get(key);
    if (value != null) query[key] = value;
  }
  if (params.get('allies_only') === 'true') query.allies_only = true;
  if (params.has('offset')) query.offset = Number(params.get('offset'));
  if (params.has('limit')) query.limit = Number(params.get('limit'));
  try {
    return Response.json(await runTool('get_trade', query, user.userId, env.DB), { headers });
  } catch (error) {
    return failure(error);
  }
}

export async function POST(request: Request) {
  const user = await getChatGPTUser();
  if (!user) return Response.json({ message: 'Inicia sesión para guardar el comercio.' }, { headers, status: 401 });
  if (!request.headers.get('content-type')?.startsWith('application/json')) {
    return Response.json({ message: 'Formato de comercio inválido.' }, { headers, status: 415 });
  }
  const origin = request.headers.get('origin');
  if (origin && origin !== new URL(request.url).origin) return Response.json({ message: 'Origen inválido.' }, { headers, status: 403 });
  if (Number(request.headers.get('content-length')) > 12000) {
    return Response.json({ message: 'El movimiento es demasiado largo.' }, { headers, status: 413 });
  }
  try {
    const body = await request.text();
    if (body.length > 12000) return Response.json({ message: 'El movimiento es demasiado largo.' }, { headers, status: 413 });
    return Response.json(await runTool('save_trade', JSON.parse(body), user.userId, env.DB), { headers });
  } catch (error) {
    return failure(error);
  }
}
