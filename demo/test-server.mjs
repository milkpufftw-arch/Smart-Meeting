import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export async function startTestServer(t, existingData, config = {}) {
  const folder = await mkdtemp(join(tmpdir(), 'smart-meeting-test-'));
  let server;
  t.after(async () => {
    try {
      if (server?.pid && server.exitCode === null && server.signalCode === null) {
        const exited = once(server, 'exit');
        server.kill();
        await exited;
      }
    } finally {
      await rm(folder, { recursive: true, force: true });
    }
  });
  if (existingData) await writeFile(join(folder, 'workspace.json'), existingData);
  const env = typeof config === 'function' ? await config(folder) : config;
  server = spawn(process.execPath, [fileURLToPath(new URL('./server.mjs', import.meta.url))], {
    env: { ...process.env, DEMO_AUTH_MODE: 'mock', DEMO_GOOGLE_ORIGIN: '', DEMO_GOOGLE_ACCOUNT: '', DEMO_GOOGLE_CREDENTIALS: '',
      ...env, DEMO_DATA_DIR: folder, HOST: '127.0.0.1', PORT: '0' },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  const signal = AbortSignal.timeout(5000);
  const [ready] = await Promise.race([
    once(server.stdout, 'data', { signal }),
    once(server, 'exit', { signal }).then(([code]) => { throw new Error(`Local demo server exited before listening (${code})`); }),
  ]);
  const base = ready.toString().match(/http:\/\/127\.0\.0\.1:\d+/)?.[0];
  assert.ok(base, 'local demo server announced its listening port');
  return { base, folder };
}

export async function testLogin(base, email) {
  const response = await fetch(`${base}/api/login`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, code: `demo-${email.split('@')[0]}` }), signal: AbortSignal.timeout(5000),
  });
  assert.equal(response.status, 200);
  const cookie = response.headers.get('set-cookie')?.split(';', 1)[0];
  assert.ok(cookie);
  return { cookie, view: await response.json() };
}
