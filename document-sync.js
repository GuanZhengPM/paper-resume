function createDocumentSync({
  getState,
  applyState,
  onStatus,
  onConflict,
  onSynced = () => {},
  onError = () => {},
  isComposing = () => false,
  initialDraft = false,
  baseline = null,
  readOnly = false,
  url = '/api/document',
}) {
  let revision = null,
    timer,
    saveTask,
    unconfirmed;
  let connected = false,
    dirty = false,
    conflict = false,
    paused = false,
    stopped = false;
  let unsaved = false,
    invalid = false,
    sequence = 0,
    epoch = 0;
  const equal = (a, b) => JSON.stringify(PaperCore.document(a)) === JSON.stringify(PaperCore.document(b));

  async function request(options) {
    const response = await fetch(typeof url === 'function' ? url() : url, { cache: 'no-store', ...options });
    const result = await response.json();
    if (!response.ok) {
      const error = new Error(result.error?.message || '文件同步失败');
      error.status = response.status;
      throw error;
    }
    return result;
  }
  function conflictDetected() {
    conflict = true;
    onConflict(true);
    onStatus('conflict');
  }
  function offline(error) {
    connected = false;
    epoch++;
    onError(error);
    onStatus('offline');
  }
  function synced(doc) {
    revision = doc.revision;
    unsaved = !!doc.unsaved;
    connected = true;
    unconfirmed = null;
    onSynced(doc);
  }
  function accept(doc) {
    if (stopped) return;
    dirty = conflict = invalid = false;
    synced(doc);
    applyState(doc);
    onConflict(false);
    onStatus('connected', doc.fileName);
  }
  async function start(sample) {
    const initial = getState();
    try {
      const remote = sample || (await request());
      if (stopped) return;
      connected = true;
      revision = remote.revision;
      if (dirty || !equal(initial, getState())) conflictDetected();
      else if (
        !readOnly &&
        initialDraft &&
        !equal(initial, remote) &&
        (!baseline || !equal(initial, baseline))
      ) {
        dirty = true;
        if (baseline && equal(baseline, remote)) await flush();
        else conflictDetected();
      } else accept(remote);
    } catch (error) {
      if (!stopped) offline(error);
    }
    if (!readOnly && !stopped) timer = setInterval(poll, 1500);
  }
  function markDirty() {
    if (readOnly || stopped) return;
    dirty = true;
    sequence++;
    if (invalid) {
      invalid = false;
      connected = true;
    }
  }
  async function write() {
    const version = sequence;
    const document = getState();
    epoch++;
    try {
      const remote = await request({
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ expectedRevision: revision, document }),
      });
      if (stopped) return;
      // Advance the revision without resetting the caret, composition or undo stack.
      synced(remote);
      if (version === sequence) {
        dirty = false;
        onStatus('connected', remote.fileName);
      }
    } catch (error) {
      if (stopped) return;
      if ([409, 423].includes(error.status)) return conflictDetected();
      if (error.status === 400) {
        if (version !== sequence) return;
        invalid = true;
      } else unconfirmed = document;
      offline(error);
    }
  }
  async function flush() {
    while (!stopped && !readOnly && connected && dirty && !conflict) {
      if (!saveTask)
        saveTask = write().finally(() => {
          saveTask = null;
        });
      await saveTask;
    }
  }
  async function poll() {
    if (stopped || saveTask || conflict || paused || invalid || isComposing()) return;
    // No file exists to watch before a sample is changed.
    if (connected && unsaved) return;
    const before = revision;
    const beforeEpoch = epoch;
    try {
      const remote = await request();
      if (stopped || saveTask || paused || conflict || isComposing() || before !== revision || beforeEpoch !== epoch) return;
      if (!connected) {
        if (!dirty) return accept(remote);
        // A dropped response can hide a successful write. Reuse the same document
        // and send only any subsequent changes against its actual revision.
        if (equal(remote, getState())) {
          synced(remote);
          dirty = false;
          onStatus('connected', remote.fileName);
          return;
        }
        if (unconfirmed && equal(remote, unconfirmed)) synced(remote);
        if (remote.revision !== revision) return conflictDetected();
        connected = true;
        await flush();
      } else if (remote.revision !== revision) {
        if (dirty) conflictDetected();
        else accept(remote);
      } else if (!dirty) onStatus('connected', remote.fileName);
    } catch (error) {
      if (!stopped && connected && !saveTask && before === revision) offline(error);
    }
  }
  async function loadLatest() {
    try {
      accept(await request());
    } catch (error) {
      if (!stopped) offline(error);
    }
  }
  return {
    start,
    markDirty,
    flush,
    loadLatest,
    adopt: accept,
    // A name change can create the file but must not replace text typed while it was saving.
    renamed: (doc) => {
      if (unsaved && doc?.revision === revision) synced(doc);
    },
    pause: () => {
      paused = true;
    },
    resume: () => {
      paused = false;
    },
    isConnected: () => connected && !conflict,
    stop: () => {
      stopped = true;
      clearInterval(timer);
    },
    getRevision: () => revision,
  };
}
