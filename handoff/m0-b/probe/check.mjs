import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { createContext, runInContext } from 'node:vm';

const code = readFileSync(new URL('Code.gs', import.meta.url), 'utf8');

function sandbox({ activeEmail = 'member@example.invalid', readable = true } = {}) {
  const actors = [{ email: 'member@example.invalid', alias: 'A2', active: true, fixtures: ['ordinary'] }];
  const properties = { M0B_ACTORS: JSON.stringify(actors), M0B_ordinary_FILE_ID: 'fixture-ordinary' };
  let driveReads = 0;
  const context = createContext({
    Session: {
      getActiveUser: () => ({ getEmail: () => activeEmail }),
      getEffectiveUser: () => ({ getEmail: () => 'deployer@example.invalid' }),
    },
    PropertiesService: { getScriptProperties: () => ({ getProperty: (key) => properties[key] }) },
    ContentService: {
      createTextOutput: (output) => ({ setMimeType: () => output }),
      MimeType: { JSON: 'application/json' },
    },
    DriveApp: {
      getFileById(fileId) {
        driveReads += 1;
        assert.equal(fileId, 'fixture-ordinary');
        if (!readable) throw new Error('simulated Drive failure');
        return {
          getMimeType: () => 'text/plain',
          getSize: () => 20,
          getBlob: () => ({ getDataAsString: () => 'M0B_ORDINARY_FIXTURE' }),
        };
      },
    },
  });
  runInContext(code, context);
  return {
    request(parameters = { fixture: 'ordinary' }) {
      const response = context.doGet({ parameter: parameters });
      return { response: JSON.parse(response), driveReads };
    },
    revoke() {
      actors[0].active = false;
      properties.M0B_ACTORS = JSON.stringify(actors);
    },
    replaceActorConfig(value) {
      properties.M0B_ACTORS = value;
    },
  };
}

test('known actor maps to a role even when execution identity differs', () => {
  assert.deepEqual(sandbox().request(), {
    response: { actor: 'A2', executionIdentity: 'OTHER', status: 'FIXTURE_VERIFIED' },
    driveReads: 1,
  });
});

for (const [label, activeEmail] of [['blank identity', ''], ['non-member', 'guest@example.invalid']]) {
  test(`${label} does not read Drive`, () => {
    assert.deepEqual(sandbox({ activeEmail }).request(), { response: { status: 'DENIED' }, driveReads: 0 });
  });
}

test('scope outside role does not read Drive', () => {
  assert.deepEqual(sandbox().request({ fixture: 'restricted' }), {
    response: { status: 'DENIED' }, driveReads: 0,
  });
});

test('role revocation applies on the next request', () => {
  const run = sandbox();
  assert.equal(run.request().response.status, 'FIXTURE_VERIFIED');
  run.revoke();
  assert.deepEqual(run.request(), { response: { status: 'DENIED' }, driveReads: 1 });
});

test('Drive failure is reported without exposing details', () => {
  assert.deepEqual(sandbox({ readable: false }).request(), {
    response: { actor: 'A2', executionIdentity: 'OTHER', status: 'DRIVE_READ_UNAVAILABLE' },
    driveReads: 1,
  });
});

test('malformed actor configuration returns a generic denial', () => {
  const run = sandbox();
  run.replaceActorConfig('invalid json');
  assert.deepEqual(run.request(), { response: { status: 'DENIED' }, driveReads: 0 });
});
