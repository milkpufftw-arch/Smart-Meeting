import { createServer } from 'node:http';
import { randomBytes } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { applyWorkspaceAction, finalizedRecord, finalNotification, maxDocumentBytes, meetingBlockHistory, reviewNotification, WorkspaceError, workspaceView } from './domain.mjs';
import { meetingDocx } from './docx.mjs';
import { createGoogleSignIn, readGoogleSignInConfig } from './google-sign-in.mjs';
import { addMeetingSpaces, sampleWorkspace } from './seed.mjs';

const root = fileURLToPath(new URL('.', import.meta.url));
const dataDir = process.env.DEMO_DATA_DIR ? resolve(process.env.DEMO_DATA_DIR) : join(root, '.data');
const storageFile = join(dataDir, 'workspace.json');
const host = process.env.HOST ?? '127.0.0.1';
const port = Number(process.env.PORT ?? '3000');
const sessions = new Map();
const sessionSeconds = 8 * 60 * 60;
const authMode = process.env.DEMO_AUTH_MODE ?? 'mock';
if (!['mock', 'google'].includes(authMode)) throw new Error('Unknown demo authentication mode');
if (authMode === 'google' && !process.env.DEMO_DATA_DIR) throw new Error('Set DEMO_DATA_DIR for the private Google preview');
const sessionName = authMode === 'google' ? 'smart_meeting_private' : 'smart_meeting_demo';
const sessionPattern = new RegExp(`(?:^|;\\s*)${sessionName}=([a-f0-9]{64})(?:;|$)`);
const googleConfig = authMode === 'google' ? readGoogleSignInConfig(process.env) : null;
const googleSignIn = googleConfig ? createGoogleSignIn(googleConfig) : null;
const googleDemoActor = 'xiaoan';
const files = new Map([
  ['/', ['index.html', 'text/html; charset=utf-8']],
  ['/app.mjs', ['app.mjs', 'text/javascript; charset=utf-8']],
  ['/styles.css', ['styles.css', 'text/css; charset=utf-8']],
]);

mkdirSync(dataDir, { recursive: true, mode: 0o700 });

function save(workspace) {
  const temporary = `${storageFile}.tmp`;
  writeFileSync(temporary, JSON.stringify(workspace, null, 2), { encoding: 'utf8', mode: 0o600 });
  renameSync(temporary, storageFile);
}

function load() {
  let source;
  try {
    source = readFileSync(storageFile, 'utf8');
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    const workspace = sampleWorkspace();
    save(workspace);
    return workspace;
  }
  const workspace = JSON.parse(source);
  if (workspace.schemaVersion === 2) return workspace;
  if (workspace.schemaVersion !== 1) throw new Error('Unsupported demo data version');
  try {
    writeFileSync(join(dataDir, 'workspace.v1.json'), source, { encoding: 'utf8', mode: 0o600, flag: 'wx' });
  } catch (error) {
    if (error.code !== 'EEXIST') throw error;
  }
  const upgraded = addMeetingSpaces(workspace);
  save(upgraded);
  return upgraded;
}

function respond(response, status, type, body, headers = {}) {
  response.writeHead(status, {
    'Content-Type': type,
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': 'no-store',
    'Referrer-Policy': 'no-referrer',
    'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self'; base-uri 'none'; form-action 'none'",
    ...headers,
  });
  response.end(body);
}

function json(response, status, body, headers) {
  respond(response, status, 'application/json; charset=utf-8', JSON.stringify(body), headers);
}

function sessionToken(request) {
  return (request.headers.cookie ?? '').match(sessionPattern)?.[1];
}

function sessionCookie(request, token, seconds) {
  const secure = googleConfig?.secure || request.headers['x-forwarded-proto'] === 'https' ? '; Secure' : '';
  return `${sessionName}=${token}; Path=/; Max-Age=${seconds}; HttpOnly; SameSite=Strict${secure}`;
}

function openSession(request, actor) {
  const now = Date.now();
  for (const [token, session] of sessions) {
    if (session.until <= now) sessions.delete(token);
  }
  sessions.delete(sessionToken(request));
  const token = randomBytes(32).toString('hex');
  sessions.set(token, { actor, until: now + sessionSeconds * 1000 });
  return sessionCookie(request, token, sessionSeconds);
}

function signIn(request, response, workspace, input) {
  const email = typeof input?.email === 'string' ? input.email.trim().toLowerCase() : '';
  const person = workspace.members.find((member) => member.active && member.email === email);
  if (!person || input.code !== `demo-${email.split('@')[0]}`) throw new WorkspaceError('模擬帳號或登入碼不正確。', 401);
  const cookie = openSession(request, person.id);
  json(response, 200, workspaceView(workspace, person.id), { 'Set-Cookie': cookie });
}

function sessionActor(request, workspace) {
  const token = sessionToken(request);
  const session = sessions.get(token);
  if (!session || session.until <= Date.now() || !workspace.members.some(({ id, active }) => id === session.actor && active)) {
    sessions.delete(token);
    throw new WorkspaceError(authMode === 'google' ? '請重新以 Google 登入。' : '請重新登入模擬帳號。', 401);
  }
  if (request.headers['x-expected-actor'] && request.headers['x-expected-actor'] !== session.actor) {
    throw new WorkspaceError('這個瀏覽器的登入帳號已切換，請重新整理。', 401);
  }
  return session.actor;
}

function exportRecord(response, workspace, actor, meetingId, format) {
  const record = finalizedRecord(workspace, actor, meetingId);
  if (!format) return json(response, 200, record);

  const safeTitle = Array.from(record.title.replace(/[\x00-\x1f\x7f\\/:*?"<>|]/g, '-').toWellFormed()).slice(0, 64).join('');
  const filename = encodeURIComponent(`${safeTitle}-第${record.version}版.docx`).replace(/[!'()*]/g,
    (character) => `%${character.charCodeAt(0).toString(16).toUpperCase()}`);
  respond(response, 200, 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', meetingDocx(record), {
    'Content-Disposition': `attachment; filename="meeting-record.docx"; filename*=UTF-8''${filename}`,
  });
}

async function parseRequest(request) {
  if (!/^application\/json(?:\s*;|$)/i.test(request.headers['content-type'] ?? '')) {
    throw new WorkspaceError('請使用 JSON 格式。', 415);
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > maxDocumentBytes) throw new WorkspaceError('本機工作文件超過 2 MB 上限。', 413);
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new WorkspaceError('無法讀取 JSON。');
  }
}

const server = createServer(async (request, response) => {
  try {
    const url = new URL(request.url, 'http://localhost');
    const path = url.pathname;
    const exportRoute = /^\/api\/meetings\/([a-z0-9-]{1,80})\/final(\.docx)?$/i.exec(path);
    const historyRoute = /^\/api\/meetings\/([a-z0-9-]{1,80})\/blocks\/([a-z0-9-]{1,80})\/history$/i.exec(path);
    const notificationRoute = /^\/api\/meetings\/([a-z0-9-]{1,80})\/(reviews|final)\/([1-9]\d{0,8})\/notification$/i.exec(path);
    if (request.method === 'GET' && files.has(path)) {
      const [file, mime] = files.get(path);
      respond(response, 200, mime, readFileSync(join(root, 'web', file)));
    } else if (request.method === 'GET' && path === '/favicon.ico') {
      respond(response, 204, 'image/x-icon', '');
    } else if (request.method === 'GET' && path === '/api/auth') {
      json(response, 200, { mode: authMode, ready: authMode === 'mock' || !!googleSignIn });
    } else if (request.method === 'GET' && path === '/auth/google' && googleSignIn) {
      const { location, cookie } = googleSignIn.begin(url);
      respond(response, 303, 'text/plain; charset=utf-8', '', { Location: location, 'Set-Cookie': cookie });
    } else if (request.method === 'GET' && path === '/auth/google/callback' && googleSignIn) {
      const result = await googleSignIn.complete(request, url);
      const cookies = [result.cookie];
      let location = result.location;
      if (result.verified) {
        if (load().members.some(({ id, active }) => id === googleDemoActor && active)) {
          cookies.push(openSession(request, googleDemoActor));
        } else {
          location = '/?google=retry';
        }
      }
      respond(response, 303, 'text/plain; charset=utf-8', '', { Location: location, 'Set-Cookie': cookies });
    } else if (request.method === 'POST' && path === '/api/login') {
      if (authMode !== 'mock') throw new WorkspaceError('此私人測試版使用 Google 登入。', 403);
      const input = await parseRequest(request);
      signIn(request, response, load(), input);
    } else if (request.method === 'POST' && path === '/api/logout') {
      await parseRequest(request);
      const token = sessionToken(request);
      const session = sessions.get(token);
      if (session && request.headers['x-expected-actor'] && request.headers['x-expected-actor'] !== session.actor) {
        throw new WorkspaceError('這個瀏覽器的登入帳號已切換，請重新整理。', 401);
      }
      sessions.delete(token);
      json(response, 200, {}, { 'Set-Cookie': sessionCookie(request, '', 0) });
    } else if (request.method === 'GET' && path === '/api/workspace') {
      const workspace = load();
      json(response, 200, workspaceView(workspace, sessionActor(request, workspace)));
    } else if (request.method === 'GET' && exportRoute) {
      const workspace = load();
      exportRecord(response, workspace, sessionActor(request, workspace), exportRoute[1], exportRoute[2]);
    } else if (request.method === 'GET' && historyRoute) {
      const workspace = load();
      json(response, 200, meetingBlockHistory(workspace, sessionActor(request, workspace), historyRoute[1], historyRoute[2]));
    } else if (request.method === 'GET' && notificationRoute) {
      const workspace = load();
      const [, meetingId, kind, version] = notificationRoute;
      const readNotification = kind.toLowerCase() === 'final' ? finalNotification : reviewNotification;
      json(response, 200, readNotification(workspace, sessionActor(request, workspace), meetingId, Number(version)));
    } else if (request.method === 'POST' && path === '/api/action') {
      const input = await parseRequest(request);
      // This synchronous read, revision check, and replacement run together in one server process.
      const current = load();
      const actor = sessionActor(request, current);
      const next = applyWorkspaceAction(current, actor, input);
      if (next !== current) save(next);
      if (input.action === 'saveMember' && input.active === false) {
        for (const [token, session] of sessions) {
          if (session.actor === input.memberId) sessions.delete(token);
        }
      }
      json(response, 200, workspaceView(next, actor));
    } else {
      json(response, 404, { message: '找不到這個頁面。' });
    }
  } catch (error) {
    if (error instanceof WorkspaceError) {
      json(response, error.status, { message: error.message });
    } else {
      console.error(error.name, error.code ?? 'DEMO_STORAGE_ERROR');
      json(response, 500, { message: '本機資料讀寫失敗，請保留內容後重試。' });
    }
  }
});

server.listen(port, host, () => console.log(`Smart Meeting demo: http://${host}:${server.address().port}`));
