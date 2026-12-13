export const supervisorSpaceId = 'supervisors';

export function addMeetingSpaces(workspace) {
  const extraSpaces = [
    { id: 'regional-team', name: '區域部門會議空間', ownerId: 'xiaoan', memberIds: ['xiaoan', 'yiting'],
      title: '十二月區域部門會議', agenda: '安排社區走訪與志工輪值。', reviewHours: 48 },
    { id: 'program-team', name: '方案組會議空間', ownerId: 'yucheng', memberIds: ['yucheng'],
      title: '十二月方案組會議', agenda: '確認假期活動的準備與分工。', reviewHours: 72 },
  ].filter(({ ownerId }) => workspace.members.some(({ id }) => id === ownerId));
  const { settings, ...existing } = workspace;
  const knownIds = new Set(workspace.members.map(({ id }) => id));
  return {
    ...existing,
    schemaVersion: 2,
    spaces: [{ id: supervisorSpaceId, name: '主管會議空間', ownerId: workspace.members.find(({ admin }) => admin)?.id,
      memberIds: [...knownIds], ...settings }, ...extraSpaces.map(({ id, name, ownerId, memberIds, reviewHours }) => ({
      id, name, ownerId, memberIds: memberIds.filter((member) => knownIds.has(member)), reviewHours, folder: '',
    }))],
    meetings: [...workspace.meetings.map((meeting) => ({ ...meeting, spaceId: supervisorSpaceId })),
      ...extraSpaces.map(({ id, ownerId, memberIds, title, agenda }) => ({
        id: `${id}-december`, spaceId: id, hostId: ownerId, recorderId: ownerId, participantIds: memberIds.filter((member) => knownIds.has(member)),
        phase: 'preparation', preparation: null, reviews: [], final: null,
        document: { title, date: '2026-12-18', carriedTaskIds: [], proposals: [], blocks: [
          { id: `${id}-agenda`, type: 'heading', text: '一、工作進度與安排' },
          { id: `${id}-notes`, type: 'text', text: agenda },
        ] },
      }))],
    tasks: workspace.tasks.map((task) => ({ ...task, spaceId: supervisorSpaceId })),
  };
}

export function sampleWorkspace() {
  const members = [
    { id: 'xiaoan', name: '陳小安', email: 'xiaoan@example.test', admin: true, active: true },
    { id: 'yucheng', name: '林宇承', email: 'yucheng@example.test', admin: false, active: true },
    { id: 'yiting', name: '許怡庭', email: 'yiting@example.test', admin: false, active: true },
  ];
  const participants = members.map(({ id }) => id);
  const previousDocument = {
    title: '十一月主管會議', date: '2026-11-20',
    blocks: [
      { id: 'nov-agenda', type: 'heading', text: '志工培訓規劃' },
      { id: 'nov-notes', type: 'text', text: '彙整各組的培訓需求，於下次主管會議討論安排。' },
    ],
    proposals: [{ id: 'nov-proposal', title: '彙整志工培訓需求', ownerIds: ['yiting'], due: '2026-12-22' }],
    carriedTaskIds: [],
  };
  const previousReview = {
    number: 1, document: structuredClone(previousDocument),
    deadline: '2026-11-23T09:30:00.000Z',
    roster: members.map(({ id, name }) => ({ id, name })),
    responses: participants.map((memberId) => ({
      memberId, decision: 'confirmed', note: '', at: '2026-11-20T04:00:00.000Z',
    })),
  };
  return addMeetingSpaces({
    schemaVersion: 1,
    revision: 1,
    settings: { folder: '', reviewHours: 24 },
    members,
    meetings: [
      {
        id: 'december-supervisors', hostId: 'yucheng', recorderId: 'xiaoan', participantIds: participants,
        phase: 'preparation', preparation: null, reviews: [], final: null,
        document: {
          title: '十二月主管會議', date: '2026-12-18', carriedTaskIds: ['TK-001'],
          blocks: [
            { id: 'dec-agenda', type: 'heading', text: '一、服務進度與下月安排' },
            { id: 'dec-notes', type: 'text', text: '請各組更新本月進度，並在會中確認一月的重點工作與支援需求。' },
            { id: 'dec-table', type: 'table', caption: '各組工作摘要', cells: [
              ['小組', '本月完成', '下月安排'],
              ['社區服務組', '社區活動 3 場', '確認下一季活動場地'],
              ['志工服務組', '新人培訓 1 場', '整理志工回饋'],
            ] },
            { id: 'dec-discussion', type: 'heading', text: '二、提案與討論' },
            { id: 'dec-agenda-notes', type: 'text', text: '討論跨組支援時段，彙整後於下次會議確認排班。' },
          ],
          proposals: [{ id: 'dec-proposal', title: '整理一月跨組支援時段', ownerIds: ['yucheng'], due: '2026-12-23' }],
        },
      },
      {
        id: 'november-supervisors', hostId: 'yucheng', recorderId: 'xiaoan', participantIds: participants,
        phase: 'final', preparation: null, reviews: [previousReview], document: previousDocument,
        final: { reviewNumber: 1, at: '2026-11-20T05:00:00.000Z', actorId: 'xiaoan', outcomes: ['confirmed', 'confirmed', 'confirmed'] },
      },
    ],
    nextTaskNumber: 2,
    tasks: [{
      id: 'TK-001', title: '彙整志工培訓需求', ownerIds: ['yiting'], due: '2026-12-22',
      meetingId: 'november-supervisors', reviewNumber: 1, proposalId: 'nov-proposal',
      status: 'progress', updates: [{ actorId: 'yiting', at: '2026-12-09T02:00:00.000Z', note: '已收到兩組回覆，等候其餘小組。', status: 'progress' }],
    }],
  });
}
