'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

test('stale poll response after dropped PUT does not trigger false conflict', async () => {
  const code = fs.readFileSync(path.join(__dirname, '..', 'document-sync.js'), 'utf8');
  let serverDoc = { markdown: 'A', revision: 'rev-A', fileName: 'resume.json' };
  let localDoc = { markdown: 'A' };
  const statuses = [];
  const conflicts = [];
  let releaseStalePoll;
  let pollCount = 0;

  const sandbox = {
    PaperCore: { document: (d) => ({ markdown: d.markdown }) },
    setInterval: (fn) => { sandbox._poll = fn; return 1; },
    clearInterval: () => {},
    fetch: async (_url, options = {}) => {
      if (!options.method || options.method === 'GET') {
        pollCount++;
        if (pollCount === 1) return { ok: true, json: async () => ({ ...serverDoc }) };
        if (pollCount === 2) {
          const snapshot = { ...serverDoc };
          await new Promise((r) => { releaseStalePoll = r; });
          return { ok: true, json: async () => snapshot };
        }
        return { ok: true, json: async () => ({ ...serverDoc }) };
      }
      const body = JSON.parse(options.body);
      if (body.expectedRevision !== serverDoc.revision) {
        return { ok: false, status: 409, json: async () => ({ error: { message: 'REVISION_CONFLICT' } }) };
      }
      serverDoc = { markdown: body.document.markdown, revision: 'rev-B', fileName: 'resume.json' };
      throw new Error('simulated dropped response');
    },
  };

  vm.createContext(sandbox);
  vm.runInContext(code, sandbox);

  const sync = sandbox.createDocumentSync({
    getState: () => localDoc,
    applyState: (doc) => { localDoc = { markdown: doc.markdown }; },
    onStatus: (s) => statuses.push(s),
    onConflict: (c) => conflicts.push(c),
  });

  await sync.start();
  const stalePoll = sandbox._poll();
  await new Promise((r) => setTimeout(r, 10));

  localDoc = { markdown: 'B' };
  sync.markDirty();
  await sync.flush();

  releaseStalePoll();
  await stalePoll;

  assert.equal(conflicts.includes(true), false, 'should not report conflict when no external edit occurred');
  assert.equal(statuses.includes('conflict'), false);
  assert.equal(sync.isConnected(), false);

  // Subsequent fresh poll reconciles unconfirmed write cleanly.
  await sandbox._poll();
  assert.equal(sync.isConnected(), true);
  assert.equal(sync.getRevision(), 'rev-B');
  sync.stop();
});
