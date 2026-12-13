import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyWorkspaceAction, workspaceView } from './domain.mjs';
import { sampleWorkspace } from './seed.mjs';

const meetingId = 'december-supervisors';
const now = Date.parse('2026-12-18T01:00:00Z');
const deadline = '2026-12-18T03:00:00Z';

function run(state, action, data, actor = 'xiaoan', time = now) {
  return applyWorkspaceAction(state, actor, { action, revision: state.revision, meetingId, ...data }, time);
}

function submit(state) {
  return run(state, 'submitReview', { reviewerIds: ['xiaoan', 'yucheng'], deadline });
}

test('the preparation snapshot and rectangular cell text survive editing and resubmission', () => {
  const original = sampleWorkspace();
  let state = run(original, 'startMeeting');
  const document = structuredClone(state.meetings[0].document);
  document.blocks[2].cells[1][1] = '001\n=安全文字';
  state = run(state, 'saveDocument', { document }, 'yiting');
  assert.equal(state.meetings[0].preparation.blocks[2].cells[1][1], '社區活動 3 場');
  state = submit(state);
  state = run(state, 'respond', { reviewNumber: 1, decision: 'correction', note: '確認數值' }, 'yucheng');
  assert.throws(() => run(state, 'finalize', { reviewNumber: 1 }, 'xiaoan', Date.parse(deadline)), /修正意見/);
  state = run(state, 'returnToMinutes');
  document.blocks[2].cells[1][1] = '002';
  state = run(state, 'saveDocument', { document });
  state = submit(state);
  assert.equal(state.meetings[0].reviews[0].document.blocks[2].cells[1][1], '001\n=安全文字');
  assert.equal(state.meetings[0].reviews[1].document.blocks[2].cells[1][1], '002');
  assert.equal(state.meetings[0].reviews[1].responses.length, 0);
  assert.throws(() => run(state, 'respond', { reviewNumber: 1, decision: 'confirmed' }), /已停止收件/);
  assert.throws(() => run(state, 'saveDocument', { document }), /已凍結/);
});

test('manual finalization separates late silence and creates a stable tracking item once', () => {
  let state = submit(run(sampleWorkspace(), 'startMeeting'));
  state = run(state, 'respond', { reviewNumber: 1, decision: 'confirmed' });
  assert.throws(() => run(state, 'finalize', { reviewNumber: 1 }), /待確認/);
  state = run(state, 'finalize', { reviewNumber: 1 }, 'yucheng', Date.parse(deadline));
  assert.deepEqual(state.meetings[0].final.outcomes, ['confirmed', 'expired']);
  assert.equal(state.meetings[0].reviews[0].responses.length, 1);
  state = run(state, 'finalize', { reviewNumber: 1 });
  const [{ id }] = state.tasks.filter(({ meetingId: origin }) => origin === meetingId);
  assert.equal(state.tasks.length, 2);
  state = run(state, 'updateTracking', { taskId: id, status: 'progress', note: '已開始彙整' });
  state = run(state, 'createMeeting', { title: '下次會議', date: '2026-12-21', carry: true });
  assert.ok(state.meetings[0].document.carriedTaskIds.includes(id));
  assert.equal(state.tasks.find((task) => task.id === id).updates[0].note, '已開始彙整');
  assert.equal(state.meetings[1].reviews[0].document.proposals[0].id, 'dec-proposal');
});

test('stale changes, missing roles and malformed tables are rejected', () => {
  const original = sampleWorkspace();
  const state = run(original, 'startMeeting');
  assert.throws(() => applyWorkspaceAction(state, 'xiaoan', { action: 'saveDocument', meetingId, revision: original.revision }, now), /資料已更新/);
  assert.throws(() => run(state, 'submitReview', { reviewerIds: ['xiaoan'], deadline }, 'yiting'), /只有紀錄者/);
  const document = structuredClone(state.meetings[0].document);
  document.blocks[2].cells[0].pop();
  assert.throws(() => run(state, 'saveDocument', { document }), /矩形/);
  const reviewState = submit(state);
  assert.throws(() => run(reviewState, 'respond', { reviewNumber: 1, decision: 'confirmed' }, 'yiting'), /不在這個版本/);
});

test('test settings reject real service identifiers and revoked reviewer blocks finalization', () => {
  const original = sampleWorkspace();
  assert.throws(() => run(original, 'saveSettings', { folder: 'https://drive.google.com/', reviewHours: 24 }), /模擬資料夾/);
  assert.throws(() => run(original, 'saveMember', { email: 'person@gmail.com', name: '測試' }), /模擬電子郵件/);
  let state = run(original, 'saveSettings', { folder: 'demo-folder', reviewHours: 48 });
  assert.deepEqual(workspaceView(state, 'xiaoan').settings, { folder: 'demo-folder', reviewHours: 48 });
  assert.equal(workspaceView(state, 'yucheng').settings.folder, undefined);
  state = submit(run(state, 'startMeeting'));
  state = run(state, 'saveMember', { memberId: 'yucheng', active: false });
  assert.throws(() => workspaceView(state, 'yucheng'), /有效的模擬身分/);
  assert.throws(() => run(state, 'finalize', { reviewNumber: 1 }, 'xiaoan', Date.parse(deadline)), /成員已停用/);
});
