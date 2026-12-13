import assert from 'node:assert/strict';
import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import { join } from 'node:path';
import { writeFile } from 'node:fs/promises';
import { test } from 'node:test';
import { createGoogleSignIn } from './google-sign-in.mjs';
import { startTestServer } from './test-server.mjs';

const config = {
  clientId: 'example-test.apps.googleusercontent.com',
  clientSecret: 'synthetic-secret',
  allowedEmail: 'synthetic-owner@gmail.com',
  secure: true,
  redirectUri: 'https://preview.example.test/auth/google/callback',
};
const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const key = { ...publicKey.export({ format: 'jwk' }), alg: 'RS256', use: 'sig', kid: 'synthetic-key' };

function identityToken(claims) {
  const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const message = `${encode({ alg: 'RS256', kid: key.kid })}.${encode(claims)}`;
  return `${message}.${sign('RSA-SHA256', Buffer.from(message), privateKey).toString('base64url')}`;
}

function makeFlow({ claims = {}, scope = 'openid https://www.googleapis.com/auth/userinfo.email', tamper = false, returnTo = 'final/synthetic-meeting/2' } = {}) {
  let exchanges = 0;
  const google = createGoogleSignIn(config, async (endpoint, { body }) => {
    if (endpoint === 'https://www.googleapis.com/oauth2/v3/certs') return Response.json({ keys: [key] });
    assert.equal(endpoint, 'https://oauth2.googleapis.com/token');
    exchanges++;
    assert.equal(body.get('redirect_uri'), config.redirectUri);
    assert.equal(body.get('code'), 'synthetic-code');
    assert.equal(createHash('sha256').update(body.get('code_verifier')).digest('base64url'), requestUrl.searchParams.get('code_challenge'));
    const idToken = identityToken({
      iss: 'https://accounts.google.com', sub: 'synthetic-subject', aud: config.clientId,
      nonce: requestUrl.searchParams.get('nonce'), exp: Math.floor(Date.now() / 1000) + 180,
      email: config.allowedEmail, email_verified: true, ...claims,
    });
    const [header, payload, signature] = idToken.split('.');
    return Response.json({ scope, id_token: tamper ? `${header}.${payload}.${signature[0] === 'A' ? 'B' : 'A'}${signature.slice(1)}` : idToken });
  });
  const startUrl = new URL('/auth/google', config.redirectUri);
  startUrl.searchParams.set('returnTo', returnTo);
  const start = google.begin(startUrl);
  const requestUrl = new URL(start.location);
  const callback = new URL(config.redirectUri);
  callback.search = new URLSearchParams({ state: requestUrl.searchParams.get('state'), code: 'synthetic-code' });
  const request = { headers: { cookie: start.cookie.split(';', 1)[0] } };
  return { google, start, requestUrl, callback, request, exchanges: () => exchanges };
}

test('Google sign-in requests only basic identity and validates a single-use browser-bound assertion', async () => {
  const flow = makeFlow();
  assert.equal(flow.requestUrl.origin, 'https://accounts.google.com');
  assert.equal(flow.requestUrl.searchParams.get('scope'), 'openid email');
  assert.equal(flow.requestUrl.searchParams.get('include_granted_scopes'), 'false');
  assert.equal(flow.requestUrl.searchParams.get('code_challenge_method'), 'S256');
  assert.match(flow.start.cookie, /HttpOnly; SameSite=Lax; Secure/);
  assert.equal((await flow.google.complete({ headers: {} }, flow.callback)).verified, false);
  assert.equal(flow.exchanges(), 0);
  const result = await flow.google.complete(flow.request, flow.callback);
  assert.deepEqual({ verified: result.verified, location: result.location }, { verified: true, location: '/#final/synthetic-meeting/2' });
  assert.match(result.cookie, /Max-Age=0/);
  assert.equal((await flow.google.complete(flow.request, flow.callback)).verified, false);
  assert.equal(flow.exchanges(), 1);
});

test('Google sign-in rejects expired, tampered, out-of-scope and mismatched assertions', async () => {
  for (const input of [
    { claims: { email: 'other-synthetic-user@gmail.com' } }, { claims: { email_verified: false } },
    { claims: { iss: 'https://login.example.test' } }, { claims: { aud: 'another-client' } },
    { claims: { nonce: 'unrelated-nonce' } }, { claims: { exp: 1 } },
    { scope: 'openid email https://www.googleapis.com/auth/drive.readonly' }, { tamper: true },
  ]) {
    const flow = makeFlow(input);
    const result = await flow.google.complete(flow.request, flow.callback);
    assert.deepEqual({ verified: result.verified, location: result.location }, { verified: false, location: '/?google=retry' });
  }
  const flow = makeFlow({ returnTo: '//other.example.test/' });
  assert.equal((await flow.google.complete(flow.request, flow.callback)).location, '/');
});

test('private HTTP preview never accepts the mock password and requires a configured Google client', async (t) => {
  const notReady = await startTestServer(t, undefined, { DEMO_AUTH_MODE: 'google' });
  assert.deepEqual(await fetch(`${notReady.base}/api/auth`).then((response) => response.json()), { mode: 'google', ready: false });
  assert.equal((await fetch(`${notReady.base}/api/workspace`)).status, 401);
  const mock = await fetch(`${notReady.base}/api/login`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'xiaoan@example.test', code: 'demo-xiaoan' }),
  });
  assert.equal(mock.status, 403);

  const configured = await startTestServer(t, undefined, async (folder) => {
    const file = join(folder, 'client.json');
    await writeFile(file, JSON.stringify({ web: { client_id: config.clientId, client_secret: config.clientSecret } }), { mode: 0o600 });
    return {
      DEMO_AUTH_MODE: 'google', DEMO_GOOGLE_CREDENTIALS: file,
      DEMO_GOOGLE_ORIGIN: 'https://preview.example.test', DEMO_GOOGLE_ACCOUNT: config.allowedEmail,
    };
  });
  assert.deepEqual(await fetch(`${configured.base}/api/auth`).then((response) => response.json()), { mode: 'google', ready: true });
  const start = await fetch(`${configured.base}/auth/google`, { redirect: 'manual' });
  assert.equal(start.status, 303);
  assert.match(start.headers.get('set-cookie'), /Secure/);
  assert.equal(new URL(start.headers.get('location')).searchParams.get('redirect_uri'), config.redirectUri);
  const invalid = await fetch(`${configured.base}/auth/google/callback?code&state=unrecognized`, { redirect: 'manual' });
  assert.equal(invalid.headers.get('location'), '/?google=retry');
  assert.doesNotMatch(invalid.headers.get('set-cookie'), /smart_meeting_private/);
});
