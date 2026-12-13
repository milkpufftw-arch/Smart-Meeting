// M0-B 沙盒探針，只讀取部署者預先登錄的純文字合成檔。
const FIXTURES = Object.freeze({
  ordinary: 'M0B_ORDINARY_FIXTURE',
  restricted: 'M0B_RESTRICTED_FIXTURE',
  privateStorage: 'M0B_PRIVATE_STORAGE_FIXTURE',
});

function doGet(event) {
  const result = inspectSandbox_(event);
  return ContentService.createTextOutput(JSON.stringify(result))
    .setMimeType(ContentService.MimeType.JSON);
}

function inspectSandbox_(event) {
  const denied = { status: 'DENIED' };
  const actorEmail = Session.getActiveUser().getEmail().trim().toLowerCase();
  if (!actorEmail) return denied;

  const parameters = event && event.parameter;
  const fixture = parameters && parameters.fixture;
  if (typeof fixture !== 'string' || !Object.prototype.hasOwnProperty.call(FIXTURES, fixture)) {
    return denied;
  }

  const properties = PropertiesService.getScriptProperties();
  let actors;
  try {
    actors = JSON.parse(properties.getProperty('M0B_ACTORS') || '[]');
  } catch (_) {
    return denied;
  }
  if (!Array.isArray(actors)) return denied;
  const matches = actors.filter((actor) => actor && actor.email === actorEmail);
  const actor = matches[0];
  if (matches.length !== 1 || actor.active !== true
      || !/^A[1-9]$/.test(actor.alias) || !Array.isArray(actor.fixtures) || !actor.fixtures.includes(fixture)) {
    return denied;
  }

  const effectiveEmail = Session.getEffectiveUser().getEmail().trim().toLowerCase();
  const result = {
    actor: actor.alias,
    executionIdentity: !effectiveEmail ? 'UNAVAILABLE' : effectiveEmail === actorEmail ? 'ACTOR' : 'OTHER',
  };
  const fileId = properties.getProperty(`M0B_${fixture}_FILE_ID`);
  if (!fileId) return { ...result, status: 'FIXTURE_UNCONFIGURED' };

  try {
    const file = DriveApp.getFileById(fileId);
    const verified = file.getMimeType() === 'text/plain' && file.getSize() <= 128
      && file.getBlob().getDataAsString('UTF-8').trim() === FIXTURES[fixture];
    return { ...result, status: verified ? 'FIXTURE_VERIFIED' : 'FIXTURE_MISMATCH' };
  } catch (_) {
    return { ...result, status: 'DRIVE_READ_UNAVAILABLE' };
  }
}
