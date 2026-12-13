import assert from 'node:assert/strict';
import { inflateRawSync } from 'node:zlib';
import { test } from 'node:test';
import { applyWorkspaceAction, finalizedRecord, finalNotification, meetingBlockHistory, reviewNotification, workspaceView } from './domain.mjs';
import { meetingDocx } from './docx.mjs';
import { sampleWorkspace, supervisorSpaceId } from './seed.mjs';

const meetingId = 'december-supervisors';
const now = Date.parse('2026-12-18T01:00:00Z');
const deadline = '2026-12-18T03:00:00Z';

function run(state, action, data, actor = 'xiaoan', time = now) {
  return applyWorkspaceAction(state, actor, { action, revision: state.revision, meetingId, spaceId: supervisorSpaceId, ...data }, time);
}

function submit(state) {
  return run(state, 'submitReview', { reviewerIds: ['xiaoan', 'yucheng'], deadline });
}

test('send-for-review notice reads the frozen deadline and only current eligible recipients', () => {
  const initial = run(sampleWorkspace(), 'startMeeting');
  assert.throws(() => reviewNotification(initial, 'xiaoan', meetingId, 1, now), /已停止收件/);
  const ready = submit(initial);
  const notice = (state, version, time = now) => reviewNotification(state, 'xiaoan', meetingId, version, time);
  assert.deepEqual(notice(ready, 1), { number: 1, deadline: new Date(deadline).toISOString(), recipients: [
    { id: 'xiaoan', name: '陳小安', email: 'xiaoan@example.test' },
    { id: 'yucheng', name: '林宇承', email: 'yucheng@example.test' },
  ] });
  assert.throws(() => reviewNotification(ready, 'yucheng', meetingId, 1, now), /只有紀錄者/);
  assert.throws(() => notice(ready, 1, Date.parse(deadline)), /回覆期限已到/);

  const revoked = run(ready, 'saveSpaceMember', { memberId: 'yucheng' });
  assert.deepEqual(notice(revoked, 1).recipients.map(({ id }) => id), ['xiaoan']);
  assert.equal(revoked.meetings[0].reviews[0].roster.length, 2);
  const returned = run(revoked, 'returnToMinutes');
  const newDeadline = '2026-12-18T05:00:00.000Z';
  const resubmitted = run(returned, 'submitReview', { reviewerIds: ['yiting'], deadline: newDeadline });
  assert.throws(() => notice(resubmitted, 1), /已停止收件/);
  assert.equal(notice(resubmitted, 2).deadline, new Date(newDeadline).toISOString());
  assert.deepEqual(notice(resubmitted, 2).recipients.map(({ id }) => id), ['yiting']);
  assert.throws(() => run(resubmitted, 'respond', { reviewNumber: 1, decision: 'confirmed' }, 'yiting'), /已停止收件/);
});

test('final notice requires a committed version and either officer, with current space members as targets', () => {
  const ready = submit(run(sampleWorkspace(), 'startMeeting'));
  const notice = (state, actor = 'xiaoan', version = 1) => finalNotification(state, actor, meetingId, version);
  assert.throws(() => notice(ready), /正式定稿後才能準備通知/);
  const at = Date.parse(deadline);
  let state = run(ready, 'finalize', { reviewNumber: 1 }, 'yucheng', at);
  state = run(state, 'saveMember', { name: '後來加入的讀者', email: 'later-reader@example.test' });
  const reader = state.members.at(-1);
  state = run(state, 'saveSpaceMember', { email: reader.email });
  const expected = {
    number: 1, at: new Date(at).toISOString(), defaultRecipientIds: ['xiaoan', 'yucheng', 'yiting'],
    recipients: state.members.map(({ id, name, email }) => ({ id, name, email })),
  };
  assert.deepEqual(notice(state), expected);
  assert.deepEqual(notice(state, 'yucheng'), expected);
  assert.throws(() => notice(state, 'yiting'), /由主持人或紀錄者執行/);
  assert.throws(() => notice(state, 'xiaoan', 2), /找不到這個定稿版本/);
  assert.equal(finalizedRecord(state, reader.id, meetingId).version, notice(state).number);

  state = run(state, 'saveSpaceMember', { memberId: 'yiting' });
  state = run(state, 'saveMember', { memberId: reader.id, active: false });
  assert.deepEqual(notice(state).recipients.map(({ id }) => id), ['xiaoan', 'yucheng']);
  assert.deepEqual(notice(state).defaultRecipientIds, ['xiaoan', 'yucheng']);
  assert.throws(() => finalizedRecord(state, 'yiting', meetingId), /找不到這場會議/);
  assert.deepEqual(state.meetings[0].reviews[0].roster.map(({ id }) => id), ['xiaoan', 'yucheng']);
});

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

test('separate blocks save from a shared baseline and lost responses can be retried without a second write', () => {
  const original = sampleWorkspace();
  const edit = (id, text) => ({ id, type: 'text', text, expectedRevision: 0 });
  const save = (state, actor, blocks) => run(state, 'saveBlocks', { revision: original.revision, editEpoch: 0, blocks }, actor);
  const firstEdit = edit('dec-notes', '甲儲存第一段');
  const secondEdit = edit('dec-agenda-notes', '乙儲存另一段');
  const first = save(original, 'xiaoan', [firstEdit]);
  const second = save(first, 'yucheng', [secondEdit]);
  const { blocks } = second.meetings[0].document;
  assert.equal(blocks[1].text, firstEdit.text);
  assert.equal(blocks[4].text, secondEdit.text);
  assert.equal(blocks[1].revision, first.revision);
  assert.equal(blocks[4].revision, second.revision);
  assert.strictEqual(save(second, 'xiaoan', [firstEdit]), second);
  assert.throws(() => save(first, 'yucheng', [secondEdit, { ...firstEdit, text: '不同的第一段' }]), /同一區塊已有更新/);
  assert.notEqual(first.meetings[0].document.blocks[4].text, secondEdit.text);
  assert.throws(() => save(first, 'yucheng', [edit('nov-notes', '另一場的區塊')]), /區塊已移除或變更/);

  let withMember = run(second, 'saveMember', { name: '尚未加入會議', email: 'outsider@example.test' });
  withMember = run(withMember, 'saveSpaceMember', { email: 'outsider@example.test' });
  const outsider = withMember.members.at(-1).id;
  assert.throws(() => save(withMember, outsider, [firstEdit]), /只有這場會議的與會者/);
  const inactive = run(second, 'saveMember', { memberId: 'yucheng', active: false });
  assert.throws(() => save(inactive, 'yucheng', [secondEdit]), /有效的模擬身分/);
});

test('table edits are atomic, stale structure is rejected, and old edits cannot recreate a block or cross a phase', () => {
  const original = sampleWorkspace();
  const table = original.meetings[0].document.blocks[2];
  const blockEdit = (changes) => ({ ...structuredClone(table), expectedRevision: 0, ...changes });
  const save = (state, editEpoch, edit) => run(state, 'saveBlocks', { editEpoch, blocks: [edit] }, 'yucheng');
  const longer = save(original, 0, blockEdit({ cells: [...table.cells, ['新列', '', '']] }));
  const wider = blockEdit({ cells: table.cells.map((row) => [...row, '新欄']) });
  assert.throws(() => save(longer, 0, wider), /同一區塊已有更新/);
  assert.throws(() => save(original, 0, blockEdit({ cells: [['1', '2'], ['3']] })), /矩形/);
  const document = structuredClone(original.meetings[0].document);
  document.blocks.splice(2, 1);
  assert.throws(() => run(longer, 'saveDocument', { document, revision: original.revision }), /資料已更新/);
  const deleted = run(longer, 'saveDocument', { document });
  assert.throws(() => save(deleted, 0, wider), /區塊已移除或變更/);
  const started = run(longer, 'startMeeting');
  assert.throws(() => save(started, 0, wider), /會議階段已變更/);
  const ready = submit(started);
  assert.throws(() => save(ready, 1, wider), /已凍結/);
  const returned = run(ready, 'returnToMinutes');
  assert.throws(() => save(returned, 1, wider), /會議階段已變更/);
  assert.equal(ready.meetings[0].reviews[0].document.blocks[2].cells[3][0], '新列');
});

test('block history preserves the original author, edits and restore provenance without duplicating a retry', () => {
  const initial = sampleWorkspace();
  const baseline = meetingBlockHistory(initial, 'xiaoan', meetingId, 'dec-notes');
  assert.equal(baseline.versions[0].author, null);
  assert.equal(baseline.versions[0].at, null);
  const document = structuredClone(initial.meetings[0].document);
  document.blocks.push({ type: 'text', text: '合成原始觀察' });
  const created = run(initial, 'saveDocument', { document });
  const original = created.meetings[0].document.blocks.at(-1);
  const blockId = original.id;
  const edit = { ...original, text: '合成討論修正', expectedRevision: original.revision };
  const updated = run(created, 'saveBlocks', { editEpoch: 0, blocks: [edit] }, 'yucheng');
  assert.strictEqual(run(updated, 'saveBlocks', { editEpoch: 0, blocks: [edit] }, 'yucheng'), updated);
  const history = (state) => meetingBlockHistory(state, 'yiting', meetingId, blockId);
  assert.deepEqual(history(updated).versions.map(({ author, block }) => [author.id, block.text]),
    [['xiaoan', '合成原始觀察'], ['yucheng', '合成討論修正']]);

  const moved = structuredClone(updated.meetings[0].document);
  moved.blocks.unshift(moved.blocks.pop());
  const reordered = run(updated, 'saveDocument', { document: moved });
  assert.deepEqual(history(reordered).versions, history(updated).versions);
  const request = { blockId, fromRevision: original.revision, expectedRevision: updated.revision, editEpoch: 0 };
  assert.throws(() => run(reordered, 'restoreBlock', { ...request, expectedRevision: original.revision }), /同一區塊已有更新/);
  const restored = run(reordered, 'restoreBlock', request, 'yiting', now + 60000);
  const entries = history(restored).versions;
  assert.equal(entries.length, 3);
  assert.equal(entries[2].restoredFrom, original.revision);
  assert.deepEqual(entries[2].author, { id: 'yiting', name: '許怡庭' });
  assert.equal(entries[2].at, new Date(now + 60000).toISOString());
  assert.equal(restored.meetings[0].document.blocks[0].text, '合成原始觀察');
  assert.equal(entries[1].block.text, '合成討論修正');
  assert.strictEqual(run(restored, 'restoreBlock', request, 'yiting'), restored);
  assert.equal(Object.hasOwn(workspaceView(restored, 'yiting').meetings[0], 'blockHistory'), false);
});

test('block history enforces participant access and restore preserves deletions and frozen reviews', () => {
  const initial = run(sampleWorkspace(), 'startMeeting');
  const blockId = 'dec-table';
  const table = initial.meetings[0].document.blocks.find(({ id }) => id === blockId);
  const changed = run(initial, 'saveBlocks', { editEpoch: 1, blocks: [{ ...table, caption: '模擬更新', expectedRevision: 0 }] });
  const restore = { editEpoch: 1, blockId, fromRevision: 0, expectedRevision: changed.revision };
  let withOutsider = run(changed, 'saveMember', { name: '未參與會議', email: 'observer@example.test' });
  withOutsider = run(withOutsider, 'saveSpaceMember', { email: 'observer@example.test' });
  const outsider = withOutsider.members.at(-1).id;
  assert.throws(() => meetingBlockHistory(withOutsider, outsider, meetingId, blockId), /只有這場會議的與會者/);
  assert.throws(() => run(withOutsider, 'restoreBlock', restore, outsider), /只有這場會議的與會者/);
  assert.throws(() => meetingBlockHistory(changed, undefined, meetingId, blockId), /有效的模擬身分/);
  assert.throws(() => meetingBlockHistory(changed, 'xiaoan', 'november-supervisors', blockId), /找不到這個會議區塊/);
  const disabled = run(changed, 'saveMember', { memberId: 'yucheng', active: false });
  assert.throws(() => meetingBlockHistory(disabled, 'yucheng', meetingId, blockId), /有效的模擬身分/);
  assert.throws(() => run(disabled, 'restoreBlock', restore, 'yucheng'), /有效的模擬身分/);

  const ready = submit(changed);
  assert.equal(meetingBlockHistory(ready, 'xiaoan', meetingId, blockId).editable, false);
  assert.throws(() => run(ready, 'restoreBlock', restore), /已凍結/);
  const returned = run(ready, 'returnToMinutes');
  assert.throws(() => run(returned, 'restoreBlock', restore), /會議階段已變更/);
  const restored = run(returned, 'restoreBlock', { ...restore, editEpoch: 2 });
  assert.equal(restored.meetings[0].document.blocks[2].caption, table.caption);
  assert.equal(restored.meetings[0].reviews[0].document.blocks[2].caption, '模擬更新');

  const document = structuredClone(changed.meetings[0].document);
  document.blocks = document.blocks.filter(({ id }) => id !== blockId);
  const deleted = run(changed, 'saveDocument', { document });
  assert.throws(() => meetingBlockHistory(deleted, 'xiaoan', meetingId, blockId), /找不到這個會議區塊/);
  assert.throws(() => run(deleted, 'restoreBlock', restore), /找不到這個會議區塊/);
});

test('test settings reject real service identifiers and revoked reviewer blocks finalization', () => {
  const original = sampleWorkspace();
  assert.throws(() => run(original, 'saveSettings', { folder: 'https://drive.google.com/', reviewHours: 24 }), /模擬資料夾/);
  assert.throws(() => run(original, 'saveMember', { email: 'person@gmail.com', name: '測試' }), /模擬電子郵件/);
  let state = run(original, 'saveSettings', { folder: 'demo-folder', reviewHours: 48 });
  const settings = (actor) => workspaceView(state, actor).spaces.find(({ id }) => id === supervisorSpaceId);
  assert.equal(settings('xiaoan').folder, 'demo-folder');
  assert.equal(settings('xiaoan').reviewHours, 48);
  assert.equal(settings('yucheng').folder, undefined);
  state = submit(run(state, 'startMeeting'));
  state = run(state, 'saveMember', { memberId: 'yucheng', active: false });
  assert.throws(() => workspaceView(state, 'yucheng'), /有效的模擬身分/);
  assert.throws(() => run(state, 'finalize', { reviewNumber: 1 }, 'xiaoan', Date.parse(deadline)), /成員已停用/);
});

test('exports use the approved snapshot and reject unfinished meetings or inactive actors', () => {
  let state = run(sampleWorkspace(), 'startMeeting');
  assert.throws(() => finalizedRecord(state, 'xiaoan', meetingId), /定稿後才能輸出/);
  const document = structuredClone(state.meetings[0].document);
  document.blocks[2].cells[1][1] = '001\n=文字 & <符號>';
  state = run(state, 'saveDocument', { document });
  state = submit(state);
  assert.throws(() => finalizedRecord(state, 'xiaoan', meetingId), /定稿後才能輸出/);
  state = run(state, 'respond', { reviewNumber: 1, decision: 'confirmed' });
  state = run(state, 'finalize', { reviewNumber: 1 }, 'yucheng', Date.parse(deadline));
  const before = structuredClone(finalizedRecord(state, 'xiaoan', meetingId));
  state = run(state, 'updateTracking', { taskId: 'TK-002', status: 'closed', note: '後續更新' });
  state.meetings[0].document.title = '修改測試工作稿';
  state.members.find(({ id }) => id === 'yucheng').name = '新姓名';
  assert.deepEqual(finalizedRecord(state, 'xiaoan', meetingId), before);
  assert.equal(before.blocks[2].cells[1][1], '001\n=文字 & <符號>');
  assert.deepEqual(before.approvals, [['陳小安', '已確認'], ['林宇承', '逾期視為同意']]);
  assert.equal(before.tracking[0][0], 'TK-002');
  assert.equal(before.tracking[0][2], '林宇承');
  state = run(state, 'saveMember', { memberId: 'yucheng', active: false });
  assert.throws(() => finalizedRecord(state, 'yucheng', meetingId), /有效的模擬身分/);
});

test('Word output preserves ordered blocks, cells, page numbering, and compatibility with a prior saved record', () => {
  const record = finalizedRecord(sampleWorkspace(), 'yiting', 'november-supervisors');
  record.blocks.splice(1, 0, { type: 'table', caption: '測試表', cells: [['欄位', '數值'], ['001', '第一行\n第二行 & <符號>']] });
  const file = meetingDocx(record);
  const parts = new Map();
  let offset = 0;
  while (file.readUInt32LE(offset) === 0x04034b50) {
    const compressedSize = file.readUInt32LE(offset + 18);
    const nameSize = file.readUInt16LE(offset + 26);
    const textStart = offset + 30 + nameSize + file.readUInt16LE(offset + 28);
    parts.set(file.subarray(offset + 30, offset + 30 + nameSize).toString(), inflateRawSync(file.subarray(textStart, textStart + compressedSize)).toString());
    offset = textStart + compressedSize;
  }
  const document = parts.get('word/document.xml');
  assert.match(parts.get('[Content_Types].xml'), /document\.main\+xml/);
  assert.match(parts.get('_rels/.rels'), /word\/document\.xml/);
  assert.match(parts.get('word/footer1.xml'), /w:instr="PAGE"/);
  assert.match(document, /十一月主管會議[\s\S]+志工培訓規劃[\s\S]+<w:tblHeader\/>[\s\S]+>001<[\s\S]+第一行<\/w:t><w:br\/>[\s\S]+第二行 &amp; &lt;符號&gt;[\s\S]+彙整各組/);
  assert.match(document, /第 1 版/);
  assert.match(document, /TK-001/);
  assert.deepEqual(meetingDocx(record), file);
});
