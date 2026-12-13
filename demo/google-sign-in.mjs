import { createHash, createPublicKey, randomBytes, verify } from 'node:crypto';
import { readFileSync } from 'node:fs';

const authorizationEndpoint = 'https://accounts.google.com/o/oauth2/v2/auth';
const tokenEndpoint = 'https://oauth2.googleapis.com/token';
const keyEndpoint = 'https://www.googleapis.com/oauth2/v3/certs';
const callbackPath = '/auth/google/callback';
const flowCookieName = 'smart_meeting_google_flow';
const flowSeconds = 5 * 60;
const maxPendingFlows = 128;
const allowedScopes = new Set(['openid', 'email', 'https://www.googleapis.com/auth/userinfo.email']);

const randomToken = () => randomBytes(32).toString('base64url');

export function readGoogleSignInConfig(env) {
  const { DEMO_GOOGLE_ORIGIN, DEMO_GOOGLE_ACCOUNT, DEMO_GOOGLE_CREDENTIALS } = env;
  if (!DEMO_GOOGLE_ORIGIN || !DEMO_GOOGLE_ACCOUNT || !DEMO_GOOGLE_CREDENTIALS) return null;

  try {
    const origin = new URL(DEMO_GOOGLE_ORIGIN);
    const loopback = origin.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(origin.hostname);
    const allowedEmail = DEMO_GOOGLE_ACCOUNT.trim().toLowerCase();
    const client = JSON.parse(readFileSync(DEMO_GOOGLE_CREDENTIALS, 'utf8')).web;
    if ((!loopback && origin.protocol !== 'https:') || origin.href !== `${origin.origin}/`
        || !/^[a-z0-9._+\-]+@gmail\.com$/.test(allowedEmail)
        || !/^[a-z0-9_-]+\.apps\.googleusercontent\.com$/i.test(client?.client_id ?? '')
        || typeof client.client_secret !== 'string' || !client.client_secret) return null;

    return {
      allowedEmail,
      clientId: client.client_id,
      clientSecret: client.client_secret,
      redirectUri: new URL(callbackPath, origin).href,
      secure: !loopback,
    };
  } catch {
    return null;
  }
}

function readCookie(request, name) {
  return (request.headers.cookie ?? '').split(';').map((entry) => entry.trim())
    .find((entry) => entry.startsWith(`${name}=`))?.slice(name.length + 1);
}

function safeFragment(value) {
  return /^(?:home|meetings|tracking|history|settings|(?:meeting|print)\/[a-z0-9-]{1,80}|(?:review|final)\/[a-z0-9-]{1,80}\/[1-9]\d{0,8})$/i.test(value ?? '')
    ? `#${value}` : '';
}

async function readGoogleJson(fetcher, endpoint, options) {
  const response = await fetcher(endpoint, { ...options, redirect: 'error', signal: AbortSignal.timeout(10_000) });
  if (!response.ok) throw new Error('Google HTTP request failed');
  return response.json();
}

async function verifyGoogleIdentity(fetcher, idToken, { clientId, allowedEmail }, nonce) {
  if (typeof idToken !== 'string' || idToken.length > 8192) return false;
  const parts = idToken.split('.');
  if (parts.length !== 3 || parts.some((part) => !/^[a-zA-Z0-9_-]+$/.test(part))) return false;
  const [header, payload, signature] = parts;
  const { alg, kid } = JSON.parse(Buffer.from(header, 'base64url'));
  if (alg !== 'RS256' || typeof kid !== 'string' || !kid) return false;

  const { keys } = await readGoogleJson(fetcher, keyEndpoint);
  const key = keys.find((entry) => entry.kid === kid && entry.kty === 'RSA' && entry.alg === 'RS256' && entry.use === 'sig');
  if (!key || !verify('RSA-SHA256', Buffer.from(`${header}.${payload}`), createPublicKey({ key, format: 'jwk' }),
    Buffer.from(signature, 'base64url'))) return false;

  const identity = JSON.parse(Buffer.from(payload, 'base64url'));
  return ['https://accounts.google.com', 'accounts.google.com'].includes(identity.iss)
    && identity.aud === clientId && (identity.azp === undefined || identity.azp === clientId)
    && Number.isSafeInteger(identity.exp) && identity.exp > Date.now() / 1000
    && identity.nonce === nonce && typeof identity.sub === 'string' && !!identity.sub
    && identity.email_verified === true && typeof identity.email === 'string'
    && identity.email.toLowerCase() === allowedEmail;
}

export function createGoogleSignIn(config, fetcher = fetch) {
  const flows = new Map();

  function flowCookie(token, seconds) {
    return `${flowCookieName}=${token}; Path=${callbackPath}; Max-Age=${seconds}; HttpOnly; SameSite=Lax${config.secure ? '; Secure' : ''}`;
  }

  function begin(url) {
    const now = Date.now();
    for (const [state, flow] of flows) if (flow.expiresAt <= now) flows.delete(state);
    if (flows.size >= maxPendingFlows) flows.delete(flows.keys().next().value);
    const state = randomToken();
    const browserToken = randomToken();
    const nonce = randomToken();
    const codeVerifier = randomToken();
    const returnTo = safeFragment(url.searchParams.get('returnTo'));
    flows.set(state, { browserToken, nonce, codeVerifier, returnTo, expiresAt: now + flowSeconds * 1000 });

    const target = new URL(authorizationEndpoint);
    target.search = new URLSearchParams({
      client_id: config.clientId, redirect_uri: config.redirectUri, response_type: 'code',
      scope: 'openid email', state, nonce, prompt: 'select_account', include_granted_scopes: 'false',
      code_challenge: createHash('sha256').update(codeVerifier).digest('base64url'), code_challenge_method: 'S256',
    });
    return { location: target.href, cookie: flowCookie(browserToken, flowSeconds) };
  }

  async function complete(request, url) {
    const state = url.searchParams.get('state');
    const flow = flows.get(state);
    const cookie = flowCookie('', 0);
    const failure = { verified: false, location: '/?google=retry', cookie };
    if (!flow || flow.expiresAt <= Date.now() || readCookie(request, flowCookieName) !== flow.browserToken) return failure;
    flows.delete(state);
    const code = url.searchParams.get('code');
    if (!code || url.searchParams.has('error')) return failure;

    try {
      const tokens = await readGoogleJson(fetcher, tokenEndpoint, {
        method: 'POST',
        body: new URLSearchParams({
          client_id: config.clientId, client_secret: config.clientSecret,
          redirect_uri: config.redirectUri, grant_type: 'authorization_code', code, code_verifier: flow.codeVerifier,
        }),
      });
      const scopes = typeof tokens.scope === 'string' ? tokens.scope.trim().split(/\s+/) : [];
      if (!scopes.includes('openid') || scopes.some((scope) => !allowedScopes.has(scope))) return failure;
      if (!await verifyGoogleIdentity(fetcher, tokens.id_token, config, flow.nonce)) return failure;
      return { verified: true, location: `/${flow.returnTo}`, cookie };
    } catch {
      return failure;
    }
  }

  return { begin, complete };
}
