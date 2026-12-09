import { env } from 'cloudflare:workers';
import { getChatGPTUser } from '../../../chatgpt-auth';
import { buildPlanning } from '../../../../lib/icariam/planning';
import { planningInput, readPlanningLedger, savePlanning } from '../../../../lib/icariam/planning-write';
import { runTool, ToolError } from '../../../../lib/icariam/service';

export const dynamic = 'force-dynamic';

const headers = { 'Cache-Control': 'private, no-store' };
function errorResponse(error: unknown) {
  if (error instanceof ToolError) {
    const statuses: Record<string, number> = { revision_conflict: 409, not_found: 404, too_large: 413, storage_unavailable: 503 };
    return Response.json({ message: error.message }, { status: statuses[error.code] ?? 400, headers });
  }
  console.error('Ikariam planning request failed', error instanceof Error ? error.name : 'runtime error');
  return Response.json({ message: 'No se ha podido cargar o guardar la planificación.' }, { status: 500, headers });
}

export async function GET(request: Request) {
  const user = await getChatGPTUser();
  if (!user) return Response.json({ message: 'Inicia sesión para ver la planificación.' }, { status: 401, headers });

  const query = new URL(request.url).searchParams;
  const accountId = query.get('accountId');
  if (!accountId) return Response.json({ message: 'Selecciona una cuenta para abrir la planificación.' }, { status: 400, headers });
  try {
    if (query.get('view') === 'operations') {
      return Response.json(await runTool('get_operational_plan', { account_id: accountId }, user.userId, env.DB), { headers });
    }
    const { cities, entries } = await readPlanningLedger(accountId, user.userId, env.DB);
    return Response.json(buildPlanning(cities, entries), { headers });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(request: Request) {
  const user = await getChatGPTUser();
  if (!user) return Response.json({ message: 'Inicia sesión para editar la planificación.' }, { status: 401, headers });
  if (!request.headers.get('content-type')?.startsWith('application/json')) {
    return Response.json({ message: 'Formato de planificación inválido.' }, { status: 415, headers });
  }
  const origin = request.headers.get('origin');
  if (origin && origin !== new URL(request.url).origin) return Response.json({ message: 'Origen inválido.' }, { status: 403, headers });
  const maxBytes = 12000;
  if (Number(request.headers.get('content-length')) > maxBytes) {
    return Response.json({ message: 'El cambio es demasiado largo.' }, { status: 413, headers });
  }
  try {
    const body = await request.text();
    if (body.length > maxBytes) return Response.json({ message: 'El cambio es demasiado largo.' }, { status: 413, headers });
    const parsed = planningInput.safeParse(JSON.parse(body));
    if (!parsed.success) return Response.json({ message: 'Revisa los datos del plan y sus valores.' }, { status: 400, headers });
    return Response.json(await savePlanning(parsed.data, user.userId, env.DB), { headers });
  } catch (error) {
    if (error instanceof SyntaxError) {
      return Response.json({ message: 'Cambio de planificación inválido.' }, { status: 400, headers });
    }
    return errorResponse(error);
  }
}
