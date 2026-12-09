import { env } from 'cloudflare:workers';
import release from '../../data/ik-release.json';
import { runTool, toolDefinitions, ToolError } from '../../lib/icariam/service';

const maxBodyBytes = 100_000;
const headers = { 'Cache-Control': 'no-store' };

async function readBody(request: Request) {
  if (!request.body) throw new SyntaxError();
  if (Number(request.headers.get('content-length')) > maxBodyBytes) throw new RangeError();
  const reader = request.body.getReader();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let size = 0;
  let json = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return JSON.parse(json + decoder.decode());
    size += value.byteLength;
    if (size > maxBodyBytes) {
      await reader.cancel();
      throw new RangeError();
    }
    json += decoder.decode(value, { stream: true });
  }
}

export async function POST(request: Request) {
  let body;
  try {
    body = await readBody(request);
  } catch (error) {
    if (error instanceof RangeError) return new Response('Solicitud demasiado grande', { status: 413, headers });
    return Response.json({jsonrpc:'2.0', id:null, error:{code:-32700, message:'JSON inválido'}}, {headers});
  }
  const id = body?.id ?? null;
  const reply = (result: unknown) => Response.json({ jsonrpc:'2.0', id, result }, {headers});
  const failure = (code: number, message: string) => Response.json({jsonrpc:'2.0', id, error:{code, message}}, {headers});
  if (Array.isArray(body) || body?.jsonrpc !== '2.0' || typeof body?.method !== 'string') {
    return failure(-32600, 'Solicitud inválida');
  }
  switch (body.method) {
    case 'server/discover': return reply({ supportedVersions:['2026-07-28'], capabilities:{tools:{}} });
    case 'initialize': return reply({
      protocolVersion:'2026-07-28', capabilities:{tools:{}}, serverInfo:{name:'Ikariam', version:release.service_release},
      instructions:'Para operar usa open_turn y sigue next_step. Para consultar usa get_account o search_knowledge.',
    });
    case 'notifications/initialized':
    case 'notifications/cancelled': return new Response(null, {status:204});
    case 'ping': return reply({});
    case 'tools/list': return reply({tools:toolDefinitions});
    case 'tools/call': {
      try {
        const result = await runTool(body.params?.name, body.params?.arguments ?? {}, request.headers.get('oai-authenticated-user-id'), env.DB);
        return reply({content:[{type:'text', text:JSON.stringify(result)}], isError:false});
      } catch (error) {
        const known = error instanceof ToolError;
        const code = known ? error.code : 'operation_failed';
        console.error('Ikariam tool error', code);
        const message = known ? error.message : 'No se ha podido completar la operación.';
        return reply({content:[{type:'text', text:JSON.stringify({code, message})}], isError:true});
      }
    }
    default: return failure(-32601, 'Método no soportado');
  }
}

export async function GET() {
  return Response.json({name:'Ikariam', version:release.service_release, protocol:'2026-07-28', transport:'JSON-RPC POST', game_connection:false}, {headers});
}
