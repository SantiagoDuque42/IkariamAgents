import { createRemoteJWKSet, jwtVerify } from 'jose';

let keySet;
let keyIssuer;
function signingKeys(issuer) {
  if (keyIssuer !== issuer) {
    keySet = createRemoteJWKSet(new URL('/cdn-cgi/access/certs', issuer));
    keyIssuer = issuer;
  }
  return keySet;
}

// Sites dispatch authenticates requests and injects identity before invoking its private Worker.
// Every standalone build instead validates the application's Cloudflare Access assertion.
export async function authenticatedRequest(request, bindings, sitesDispatch, resolveKeys = signingKeys) {
  if (sitesDispatch) return request;
  const issuer = bindings.IKARIAM_ACCESS_ISSUER;
  const audience = bindings.IKARIAM_ACCESS_AUDIENCE;
  if (!/^https:\/\/[a-z0-9-]+\.cloudflareaccess\.com$/.test(issuer ?? '') || !audience) {
    return new Response('Falta configurar Cloudflare Access.', { status: 503 });
  }
  const assertion = request.headers.get('cf-access-jwt-assertion');
  if (!assertion) return new Response('Se requiere autenticación.', { status: 401 });
  try {
    const { payload } = await jwtVerify(assertion, resolveKeys(issuer), {
      issuer, audience, algorithms: ['RS256'], requiredClaims: ['sub', 'exp'],
    });
    if (typeof payload.sub !== 'string' || !payload.sub || typeof payload.email !== 'string' || !payload.email) {
      return new Response('Identidad incompleta.', { status: 401 });
    }
    const headers = new Headers(request.headers);
    for (const name of [...headers.keys()]) {
      if (name.startsWith('oai-') || name === 'cf-access-jwt-assertion') headers.delete(name);
    }
    headers.set('oai-authenticated-user-id', 'access:' + payload.sub);
    headers.set('oai-authenticated-user-email', payload.email);
    return new Request(request, { headers });
  } catch {
    return new Response('Identidad no verificada.', { status: 401 });
  }
}

// Vite's local sign-in middleware also verifies the socket peer and removes incoming
// identity headers. Only its synthetic identity or an anonymous request can pass here.
export function isLocalPreviewRequest(request) {
  const name = new URL(request.url).hostname;
  if (!['localhost', '127.0.0.1', '[::1]'].includes(name)) return false;
  const id = request.headers.get('oai-authenticated-user-id');
  const email = request.headers.get('oai-authenticated-user-email');
  return (!id && !email) || (id === 'local_seedy' && email === 'seedy@sites.test');
}
