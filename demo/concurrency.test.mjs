import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

test('ten local actors can save independent blocks and get one winner per contested block', { timeout: 20000 }, async (t) => {
  const folder = await mkdtemp(join(tmpdir(), 'smart-meeting-load-'));
  const server = spawn(process.execPath, [fileURLToPath(new URL('./server.mjs', import.meta.url))], {
    env: { ...process.env, DEMO_DATA_DIR: folder, HOST: '127.0.0.1', PORT: '0' },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  t.after(async () => {
    try {
      if (server.pid && server.exitCode === null && server.signalCode === null) {
        const exited = once(server, 'exit');
        server.kill();
        await exited;
      }
    } finally {
      await rm(folder, { recursive: true, force: true });
    }
  });
  const signal = AbortSignal.timeout(5000);
  const [ready] = await Promise.race([
    once(server.stdout, 'data', { signal }),
    once(server, 'exit', { signal }).then(([code]) => { throw new Error(`Local demo server exited before listening (${code})`); }),
  ]);
  const base = ready.toString().match(/http:\/\/127\.0\.0\.1:\d+/)?.[0];
  assert.ok(base, 'local demo server announced its listening port');

  async function request(actor, input, path = input ? '/api/action' : '/api/workspace') {
    const at = performance.now();
    const response = await fetch(`${base}${path}`, {
      method: input ? 'POST' : 'GET',
      body: input && JSON.stringify(input),
      headers: { 'X-Demo-Actor': actor, ...(input ? { 'Content-Type': 'application/json' } : {}) },
      signal: AbortSignal.timeout(5000),
    });
    const result = await response.json();
    return { status: response.status, result, ms: performance.now() - at };
  }

  async function ok(actor, input) {
    const response = await request(actor, input);
    assert.equal(response.status, 200, response.result.message);
    return response;
  }

  const admin = 'xiaoan';
  const firstRead = await ok(admin);
  let state = firstRead.result;
  for (let i = 1; i <= 7; i++) {
    state = (await ok(admin, {
      action: 'saveMember', revision: state.revision, name: `模擬成員 ${i}`, email: `load-${i}@example.test`,
    })).result;
  }
  const actors = state.members.map(({ id }) => id);
  assert.equal(actors.length, 10);
  state = (await ok(admin, {
    action: 'createMeeting', revision: state.revision, title: '十人併發合成會議', date: '2026-12-18',
  })).result;
  const [{ id: meetingId, document }] = state.meetings;
  while (document.blocks.length < actors.length) document.blocks.push({ type: 'text', text: '合成資料' });
  await ok(admin, { action: 'saveDocument', revision: state.revision, meetingId, document });

  const readTimes = [];
  const writeTimes = [];
  const latestMeeting = async () => (await ok(admin)).result.meetings.find(({ id }) => id === meetingId);
  const readBaselines = async () => {
    const responses = await Promise.all(actors.map((actor) => ok(actor)));
    assert.equal(new Set(responses.map(({ result }) => result.revision)).size, 1);
    readTimes.push(...responses.map(({ ms }) => ms));
    return responses.map(({ result }) => result);
  };
  const save = (view, actor, index, text) => {
    const meeting = view.meetings.find(({ id }) => id === meetingId);
    const block = meeting.document.blocks[index];
    return request(actor, {
      action: 'saveBlocks', revision: view.revision, meetingId, editEpoch: meeting.editEpoch ?? 0,
      blocks: [{ ...block, text, expectedRevision: block.revision ?? 0 }],
    });
  };

  for (let round = 1; round <= 5; round++) {
    const baseline = await readBaselines();
    const text = actors.map((_, index) => `分開編輯 ${round}–${index}`);
    const results = await Promise.all(actors.map((actor, index) => save(baseline[index], actor, index, text[index])));
    assert.equal(results.filter(({ status }) => status === 200).length, actors.length);
    writeTimes.push(...results.map(({ ms }) => ms));
    assert.deepEqual((await latestMeeting()).document.blocks.map((block) => block.text), text);
  }

  const contestedIndex = 1;
  for (let round = 1; round <= 5; round++) {
    const baseline = await readBaselines();
    const text = actors.map((_, index) => `同段競爭 ${round}–${index}`);
    const results = await Promise.all(actors.map((actor, index) => save(baseline[index], actor, contestedIndex, text[index])));
    assert.equal(results.filter(({ status }) => status === 409).length, 9);
    const winner = results.findIndex(({ status }) => status === 200);
    assert.notEqual(winner, -1);
    writeTimes.push(results[winner].ms);
    assert.equal((await latestMeeting()).document.blocks[contestedIndex].text, text[winner]);
    const retry = await save(baseline[winner], actors[winner], contestedIndex, text[winner]);
    assert.equal(retry.status, 200);
    assert.equal(retry.result.revision, results[winner].result.revision);
  }

  const { id: blockId } = (await latestMeeting()).document.blocks[contestedIndex];
  const path = `/api/meetings/${meetingId}/blocks/${blockId}/history`;
  const history = await request(admin, undefined, path);
  assert.equal(history.status, 200);
  assert.equal(history.result.versions.length, 11);
  assert.equal((await fetch(`${base}${path}`, { signal: AbortSignal.timeout(5000) })).status, 403);
  const p95 = (times) => times.toSorted((a, b) => a - b)[Math.ceil(times.length * 0.95) - 1].toFixed(1);
  t.diagnostic(`Cold read ${firstRead.ms.toFixed(1)} ms. Warm reads p95 ${p95(readTimes)} ms (${readTimes.length}). Successful writes p95 ${p95(writeTimes)} ms (${writeTimes.length}).`);
});
