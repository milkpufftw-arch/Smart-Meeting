import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { sampleWorkspace, supervisorSpaceId } from './seed.mjs';
import { startTestServer, testLogin } from './test-server.mjs';

function requests(base, cookie) {
  const send = (path, body, headers = {}) => fetch(`${base}${path}`, {
    method: body ? 'POST' : 'GET', body: body && JSON.stringify(body), signal: AbortSignal.timeout(5000),
    headers: { ...(cookie && { Cookie: cookie }), ...(body && { 'Content-Type': 'application/json' }), ...headers },
  });
  const read = async () => {
    const response = await send('/api/workspace');
    assert.equal(response.status, 200);
    return response.json();
  };
  const action = async (name, input, status = 200) => {
    const { revision } = await read();
    const response = await send('/api/action', { action: name, revision, ...input });
    const data = await response.json();
    assert.equal(response.status, status, data.message);
    return data;
  };
  return { send, read, action };
}

test('demo sessions scope every meeting surface by current space membership', { timeout: 20000 }, async (t) => {
  const { base } = await startTestServer(t);
  const guest = requests(base);
  assert.equal((await guest.send('/api/workspace', undefined, { 'X-Demo-Actor': 'xiaoan' })).status, 401);
  assert.equal((await guest.send('/api/login', { email: 'xiaoan@example.test', code: 'demo-yucheng' })).status, 401);
  const [a, b, c] = await Promise.all(['xiaoan', 'yucheng', 'yiting'].map(async (name) => requests(base, (await testLogin(base, `${name}@example.test`)).cookie)));
  const scoped = (view) => view.spaces.map(({ id }) => id);
  assert.deepEqual(scoped(await a.read()), [supervisorSpaceId, 'regional-team']);
  assert.deepEqual(scoped(await b.read()), [supervisorSpaceId, 'program-team']);
  assert.deepEqual(scoped(await c.read()), [supervisorSpaceId, 'regional-team']);
  const impersonated = await b.send('/api/workspace', undefined, { 'X-Demo-Actor': 'xiaoan' });
  assert.deepEqual(scoped(await impersonated.json()), [supervisorSpaceId, 'program-team']);
  assert.equal((await b.send('/api/workspace', undefined, { 'X-Expected-Actor': 'xiaoan' })).status, 401);

  const regional = 'regional-team';
  await b.action('createMeeting', { spaceId: regional, title: '隔離測試', date: '2026-12-18' }, 404);
  await c.action('saveSettings', { spaceId: regional, folder: 'demo-region', reviewHours: 12 }, 403);
  await c.action('saveSpaceMember', { spaceId: regional, email: 'yucheng@example.test' }, 403);

  const created = await a.action('createMeeting', { spaceId: regional, title: '區域定稿測試', date: '2026-12-18', carry: true });
  const [{ id: meetingId, document, participantIds }] = created.meetings;
  assert.deepEqual(document.carriedTaskIds, []);
  assert.deepEqual(participantIds, ['xiaoan', 'yiting']);
  const history = `/api/meetings/${meetingId}/blocks/${document.blocks[0].id}/history`;
  const finalDoc = `/api/meetings/${meetingId}/final.docx`;
  const notice = `/api/meetings/${meetingId}/reviews/1/notification`;
  const finalNotice = `/api/meetings/${meetingId}/final/1/notification`;
  assert.equal((await b.send(history)).status, 404);
  assert.equal((await b.send(finalDoc)).status, 404);
  await b.action('startMeeting', { meetingId }, 404);
  await b.action('saveBlocks', { meetingId, blocks: [], editEpoch: 0 }, 404);
  await b.action('restoreBlock', { meetingId, blockId: document.blocks[0].id, fromRevision: 0, expectedRevision: 0, editEpoch: 0 }, 404);

  document.proposals = [{ title: '區域追蹤測試', ownerIds: ['yucheng'], due: '' }];
  await a.action('saveDocument', { meetingId, document }, 400);
  document.proposals[0].ownerIds = ['yiting'];
  await a.action('saveDocument', { meetingId, document });
  await a.action('startMeeting', { meetingId });
  await a.action('submitReview', { meetingId, reviewerIds: ['xiaoan'], deadline: new Date(Date.now() + 3600000).toISOString() });
  assert.equal((await guest.send(notice)).status, 401);
  assert.equal((await b.send(notice)).status, 404);
  assert.equal((await c.send(notice)).status, 403);
  const available = await a.send(notice);
  assert.equal(available.status, 200);
  assert.deepEqual((await available.json()).recipients.map(({ id }) => id), ['xiaoan']);
  assert.equal((await a.send(finalNotice)).status, 409);
  await a.action('respond', { meetingId, reviewNumber: 1, decision: 'confirmed' });
  const finalized = await a.action('finalize', { meetingId, reviewNumber: 1 });
  assert.equal((await a.send(notice)).status, 409);
  assert.equal((await guest.send(finalNotice)).status, 401);
  assert.equal((await b.send(finalNotice)).status, 404);
  assert.equal((await c.send(finalNotice)).status, 403);
  const finalNoticeResponse = await a.send(finalNotice);
  assert.equal(finalNoticeResponse.status, 200);
  const finalNoticeData = await finalNoticeResponse.json();
  assert.deepEqual(finalNoticeData.recipients.map(({ id }) => id), ['xiaoan', 'yiting']);
  assert.deepEqual(finalNoticeData.defaultRecipientIds, ['xiaoan', 'yiting']);
  const task = finalized.tasks.find((item) => item.meetingId === meetingId);
  assert.equal(task.spaceId, regional);
  assert.equal((await c.send(history)).status, 200);
  const downloadable = await c.send(finalDoc);
  assert.equal(downloadable.status, 200);
  assert.ok((await downloadable.arrayBuffer()).byteLength > 0);
  const denied = await b.read();
  assert.ok(!denied.meetings.some(({ id }) => id === meetingId));
  assert.ok(!denied.tasks.some(({ id }) => id === task.id));
  await b.action('updateTracking', { taskId: task.id, status: 'closed', note: '跨空間' }, 404);
  assert.equal((await b.send(finalDoc)).status, 404);

  const carried = await a.action('createMeeting', { spaceId: regional, title: '區域下次會議', date: '2026-12-20', carry: true });
  assert.deepEqual(carried.meetings[0].document.carriedTaskIds, [task.id]);
  await a.action('saveSpaceMember', { spaceId: regional, email: 'yucheng@example.test' });
  assert.ok((await b.read()).meetings.some(({ id }) => id === meetingId));
  assert.equal((await b.send(finalDoc)).status, 200);
  await b.action('saveBlocks', { meetingId: carried.meetings[0].id, blocks: [], editEpoch: 0 }, 403);
  await a.action('saveSpaceMember', { spaceId: regional, memberId: 'yucheng' });
  assert.ok(!scoped(await b.read()).includes(regional));
  assert.equal((await b.send(finalDoc)).status, 404);
  assert.equal((await b.send(history)).status, 404);

  await a.action('saveMember', { name: '尚無空間', email: 'newmember@example.test' });
  const unassigned = await testLogin(base, 'newmember@example.test');
  assert.deepEqual(unassigned.view.spaces, []);
  assert.deepEqual(unassigned.view.meetings, []);
  assert.deepEqual(unassigned.view.tasks, []);
  const personal = await b.action('createSpace', { name: '我的合成會議空間' });
  const ownSpace = personal.spaces.at(-1);
  assert.deepEqual(ownSpace.memberIds, ['yucheng']);
  assert.ok(!scoped(await a.read()).includes(ownSpace.id));
  await a.action('saveMember', { memberId: 'yucheng', active: false });
  await a.action('saveMember', { memberId: 'yucheng', active: true });
  assert.equal((await b.send('/api/workspace')).status, 401);
  const newSession = requests(base, (await testLogin(base, 'yucheng@example.test')).cookie);
  assert.equal((await newSession.send('/api/logout', {})).status, 200);
  assert.equal((await newSession.send('/api/workspace')).status, 401);
});

test('legacy saved meetings keep their identifiers and settings after conversion to spaces', { timeout: 10000 }, async (t) => {
  const { spaces, ...state } = sampleWorkspace();
  const scopedMeetings = state.meetings.filter(({ spaceId }) => spaceId === supervisorSpaceId);
  const legacy = JSON.stringify({ ...state, schemaVersion: 1, settings: { folder: 'demo-old', reviewHours: 36 },
    meetings: scopedMeetings.map(({ spaceId, ...meeting }) => meeting), tasks: state.tasks.map(({ spaceId, ...task }) => task) });
  const { base, folder } = await startTestServer(t, legacy);
  const { view } = await testLogin(base, 'xiaoan@example.test');
  assert.equal(view.spaces.find(({ id }) => id === supervisorSpaceId).folder, 'demo-old');
  assert.equal(view.spaces.find(({ id }) => id === supervisorSpaceId).reviewHours, 36);
  assert.deepEqual(view.meetings.filter(({ spaceId }) => spaceId === supervisorSpaceId), scopedMeetings);
  assert.equal(view.tasks[0].id, 'TK-001');
  assert.equal(view.tasks[0].spaceId, supervisorSpaceId);
  assert.equal(await readFile(join(folder, 'workspace.v1.json'), 'utf8'), legacy);
  const secondLogin = await testLogin(base, 'xiaoan@example.test');
  assert.deepEqual(secondLogin.view, view);
});
