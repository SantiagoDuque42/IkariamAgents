import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPair, SignJWT } from 'jose';
import { authenticatedRequest, isLocalPreviewRequest } from '../lib/request-identity.mjs';

test('self-hosted builds require a verified subject for the configured issuer and application', async () => {
  const keys = await generateKeyPair('RS256');
  const issuer = 'https://test-tenant.cloudflareaccess.com';
  const env = { IKARIAM_ACCESS_ISSUER: issuer, IKARIAM_ACCESS_AUDIENCE: 'fixture' };
  const makeRequest = (token) => new Request('https://example.test/mcp', {headers:{
    'oai-authenticated-user-id':'unverified', 'oai-private':'ignored',
    ...(token ? {'cf-access-jwt-assertion':token} : {}),
  }});
  const signed = (aud) => new SignJWT({email:'tester@example.test'}).setProtectedHeader({alg:'RS256'})
    .setSubject('test-user').setIssuer(issuer).setAudience(aud).setExpirationTime('5m').sign(keys.privateKey);
  const verify = token => authenticatedRequest(makeRequest(token), env, false, () => keys.publicKey);
  assert.equal((await authenticatedRequest(makeRequest(), {}, false)).status, 503);
  assert.equal((await verify()).status, 401);
  assert.equal((await verify(await signed('another-application'))).status, 401);
  const request = await verify(await signed('fixture'));
  assert.equal(request.headers.get('oai-authenticated-user-id'), 'access:test-user');
  assert.equal(request.headers.get('oai-private'), null);
  const hosted = makeRequest();
  assert.equal(await authenticatedRequest(hosted, {}, true), hosted);
});

test('development sign-in is restricted to the local preview identity', () => {
  assert.equal(isLocalPreviewRequest(new Request('https://external.test')), false);
  assert.equal(isLocalPreviewRequest(new Request('http://127.0.0.1')), true);
  assert.equal(isLocalPreviewRequest(new Request('http://127.0.0.1', {headers:{'oai-authenticated-user-id':'customer'}})), false);
});
