import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';

export const maxDocumentBytes = 2 * 1024 * 1024;

export class WorkspaceError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

function ensure(condition, message, status) {
  if (!condition) throw new WorkspaceError(message, status);
}

function string(value, max) {
  ensure(typeof value === 'string' && value.length <= max, `輸入格式不符或超過 ${max} 字。`);
  return value;
}

function requiredText(value, max, message) {
  const result = string(value, max).trim();
  ensure(result, message);
  return result;
}

function date(value, optional = false) {
  if (optional && value === '') return value;
  ensure(typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value), '日期格式不正確。');
  const at = Date.parse(value);
  ensure(Number.isFinite(at) && new Date(at).toISOString().slice(0, 10) === value, '日期不正確。');
  return value;
}

function activeMember(workspace, id) {
  return workspace.members.find((person) => person.id === id && person.active);
}

function getActor(workspace, actorId) {
  const actor = activeMember(workspace, actorId);
  ensure(actor, '請選擇有效的模擬身分。', 403);
  return actor;
}

export function workspaceView(workspace, actorId) {
  const actor = getActor(workspace, actorId);
  const spaces = workspace.spaces.filter(({ memberIds }) => memberIds.includes(actor.id));
  const spaceIds = new Set(spaces.map(({ id }) => id));
  const meetings = workspace.meetings.filter(({ spaceId }) => spaceIds.has(spaceId));
  const meetingSpaces = new Map(meetings.map(({ id, spaceId }) => [id, spaceId]));
  const tasks = workspace.tasks.filter(({ meetingId, spaceId }) => spaceId && meetingSpaces.get(meetingId) === spaceId);
  const memberIds = new Set([
    actor.id,
    ...spaces.flatMap((space) => space.memberIds),
    ...meetings.flatMap(({ participantIds, document }) => [...participantIds, ...document.proposals.flatMap(({ ownerIds }) => ownerIds)]),
    ...tasks.flatMap(({ ownerIds, updates }) => [...ownerIds, ...updates.map(({ actorId }) => actorId)]),
  ]);
  return {
    revision: workspace.revision,
    actorId: actor.id,
    spaces: spaces.map(({ id, name, memberIds, ownerId, reviewHours, folder }) => ({
      id, name, memberIds, ownerId, reviewHours, ...(ownerId === actor.id ? { folder } : {}),
    })),
    members: workspace.members.filter(({ id }) => actor.admin || memberIds.has(id))
      .map(({ email, ...person }) => actor.admin ? { ...person, email } : person),
    meetings: meetings.map(({ blockHistory, ...meeting }) => meeting),
    tasks,
  };
}

function visibleSpace(workspace, actor, id) {
  return workspace.spaces.find((space) => space.id === id && space.memberIds.includes(actor.id));
}

function findSpace(workspace, actor, id) {
  const space = visibleSpace(workspace, actor, id);
  ensure(space, '找不到這個會議空間。', 404);
  return space;
}

function findMeeting(workspace, actor, id) {
  const meeting = workspace.meetings.find((item) => item.id === id && visibleSpace(workspace, actor, item.spaceId));
  ensure(meeting, '找不到這場會議。', 404);
  return meeting;
}

function finalizedReview(meeting, message = '會議定稿後才能輸出。') {
  ensure(meeting.phase === 'final' && meeting.final, message, 409);
  const { final } = meeting;
  const review = meeting.reviews.find(({ number }) => number === final.reviewNumber);
  ensure(review && review.roster.length === final.outcomes.length
    && final.outcomes.every((outcome) => ['confirmed', 'expired'].includes(outcome)), '找不到完整的定稿版本。', 409);
  return review;
}

export function finalizedRecord(workspace, actorId, meetingId) {
  const actor = getActor(workspace, actorId);
  const meeting = findMeeting(workspace, actor, meetingId);
  const review = finalizedReview(meeting);
  const { final } = meeting;
  const { document } = review;
  const name = (id) => final.names?.[id] ?? workspace.members.find((member) => member.id === id)?.name ?? '未知成員';
  const approvals = review.roster.map((reviewer, index) => [reviewer.name, final.outcomes[index] === 'confirmed' ? '已確認' : '逾期視為同意']);
  const tracking = document.proposals.map(({ id, title, ownerIds, due }) => {
    const taskId = workspace.tasks.find((task) => task.spaceId === meeting.spaceId && task.meetingId === meeting.id
      && task.reviewNumber === review.number && task.proposalId === id)?.id;
    return [taskId ?? '—', title, ownerIds.map(name).join('、') || '負責人待定', due || '無期限'];
  });
  return {
    title: document.title,
    date: document.date,
    version: review.number,
    host: name(meeting.hostId),
    recorder: name(meeting.recorderId),
    finalizer: name(final.actorId),
    at: final.at,
    deadline: review.deadline,
    blocks: document.blocks,
    approvals,
    tracking,
  };
}

function requireParticipant(meeting, actor, message = '只有這場會議的與會者可以編輯。') {
  ensure(meeting.participantIds.includes(actor.id), message, 403);
}

function requireOfficer(meeting, actor) {
  requireParticipant(meeting, actor);
  ensure([meeting.hostId, meeting.recorderId].includes(actor.id), '這項操作由主持人或紀錄者執行。', 403);
}

function notificationRecipients(workspace, space, candidates) {
  const recipients = candidates.flatMap(({ id, name }) => {
    const member = activeMember(workspace, id);
    return member && space.memberIds.includes(id) ? [{ id, name: name ?? member.name, email: member.email }] : [];
  });
  ensure(recipients.length, '本版已無具資格的通知對象。', 409);
  return recipients;
}

export function reviewNotification(workspace, actorId, meetingId, reviewNumber, now = Date.now()) {
  const actor = getActor(workspace, actorId);
  const meeting = findMeeting(workspace, actor, meetingId);
  ensure(actor.id === meeting.recorderId && meeting.participantIds.includes(actor.id), '只有紀錄者可準備送審通知。', 403);
  const review = meeting.reviews.at(-1);
  ensure(meeting.phase === 'review' && review?.number === reviewNumber && !review.returnedAt, '這個送審版本已停止收件。', 409);
  ensure(now < Date.parse(review.deadline), '本版回覆期限已到。', 409);
  const space = findSpace(workspace, actor, meeting.spaceId);
  const recipients = notificationRecipients(workspace, space, review.roster.filter(({ id }) => meeting.participantIds.includes(id)));
  return { number: review.number, deadline: review.deadline, recipients };
}

export function finalNotification(workspace, actorId, meetingId, version) {
  const actor = getActor(workspace, actorId);
  const meeting = findMeeting(workspace, actor, meetingId);
  requireOfficer(meeting, actor);
  const review = finalizedReview(meeting, '會議正式定稿後才能準備通知。');
  ensure(review.number === version, '找不到這個定稿版本。', 404);
  const space = findSpace(workspace, actor, meeting.spaceId);
  const recipients = notificationRecipients(workspace, space, space.memberIds.map((id) => ({ id })));
  const defaultRecipientIds = recipients.filter(({ id }) => meeting.participantIds.includes(id)).map(({ id }) => id);
  return { number: review.number, at: meeting.final.at, recipients, defaultRecipientIds };
}

function list(value, max) {
  ensure(Array.isArray(value) && value.length <= max, '清單格式不正確或超過上限。');
  return value;
}

function documentId(existing, seen, proposed) {
  if (!proposed) return randomUUID();
  ensure(existing.some(({ id }) => id === proposed) && !seen.has(proposed), '文件項目無效或重複。');
  seen.add(proposed);
  return proposed;
}

function cleanBlock(block, id) {
  ensure(block && ['heading', 'text', 'table'].includes(block.type), '不支援的議程項目。');
  if (block.type !== 'table') return { id, type: block.type, text: string(block.text, 12000) };
  const rows = list(block.cells, 30);
  ensure(rows.length > 0 && Array.isArray(rows[0]) && rows[0].length > 0, '表格至少保留一列一欄。');
  const cols = rows[0].length;
  return {
    id, type: 'table', caption: string(block.caption, 120),
    cells: rows.map((row) => {
      ensure(list(row, 10).length === cols, '表格須為矩形。');
      return row.map((cell) => string(cell, 2000));
    }),
  };
}

function versionBlock(block, current, revision) {
  const { revision: _revision, ...contents } = current ?? {};
  return isDeepStrictEqual(block, contents) ? current : { ...block, revision };
}

function blockRevision(block) {
  return { revision: block.revision ?? 0, block: structuredClone(block), author: null, at: null };
}

function historyFor(meeting, block) {
  return meeting.blockHistory?.[block.id] ?? [blockRevision(block)];
}

function findBlock(meeting, blockId) {
  const block = meeting.document.blocks.find(({ id }) => id === blockId);
  ensure(block, '找不到這個會議區塊。', 404);
  return block;
}

export function meetingBlockHistory(workspace, actorId, meetingId, blockId) {
  const actor = getActor(workspace, actorId);
  const meeting = findMeeting(workspace, actor, meetingId);
  requireParticipant(meeting, actor, '只有這場會議的與會者可以查看區塊歷程。');
  const block = findBlock(meeting, blockId);
  return {
    editEpoch: meeting.editEpoch ?? 0,
    editable: meeting.phase === 'preparation' || meeting.phase === 'minutes',
    currentRevision: block.revision ?? 0,
    versions: historyFor(meeting, block),
  };
}

function commitDocument(meeting, document, actor, at, restoredFrom) {
  ensure(Buffer.byteLength(JSON.stringify(document)) <= maxDocumentBytes, '本機工作文件超過 2 MB 上限。', 413);
  const previousBlocks = new Map(meeting.document.blocks.map((block) => [block.id, block]));
  for (const block of document.blocks) {
    const previous = previousBlocks.get(block.id);
    if (previous === block) continue;
    const history = (meeting.blockHistory ??= {});
    const versions = history[block.id] ??= previous ? [blockRevision(previous)] : [];
    versions.push({
      ...blockRevision(block), author: { id: actor.id, name: actor.name }, at,
      ...(restoredFrom === undefined ? {} : { restoredFrom }),
    });
  }
  meeting.document = document;
}

function cleanDocument(input, meeting, space, workspace) {
  ensure(input && typeof input === 'object', '請提供有效的工作文件。');
  const { document } = meeting;
  const blocksSeen = new Set();
  const proposalsSeen = new Set();
  return {
    title: requiredText(input.title, 120, '請輸入會議名稱。'),
    date: date(input.date),
    blocks: list(input.blocks, 150).map((block) => {
      const id = documentId(document.blocks, blocksSeen, block?.id);
      return versionBlock(cleanBlock(block, id), document.blocks.find((current) => current.id === id), workspace.revision + 1);
    }),
    proposals: list(input.proposals, 30).map((proposal) => {
      ensure(proposal && typeof proposal === 'object', '追蹤草稿格式不正確。');
      const id = documentId(document.proposals, proposalsSeen, proposal.id);
      const ownerIds = [...new Set(list(proposal.ownerIds, 30))];
      ensure(ownerIds.every((id) => space.memberIds.includes(id) && activeMember(workspace, id)), '追蹤負責人必須是本空間的有效成員。');
      return { id, title: requiredText(proposal.title, 160, '請輸入追蹤事項名稱。'), ownerIds, due: date(proposal.due, true) };
    }),
    carriedTaskIds: document.carriedTaskIds,
  };
}

function checkEditEpoch(meeting, input) {
  ensure(input.editEpoch === (meeting.editEpoch ?? 0), '會議階段已變更，請先比對並載入最新版本。', 409);
}

function reviseBlock(current, edit, expectedRevision, revision) {
  const next = versionBlock(cleanBlock(edit, current.id), current, revision);
  ensure(next === current || (current.revision ?? 0) === expectedRevision, '同一區塊已有更新，請先比對並載入最新版本。', 409);
  return next;
}

function saveBlocks(workspace, meeting, input, actor, at) {
  checkEditEpoch(meeting, input);
  const blocks = list(input.blocks, 150);
  const document = { ...meeting.document, blocks: [...meeting.document.blocks] };
  const seen = new Set();
  let changed = false;
  for (const edit of blocks) {
    ensure(edit && !seen.has(edit.id) && Number.isInteger(edit.expectedRevision) && edit.expectedRevision >= 0, '區塊版本格式不正確。');
    seen.add(edit.id);
    const index = meeting.document.blocks.findIndex(({ id }) => id === edit.id);
    const current = meeting.document.blocks[index];
    ensure(current && edit.type === current.type, '這個區塊已移除或變更，請先比對並載入最新版本。', 409);
    const next = reviseBlock(current, edit, edit.expectedRevision, workspace.revision + 1);
    if (next === current) continue;
    document.blocks[index] = next;
    changed = true;
  }
  if (changed) commitDocument(meeting, document, actor, at);
  return changed;
}

function restoreBlock(workspace, meeting, input, actor, at) {
  checkEditEpoch(meeting, input);
  ensure(Number.isSafeInteger(input.expectedRevision) && input.expectedRevision >= 0
    && Number.isSafeInteger(input.fromRevision) && input.fromRevision >= 0, '區塊版本格式不正確。');
  const current = findBlock(meeting, input.blockId);
  const source = historyFor(meeting, current).find(({ revision }) => revision === input.fromRevision);
  ensure(source, '找不到可還原的區塊版本。', 404);
  const next = reviseBlock(current, source.block, input.expectedRevision, workspace.revision + 1);
  if (next === current) return false;
  const document = { ...meeting.document, blocks: meeting.document.blocks.map((block) => block === current ? next : block) };
  commitDocument(meeting, document, actor, at, source.revision);
  return true;
}

function reviewSummary(review, now) {
  return review.roster.map((member) => {
    const response = review.responses.findLast(({ memberId }) => memberId === member.id);
    return response?.decision ?? (now >= Date.parse(review.deadline) ? 'expired' : 'pending');
  });
}

function createMeeting(workspace, actor, input) {
  const space = findSpace(workspace, actor, input.spaceId);
  const title = requiredText(input.title, 120, '請輸入會議名稱。');
  const carriedTaskIds = input.carry ? workspace.tasks.filter(({ status, spaceId }) => spaceId === space.id && status !== 'closed').map(({ id }) => id) : [];
  workspace.meetings.unshift({
    id: randomUUID(), spaceId: space.id, hostId: actor.id, recorderId: actor.id,
    participantIds: space.memberIds.filter((id) => activeMember(workspace, id)),
    phase: 'preparation', preparation: null, reviews: [], final: null,
    document: { title, date: date(input.date), carriedTaskIds, proposals: [], blocks: [
      { id: randomUUID(), type: 'heading', text: '一、會議議程' },
      { id: randomUUID(), type: 'text', text: '' },
    ] },
  });
}

function createSpace(workspace, actor, input) {
  const name = requiredText(input.name, 80, '請輸入會議空間名稱。');
  workspace.spaces.push({ id: randomUUID(), name, ownerId: actor.id, memberIds: [actor.id], folder: '', reviewHours: 24 });
}

function manageSpace(workspace, actor, id) {
  const space = findSpace(workspace, actor, id);
  ensure(space.ownerId === actor.id, '只有空間管理者可以變更設定與成員。', 403);
  return space;
}

function saveSettings(workspace, actor, input) {
  const space = manageSpace(workspace, actor, input.spaceId);
  const folder = string(input.folder, 80).trim();
  ensure(!folder || /^demo-[a-z0-9-]{1,72}$/i.test(folder), '模擬資料夾代號請使用 demo- 開頭的英數字。');
  ensure(Number.isInteger(input.reviewHours) && input.reviewHours >= 1 && input.reviewHours <= 720, '確認期限請填寫 1 至 720 小時。');
  Object.assign(space, { folder, reviewHours: input.reviewHours });
}

function saveSpaceMember(workspace, actor, input) {
  const space = manageSpace(workspace, actor, input.spaceId);
  if (input.memberId) {
    ensure(input.memberId !== space.ownerId && space.memberIds.includes(input.memberId), '無法移除這個空間成員。');
    space.memberIds = space.memberIds.filter((id) => id !== input.memberId);
    return;
  }
  const email = string(input.email, 160).trim().toLowerCase();
  const member = workspace.members.find((item) => item.active && item.email === email);
  ensure(member, '找不到有效的模擬帳號。');
  if (!space.memberIds.includes(member.id)) space.memberIds.push(member.id);
}

function saveMember(workspace, actor, input) {
  ensure(actor.admin, '只有模擬管理者可調整成員。', 403);
  if (input.memberId) {
    const member = workspace.members.find(({ id }) => id === input.memberId);
    ensure(member && member.id !== actor.id && typeof input.active === 'boolean', '無法變更這個模擬帳號。');
    member.active = input.active;
    return;
  }
  const email = string(input.email, 160).trim().toLowerCase();
  ensure(/^[a-z0-9._%+-]+@[a-z0-9.-]+\.(test|invalid|example)$/.test(email), '模擬電子郵件請使用 .test、.invalid 或 .example。');
  ensure(!workspace.members.some((item) => item.email === email), '這個模擬帳號已存在。');
  workspace.members.push({ id: randomUUID(), name: requiredText(input.name, 64, '請輸入模擬姓名。'), email, admin: false, active: true });
}

function updateTracking(workspace, actor, input, at) {
  const task = workspace.tasks.find(({ id, spaceId }) => id === input.taskId && visibleSpace(workspace, actor, spaceId));
  ensure(task && workspace.meetings.some(({ id, spaceId }) => id === task.meetingId && spaceId === task.spaceId), '找不到追蹤事項。', 404);
  if (task.status === 'closed' && input.status === 'closed') return;
  ensure(['open', 'progress', 'closed'].includes(input.status), '追蹤狀態不正確。');
  const note = requiredText(input.note, 2000, '請輸入進度或結案說明。');
  task.status = input.status;
  task.updates.push({ actorId: actor.id, at, note, status: input.status });
}

function applyMeetingAction(workspace, actor, input, now, at) {
  const meeting = findMeeting(workspace, actor, input.meetingId);
  const space = findSpace(workspace, actor, meeting.spaceId);
  requireParticipant(meeting, actor);
  switch (input.action) {
    case 'saveDocument':
      ensure(['preparation', 'minutes'].includes(meeting.phase), '這個版本已凍結，請先退回編輯。', 409);
      commitDocument(meeting, cleanDocument(input.document, meeting, space, workspace), actor, at);
      break;
    case 'saveBlocks':
    case 'restoreBlock':
      ensure(['preparation', 'minutes'].includes(meeting.phase), '這個版本已凍結，請查看最新版本。', 409);
      return input.action === 'saveBlocks' ? saveBlocks(workspace, meeting, input, actor, at) : restoreBlock(workspace, meeting, input, actor, at);
    case 'startMeeting':
      requireOfficer(meeting, actor);
      ensure(meeting.phase === 'preparation', '會議已開始。', 409);
      meeting.preparation = structuredClone(meeting.document);
      meeting.phase = 'minutes';
      meeting.editEpoch = (meeting.editEpoch ?? 0) + 1;
      break;
    case 'submitReview': {
      ensure(actor.id === meeting.recorderId, '只有紀錄者可送審。', 403);
      ensure(meeting.phase === 'minutes', '請先完成會議紀錄。', 409);
      const rosterIds = [...new Set(list(input.reviewerIds, 30))];
      const roster = rosterIds.map((id) => activeMember(workspace, id));
      ensure(roster.length && roster.every((member) => member && space.memberIds.includes(member.id)
        && meeting.participantIds.includes(member.id)), '請選擇仍具資格的本場與會者。');
      const due = Date.parse(input.deadline);
      ensure(Number.isFinite(due) && due > now, '確認期限須晚於現在。');
      meeting.reviews.push({
        number: meeting.reviews.length + 1, document: structuredClone(meeting.document),
        roster: roster.map(({ id, name }) => ({ id, name })),
        deadline: new Date(due).toISOString(), responses: [],
      });
      meeting.phase = 'review';
      meeting.editEpoch = (meeting.editEpoch ?? 0) + 1;
      break;
    }
    case 'respond': {
      const review = meeting.reviews.at(-1);
      ensure(meeting.phase === 'review' && review?.number === input.reviewNumber, '這個送審版本已停止收件。', 409);
      ensure(review.roster.some(({ id }) => id === actor.id), '你不在這個版本的確認名單。', 403);
      ensure(now < Date.parse(review.deadline), '確認期限已到。', 409);
      ensure(['confirmed', 'correction'].includes(input.decision), '回覆類型不正確。');
      const note = input.decision === 'correction' ? requiredText(input.note, 2000, '請填寫修正意見。') : '';
      review.responses.push({ memberId: actor.id, decision: input.decision, note, at });
      break;
    }
    case 'returnToMinutes':
      requireOfficer(meeting, actor);
      ensure(meeting.phase === 'review', '目前沒有可退回的送審版本。', 409);
      meeting.reviews.at(-1).returnedAt = at;
      meeting.phase = 'minutes';
      break;
    case 'finalize': {
      requireOfficer(meeting, actor);
      if (meeting.phase === 'final') break;
      const review = meeting.reviews.at(-1);
      ensure(meeting.phase === 'review' && review?.number === input.reviewNumber, '請使用目前的送審版次。', 409);
      ensure(review.roster.every(({ id }) => space.memberIds.includes(id) && activeMember(workspace, id)),
        '確認名單有成員已停用或移出空間，請退回編輯並重新送審。', 409);
      const outcomes = reviewSummary(review, now);
      ensure(outcomes.every((status) => ['confirmed', 'expired'].includes(status)), '仍有待確認或修正意見，暫時無法定稿。', 409);
      const recordedIds = new Set([meeting.hostId, meeting.recorderId, actor.id, ...review.document.proposals.flatMap(({ ownerIds }) => ownerIds)]);
      const names = Object.fromEntries(workspace.members.filter(({ id }) => recordedIds.has(id)).map(({ id, name }) => [id, name]));
      meeting.final = { reviewNumber: review.number, at, actorId: actor.id, outcomes, names };
      meeting.phase = 'final';
      for (const proposal of review.document.proposals) {
        workspace.tasks.push({ ...proposal, proposalId: proposal.id, id: `TK-${String(workspace.nextTaskNumber++).padStart(3, '0')}`,
          meetingId: meeting.id, spaceId: space.id, reviewNumber: review.number, status: 'open', updates: [] });
      }
      break;
    }
    default:
      throw new WorkspaceError('這項操作不受支援。');
  }
}

export function applyWorkspaceAction(workspace, actorId, input, now = Date.now()) {
  const actor = getActor(workspace, actorId);
  ensure(input && typeof input === 'object', '請提供操作內容。');
  if (!['saveBlocks', 'restoreBlock'].includes(input.action)) ensure(input.revision === workspace.revision, '資料已更新，請重新載入最新版本。', 409);
  const next = structuredClone(workspace);
  const at = new Date(now).toISOString();
  switch (input.action) {
    case 'createSpace': createSpace(next, actor, input); break;
    case 'createMeeting': createMeeting(next, actor, input); break;
    case 'saveSettings': saveSettings(next, actor, input); break;
    case 'saveMember': saveMember(next, actor, input); break;
    case 'saveSpaceMember': saveSpaceMember(next, actor, input); break;
    case 'updateTracking': updateTracking(next, actor, input, at); break;
    default:
      if (applyMeetingAction(next, actor, input, now, at) === false) return workspace;
  }
  next.revision += 1;
  return next;
}
