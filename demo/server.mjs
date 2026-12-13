import { createServer } from 'node:http';
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { applyWorkspaceAction, finalizedRecord, maxDocumentBytes, meetingBlockHistory, WorkspaceError, workspaceView } from './domain.mjs';
import { meetingDocx } from './docx.mjs';
import { sampleWorkspace } from './seed.mjs';

const root = fileURLToPath(new URL('.', import.meta.url));
const dataDir = process.env.DEMO_DATA_DIR ? resolve(process.env.DEMO_DATA_DIR) : join(root, '.data');
const storageFile = join(dataDir, 'workspace.json');
const host = process.env.HOST ?? '127.0.0.1';
const port = Number(process.env.PORT ?? '3000');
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
  try {
    const workspace = JSON.parse(readFileSync(storageFile, 'utf8'));
    if (workspace.schemaVersion !== 1) throw new Error('Unsupported demo data version');
    return workspace;
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    const workspace = sampleWorkspace();
    save(workspace);
    return workspace;
  }
}

function respond(response, status, type, body, headers = {}) {
  response.writeHead(status, {
    'Content-Type': type,
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': 'no-store',
    'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self'; base-uri 'none'; form-action 'none'",
    ...headers,
  });
  response.end(body);
}

function json(response, status, body) {
  respond(response, status, 'application/json; charset=utf-8', JSON.stringify(body));
}

function exportRecord(response, actor, meetingId, format) {
  const record = finalizedRecord(load(), actor, meetingId);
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
    const path = new URL(request.url, 'http://localhost').pathname;
    const requestedActor = request.headers['x-demo-actor'];
    const actor = requestedActor || 'xiaoan';
    const exportRoute = /^\/api\/meetings\/([a-z0-9-]{1,80})\/final(\.docx)?$/i.exec(path);
    const historyRoute = /^\/api\/meetings\/([a-z0-9-]{1,80})\/blocks\/([a-z0-9-]{1,80})\/history$/i.exec(path);
    if (request.method === 'GET' && files.has(path)) {
      const [file, mime] = files.get(path);
      respond(response, 200, mime, readFileSync(join(root, 'web', file)));
    } else if (request.method === 'GET' && path === '/favicon.ico') {
      respond(response, 204, 'image/x-icon', '');
    } else if (request.method === 'GET' && path === '/api/workspace') {
      json(response, 200, workspaceView(load(), actor));
    } else if (request.method === 'GET' && exportRoute) {
      exportRecord(response, actor, exportRoute[1], exportRoute[2]);
    } else if (request.method === 'GET' && historyRoute) {
      json(response, 200, meetingBlockHistory(load(), requestedActor, historyRoute[1], historyRoute[2]));
    } else if (request.method === 'POST' && path === '/api/action') {
      const input = await parseRequest(request);
      // This synchronous read, revision check, and replacement run together in one server process.
      const current = load();
      const next = applyWorkspaceAction(current, input?.action === 'restoreBlock' ? requestedActor : actor, input);
      if (next !== current) save(next);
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
