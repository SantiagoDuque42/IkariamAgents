import { env } from 'cloudflare:workers';
import { z } from 'zod';
import { getChatGPTUser } from '../../../chatgpt-auth';
import { runTool, ToolError } from '../../../../lib/icariam/service';

export const dynamic = 'force-dynamic';
const headers = { 'Cache-Control': 'private, no-store' };
const recordId = 'ops-module-diplomat-cultural-v1';
const input = z.object({
  accountId: z.string().min(1).max(128),
  enabled: z.boolean(),
  revision: z.number().int().nonnegative(),
}).strict();
type History = {
  history: { revision: number; data: { content?: string } }[];
};
type CulturalNote = {
  account_id: string;
  module_id: string;
  envio_por_turno?: {
    enabled: boolean;
    updated_at?: string;
    authorization?: { reference?: string; subject?: string; candidates?: unknown[] };
  };
};

async function readControl(accountId: string, owner: string) {
  const { history } = await runTool('get_history', {
    account_id: accountId, kind: 'note', record_id: recordId, limit: 1,
  }, owner, env.DB) as History;
  const latest = history[0];
  const note: CulturalNote | null = latest?.data.content ? JSON.parse(latest.data.content) : null;
  if (note && (note.account_id !== accountId || note.module_id !== 'operativo-diplomat-cultural')) {
    throw new ToolError('invalid_input', 'La configuración cultural no corresponde a esta cuenta.');
  }
  const control = note?.envio_por_turno;
  const auth = control?.authorization;
  const ready = Boolean(auth?.reference && auth.subject === 'Ofrecer tratado cultural'
    && Array.isArray(auth.candidates) && auth.candidates.length > 0);
  return { note, control, ready, enabled: ready && control?.enabled === true, revision: latest?.revision ?? 0 };
}

function failure(error: unknown) {
  if (error instanceof ToolError) {
    const codes: Record<string, number> = { revision_conflict: 409, not_found: 404, storage_unavailable: 503 };
    return Response.json({ message: error.message }, { headers, status: codes[error.code] ?? 400 });
  }
  if (error instanceof SyntaxError) {
    return Response.json({ message: 'No se pudo interpretar la configuración cultural.' }, { headers, status: 400 });
  }
  return Response.json({ message: 'No se pudo consultar o guardar el interruptor.' }, { headers, status: 500 });
}

export async function GET(request: Request) {
  const user = await getChatGPTUser();
  if (!user) return Response.json({ message: 'Inicia sesión para consultar el envío cultural.' }, { headers, status: 401 });
  const accountId = new URL(request.url).searchParams.get('accountId');
  if (!accountId) return Response.json({ message: 'Selecciona una cuenta.' }, { headers, status: 400 });
  try {
    const { enabled, ready, revision } = await readControl(accountId, user.userId);
    return Response.json({ enabled, ready, revision }, { headers });
  } catch (error) {
    return failure(error);
  }
}

export async function POST(request: Request) {
  const user = await getChatGPTUser();
  if (!user) return Response.json({ message: 'Inicia sesión para cambiar el envío cultural.' }, { headers, status: 401 });
  if (!request.headers.get('content-type')?.startsWith('application/json')) {
    return Response.json({ message: 'Formato de solicitud inválido.' }, { headers, status: 415 });
  }
  const origin = request.headers.get('origin');
  if (origin && origin !== new URL(request.url).origin) {
    return Response.json({ message: 'Origen inválido.' }, { headers, status: 403 });
  }
  try {
    const body = await request.text();
    if (body.length > 1024) return Response.json({ message: 'Solicitud demasiado larga.' }, { headers, status: 413 });
    const parsed = input.safeParse(JSON.parse(body));
    if (!parsed.success) return Response.json({ message: 'Revisa los datos del interruptor.' }, { headers, status: 400 });
    const { accountId, enabled, revision } = parsed.data;
    const current = await readControl(accountId, user.userId);
    if (current.revision !== revision) throw new ToolError('revision_conflict', 'El estado cambió. Vuelve a comprobarlo.');
    if (!current.note || !current.control || (enabled && !current.ready)) {
      throw new ToolError('invalid_input', 'Hace falta una selección autorizada de destinatarios.');
    }
    if (enabled === current.control.enabled) return Response.json({ enabled, ready: current.ready, revision }, { headers });
    const note = { ...current.note, envio_por_turno: { ...current.control, enabled, updated_at: new Date().toISOString() } };
    const saved = await runTool('save_entry', {
      account_id: accountId, kind: 'note', entry_id: recordId, expected_revision: revision,
      data: { content: JSON.stringify(note) },
    }, user.userId, env.DB) as { revision: number };
    return Response.json({ enabled, ready: current.ready, revision: saved.revision }, { headers });
  } catch (error) {
    return failure(error);
  }
}
