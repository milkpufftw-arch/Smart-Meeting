const content = document.querySelector('#content');
const navigation = document.querySelector('#navigation');
const sidebar = document.querySelector('.sidebar');
const topbar = document.querySelector('.topbar');
const spacePicker = document.querySelector('#space');
const accountName = document.querySelector('#account-name');
const signout = document.querySelector('#signout');
const dialog = document.querySelector('#dialog');
const notice = document.querySelector('#notice');

const sections = [
  ['home', '⌂', '我的首頁'], ['meetings', '▤', '會議空間'], ['tracking', '✓', '追蹤事項'],
  ['history', '◷', '歷史紀錄'], ['settings', '⚙', '系統設定'],
];
const phases = { preparation: '會前準備', minutes: '會議紀錄', review: '待確認', final: '已定稿' };
const taskStates = { open: '待追蹤', progress: '追蹤中', closed: '已結案' };
const reviewStates = { pending: '待回覆', confirmed: '已確認', correction: '要求修正', expired: '逾期視為同意' };
const icons = { heading: 'H', text: '¶', table: '▦' };
const dateTime = new Intl.DateTimeFormat('zh-TW', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Taipei' });
const taipeiDate = new Intl.DateTimeFormat('en-CA', {
  year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: 'Asia/Taipei',
});

let workspace;
let documentDraft;
let draftBase;
let conflicted = false;
let retainedDraft;
let dirty = false;
let busy = false;
let stage;
let selectedMeeting;
let actorId;
let activeSpaceId;
let noticeTimer;
let deadlineTimer;
let lastRoute = readRoute();
let auth;

function readRoute() { return location.hash.slice(1) || 'home'; }

const h = (value = '') => String(value).replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
const currentActor = () => workspace.members.find((member) => member.id === workspace.actorId);
const currentSpace = () => workspace.spaces.find(({ id }) => id === activeSpaceId);
const spaceMeetings = () => workspace.meetings.filter(({ spaceId }) => spaceId === activeSpaceId);
const spaceTasks = () => workspace.tasks.filter(({ spaceId }) => spaceId === activeSpaceId);
const memberName = (id) => workspace.members.find((member) => member.id === id)?.name ?? '未知成員';
const statusPill = (phase) => `<span class="pill pill-${phase}">${h(phases[phase])}</span>`;
const button = (label, action, options = '') => `<button type="button" ${options} data-action="${action}">${label}</button>`;
const dateLabel = (value) => value.replaceAll('-', ' / ');
const formattedDateTime = (value) => dateTime.format(new Date(value));
const meetingUrl = (id) => `#meeting/${encodeURIComponent(id)}`;
const reviewUrl = (id, number) => `#review/${encodeURIComponent(id)}/${number}`;
const finalUrl = (id, number) => `#final/${encodeURIComponent(id)}/${number}`;
const printUrl = (id) => `#print/${encodeURIComponent(id)}`;
const finalApi = (id) => `/api/meetings/${encodeURIComponent(id)}/final`;

function say(message, kind = 'success') {
  clearTimeout(noticeTimer);
  const modalNotice = dialog.open ? dialog.querySelector('.modal-error') : null;
  if (modalNotice && kind === 'error') {
    modalNotice.textContent = message;
    return;
  }
  notice.className = `notice ${kind}`;
  notice.textContent = message;
  noticeTimer = setTimeout(() => { notice.className = ''; notice.textContent = ''; }, 5400);
}

function request(path, body) {
  return fetch(path, {
    method: body ? 'POST' : 'GET',
    headers: { ...(actorId && { 'X-Expected-Actor': actorId }), ...(body && { 'Content-Type': 'application/json' }) },
    body: body && JSON.stringify(body),
  });
}

async function api(path, body) {
  const response = await request(path, body);
  const result = await response.json();
  if (!response.ok) {
    if (response.status === 401 && actorId) showSignIn(result.message);
    throw Object.assign(new Error(result.message), { status: response.status });
  }
  return result;
}

function enter(next) {
  workspace = next;
  actorId = next.actorId;
  activeSpaceId = sessionStorage.getItem(`smart-meeting-space-${actorId}`);
  lastRoute = readRoute();
  sidebar.hidden = false;
  topbar.hidden = false;
  document.body.classList.remove('sign-in');
  render();
}

function showSignIn(message = '') {
  clearTimeout(deadlineTimer);
  clearTimeout(noticeTimer);
  notice.className = '';
  notice.textContent = '';
  if (dialog.open) dialog.close();
  dialog.replaceChildren();
  clearDraft();
  workspace = actorId = activeSpaceId = undefined;
  navigation.replaceChildren();
  spacePicker.replaceChildren();
  accountName.textContent = '';
  sidebar.hidden = topbar.hidden = true;
  document.body.classList.remove('print-mode');
  document.body.classList.add('sign-in');
  if (auth?.mode !== 'mock') {
    document.title = 'Google 登入｜智慧會議';
    const url = new URL('/auth/google', location.origin);
    url.searchParams.set('returnTo', readRoute());
    content.innerHTML = `<section class="sign-in-panel panel">
      <div class="sign-in-title"><span class="brand-mark" aria-hidden="true"><i></i><i></i><i></i></span><h1>智慧會議</h1></div>
      <p>私人測試版。使用指定的 Google 帳號驗證身分，進入合成資料的會議空間。</p>
      <p class="signin-error" role="alert">${h(message)}</p>
      ${auth?.ready ? `<a class="primary google-sign-in" href="${h(url.pathname + url.search)}">使用 Google 登入</a>`
        : '<p role="status">Google 登入尚待設定。</p>'}
      </section>`;
    return;
  }
  document.title = '模擬登入｜智慧會議';
  content.innerHTML = `<section class="sign-in-panel panel">
    <div class="sign-in-title"><span class="brand-mark" aria-hidden="true"><i></i><i></i><i></i></span><h1>智慧會議</h1></div>
    <p>使用測試帳號登入，查看你有權限的會議空間。</p>
    <form id="signin-form">
      <label>模擬帳號<input name="email" type="email" maxlength="160" placeholder="xiaoan@example.test" required></label>
      <label>模擬登入碼<input name="code" type="password" maxlength="180" placeholder="demo-xiaoan" required></label>
      <p class="signin-error" role="alert">${h(message)}</p>
      <button type="submit" class="primary">登入</button>
    </form>
    <details class="sign-in-examples"><summary>查看測試帳號</summary>
      <dl><div><dt>陳小安</dt><dd>xiaoan@example.test</dd></div><div><dt>林宇承</dt><dd>yucheng@example.test</dd></div><div><dt>許怡庭</dt><dd>yiting@example.test</dd></div></dl>
      <p>登入碼是 <code>demo-</code> 加上帳號中 <code>@</code> 前的名稱。</p>
    </details></section>`;
}

function lockWorkspace(locked) {
  busy = locked;
  content.inert = locked;
  signout.disabled = locked;
  spacePicker.disabled = locked || !workspace?.spaces.length;
}

async function act(action, input = {}, onError = (error) => say(error.message, 'error')) {
  if (busy) return false;
  lockWorkspace(true);
  try {
    workspace = await api('/api/action', { action, ...input, revision: workspace.revision });
    return true;
  } catch (error) {
    if (workspace) onError(error);
    return false;
  } finally {
    lockWorkspace(false);
  }
}

function go(destination) {
  if (readRoute() === destination) render();
  else location.hash = destination;
}

function choiceDate(value) {
  const parts = Object.fromEntries(taipeiDate.formatToParts(value).map(({ type, value }) => [type, value]));
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}`;
}

function actorOptions(memberIds, checked = []) {
  const allowed = new Set(currentSpace()?.memberIds);
  return workspace.members.filter((member) => allowed.has(member.id) && memberIds.includes(member.id) && member.active)
    .map(({ id, name }) => `<label class="choice"><input type="checkbox" name="member" value="${h(id)}" ${checked.includes(id) ? 'checked' : ''}>${h(name)}</label>`).join('');
}

function navigationHtml(active) {
  return sections.map(([id, icon, label]) => `<a class="nav-item${id === active ? ' current' : ''}" ${id === active ? 'aria-current="page"' : ''} href="#${id}"><span aria-hidden="true">${icon}</span>${label}</a>`).join('');
}

function pageHead(title, subtitle, action = '') {
  return `<header class="page-heading"><div><h1>${h(title)}</h1><p>${h(subtitle)}</p></div>${action}</header>`;
}

function meetingList(items) {
  if (!items.length) return '<div class="empty">目前沒有符合的會議。</div>';
  return `<div class="meeting-list">${items.map((item) => `<a class="meeting-row" href="${meetingUrl(item.id)}">
    <span class="date-block"><strong>${h(item.document.date.slice(8))}</strong><small>${h(Number(item.document.date.slice(5, 7)))} 月</small></span>
    <span class="meeting-row-info"><strong>${h(item.document.title)}</strong><small>${h(memberName(item.recorderId))} · 紀錄者</small></span>
    ${statusPill(item.phase)}<span class="arrow" aria-hidden="true">›</span></a>`).join('')}</div>`;
}

function renderHome() {
  const meetings = spaceMeetings();
  const open = meetings.filter(({ phase }) => phase !== 'final');
  const taskCount = spaceTasks().filter(({ status }) => status !== 'closed').length;
  return `${pageHead('我的首頁', '在同一份會議文件完成會前準備、共同紀錄與確認。', button('＋ 建立會議', 'new-meeting', 'class="primary"'))}
    <div class="stat-grid">
      <a href="#meetings" class="stat"><small>進行中的會議</small><strong>${open.length}</strong></a>
      <a href="#tracking" class="stat"><small>未結案追蹤</small><strong>${taskCount}</strong></a>
      <a href="#history" class="stat"><small>已定稿紀錄</small><strong>${meetings.length - open.length}</strong></a>
    </div>
    <section class="panel"><div class="panel-head"><h2>最近會議</h2><a href="#meetings">查看全部</a></div>${meetingList(meetings.slice(0, 6))}</section>`;
}

function renderMeetings() {
  const meetings = spaceMeetings();
  const actions = `<div class="actions">${button('＋ 建立空間', 'new-space', 'class="secondary"')}${button('＋ 建立會議', 'new-meeting', 'class="primary"')}</div>`;
  return `${pageHead(currentSpace().name, '查看這個空間的會議與工作文件。', actions)}
    <section class="panel"><div class="panel-head"><h2>所有會議</h2><span class="muted">${meetings.length} 場</span></div>${meetingList(meetings)}</section>`;
}

function editorToolbar() {
  return `<div class="editor-toolbar" aria-label="新增議程內容">
    ${button('<span aria-hidden="true">H</span> 標題', 'add-heading', 'class="tool-button"')}
    ${button('<span aria-hidden="true">¶</span> 文字', 'add-text', 'class="tool-button"')}
    ${button('<span aria-hidden="true">▦</span> 表格', 'add-table', 'class="tool-button"')}
    ${button('貼上表格', 'paste-table', 'class="tool-button"')}
    </div>`;
}

function blockTools(index) {
  const last = documentDraft.blocks.length - 1;
  const { id } = documentDraft.blocks[index];
  return `<div class="block-tools">
    ${id ? button('歷程', 'block-history', `class="icon-button block-history" aria-label="區塊 ${index + 1} 修改歷程" data-block-id="${h(id)}"`) : ''}
    ${index > 0 ? button('↑', 'move-up', 'class="icon-button" aria-label="往上移"') : ''}
    ${index < last ? button('↓', 'move-down', 'class="icon-button" aria-label="往下移"') : ''}
    ${button('×', 'remove-block', 'class="icon-button danger" aria-label="刪除這個內容區塊"')}
    </div>`;
}

function tableHtml(block, index, editable) {
  return `${editable ? `<input class="table-caption field-inline" aria-label="表格名稱" data-caption value="${h(block.caption)}" placeholder="表格名稱（選填）">` : block.caption ? `<h3 class="table-caption">${h(block.caption)}</h3>` : ''}
    <div class="table-scroll"><table class="document-table" aria-label="${h(block.caption || '會議表格')}">
      ${block.cells.map((row, rowIndex) => {
        const tag = rowIndex ? 'td' : 'th';
        return `<tr>${row.map((cell, col) => `<${tag}${rowIndex ? '' : ' scope="col"'}>${editable
          ? `<textarea rows="1" data-cell="${rowIndex}:${col}" aria-label="表格 ${index + 1} 第 ${rowIndex + 1} 列第 ${col + 1} 欄" maxlength="2000">${h(cell)}</textarea>`
          : h(cell)}</${tag}>`).join('')}</tr>`;
      }).join('')}</table></div>
    ${editable ? `<div class="table-tools">
      ${button('＋ 新增列', 'add-row', block.cells.length >= 30 ? 'disabled' : '')}
      ${button('＋ 新增欄', 'add-column', block.cells[0].length >= 10 ? 'disabled' : '')}
      ${button('刪除列／欄', 'remove-table-axis', 'class="subtle"')}
    </div>` : ''}`;
}

function blocksHtml(blocks, editable = false, anchors = false) {
  if (!blocks.length) return '<p class="empty">這份文件還沒有內容。</p>';
  return blocks.map((block, index) => {
    let body;
    if (block.type === 'table') body = tableHtml(block, index, editable);
    else if (editable) body = `<textarea rows="1" data-block-text class="document-field ${block.type}" aria-label="${block.type === 'heading' ? '議程標題' : '會議內容'} ${index + 1}" maxlength="12000" placeholder="${block.type === 'heading' ? '輸入議程標題' : '輸入會議內容'}">${h(block.text)}</textarea>`;
    else if (block.type === 'heading') body = `<h2>${h(block.text)}</h2>`;
    else body = `<p class="document-copy">${h(block.text)}</p>`;
    return `<section class="document-block block-${block.type}" ${anchors ? `id="block-${index}"` : ''} data-block="${index}">
      ${editable ? `<div class="block-marker" aria-hidden="true">${icons[block.type]}</div>${blockTools(index)}` : ''}<div class="block-body">${body}</div></section>`;
  }).join('');
}

function proposalsHtml(doc, editable) {
  const proposals = doc.proposals.map((item, index) => `<div class="proposal" data-proposal="${index}">
    ${editable ? `<label class="proposal-title"><span class="sr-only">事項名稱 ${index + 1}</span><input data-proposal-title maxlength="160" value="${h(item.title)}" placeholder="輸入追蹤事項"></label>` : `<strong>${h(item.title)}</strong>`}
    <div class="proposal-meta">
      ${editable ? button(h(item.ownerIds.map(memberName).join('、') || '選擇負責人'), 'proposal-owners', 'class="link-button"') : h(item.ownerIds.map(memberName).join('、') || '負責人待定')}
      ${editable ? `<input data-due type="date" aria-label="事項 ${index + 1} 的期限" value="${h(item.due)}">` : `<span>${h(item.due || '無期限')}</span>`}
      ${editable ? button('×', 'remove-proposal', 'class="icon-button danger" aria-label="刪除追蹤草稿"') : ''}
    </div></div>`).join('');
  if (!editable && !doc.proposals.length) return '';
  return `<section class="proposals"><div class="section-head"><h2>${editable ? '待定稿追蹤' : '追蹤事項'}</h2>
    ${editable ? button('＋ 新增事項', 'add-proposal', 'class="link-button"') : ''}</div>
    ${proposals || '<p class="muted">這場會議尚未列入追蹤事項。</p>'}</section>`;
}

function getReviewRows(review, final = null) {
  return review.roster.map((member, index) => {
    const response = review.responses.findLast(({ memberId }) => memberId === member.id);
    const status = final?.outcomes[index] ?? response?.decision ?? (!review.returnedAt && Date.now() >= Date.parse(review.deadline) ? 'expired' : 'pending');
    return { ...member, status, response };
  });
}

function isCurrentReview(meeting, review) {
  return review && meeting.phase === 'review' && !review.returnedAt && meeting.reviews.at(-1)?.number === review.number;
}

function renderAtDeadline(review) {
  const wait = Date.parse(review.deadline) - Date.now();
  if (wait > 0) deadlineTimer = setTimeout(render, Math.min(wait + 10, 2147483647));
}

function reviewPanel(meeting, review, final) {
  if (!review) return '<div class="empty">會議紀錄送審後，確認名單與回覆會顯示在這裡。</div>';
  const rows = getReviewRows(review, final);
  const canRespond = !final && isCurrentReview(meeting, review) && review.roster.some(({ id }) => id === actorId) && Date.now() < Date.parse(review.deadline);
  return `<section class="review-panel"><div class="section-head"><h2>${final ? '定稿確認紀錄' : '本版確認名單'}</h2><span class="pill pill-review">第 ${review.number} 版${review.returnedAt ? ' · 已退回' : ''}</span></div>
    <p class="muted">確認截止 ${h(formattedDateTime(review.deadline))}（台北時間）</p>
    <ul class="review-list">${rows.map(({ name, status, response }) => `<li><span>${h(name)}</span><span class="review-state ${status}">${reviewStates[status]}</span>${response?.note ? `<p>${h(response.note)}</p>` : ''}</li>`).join('')}</ul>
    ${canRespond ? `<div class="actions">${button('確認本版', 'confirm-review', `class="primary" data-review="${review.number}"`)}${button('提出修正', 'request-correction', `class="secondary" data-review="${review.number}"`)}</div>` : ''}
    </section>`;
}

function meetsRole(meeting) {
  const participant = meeting.participantIds.includes(actorId);
  return { participant, recorder: meeting.recorderId === actorId, officer: [meeting.hostId, meeting.recorderId].includes(actorId) };
}

function meetingAside(meeting, doc) {
  const headings = doc.blocks.flatMap((block, index) => block.type === 'heading' && block.text.trim() ? [[block.text, index]] : []);
  const tasks = spaceTasks();
  const related = doc.carriedTaskIds.map((id) => tasks.find((item) => item.id === id)).filter(Boolean);
  return `<aside class="meeting-aside">
    <section class="aside-card"><h2>會議資料</h2><dl>
      <div><dt>日期</dt><dd>${h(dateLabel(doc.date))}</dd></div>
      <div><dt>主持人</dt><dd>${h(memberName(meeting.hostId))}</dd></div>
      <div><dt>紀錄者</dt><dd>${h(memberName(meeting.recorderId))}</dd></div>
      <div><dt>與會者</dt><dd>${h(meeting.participantIds.map(memberName).join('、'))}</dd></div>
    </dl></section>
    ${headings.length ? `<section class="aside-card"><h2>議程大綱</h2><div class="outline">${headings.map(([title, index]) => button(h(title), 'scroll-block', `data-index="${index}"`)).join('')}</div></section>` : ''}
    ${related.length ? `<section class="aside-card"><h2>前次追蹤</h2><ul class="carried-list">${related.map((task) => `<li><a href="#tracking/${h(task.id)}">${h(task.title)}</a><small>${h(task.id)} · ${taskStates[task.status]}</small></li>`).join('')}</ul></section>` : ''}
    ${meeting.reviews.length > 1 ? `<section class="aside-card"><h2>送審歷程</h2><div class="outline">${meeting.reviews.map(({ number }) => button(`第 ${number} 版`, 'show-review', `data-version="${number}"`)).join('')}</div></section>` : ''}
  </aside>`;
}

function finalDocumentActions(meeting) {
  const { participant, officer } = meetsRole(meeting);
  return `${participant && officer ? button('定稿通知', 'final-notification', 'class="secondary"') : ''}
    <a class="secondary" href="${printUrl(meeting.id)}">列印／存成 PDF</a>
    ${button('下載 Word', 'download-word', `class="primary" data-meeting="${h(meeting.id)}"`)}`;
}

function renderVersionLink(meeting, version, finalOnly) {
  const review = /^[1-9]\d{0,8}$/.test(version) ? meeting.reviews.find(({ number }) => number === Number(version)) : undefined;
  const back = `<a href="${meetingUrl(meeting.id)}" class="back-link">‹ 回會議紀錄</a>`;
  const final = review && meeting.phase === 'final' && meeting.final?.reviewNumber === review.number ? meeting.final : null;
  if (finalOnly && !final) return `${back}<p class="empty">找不到這個定稿版本。</p>`;
  if (!review) return `${back}<p class="empty">找不到這個送審版本。</p>`;
  loadMeetingDraft(meeting);
  let message = '本版已停止收件。';
  if (final) message = '本版已正式定稿。';
  else if (isCurrentReview(meeting, review)) {
    renderAtDeadline(review);
    if (Date.now() >= Date.parse(review.deadline)) message = '本版回覆期限已到，待主持人或紀錄者定稿。';
    else if (review.roster.some(({ id }) => id === actorId)) message = '請在截止前確認本版或提出修正。';
    else message = '你可以閱讀本版。本版回覆由確認名單內的成員提交。';
  }
  const { document } = review;
  const actions = finalOnly ? `<div class="actions">${finalDocumentActions(meeting)}</div>` : '';
  const recordHeading = finalOnly ? `<div class="doc-heading"><h2>正式會議紀錄</h2><p class="muted">定稿時間 ${h(formattedDateTime(final.at))}（台北時間）</p></div>` : '';
  return `${back}${pageHead(document.title, `第 ${review.number} 版 · ${message}`, actions)}
    <article class="document-panel">${recordHeading}<div class="document-body">${blocksHtml(document.blocks)}${proposalsHtml(document, false)}</div>
    ${reviewPanel(meeting, review, final)}</article>`;
}

function renderMeeting(meeting) {
  if (selectedMeeting !== meeting.id) {
    clearDraft();
    loadMeetingDraft(meeting);
  }
  const { participant, recorder, officer } = meetsRole(meeting);
  const currentReview = meeting.final ? meeting.reviews.find(({ number }) => number === meeting.final.reviewNumber) : meeting.reviews.at(-1);
  const review = stage === 'review' ? currentReview : null;
  if (isCurrentReview(meeting, review)) renderAtDeadline(review);
  const doc = review?.document ?? (stage === 'preparation' && meeting.preparation ? meeting.preparation : documentDraft);
  const editable = participant && stage === meeting.phase && ['preparation', 'minutes'].includes(stage);
  const actions = [
    meeting.phase !== 'final' ? button('更新檢視', 'refresh-meeting', 'class="secondary"') : '',
    editable ? button('儲存', 'save-meeting', 'class="secondary"') : '',
    stage === 'preparation' && meeting.phase === 'preparation' && officer ? button('開始會議', 'start-meeting', 'class="primary"') : '',
    stage === 'minutes' && meeting.phase === 'minutes' && recorder ? button('送審確認', 'submit-review', 'class="primary"') : '',
    recorder && isCurrentReview(meeting, review) && Date.now() < Date.parse(review.deadline)
      ? button('送審通知', 'review-notification', 'class="secondary"') : '',
    stage === 'review' && meeting.phase === 'review' && officer ? button('退回編輯', 'return-minutes', 'class="secondary"') : '',
    stage === 'review' && meeting.phase === 'review' && officer && review ? button('正式定稿', 'finalize', 'class="primary"') : '',
    stage === 'review' && meeting.phase === 'final' && meeting.final && review ? finalDocumentActions(meeting) : '',
  ].join('');
  const steps = [['preparation', '會前準備'], ['minutes', '會議紀錄'], ['review', '確認定稿']];
  const stageIndex = steps.findIndex(([id]) => id === stage);
  const available = stageIndex >= 0 && (stage !== 'review' || review);
  return `<a href="#meetings" class="back-link">‹ 會議空間</a>
    <header class="editor-heading"><div>${statusPill(meeting.phase)}<h1>${h(documentDraft.title)}</h1><p>${h(dateLabel(documentDraft.date))} <span aria-hidden="true">·</span> ${h(memberName(meeting.recorderId))} · 紀錄者</p></div><div class="actions">${actions}</div></header>
    <nav class="stage-tabs" aria-label="會議階段">${steps.map(([id, name], index) => `<button type="button" data-action="stage" data-stage="${id}" class="stage-tab${id === stage ? ' selected' : ''}" ${id === stage ? 'aria-current="step"' : ''}><span aria-hidden="true">${index + 1}</span>${name}</button>`).join('')}</nav>
    <div class="meeting-layout"><article class="document-panel">
      <div class="doc-heading"><div><h2>${stage === 'review' ? (meeting.final ? '正式會議紀錄' : '送審文件') : '工作文件'}</h2><span id="save-state" class="muted" aria-live="polite">${editable ? saveLabel() : (review ? `第 ${review.number} 版 · 唯讀` : '唯讀檢視')}</span></div>${editable ? editorToolbar() : ''}</div>
      <div id="draft-conflict" class="draft-message" ${conflicted ? '' : 'hidden'}><p>草稿保留在這個分頁。請比對最新版本後，再將所需內容貼回工作文件。</p>${button('比對最新版本', 'refresh-meeting', 'class="secondary"')}</div>
      ${retainedDraft ? `<div class="draft-message"><p>已載入最新版本。離開這場會議或重新整理前，仍可取回剛才的草稿內容。</p>${button('查看保留草稿', 'show-retained-draft', 'class="secondary"')}</div>` : ''}
      ${editable ? `<div class="document-meta"><label>會議名稱<input data-document-title value="${h(doc.title)}" maxlength="120"></label><label>會議日期<input type="date" data-document-date value="${h(doc.date)}"></label></div>` : ''}
      ${available ? `<div class="document-body">${blocksHtml(doc.blocks, editable, true)}${proposalsHtml(doc, editable)}</div>` : ''}
      ${stage === 'review' ? reviewPanel(meeting, review, meeting.final) : ''}
    </article>${meetingAside(meeting, doc)}</div>`;
}

function renderTracking(id) {
  const tasks = spaceTasks();
  const selected = tasks.find((task) => task.id === id);
  const cards = tasks.map((task) => `<a href="#tracking/${h(task.id)}" class="task-card${id === task.id ? ' selected' : ''}">
    <span class="task-card-top"><small>${h(task.id)}</small><span class="pill pill-${task.status}">${taskStates[task.status]}</span></span>
    <strong>${h(task.title)}</strong><small>${h(task.ownerIds.map(memberName).join('、') || '負責人待定')} · ${h(task.due || '無期限')}</small></a>`).join('');
  const details = selected ? `<section class="panel task-details"><div class="panel-head"><h2>${h(selected.title)}</h2><span class="pill pill-${selected.status}">${taskStates[selected.status]}</span></div>
    <div class="task-inner"><p class="muted">${h(selected.id)} · ${h(selected.ownerIds.map(memberName).join('、') || '負責人待定')} · ${h(selected.due || '無期限')}</p>
      <a href="${meetingUrl(selected.meetingId)}">查看來源會議 · 第 ${selected.reviewNumber} 版</a>
      <h3>更新紀錄</h3><ul class="activity">${selected.updates.slice().reverse().map((update) => `<li><strong>${h(memberName(update.actorId))}</strong> <small>${h(formattedDateTime(update.at))} · ${taskStates[update.status]}</small><p>${h(update.note)}</p></li>`).join('') || '<li class="muted">尚無進度更新。</li>'}</ul>
      ${button('新增進度', 'update-task', `class="primary" data-task="${h(selected.id)}"`)}</div></section>`
    : `<div class="empty task-empty">${id ? '找不到這個追蹤事項。' : '選擇一個事項，查看來源會議與更新紀錄。'}</div>`;
  return `${pageHead('追蹤事項', '定稿後的事項會出現在這裡，可沿用原編號帶到下次會議。')}
    <div class="tracking-layout"><div class="task-list">${cards || '<div class="empty">尚無追蹤事項。</div>'}</div>${details}</div>`;
}

function renderHistory() {
  return `${pageHead('歷史紀錄', '查看已凍結的正式會議紀錄與確認版次。')}
    <section class="panel"><div class="panel-head"><h2>已定稿</h2></div>${meetingList(spaceMeetings().filter(({ final }) => final))}</section>`;
}

async function downloadWord(trigger) {
  trigger.disabled = true;
  try {
    const response = await request(`${finalApi(trigger.dataset.meeting)}.docx`);
    if (!response.ok) {
      const { message } = await response.json();
      if (response.status === 401) return showSignIn(message);
      throw new Error(message);
    }
    const filename = /filename\*=UTF-8''([^;]+)/i.exec(response.headers.get('Content-Disposition') || '')?.[1];
    const url = URL.createObjectURL(await response.blob());
    const link = document.createElement('a');
    link.href = url;
    link.download = filename ? decodeURIComponent(filename) : 'meeting-record.docx';
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    say('已下載定稿 Word。');
  } catch (error) {
    say(error.message, 'error');
  } finally {
    trigger.disabled = false;
  }
}

function printTable(headers, rows) {
  return `<table class="print-table"><thead><tr>${headers.map((label) => `<th scope="col">${h(label)}</th>`).join('')}</tr></thead>
    <tbody>${rows.map((row) => `<tr>${row.map((text) => `<td>${h(text)}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
}

async function renderPrint(id) {
  const requested = readRoute();
  const printingActor = actorId;
  const stillCurrent = () => requested === readRoute() && printingActor === actorId;
  content.innerHTML = '<p class="loading" role="status">讀取凍結的正式版本…</p>';
  try {
    const record = await api(finalApi(id));
    if (!stillCurrent()) return;
    document.title = `${record.title}－第 ${record.version} 版`;
    const terms = [['會議日期', dateLabel(record.date)], ['主持人', record.host], ['紀錄者', record.recorder],
      ['定稿時間', formattedDateTime(record.at)], ['定稿者', record.finalizer]];
    const blocks = record.blocks.map((block) => {
      if (block.type === 'heading') return `<h2>${h(block.text)}</h2>`;
      if (block.type === 'text') return `<p class="print-copy">${h(block.text)}</p>`;
      const [head, ...rows] = block.cells;
      return `${block.caption ? `<h3>${h(block.caption)}</h3>` : ''}${printTable(head, rows)}`;
    }).join('');
    content.innerHTML = `<div class="print-controls"><a href="${meetingUrl(id)}" class="back-link">‹ 回會議紀錄</a><div class="actions">
      ${button('下載 Word', 'download-word', `class="secondary" data-meeting="${h(id)}"`)}${button('列印／存成 PDF', 'print-page', 'class="primary"')}</div></div>
      <article class="print-record"><header class="print-title"><p>正式會議紀錄 · 第 ${record.version} 版</p><h1>${h(record.title)}</h1>
      <dl class="print-meta">${terms.map(([key, value]) => `<div><dt>${key}</dt><dd>${h(value)}</dd></div>`).join('')}</dl></header>
      ${blocks}${record.tracking.length ? `<h2>定稿追蹤事項</h2>${printTable(['編號', '事項', '負責人', '期限'], record.tracking)}` : ''}
      <h2>定稿確認紀錄</h2><p class="print-deadline">確認截止 ${h(formattedDateTime(record.deadline))}（台北時間）</p>${printTable(['確認者', '結果'], record.approvals)}</article>`;
  } catch (error) {
    if (stillCurrent()) content.innerHTML = `<div class="empty">${h(error.message)} <a href="#history">回歷史紀錄</a></div>`;
  }
}

function renderSettings() {
  const space = currentSpace();
  const spaceSettings = space?.ownerId === actorId ? `
    <section class="panel settings-panel"><div class="panel-head"><h2>資料儲存與確認</h2></div><div class="settings-body">
      <form id="settings-form"><label>Drive 資料夾 (模擬代號)<input name="folder" placeholder="demo-meetings" value="${h(space.folder)}"></label>
      <p class="muted">目前使用本機儲存。正式 Drive 資料夾會在 Google 串接驗證後設定。</p>
      <label>預設確認期限（小時）<input name="reviewHours" type="number" min="1" max="720" required value="${space.reviewHours}"></label>
      <button class="primary" type="submit">儲存設定</button></form>
    </div></section>
    <section class="panel settings-panel"><div class="panel-head"><h2>空間成員</h2>${button('＋ 加入成員', 'add-space-member', 'class="secondary"')}</div>
      <div class="settings-body">${workspace.members.filter(({ id }) => space.memberIds.includes(id)).map((member) => `<div class="member-row">
        <strong>${h(member.name)}</strong><span class="muted">${member.id === space.ownerId ? '空間管理者' : member.active ? '成員' : '帳號已停用'}</span>
        ${member.id === space.ownerId ? '' : button('移出', 'remove-space-member', `class="subtle" aria-label="將${h(member.name)}移出空間" data-member="${h(member.id)}"`)}</div>`).join('')}</div>
    </section>` : '';
  const accountSettings = currentActor().admin ? `
    <section class="panel settings-panel"><div class="panel-head"><h2>模擬帳號管理</h2>${button('＋ 新增成員', 'new-member', 'class="secondary"')}</div>
      <div class="settings-body">${workspace.members.map((member) => `<div class="member-row"><div><strong>${h(member.name)}</strong><small>${h(member.email)}</small></div><span class="muted">${member.admin ? '管理者' : '成員'}</span>
      ${member.id !== actorId ? button(member.active ? '停用' : '啟用', 'toggle-member', `class="subtle" data-member="${h(member.id)}"`) : '<span class="muted">目前身分</span>'}</div>`).join('')}</div>
    </section>` : '';
  return `${pageHead('系統設定', space ? `${space.name} · 本機模擬` : '本機模擬')}${spaceSettings}${accountSettings
    || (!spaceSettings ? '<p class="empty">空間設定由該空間的管理者維護。</p>' : '')}`;
}

function fitTextareas() {
  for (const field of content.querySelectorAll('textarea.document-field, .document-table textarea')) {
    field.style.height = 'auto';
    field.style.height = `${Math.min(280, field.scrollHeight + 2)}px`;
  }
}

function render() {
  clearTimeout(deadlineTimer);
  if (!workspace) return;
  const [page, id, version] = readRoute().split('/');
  const active = ['meeting', 'review'].includes(page) ? 'meetings' : ['print', 'final'].includes(page) ? 'history' : page;
  const linkedSpace = ['meeting', 'review', 'final', 'print'].includes(page) ? workspace.meetings.find((meeting) => meeting.id === id)?.spaceId
    : page === 'tracking' && id ? workspace.tasks.find((task) => task.id === id)?.spaceId : undefined;
  selectSpace(linkedSpace || activeSpaceId);
  document.body.classList.toggle('print-mode', page === 'print');
  document.title = '智慧會議｜Smart Meeting';
  navigation.innerHTML = navigationHtml(active);
  spacePicker.innerHTML = workspace.spaces.map(({ id, name }) => `<option value="${h(id)}">${h(name)}</option>`).join('')
    || '<option>尚無可用空間</option>';
  if (activeSpaceId) spacePicker.value = activeSpaceId;
  spacePicker.disabled = busy || !activeSpaceId;
  accountName.textContent = currentActor().name;
  if (page !== 'meeting') clearDraft();
  if (!activeSpaceId && !id && page !== 'settings') {
    content.innerHTML = `${pageHead('會議空間', '目前沒有可使用的空間。你可以建立自己的空間，或請空間管理者加入你的帳號。', button('＋ 建立空間', 'new-space', 'class="primary"'))}`;
    return;
  }
  switch (page) {
    case 'meeting':
    case 'review':
    case 'final': {
      const meeting = workspace.meetings.find((item) => item.id === id);
      if (!meeting) clearDraft();
      if (!meeting) content.innerHTML = '<p class="empty">找不到這場會議。<a href="#meetings">回會議空間</a></p>';
      else content.innerHTML = page === 'meeting' ? renderMeeting(meeting) : renderVersionLink(meeting, version, page === 'final');
      break;
    }
    case 'meetings': content.innerHTML = renderMeetings(); break;
    case 'tracking': content.innerHTML = renderTracking(id); break;
    case 'history': content.innerHTML = renderHistory(); break;
    case 'print': void renderPrint(id); break;
    case 'settings': content.innerHTML = renderSettings(); break;
    default: content.innerHTML = renderHome();
  }
  fitTextareas();
}

function selectSpace(id) {
  activeSpaceId = workspace.spaces.find((space) => space.id === id)?.id ?? workspace.spaces[0]?.id;
  if (activeSpaceId) sessionStorage.setItem(`smart-meeting-space-${actorId}`, activeSpaceId);
  else sessionStorage.removeItem(`smart-meeting-space-${actorId}`);
}

function clearDraft() {
  dirty = false;
  conflicted = false;
  retainedDraft = undefined;
  selectedMeeting = undefined;
  documentDraft = draftBase = undefined;
}

function loadMeetingDraft(meeting) {
  selectedMeeting = meeting.id;
  documentDraft = structuredClone(meeting.document);
  draftBase = meeting.document;
  stage = ['review', 'final'].includes(meeting.phase) ? 'review' : meeting.phase;
  dirty = false;
  conflicted = false;
}

function saveLabel() {
  if (conflicted) return '有版本衝突，草稿尚未儲存';
  return dirty ? '尚未儲存' : '已儲存';
}

function markDirty() {
  dirty = true;
  const saveState = content.querySelector('#save-state');
  if (saveState) saveState.textContent = saveLabel();
}

function changedBlocks() {
  const sameOrder = documentDraft.blocks.length === draftBase.blocks.length
    && documentDraft.blocks.every(({ id, type }, index) => id === draftBase.blocks[index].id && type === draftBase.blocks[index].type);
  if (!sameOrder || documentDraft.title !== draftBase.title || documentDraft.date !== draftBase.date
    || JSON.stringify(documentDraft.proposals) !== JSON.stringify(draftBase.proposals)) return null;
  return documentDraft.blocks.flatMap(({ revision, ...block }, index) => {
    const { revision: expectedRevision = 0, ...before } = draftBase.blocks[index];
    return JSON.stringify(block) === JSON.stringify(before) ? [] : [{ ...block, expectedRevision }];
  });
}

async function saveDraft() {
  if (busy) return false;
  if (!dirty) return true;
  const meeting = workspace.meetings.find(({ id }) => id === selectedMeeting);
  const edits = changedBlocks();
  const saveState = content.querySelector('#save-state');
  if (saveState) saveState.textContent = '儲存中…';
  const onError = (error) => {
    if (error.status === 409) {
      conflicted = true;
      content.querySelector('#draft-conflict')?.removeAttribute('hidden');
    }
    markDirty();
    say(error.status ? error.message : '無法確認是否已儲存。草稿仍在，可以重試。', 'error');
  };
  const saved = edits === null
    ? await act('saveDocument', { meetingId: meeting.id, document: documentDraft }, onError)
    : await act('saveBlocks', { meetingId: meeting.id, editEpoch: meeting.editEpoch ?? 0, blocks: edits }, onError);
  if (!saved) return false;
  draftBase = workspace.meetings.find(({ id }) => id === meeting.id).document;
  documentDraft = structuredClone(draftBase);
  dirty = false;
  conflicted = false;
  return true;
}

function draftContents(doc, ids) {
  if (ids) {
    return ids.map((id) => {
      const block = doc.blocks.find((item) => item.id === id);
      return block ? blocksHtml([block]) : '<p class="muted">這個區塊已移除。</p>';
    }).join('');
  }
  return `<p><strong>${h(doc.title)}</strong> · ${h(doc.date)}</p>${blocksHtml(doc.blocks)}${proposalsHtml(doc, false)}`;
}

async function refreshMeeting(trigger, meetingId) {
  const requested = readRoute();
  const requestingActor = actorId;
  const initialWorkspace = workspace;
  trigger.disabled = true;
  try {
    const latest = await api('/api/workspace');
    if (busy || dialog.open || initialWorkspace !== workspace || requested !== readRoute() || requestingActor !== actorId) return;
    const meeting = latest.meetings.find(({ id }) => id === meetingId);
    if (!meeting) {
      workspace = latest;
      clearDraft();
      render();
      return;
    }
    const useLatest = () => {
      workspace = latest;
      loadMeetingDraft(meeting);
      render();
      return true;
    };
    if (!dirty) {
      useLatest();
      say('已載入最新版本。');
      return;
    }
    const edits = changedBlocks();
    const ids = edits?.length ? edits.map(({ id }) => id) : null;
    openDialog('比對草稿與最新版本', `<p>載入後可從「查看保留草稿」複製內容。請先核對工作文件再貼回。</p>
      <div class="draft-comparison"><section><h3>我的草稿</h3>${draftContents(documentDraft, ids)}</section>
      <section><h3>最新版本</h3>${draftContents(meeting.document, ids)}</section></div>`, '載入最新版本', () => {
      retainedDraft = { doc: documentDraft, ids };
      return useLatest();
    });
  } catch (error) {
    if (requested === readRoute() && requestingActor === actorId) say(error.message, 'error');
  } finally {
    trigger.disabled = false;
  }
}

async function openBlockHistory(trigger, meetingId) {
  const { blockId } = trigger.dataset;
  const requested = readRoute();
  const requestingActor = actorId;
  const initialStage = stage;
  const initialWorkspace = workspace;
  const sameView = () => requested === readRoute() && requestingActor === actorId && initialStage === stage && initialWorkspace === workspace;
  trigger.disabled = true;
  try {
    const history = await api(`/api/meetings/${encodeURIComponent(meetingId)}/blocks/${encodeURIComponent(blockId)}/history`);
    if (!sameView() || busy || dialog.open) return;

    const versions = history.versions.toReversed();
    const canRestore = history.editable && !dirty && versions.length > 1;
    const options = versions.map((version) => {
      const author = version.author?.name ?? '未記錄作者';
      const status = version.revision === history.currentRevision ? ' · 目前內容' : '';
      return `<option value="${version.revision}">修訂 ${version.revision} · ${h(author)}${status}</option>`;
    });
    const instruction = canRestore ? '內容有變動時會另存為新修訂，保留之前的修改。' : dirty ? '目前有未儲存的草稿。請先完成儲存，再還原舊版。' : '';
    openDialog('區塊修改歷程', `${instruction ? `<p>${instruction}</p>` : ''}
      <label>查看修訂<select name="version" ${versions.length === 1 ? 'disabled' : ''}>${options.join('')}</select></label>
      <div class="block-history-preview" aria-live="polite"></div>`, canRestore ? '還原為新修訂' : '', async (data) => {
      const fromRevision = Number(data.get('version'));
      if (fromRevision === history.currentRevision) return false;
      if (!await act('restoreBlock', { meetingId, blockId, fromRevision, expectedRevision: history.currentRevision, editEpoch: history.editEpoch })) return false;
      loadMeetingDraft(workspace.meetings.find(({ id }) => id === meetingId));
      render();
      say('已套用所選修訂內容。');
      return true;
    });
    const picker = dialog.querySelector('select[name="version"]');
    const preview = dialog.querySelector('.block-history-preview');
    const submit = dialog.querySelector('button[type="submit"]');
    const showVersion = () => {
      const version = versions.find(({ revision }) => revision === Number(picker.value));
      const attribution = !version.author ? '既有內容，未記錄作者或日期' : version === versions.at(-1) ? `原作者 ${version.author.name}` : `修改者 ${version.author.name}`;
      const time = version.at ? ` · ${formattedDateTime(version.at)}` : '';
      const source = version.restoredFrom === undefined ? '' : ` · 還原自修訂 ${version.restoredFrom}`;
      preview.innerHTML = `<p class="muted">${h(attribution + time + source)}</p>${blocksHtml([version.block])}`;
      if (submit) submit.disabled = version.revision === history.currentRevision;
    };
    picker.addEventListener('change', showVersion);
    showVersion();
  } catch (error) {
    if (sameView()) say(error.message, 'error');
  } finally {
    trigger.disabled = false;
  }
}

function openDialog(title, body, submitLabel, handler) {
  dialog.innerHTML = `<form method="dialog" id="modal-form"><h2 id="dialog-heading">${h(title)}</h2><div class="modal-body">${body}<p class="modal-error" role="alert"></p></div><div class="actions">
    <button type="button" id="close-modal" class="secondary">${submitLabel ? '取消' : '關閉'}</button>${submitLabel ? `<button type="submit" class="primary">${h(submitLabel)}</button>` : ''}</div></form>`;
  dialog.querySelector('#close-modal').onclick = () => dialog.close();
  dialog.querySelector('form').onsubmit = async (event) => {
    event.preventDefault();
    if (!handler) return;
    if (await handler(new FormData(event.currentTarget))) dialog.close();
  };
  if (!dialog.open) dialog.showModal();
}

function parseClipboard(raw, html) {
  if (html) {
    const tables = new DOMParser().parseFromString(html, 'text/html').querySelectorAll('table');
    if (tables.length > 1) throw new Error('請一次貼上一張表格。');
    if (tables.length === 1) {
      if (tables[0].querySelector('[rowspan]:not([rowspan="1"]), [colspan]:not([colspan="1"])')) throw new Error('請先將合併儲存格拆開，再貼上矩形表格。');
      return Array.from(tables[0].rows, ({ cells }) => Array.from(cells, (cell) => {
        for (const node of cell.querySelectorAll('script, style, img, object, iframe')) node.remove();
        for (const lineBreak of cell.querySelectorAll('br')) lineBreak.replaceWith('\n');
        return cell.textContent;
      }));
    }
  }
  if (!raw.includes('\t') && !raw.includes('\n')) throw new Error('請貼上用定位字元分隔的矩形表格。');
  const rows = [[]];
  let current = '';
  let quoted = false;
  for (let i = 0; i < raw.length; i++) {
    const char = raw[i];
    if (char === '"' && quoted && raw[i + 1] === '"') {
      current += '"';
      i++;
    } else if (char === '"' && (quoted || !current)) {
      quoted = !quoted;
    } else if (!quoted && (char === '\t' || char === '\n' || char === '\r')) {
      rows.at(-1).push(current);
      current = '';
      if (char !== '\t') {
        if (char === '\r' && raw[i + 1] === '\n') i++;
        if (i < raw.length - 1) rows.push([]);
        else return rows;
      }
    } else current += char;
  }
  if (quoted) throw new Error('貼上內容的引號不完整。');
  rows.at(-1).push(current);
  return rows;
}

function previewTable(cells, targetIndex) {
  const width = cells[0]?.length;
  if (!width || cells.length > 30 || width > 10 || cells.some((row) => row.length !== width || row.some((cell) => cell.length > 2000))) {
    throw new Error('請使用最多 30 列、10 欄的矩形表格，每格最多 2,000 字。');
  }
  const replace = Number.isInteger(targetIndex);
  openDialog('表格貼上預覽', `<p>${cells.length} 列 × ${width} 欄。${replace ? '確認後取代目前這張表格。' : '確認後插入工作文件。'}</p>${tableHtml({ caption: '', cells }, 0, false)}`, replace ? '取代表格' : '插入表格', () => {
    if (replace) documentDraft.blocks[targetIndex].cells = cells;
    else documentDraft.blocks.push({ type: 'table', caption: '', cells });
    markDirty();
    render();
    return true;
  });
}

function openPaste() {
  openDialog('貼上表格', '<label>從 Word、Excel 或 Google 試算表複製後貼在這裡<textarea name="paste" rows="5" required></textarea></label>', '預覽', (data) => {
    try { previewTable(parseClipboard(String(data.get('paste')))); } catch (error) { say(error.message, 'error'); }
    return false;
  });
}

function editStructure(action, trigger) {
  const index = Number(trigger.closest('[data-block]')?.dataset.block);
  const block = documentDraft.blocks[index];
  switch (action) {
    case 'add-heading': documentDraft.blocks.push({ type: 'heading', text: '' }); break;
    case 'add-text': documentDraft.blocks.push({ type: 'text', text: '' }); break;
    case 'add-table': documentDraft.blocks.push({ type: 'table', caption: '', cells: [['欄位一', '欄位二'], ['', '']] }); break;
    case 'remove-block':
      openDialog('刪除這個內容區塊？', '<p>刪除後需儲存才會更新工作文件。</p>', '刪除', () => { documentDraft.blocks.splice(index, 1); markDirty(); render(); return true; });
      return;
    case 'move-up': [documentDraft.blocks[index - 1], documentDraft.blocks[index]] = [block, documentDraft.blocks[index - 1]]; break;
    case 'move-down': [documentDraft.blocks[index + 1], documentDraft.blocks[index]] = [block, documentDraft.blocks[index + 1]]; break;
    case 'add-row': block.cells.push(block.cells[0].map(() => '')); break;
    case 'add-column': block.cells.forEach((row) => row.push('')); break;
    case 'remove-table-axis': {
      if (block.cells.length === 1 && block.cells[0].length === 1) return say('表格至少須保留一列一欄。', 'error');
      const choices = [
        ...Array.from({ length: block.cells.length > 1 ? block.cells.length : 0 }, (_, i) => `<option value="row-${i}">第 ${i + 1} 列</option>`),
        ...Array.from({ length: block.cells[0].length > 1 ? block.cells[0].length : 0 }, (_, i) => `<option value="col-${i}">第 ${i + 1} 欄</option>`),
      ];
      openDialog('刪除列或欄', `<label>選擇要刪除的位置<select name="axis">${choices.join('')}</select></label>`, '刪除', (data) => {
        const [axis, offset] = String(data.get('axis')).split('-');
        if (axis === 'row') block.cells.splice(Number(offset), 1);
        else block.cells.forEach((row) => row.splice(Number(offset), 1));
        markDirty(); render(); return true;
      });
      return;
    }
    default: return;
  }
  markDirty(); render();
  if (action.startsWith('add-') && !block) content.querySelector('[data-block]:last-child textarea, [data-block]:last-child input')?.focus();
}

function newMeeting() {
  const spaceId = activeSpaceId;
  openDialog('建立會議', `<label>會議名稱<input name="title" required maxlength="120" autofocus></label>
    <label>會議日期<input name="date" type="date" value="${choiceDate(new Date()).slice(0, 10)}" required></label>
    <label class="choice"><input name="carry" type="checkbox" checked>帶入同空間未結案事項</label>`, '建立', async (data) => {
    if (!await act('createMeeting', { spaceId, title: data.get('title'), date: data.get('date'), carry: data.has('carry') })) return false;
    clearDraft();
    go(`meeting/${encodeURIComponent(workspace.meetings[0].id)}`);
    say('會議已建立。');
    return true;
  });
}

function newSpace() {
  openDialog('建立會議空間', '<label>空間名稱<input name="name" maxlength="80" required autofocus></label>', '建立', async (data) => {
    if (!await act('createSpace', { name: data.get('name') })) return false;
    switchSpace(workspace.spaces.at(-1).id);
    say('會議空間已建立。');
    return true;
  });
}

function changeSpaceMember(memberId) {
  const spaceId = activeSpaceId;
  const save = async (input) => {
    if (!await act('saveSpaceMember', { spaceId, ...input })) return false;
    render();
    say(memberId ? '已移出這個空間。' : '已加入這個空間。');
    return true;
  };
  if (memberId) {
    openDialog('移出空間成員', `<p>將 ${h(memberName(memberId))} 移出目前空間？</p>`, '移出', () => save({ memberId }));
  } else {
    openDialog('加入空間成員', '<p>加入後可查看本空間的歷史及未來共同會議。</p><label>模擬帳號<input type="email" name="email" maxlength="160" required></label>',
      '加入', (data) => save({ email: data.get('email') }));
  }
}

async function submitReview(meeting) {
  if (!await saveDraft()) return;
  render();
  const current = workspace.meetings.find(({ id }) => id === meeting.id);
  const number = current.reviews.length + 1;
  const due = choiceDate(new Date(Date.now() + currentSpace().reviewHours * 3600000));
  openDialog('送出本版確認', `<p>送出後會保留本版文件、確認名單和截止時間。</p>
    <label>確認截止（台北時間）<input type="datetime-local" name="deadline" value="${due}" required></label>
    <fieldset><legend>確認名單</legend>${actorOptions(current.participantIds, current.participantIds)}</fieldset>
    <label class="notification-field">通知預覽<textarea name="preview" rows="6" readonly></textarea></label>`, '送審', async (data) => {
    if (!await act('submitReview', { meetingId: current.id, deadline: `${data.get('deadline')}:00+08:00`, reviewerIds: data.getAll('member') })) return false;
    stage = 'review'; render(); say('本版已送審。可開啟「送審通知」複製文字與連結。'); return true;
  });
  const deadlineInput = dialog.querySelector('input[name="deadline"]');
  const preview = dialog.querySelector('textarea[name="preview"]');
  const update = () => {
    const value = Date.parse(`${deadlineInput.value}:00+08:00`);
    preview.value = Number.isFinite(value) ? notificationText(number, value) : '請設定回覆期限。';
  };
  deadlineInput.addEventListener('input', update);
  update();
}

function notificationText(number, deadline, link = '送審後產生本版連結') {
  return [
    `會議紀錄確認通知｜第 ${number} 版`,
    '',
    `請於 ${formattedDateTime(deadline)}（台北時間）前開啟連結，確認本版或提出修正意見。`,
    '逾期未回覆視為同意。確認完成且修正意見處理完畢後，由主持人或紀錄者手動定稿。',
    '',
    '會議連結',
    link,
  ].join('\n');
}

function finalNotificationText(number, at, link) {
  return [
    `會議紀錄定稿通知｜第 ${number} 版`,
    '',
    `本版已於 ${formattedDateTime(at)}（台北時間）正式定稿。`,
    '請登入後開啟正式紀錄連結。',
    '',
    '正式紀錄連結',
    link,
  ].join('\n');
}

async function openNotification(trigger, meetingId, number, kind) {
  const requested = readRoute();
  const requestingActor = actorId;
  const sameView = () => requested === readRoute() && requestingActor === actorId;
  const final = kind === 'final';
  const endpoint = `/api/meetings/${encodeURIComponent(meetingId)}/${kind}/${number}/notification`;
  const linkLabel = final ? '正式紀錄連結' : '會議連結';
  trigger.disabled = true;
  try {
    const notice = await api(endpoint);
    if (!sameView() || busy || dialog.open) return;
    const url = final ? finalUrl(meetingId, notice.number) : reviewUrl(meetingId, notice.number);
    const link = new URL(url, `${location.origin}${location.pathname}`).href;
    const message = final ? finalNotificationText(notice.number, notice.at, link) : notificationText(notice.number, notice.deadline, link);
    openDialog(final ? '定稿通知' : '送審通知', `<p>勾選這次要通知的成員，即可複製對象、通知文字或本版連結。</p>
      <fieldset class="notification-recipients"><legend>通知對象</legend><div data-notice-recipients></div></fieldset>
      <label class="notification-field">收件地址<input name="recipients" readonly></label>
      <label class="notification-field">通知文字<textarea name="message" rows="7" readonly>${h(message)}</textarea></label>
      <label class="notification-field">${linkLabel}<input name="link" readonly value="${h(link)}"></label>
      <div class="actions notification-actions">
        <button type="button" class="secondary" data-copy="recipients">複製通知對象</button>
        <button type="button" class="primary" data-copy="message">${final ? '複製定稿通知' : '複製通知文字'}</button>
        <button type="button" class="secondary" data-copy="link">複製${linkLabel}</button>
      </div><p class="notification-status" role="status" aria-live="polite"></p>`);
    const form = dialog.querySelector('form');
    const list = form.querySelector('[data-notice-recipients]');
    const feedback = form.querySelector('.notification-status');
    const problem = form.querySelector('.modal-error');
    const buttons = [...form.querySelectorAll('[data-copy]')];
    const checked = () => new Set(Array.from(list.querySelectorAll('input:checked'), ({ value }) => value));
    let recipients = notice.recipients;
    let copying = false;
    let unavailable = false;
    function renderRecipients(selection) {
      list.innerHTML = recipients.map(({ id, name, email }) => `<label class="choice"><input type="checkbox" value="${h(id)}" ${selection.has(id) ? 'checked' : ''}>
        <span>${h(name)} <small>${h(email)}</small></span></label>`).join('');
    }
    function syncCopyFields() {
      const selected = checked();
      form.elements.recipients.value = recipients.filter(({ id }) => selected.has(id)).map(({ email }) => email).join(', ');
      buttons.forEach((control) => { control.disabled = copying || unavailable || (control.dataset.copy !== 'link' && !selected.size); });
    }
    renderRecipients(new Set(notice.defaultRecipientIds ?? recipients.map(({ id }) => id)));
    syncCopyFields();
    list.addEventListener('change', syncCopyFields);
    form.addEventListener('click', async (event) => {
      const control = event.target.closest('[data-copy]');
      if (!control || copying || unavailable) return;
      copying = true;
      feedback.textContent = problem.textContent = '';
      syncCopyFields();
      try {
        const latest = await api(endpoint);
        if (!sameView() || !dialog.open || !form.isConnected) return;
        const selection = checked();
        const changed = recipients.length !== latest.recipients.length || recipients.some((person, index) => person.id !== latest.recipients[index].id);
        recipients = latest.recipients;
        if (changed) renderRecipients(selection);
        if ([...selection].some((id) => !recipients.some((person) => person.id === id))) {
          problem.textContent = '通知資格已變更，請核對對象後再複製。';
          return;
        }
        syncCopyFields();
        const field = form.elements.namedItem(control.dataset.copy);
        if (!field.value) return;
        try {
          await navigator.clipboard.writeText(field.value);
          feedback.textContent = `已${control.textContent}。`;
        } catch {
          field.focus();
          field.select();
          feedback.textContent = '已選取內容，請使用瀏覽器的複製功能。';
        }
      } catch (error) {
        if (sameView() && dialog.open && form.isConnected) {
          unavailable = [403, 404, 409].includes(error.status);
          if (unavailable) {
            recipients = [];
            renderRecipients(new Set());
            form.elements.message.value = '';
            form.elements.link.value = '';
          }
          problem.textContent = error.message;
        }
      } finally {
        copying = false;
        syncCopyFields();
      }
    });
  } catch (error) {
    if (sameView()) say(error.message, 'error');
  } finally {
    trigger.disabled = false;
  }
}

async function meetingAction(action, trigger) {
  const meeting = workspace.meetings.find(({ id }) => id === selectedMeeting);
  if (!meeting) return;
  const meetingId = meeting.id;
  const review = meeting.reviews.at(-1);
  const reviewNumber = Number(trigger.dataset.review ?? review?.number);
  switch (action) {
    case 'refresh-meeting': await refreshMeeting(trigger, meetingId); break;
    case 'block-history': await openBlockHistory(trigger, meetingId); break;
    case 'show-retained-draft':
      openDialog('保留的草稿', draftContents(retainedDraft.doc, retainedDraft.ids));
      break;
    case 'stage':
      if (await saveDraft()) { stage = trigger.dataset.stage; render(); }
      break;
    case 'save-meeting':
      if (await saveDraft()) { render(); say('工作文件已儲存。'); }
      break;
    case 'start-meeting':
      if (await saveDraft() && await act('startMeeting', { meetingId })) {
        stage = 'minutes'; render(); say('已保留會前快照，現在可編輯會議紀錄。');
      }
      break;
    case 'submit-review': await submitReview(meeting); break;
    case 'review-notification': await openNotification(trigger, meetingId, reviewNumber, 'reviews'); break;
    case 'final-notification': await openNotification(trigger, meetingId, meeting.final.reviewNumber, 'final'); break;
    case 'confirm-review':
      if (await act('respond', { meetingId, reviewNumber, decision: 'confirmed' })) { render(); say('已確認本版。'); }
      break;
    case 'request-correction':
      openDialog('提出修正', '<label>修正意見<textarea name="note" rows="4" maxlength="2000" required></textarea></label>', '送出意見', async (data) => {
        if (!await act('respond', { meetingId, reviewNumber, decision: 'correction', note: data.get('note') })) return false;
        render(); say('已送出修正意見。'); return true;
      });
      break;
    case 'return-minutes':
      openDialog('退回編輯', '<p>這次的確認回覆會留在歷程。重新送審時須再確認新版本。</p>', '退回編輯', async () => {
        if (!await act('returnToMinutes', { meetingId })) return false;
        stage = 'minutes'; render(); say('已退回會議紀錄。'); return true;
      });
      break;
    case 'finalize':
      openDialog('正式定稿', '<p>定稿後會鎖定本版內容、建立追蹤事項，並提供定稿通知。</p>', '確認定稿', async () => {
        if (!await act('finalize', { meetingId, reviewNumber })) return false;
        render(); say('已定稿，追蹤事項已更新。可開啟「定稿通知」複製文字與連結。'); return true;
      });
      break;
    case 'show-review': {
      const version = meeting.reviews.find(({ number }) => number === Number(trigger.dataset.version));
      openDialog(`送審歷程 · 第 ${version.number} 版`, `<p>${h(version.document.title)} · ${h(dateLabel(version.document.date))}</p>${blocksHtml(version.document.blocks)}${reviewPanel({ phase: 'history' }, version, null)}`);
      break;
    }
    case 'scroll-block': content.querySelector(`#block-${Number(trigger.dataset.index)}`)?.scrollIntoView({ block: 'start' }); break;
    case 'paste-table': openPaste(); break;
    case 'add-proposal':
      documentDraft.proposals.push({ title: '', ownerIds: [], due: '' }); markDirty(); render();
      content.querySelector('[data-proposal]:last-child input[data-proposal-title]')?.focus(); break;
    case 'remove-proposal':
      documentDraft.proposals.splice(Number(trigger.closest('[data-proposal]').dataset.proposal), 1); markDirty(); render(); break;
    case 'proposal-owners': {
      const proposal = documentDraft.proposals[Number(trigger.closest('[data-proposal]').dataset.proposal)];
      openDialog('選擇追蹤負責人', `<fieldset><legend>可選多位成員</legend>${actorOptions(workspace.members.map(({ id }) => id), proposal.ownerIds)}</fieldset>`, '套用', (data) => {
        proposal.ownerIds = data.getAll('member'); markDirty(); render(); return true;
      });
      break;
    }
    default: editStructure(action, trigger);
  }
}

function updateTask(id) {
  const task = spaceTasks().find((item) => item.id === id);
  openDialog('新增追蹤進度', `<label>狀態<select name="status">${Object.entries(taskStates).map(([key, label]) => `<option value="${key}" ${key === task.status ? 'selected' : ''}>${label}</option>`).join('')}</select></label>
    <label>進度說明<textarea name="note" rows="4" required maxlength="2000"></textarea></label>`, '儲存進度', async (data) => {
    if (!await act('updateTracking', { taskId: id, status: data.get('status'), note: data.get('note') })) return false;
    render(); say('已新增追蹤紀錄。'); return true;
  });
}

function newMember() {
  openDialog('新增模擬成員', '<label>姓名<input name="name" required maxlength="64"></label><label>模擬帳號<input name="email" type="email" placeholder="member@example.test" required maxlength="160"></label>', '新增成員', async (data) => {
    if (!await act('saveMember', { name: data.get('name'), email: data.get('email') })) return false;
    render(); say('已新增模擬成員。'); return true;
  });
}

content.addEventListener('click', async (event) => {
  const trigger = event.target.closest('button[data-action]');
  if (!trigger || busy) return;
  const action = trigger.dataset.action;
  if (action === 'new-meeting') newMeeting();
  else if (action === 'new-space') newSpace();
  else if (action === 'add-space-member') changeSpaceMember();
  else if (action === 'remove-space-member') changeSpaceMember(trigger.dataset.member);
  else if (action === 'download-word') await downloadWord(trigger);
  else if (action === 'print-page') window.print();
  else if (action === 'update-task') updateTask(trigger.dataset.task);
  else if (action === 'new-member') newMember();
  else if (action === 'toggle-member') {
    const member = workspace.members.find(({ id }) => id === trigger.dataset.member);
    if (await act('saveMember', { memberId: member.id, active: !member.active })) { render(); say('成員狀態已更新。'); }
  } else await meetingAction(action, trigger);
});

content.addEventListener('input', (event) => {
  const { target } = event;
  if (target.matches('[data-document-title]')) documentDraft.title = target.value;
  else if (target.matches('[data-document-date]')) documentDraft.date = target.value;
  else if (target.closest('[data-block]') && target.matches('input, textarea')) {
    const block = documentDraft.blocks[Number(target.closest('[data-block]').dataset.block)];
    if (target.matches('[data-cell]')) {
      const [row, col] = target.dataset.cell.split(':').map(Number);
      block.cells[row][col] = target.value;
    } else if (target.matches('[data-caption]')) block.caption = target.value;
    else if (target.matches('[data-block-text]')) block.text = target.value;
  } else if (target.closest('[data-proposal]') && target.matches('input')) {
    const proposal = documentDraft.proposals[Number(target.closest('[data-proposal]').dataset.proposal)];
    if (target.matches('[data-due]')) proposal.due = target.value;
    else proposal.title = target.value;
  } else return;
  if (target.matches('textarea')) {
    target.style.height = 'auto';
    target.style.height = `${Math.min(280, target.scrollHeight + 2)}px`;
  }
  markDirty();
});

document.addEventListener('paste', (event) => {
  const target = event.target;
  const inPasteDialog = target.matches('textarea[name="paste"]');
  const inCell = target.matches('[data-cell]');
  if (!inPasteDialog && !inCell) return;
  const html = event.clipboardData.getData('text/html');
  const text = event.clipboardData.getData('text/plain');
  if (!/<table\b/i.test(html) && !text.includes('\t')) return;
  event.preventDefault();
  try {
    const index = inCell ? Number(target.closest('[data-block]').dataset.block) : undefined;
    previewTable(parseClipboard(text, html), index);
  } catch (error) { say(error.message, 'error'); }
});

content.addEventListener('submit', async (event) => {
  const form = event.target;
  if (!['settings-form', 'signin-form'].includes(form.id)) return;
  event.preventDefault();
  const data = new FormData(form);
  if (form.id === 'signin-form') {
    const submit = form.querySelector('button[type="submit"]');
    const errorBox = form.querySelector('.signin-error');
    submit.disabled = true;
    errorBox.textContent = '';
    try { enter(await api('/api/login', { email: data.get('email'), code: data.get('code') })); }
    catch (error) { errorBox.textContent = error.message; }
    finally { submit.disabled = false; }
    return;
  }
  if (await act('saveSettings', { spaceId: activeSpaceId, folder: data.get('folder'), reviewHours: Number(data.get('reviewHours')) })) {
    render(); say('空間設定已儲存。');
  }
});

function switchSpace(id) {
  selectSpace(id);
  clearDraft();
  history.pushState(null, '', '#meetings');
  lastRoute = readRoute();
  render();
}

spacePicker.addEventListener('change', async () => {
  const chosen = spacePicker.value;
  if (!await saveDraft()) { spacePicker.value = activeSpaceId ?? ''; return; }
  lockWorkspace(true);
  try {
    workspace = await api('/api/workspace');
    switchSpace(chosen);
    if (chosen !== activeSpaceId) say('這個空間已無法使用。', 'error');
  } catch (error) {
    if (workspace) { spacePicker.value = activeSpaceId; say(error.message, 'error'); }
  } finally {
    lockWorkspace(false);
  }
});

signout.addEventListener('click', () => {
  const closeSession = async () => {
    lockWorkspace(true);
    try {
      await api('/api/logout', {});
      history.replaceState(null, '', '#home');
      showSignIn();
      return true;
    } catch (error) {
      if (workspace) say(error.message, 'error');
      return false;
    } finally {
      lockWorkspace(false);
    }
  };
  if (dirty) openDialog('登出智慧會議', '<p>目前有尚未儲存的修改，登出後這些修改會清除。</p>', '登出', closeSession);
  else void closeSession();
});

window.addEventListener('hashchange', async () => {
  const requested = readRoute();
  if (!workspace || requested === lastRoute) return;
  if (!await saveDraft()) {
    if (workspace && requested === readRoute()) history.replaceState(null, '', `#${lastRoute}`);
    return;
  }
  lockWorkspace(true);
  try {
    workspace = await api('/api/workspace');
    lastRoute = readRoute();
    render();
  } catch (error) {
    if (workspace) { history.replaceState(null, '', `#${lastRoute}`); say(error.message, 'error'); }
  } finally {
    lockWorkspace(false);
  }
});

window.addEventListener('beforeunload', (event) => {
  if (dirty) { event.preventDefault(); event.returnValue = ''; }
});

try {
  auth = await api('/api/auth');
  const url = new URL(location.href);
  if (auth.mode === 'google' && url.searchParams.get('google') === 'retry') {
    url.searchParams.delete('google');
    history.replaceState(null, '', url.pathname + url.search + url.hash);
    showSignIn('Google 登入未完成。請重新選擇核准的測試帳號。');
  } else {
    enter(await api('/api/workspace'));
  }
} catch (error) {
  showSignIn(error.status === 401 ? '' : error.message);
}
