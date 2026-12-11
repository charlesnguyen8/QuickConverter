const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { makeDatabase } = require('./helpers/fake-library');

console.log('\n--- Running Library Sync (merge) Test Suite ---');

const repoRoot = path.resolve(__dirname, '..');
const read = (...p) => fs.readFileSync(path.join(repoRoot, ...p), 'utf8');
const plain = (v) => JSON.parse(JSON.stringify(v));

let passed = 0;
let failed = 0;
async function test(name, fn) {
  try {
    await fn();
    passed++;
    console.log(`  ✓ ${name}`);
  } catch (e) {
    failed++;
    console.error(`  ✗ ${name}\n    ${e.message}`);
  }
}

function makeEnv(extra = {}) {
  const db = makeDatabase();
  const { stores, reads } = db;
  const ls = { quickconverter_db_initialized: 'true' };
  const localStorage = {
    get length() { return Object.keys(ls).length; },
    key: (i) => Object.keys(ls)[i],
    getItem: (k) => (k in ls ? ls[k] : null),
    setItem: (k, v) => { ls[k] = String(v); },
    removeItem: (k) => { delete ls[k]; }
  };
  const env = {
    console: { log() {}, warn() {}, error() {} },
    URL,
    setTimeout,
    clearTimeout,
    localStorage,
    IDBKeyRange: { only: (value) => ({ only: value }) },
    indexedDB: { open: db.open },
    ...extra
  };
  env.window = env;
  env.self = env;
  env.globalThis = env;
  vm.createContext(env);
  vm.runInContext(read('src', 'services', 'platform.js'), env);
  vm.runInContext(read('src', 'services', 'storage.js'), env);
  return { S: env.StorageService, stores, ls, reads };
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

function library(parts = {}) {
  return {
    format: 'quickconverter-backup',
    version: 1,
    exportedAt: '2026-10-19T00:00:00.000Z',
    novels: [],
    chapters: [],
    preferences: {},
    deleted: { novels: {}, chapters: {} },
    ...parts
  };
}

const novel = (id, updatedAt, extra = {}) => ({
  id,
  title: `Book ${id}`,
  slug: id,
  createdAt: 1,
  updatedAt,
  nameList: [],
  glossaries: { locked: [], soft: [] },
  listsUpdatedAt: { namelist: 0, locked: 0, soft: 0 },
  ...extra
});
const chapter = (novelId, n, updatedAt, text = `text ${n}`) => ({ id: `${novelId}_ch${n}`, novelId, chapterNumber: n, title: `Chapter ${n}`, rawText: text, updatedAt });

let finished = false;
process.on('beforeExit', () => {
  if (!finished) {
    console.error('Library Sync suite stopped before its last test (a promise never settled)');
    process.exitCode = 1;
  }
});

(async () => {
  // --- Every write leaves a time, every delete a marker ---

  await test('books and name lists record when they last changed', async () => {
    const { S, stores } = makeEnv();
    await S.addNovel({ id: 'n1', title: 'One', slug: 'one' });
    const added = stores.novels.n1.updatedAt;
    assert(Number.isFinite(added) && added > 0, 'addNovel stamps updatedAt');
    await wait(5);
    await S.updateNovel('n1', { title: 'One!' });
    assert(stores.novels.n1.updatedAt > added, 'updateNovel moves it forward');
    await S.saveNameList('n1', [{ id: 'a', original: 'Lin Dong', translation: 'Lâm Động', addedAt: 1 }]);
    assert(Number.isFinite(stores.novels['namelist::n1'].updatedAt), 'a name list records its own time');
    const exported = await S.exportAll();
    const book = exported.novels.find((b) => b.id === 'n1');
    assert.strictEqual(book.listsUpdatedAt.namelist, stores.novels['namelist::n1'].updatedAt, 'exported with each list\'s time');
    assert.deepStrictEqual(plain(exported.deleted), { novels: {}, chapters: {}, names: {}, common: { lists: {}, entries: {} }, tags: {} }, 'and the deletion markers');
  });

  await test('deleting a book or a chapter leaves a marker that sync carries to other devices', async () => {
    const { S } = makeEnv();
    await S.addNovel({ id: 'n1', title: 'One', slug: 'one' });
    await S.addNovel({ id: 'n2', title: 'Two', slug: 'two' });
    await S.saveChapter({ novelId: 'n2', chapterNumber: 3, title: 'Three', rawText: 'x' });
    const before = Date.now();
    await S.deleteNovel('n1');
    await S.deleteChapter('n2', 3);
    const { deleted } = await S.exportAll();
    assert(deleted.novels.n1 >= before, 'book marker with its time');
    assert(deleted.chapters.n2_ch3 >= before, 'chapter marker with its time');
  });

  // --- Name list entries: their own times and deletion markers ---

  await test('each name entry records when it was added or edited; removing one leaves a marker', async () => {
    const { S, stores } = makeEnv();
    await S.addNovel({ id: 'n1', title: 'One', slug: 'one' });
    const a = await S.addNameEntry('n1', { original: 'Lin Dong', translation: 'Lâm Động' });
    const b = await S.addNameEntry('n1', { original: 'Wang Lin', translation: 'Vương Lâm' });
    const listOf = () => stores.novels['namelist::n1'].list;
    const timeOf = (id) => listOf().find((e) => e.id === id).updatedAt;
    assert(timeOf(a.id) > 0 && timeOf(b.id) > 0, 'new entries are stamped');
    const aTime = timeOf(a.id);
    await wait(5);
    await S.updateNameEntry('n1', b.id, { translation: 'Vương Lâm!' });
    assert.strictEqual(timeOf(a.id), aTime, 'untouched entries keep their time');
    assert(timeOf(b.id) > aTime, 'an edit moves its time forward');
    const bTime = timeOf(b.id);
    await wait(5);
    await S.saveNameList('n1', listOf().map((e) => ({ ...e, isNew: false })));
    assert.strictEqual(timeOf(b.id), bTime, 'marking names as seen is not an edit');
    await S.deleteNameEntry('n1', a.id);
    const { deleted } = await S.exportAll();
    assert(deleted.names.n1.namelist[a.id] >= bTime, 'a removed entry leaves a marker');
  });

  await test('moving a term between glossaries removes it from one list and adds it to the other', async () => {
    const { S } = makeEnv();
    await S.addNovel({ id: 'n1', title: 'One', slug: 'one' });
    const soft = await S.addNameEntry('n1', { original: 'Thanh Dương', translation: 'Qingyang' }, 'soft');
    const moved = await S.moveNameEntry('n1', soft.id, 'soft', 'locked');
    const { deleted, novels } = await S.exportAll();
    assert(deleted.names.n1.soft[soft.id], 'marker in the source list');
    const book = novels.find((n) => n.id === 'n1');
    assert(book.glossaries.locked.some((e) => e.id === moved.id && e.updatedAt > 0), 'stamped entry in the target list');
  });

  // --- Sync summaries: what sync reads instead of every chapter ---

  await test('each book keeps a summary of its chapters (id, number, change time) through every write', async () => {
    const { S, stores } = makeEnv();
    await S.addNovel({ id: 'n1', title: 'One', slug: 'one' });
    const c1 = await S.saveChapter({ novelId: 'n1', chapterNumber: 1, title: 'x', rawText: 'x' });
    const c2 = await S.saveChapter({ novelId: 'n1', chapterNumber: 51, title: 'y', rawText: 'y' });
    await wait(5);
    const c1b = await S.updateChapter('n1', 1, { rawText: 'x2' });
    await S.deleteChapter('n1', 51);
    assert.deepStrictEqual(plain(stores.syncState.n1.chapters), { n1_ch1: [c1b.updatedAt, 1] }, 'save, update and delete keep it current');
    assert(c1b.updatedAt > c1.updatedAt && c2.updatedAt);

    await S.applySync({ novels: [], chapters: [chapter('n1', 7, 77)], deleteNovels: [], deleteChapters: ['n1_ch1'], preferences: {} }, null);
    assert.deepStrictEqual(plain(stores.syncState.n1.chapters), { n1_ch7: [77, 7] }, 'and changes a sync applies');

    await S.deleteNovel('n1');
    assert.strictEqual(stores.syncState.n1, undefined, 'a deleted book loses its summary');
  });

  await test('the sync snapshot has every book and its chapter times without reading any chapter text', async () => {
    const { S, reads } = makeEnv();
    await S.addNovel({ id: 'n1', title: 'One', slug: 'one' });
    await S.saveNameList('n1', [{ id: 'a', original: 'A', translation: 'Á', addedAt: 1 }]);
    const c = await S.saveChapter({ novelId: 'n1', chapterNumber: 3, title: 'x', rawText: 'x' });
    reads.chapterGetAll = 0;
    const snapshot = await S.getSyncSnapshot();
    assert.strictEqual(reads.chapterGetAll, 0, 'no chapter read');
    assert.deepStrictEqual(plain(snapshot.chapterTimes), { n1: { n1_ch3: [c.updatedAt, 3] } });
    assert.strictEqual(snapshot.novels[0].nameList[0].original, 'A', 'books come with their name lists');
    assert(snapshot.deleted && snapshot.preferences, 'and the markers and settings');
    const loaded = await S.getChaptersByIds(['n1_ch3', 'missing']);
    assert.deepStrictEqual(plain(loaded.map((ch) => ch.rawText)), ['x'], 'chapters are loaded by id only when needed');
  });

  await test('a library from before summaries gets them built once', async () => {
    const { S, stores, reads } = makeEnv();
    stores.novels.n1 = { id: 'n1', title: 'Old', slug: 'old', updatedAt: 5 };
    stores.chapters.n1_ch1 = { id: 'n1_ch1', novelId: 'n1', chapterNumber: 1, rawText: 'old', updatedAt: 6 };
    stores.novels.n2 = { id: 'n2', title: 'Empty', slug: 'empty', updatedAt: 5 };
    const first = await S.getSyncSnapshot();
    assert.deepStrictEqual(plain(first.chapterTimes), { n1: { n1_ch1: [6, 1] }, n2: {} });
    assert.strictEqual(reads.chapterGetAll, 1, 'one full read to build them');
    await S.getSyncSnapshot();
    assert.strictEqual(reads.chapterGetAll, 1, 'never again');
    await S.importAll(library({ novels: [novel('n3', 1)], chapters: [chapter('n3', 2, 9)] }), { replace: true });
    const afterImport = await S.getSyncSnapshot();
    assert.deepStrictEqual(plain(afterImport.chapterTimes), { n3: { n3_ch2: [9, 2] } }, 'an import rebuilds them');
  });

  // --- Change tracking (what triggers an automatic sync) ---

  await test('every change to the library is announced and leaves a "not synced yet" mark; applying a sync does not', async () => {
    const { S, ls } = makeEnv();
    const seen = [];
    const stop = S.onLibraryChanged((change) => seen.push(change.kind));
    await S.addNovel({ id: 'n1', title: 'One', slug: 'one' });
    await S.updateNovel('n1', { title: 'One!' });
    await S.saveNameList('n1', [{ id: 'a', original: 'A', translation: 'Á', addedAt: 1 }]);
    await S.saveChapter({ novelId: 'n1', chapterNumber: 1, title: 'x', rawText: 'x' });
    await S.updateChapter('n1', 1, { rawText: 'y' });
    await S.setLastRead('n1', { chapterNumber: 1, paragraph: 2 });
    await S.deleteChapter('n1', 1);
    await S.deleteNovel('n1');
    assert.deepStrictEqual(seen, ['novel', 'novel', 'names', 'chapter', 'chapter', 'reading', 'chapter', 'novel']);
    assert(Number(ls.quickconverter_sync_dirty_at) > 0, 'marked as changed since the last sync');
    seen.length = 0;
    await S.applySync({ novels: [novel('n2', 5)], chapters: [chapter('n2', 1, 5)], deleteNovels: [], deleteChapters: [], preferences: {} }, null);
    assert.deepStrictEqual(seen, [], 'changes that came from a sync are not announced again');
    stop();
    await S.addNovel({ id: 'n3', title: 'Three', slug: 'three' });
    assert.deepStrictEqual(seen, [], 'stops listening');
  });

  // --- AutoSync: when the library syncs by itself ---

  function fakeClock(start = 1000000) {
    let t = start;
    let seq = 0;
    const timers = new Map();
    return {
      now: () => t,
      setTimeout: (fn, ms) => { const id = ++seq; timers.set(id, { at: t + ms, fn }); return id; },
      clearTimeout: (id) => { timers.delete(id); },
      async advance(ms) {
        const end = t + ms;
        for (;;) {
          const due = Array.from(timers.entries()).filter(([, v]) => v.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
          if (!due) break;
          timers.delete(due[0]);
          t = due[1].at;
          due[1].fn();
          for (let i = 0; i < 10; i++) await Promise.resolve();
        }
        t = end;
      },
      pending: () => timers.size
    };
  }

  function autoSyncHarness({ lastSyncAgoMs = null, dirty = false, enabled = true, syncImpl } = {}) {
    const env = { console: { log() {}, warn() {}, error() {} } };
    env.globalThis = env;
    vm.createContext(env);
    vm.runInContext(read('src', 'services', 'auto-sync.js'), env);
    const clock = fakeClock();
    const prefs = {};
    if (lastSyncAgoMs !== null) prefs.quickconverter_last_sync_at = new Date(clock.now() - lastSyncAgoMs).toISOString();
    if (dirty) prefs.quickconverter_sync_dirty_at = String(clock.now() - 1);
    if (!enabled) prefs.quickconverter_auto_sync = 'false';
    const syncs = [];
    const holds = [];
    const statuses = [];
    let changeListener = null;
    let visibleListener = null;
    const auto = env.AutoSync.create({
      sync: syncImpl || (async () => { syncs.push(clock.now()); prefs.quickconverter_last_sync_at = new Date(clock.now()).toISOString(); return { received: { novels: 0, chapters: 0, deleted: 0 } }; }),
      getPreference: (k, d) => (k in prefs ? prefs[k] : d),
      setPreference: (k, v) => { prefs[k] = String(v); },
      removePreference: (k) => { delete prefs[k]; },
      subscribeChanges: (fn) => { changeListener = fn; return () => { changeListener = null; }; },
      subscribeVisible: (fn) => { visibleListener = fn; return () => { visibleListener = null; }; },
      hold: (text) => holds.push(['hold', text]),
      release: () => holds.push(['release']),
      onStatus: (s) => statuses.push(plain(s)),
      now: clock.now,
      setTimeout: clock.setTimeout,
      clearTimeout: clock.clearTimeout
    });
    return { auto, clock, prefs, syncs, holds, statuses, change: () => changeListener && changeListener({ kind: 'chapter' }), visible: () => visibleListener && visibleListener() };
  }

  await test('on open the library syncs shortly after, unless it synced moments ago and nothing changed', async () => {
    const fresh = autoSyncHarness({ lastSyncAgoMs: null });
    fresh.auto.start();
    await fresh.clock.advance(1999);
    assert.strictEqual(fresh.syncs.length, 0, 'lets the page settle first');
    await fresh.clock.advance(1);
    assert.strictEqual(fresh.syncs.length, 1, 'never synced: syncs on open');

    const recent = autoSyncHarness({ lastSyncAgoMs: 10 * 1000 });
    recent.auto.start();
    await recent.clock.advance(5000);
    assert.strictEqual(recent.syncs.length, 0, 'synced 10 s ago: no need');

    const recentDirty = autoSyncHarness({ lastSyncAgoMs: 10 * 1000, dirty: true });
    recentDirty.auto.start();
    await recentDirty.clock.advance(5000);
    assert.strictEqual(recentDirty.syncs.length, 1, 'but something changed since: syncs');
  });

  await test('changes sync about 30 s after the last one, as a single sync', async () => {
    const h = autoSyncHarness({ lastSyncAgoMs: 1000 });
    h.auto.start();
    h.change();
    await h.clock.advance(20000);
    h.change();
    h.change();
    await h.clock.advance(29999);
    assert.strictEqual(h.syncs.length, 0, 'waits for the changes to settle');
    await h.clock.advance(1);
    assert.strictEqual(h.syncs.length, 1, 'one sync for the burst');
    assert.strictEqual(h.prefs.quickconverter_sync_dirty_at, undefined, 'the change mark is cleared after syncing');
  });

  await test('coming back to the app syncs if the last sync is over a minute old; it also syncs every 15 minutes while open', async () => {
    const h = autoSyncHarness({ lastSyncAgoMs: 1000 });
    h.auto.start();
    h.visible();
    await h.clock.advance(3000);
    assert.strictEqual(h.syncs.length, 0, 'just synced');
    await h.clock.advance(60000);
    h.visible();
    await h.clock.advance(3000);
    assert.strictEqual(h.syncs.length, 1, 'over a minute: syncs');
    await h.clock.advance(15 * 60 * 1000);
    assert.strictEqual(h.syncs.length, 2, 'and periodically');
  });

  await test('a sync never overlaps another; a change during a sync leads to one more sync after it', async () => {
    let finish = null;
    const syncs = [];
    const h = autoSyncHarness({
      lastSyncAgoMs: null,
      syncImpl: () => { syncs.push('start'); return new Promise((resolve) => { finish = () => resolve({ received: { novels: 0, chapters: 0, deleted: 0 } }); }); }
    });
    h.auto.start();
    await h.clock.advance(2000);
    assert.deepStrictEqual(syncs, ['start']);
    h.change();
    await h.clock.advance(31000);
    assert.deepStrictEqual(syncs, ['start'], 'no second sync while the first runs');
    finish();
    for (let i = 0; i < 10; i++) await Promise.resolve();
    await h.clock.advance(31000);
    assert.deepStrictEqual(syncs, ['start', 'start'], 'the change made during it syncs afterwards');
  });

  await test('another open page that is syncing right now is left alone; a stale lock is ignored', async () => {
    const h = autoSyncHarness({ lastSyncAgoMs: null });
    h.prefs.quickconverter_sync_lock = String(h.clock.now());
    h.auto.start();
    await h.clock.advance(2000);
    assert.strictEqual(h.syncs.length, 0, 'another page holds the lock');
    await h.clock.advance(3 * 60 * 1000);
    assert.strictEqual(h.syncs.length, 1, 'tries again later and a lock older than 2 minutes is stale');
    assert.strictEqual(h.prefs.quickconverter_sync_lock, undefined, 'lets go of its own lock');
  });

  await test('signed out: it waits quietly; other errors are reported and retried in 5 minutes', async () => {
    let signedOutCalls = 0;
    const signedOut = autoSyncHarness({ lastSyncAgoMs: null, syncImpl: async () => { signedOutCalls++; throw new Error('No Google auth token returned'); } });
    signedOut.auto.start();
    await signedOut.clock.advance(2000);
    assert.strictEqual(signedOut.statuses[signedOut.statuses.length - 1].state, 'signed-out');
    await signedOut.clock.advance(10 * 60 * 1000);
    assert.strictEqual(signedOutCalls, 1, 'no retries while signed out');

    let calls = 0;
    const failing = autoSyncHarness({ lastSyncAgoMs: null, syncImpl: async () => { calls++; if (calls === 1) throw new Error('Google Drive upload failed (503)'); return { received: { novels: 0, chapters: 0, deleted: 0 } }; } });
    failing.auto.start();
    await failing.clock.advance(2000);
    const error = failing.statuses[failing.statuses.length - 1];
    assert.strictEqual(error.state, 'error');
    assert(/503/.test(error.error));
    await failing.clock.advance(5 * 60 * 1000);
    assert.strictEqual(calls, 2, 'retried');
    assert.strictEqual(failing.statuses[failing.statuses.length - 1].state, 'idle');
  });

  await test('while syncing it keeps the app alive and reports progress; turned off, it does nothing', async () => {
    const h = autoSyncHarness({ lastSyncAgoMs: null });
    h.auto.start();
    await h.clock.advance(2000);
    assert.deepStrictEqual(plain(h.holds), [['hold', 'Syncing library…'], ['release']]);
    assert.deepStrictEqual(h.statuses.map((s) => s.state), ['syncing', 'idle']);
    assert(h.statuses[1].lastSyncAt, 'reports when it synced');

    const off = autoSyncHarness({ lastSyncAgoMs: null, dirty: true, enabled: false });
    off.auto.start();
    off.change();
    off.visible();
    await off.clock.advance(60 * 60 * 1000);
    assert.strictEqual(off.syncs.length, 0);
    assert.strictEqual(off.statuses[off.statuses.length - 1].state, 'off');
  });

  await test('pages that show the library load the sync code after storage', () => {
    for (const view of ['library', 'novel', 'reader']) {
      const html = read('src', 'views', `${view}.html`);
      const storageAt = html.indexOf('../services/storage.js');
      const cloudAt = html.indexOf('../services/cloud-sync.js');
      const autoAt = html.indexOf('../services/auto-sync.js');
      assert(storageAt > -1 && cloudAt > storageAt && autoAt > cloudAt, `${view}.html loads storage, cloud-sync, then auto-sync`);
    }
  });

  // --- The merge itself (pure) ---

  await test('with nothing in Drive yet, the merge is this device\'s library and changes nothing here', () => {
    const { S } = makeEnv();
    const local = library({ novels: [novel('n1', 10)], chapters: [chapter('n1', 1, 10)] });
    const { library: merged, apply } = S.mergeLibraries(local, null);
    assert.deepStrictEqual(plain(merged.novels.map((b) => b.id)), ['n1']);
    assert.deepStrictEqual(plain(apply), { novels: [], chapters: [], deleteNovels: [], deleteChapters: [], preferences: {}, commonLists: [], deleteCommonLists: [], tags: [], deleteTags: [] });
  });

  await test('books and chapters from either device end up on both', () => {
    const { S } = makeEnv();
    const local = library({ novels: [novel('n1', 10)], chapters: [chapter('n1', 1, 10)] });
    const remote = library({ novels: [novel('n2', 20)], chapters: [chapter('n2', 1, 20), chapter('n1', 2, 30)] });
    const { library: merged, apply } = S.mergeLibraries(local, remote);
    assert.deepStrictEqual(plain(merged.novels.map((b) => b.id).sort()), ['n1', 'n2']);
    assert.deepStrictEqual(plain(merged.chapters.map((c) => c.id).sort()), ['n1_ch1', 'n1_ch2', 'n2_ch1']);
    assert.deepStrictEqual(plain(apply.novels.map((b) => b.id)), ['n2'], 'only what this device lacks is written here');
    assert.deepStrictEqual(plain(apply.chapters.map((c) => c.id).sort()), ['n1_ch2', 'n2_ch1']);
  });

  await test('the newer copy of a book or chapter wins; an equal or older copy changes nothing', () => {
    const { S } = makeEnv();
    const local = library({
      novels: [novel('n1', 50, { title: 'Local title' }), novel('n2', 10, { title: 'Old' })],
      chapters: [chapter('n1', 1, 50, 'local text'), chapter('n1', 2, 10, 'old text')]
    });
    const remote = library({
      novels: [novel('n1', 40, { title: 'Remote title' }), novel('n2', 30, { title: 'New' })],
      chapters: [chapter('n1', 1, 40, 'remote text'), chapter('n1', 2, 30, 'translated text')]
    });
    const { library: merged, apply } = S.mergeLibraries(local, remote);
    const byId = (list, id) => list.find((x) => x.id === id);
    assert.strictEqual(byId(merged.novels, 'n1').title, 'Local title');
    assert.strictEqual(byId(merged.novels, 'n2').title, 'New');
    assert.strictEqual(byId(merged.chapters, 'n1_ch1').rawText, 'local text');
    assert.strictEqual(byId(merged.chapters, 'n1_ch2').rawText, 'translated text');
    assert.deepStrictEqual(plain(apply.novels.map((b) => b.id)), ['n2']);
    assert.deepStrictEqual(plain(apply.chapters.map((c) => c.id)), ['n1_ch2']);

    const same = S.mergeLibraries(local, local);
    assert.deepStrictEqual(plain(same.apply.novels), [], 'syncing with an identical copy writes nothing');
    assert.deepStrictEqual(plain(same.apply.chapters), []);
  });

  await test('the reading position follows the device that read last, whatever else changed', () => {
    const { S } = makeEnv();
    const local = library({ novels: [novel('n1', 50, { title: 'Synced catalog', lastRead: { chapterNumber: 3, paragraph: 0, updatedAt: 100 } })] });
    const remote = library({ novels: [novel('n1', 40, { title: 'Old', lastRead: { chapterNumber: 120, paragraph: 7, updatedAt: 200 } })] });
    const { library: merged, apply } = S.mergeLibraries(local, remote);
    const book = merged.novels[0];
    assert.strictEqual(book.title, 'Synced catalog', 'the newer book record');
    assert.deepStrictEqual(plain(book.lastRead), { chapterNumber: 120, paragraph: 7, updatedAt: 200 }, 'with the later reading position');
    assert.strictEqual(apply.novels.length, 1, 'written here because the position changed');
  });

  await test('each name list and glossary combines both copies; its time is the newest of either', () => {
    const { S } = makeEnv();
    const names = (label) => [{ id: label, original: label, translation: label, addedAt: 1 }];
    const local = library({ novels: [novel('n1', 10, { nameList: names('local-names'), glossaries: { locked: names('local-locked'), soft: [] }, listsUpdatedAt: { namelist: 50, locked: 10, soft: 0 } })] });
    const remote = library({ novels: [novel('n1', 10, { nameList: names('remote-names'), glossaries: { locked: names('remote-locked'), soft: names('remote-soft') }, listsUpdatedAt: { namelist: 40, locked: 30, soft: 5 } })] });
    const { library: merged } = S.mergeLibraries(local, remote);
    const book = merged.novels[0];
    assert.deepStrictEqual(plain(book.nameList.map((e) => e.id).sort()), ['local-names', 'remote-names']);
    assert.deepStrictEqual(plain(book.glossaries.locked.map((e) => e.id).sort()), ['local-locked', 'remote-locked']);
    assert.deepStrictEqual(plain(book.glossaries.soft.map((e) => e.id)), ['remote-soft']);
    assert.deepStrictEqual(plain(book.listsUpdatedAt), { namelist: 50, locked: 30, soft: 5 });
  });

  const entry = (id, original, translation, updatedAt, extra = {}) => ({ id, original, translation, addedAt: 1, updatedAt, ...extra });
  const withNames = (id, lists, times = {}) => novel(id, 10, {
    nameList: lists.namelist || [],
    glossaries: { locked: lists.locked || [], soft: lists.soft || [] },
    listsUpdatedAt: { namelist: times.namelist || 0, locked: times.locked || 0, soft: times.soft || 0 }
  });

  await test('name lists merge entry by entry: additions and edits from both devices are kept', () => {
    const { S } = makeEnv();
    const local = library({ novels: [withNames('n1', { namelist: [entry('a', 'Lin Dong', 'Lâm Động', 50), entry('c', 'Xiao Yan', 'Tiêu Viêm', 10)] }, { namelist: 50 })] });
    const remote = library({ novels: [withNames('n1', { namelist: [entry('b', 'Wang Lin', 'Vương Lâm', 60), entry('c', 'Xiao Yan', 'Tiêu Viêm (edited)', 40)] }, { namelist: 60 })] });
    const { library: merged, apply } = S.mergeLibraries(local, remote);
    const names = merged.novels[0].nameList;
    assert.deepStrictEqual(plain(names.map((e) => e.id).sort()), ['a', 'b', 'c'], 'both additions');
    assert.strictEqual(names.find((e) => e.id === 'c').translation, 'Tiêu Viêm (edited)', 'the newer edit of the same entry');
    assert.strictEqual(merged.novels[0].listsUpdatedAt.namelist, 60, 'the list time follows its newest entry');
    assert.strictEqual(apply.novels.length, 1, 'written here because it gained entries');
  });

  await test('a removed name stays removed on the other device, unless it was edited after', () => {
    const { S } = makeEnv();
    const local = library({ novels: [withNames('n1', { namelist: [entry('a', 'Lin Dong', 'Lâm Động', 10), entry('b', 'Wang Lin', 'Vương Lâm', 90)] }, { namelist: 90 })] });
    const remote = library({
      novels: [withNames('n1', { namelist: [] }, { namelist: 50 })],
      deleted: { novels: {}, chapters: {}, names: { n1: { namelist: { a: 50, b: 50 } } } }
    });
    const { library: merged } = S.mergeLibraries(local, remote);
    assert.deepStrictEqual(plain(merged.novels[0].nameList.map((e) => e.id)), ['b'], 'a removed; b edited after the removal stays');
    assert.deepStrictEqual(plain(merged.deleted.names.n1.namelist), { a: 50 }, 'the outdated marker for b is dropped');
  });

  await test('the same name added on both devices ends up once; old entries without times simply combine', () => {
    const { S } = makeEnv();
    const local = library({ novels: [withNames('n1', { namelist: [entry('x1', 'Lin Dong', 'Lâm Động', 30), { id: 'old1', original: 'Old A', translation: 'A', addedAt: 1 }] })] });
    const remote = library({ novels: [withNames('n1', { namelist: [entry('x2', 'lin dong ', 'Lâm Động (fixed)', 70), { id: 'old2', original: 'Old B', translation: 'B', addedAt: 1 }] })] });
    const { library: merged } = S.mergeLibraries(local, remote);
    const names = merged.novels[0].nameList;
    const lin = names.filter((e) => e.original.trim().toLowerCase() === 'lin dong');
    assert.strictEqual(lin.length, 1, 'one entry');
    assert.strictEqual(lin[0].translation, 'Lâm Động (fixed)', 'the newer one');
    assert.deepStrictEqual(plain(names.map((e) => e.id).filter((id) => id.startsWith('old')).sort()), ['old1', 'old2']);
  });

  await test('a glossary move made on one device arrives as a move', () => {
    const { S } = makeEnv();
    const local = library({ novels: [withNames('n1', { soft: [entry('s1', 'Thanh Dương', 'Qingyang', 10)] }, { soft: 10 })] });
    const remote = library({
      novels: [withNames('n1', { locked: [entry('l1', 'Thanh Dương', 'Qingyang', 80)] }, { locked: 80, soft: 80 })],
      deleted: { novels: {}, chapters: {}, names: { n1: { soft: { s1: 80 } } } }
    });
    const { library: merged } = S.mergeLibraries(local, remote);
    assert.deepStrictEqual(plain(merged.novels[0].glossaries.soft), []);
    assert.deepStrictEqual(plain(merged.novels[0].glossaries.locked.map((e) => e.id)), ['l1']);
  });

  await test('both devices reach the same merge, so they never keep re-uploading each other\'s copy', () => {
    const { S } = makeEnv();
    const one = library({ novels: [withNames('n1', { namelist: [entry('a', 'A', 'a', 30, { addedAt: 3 }), entry('c', 'C', 'c', 10, { addedAt: 1 })] }, { namelist: 30 })] });
    const two = library({ novels: [withNames('n1', { namelist: [entry('b', 'B', 'b', 20, { addedAt: 2 }), entry('c', 'C', 'c', 10, { addedAt: 1 })] }, { namelist: 20 })] });
    const ab = S.mergeLibraries(one, two).library.novels[0];
    const ba = S.mergeLibraries(two, one).library.novels[0];
    assert.deepStrictEqual(plain(ab.nameList), plain(ba.nameList), 'same list in the same order, whichever side merges');
    assert.deepStrictEqual(plain(ab.nameList.map((e) => e.id)), ['a', 'b', 'c'], 'newest first');

    const oldA = library({ novels: [novel('n2', 0, { title: 'Cover A' })] });
    const oldB = library({ novels: [novel('n2', 0, { title: 'Cover B' })] });
    assert.strictEqual(S.mergeLibraries(oldA, oldB).library.novels[0].title, S.mergeLibraries(oldB, oldA).library.novels[0].title, 'equal times: the same copy wins on both sides');
    const sameName = (title) => library({ novels: [withNames('n3', { namelist: [entry('x', 'Lin', title, 0)] })] });
    assert.strictEqual(
      S.mergeLibraries(sameName('Lâm'), sameName('Lam')).library.novels[0].nameList[0].translation,
      S.mergeLibraries(sameName('Lam'), sameName('Lâm')).library.novels[0].nameList[0].translation,
      'old entries without times: the same edit wins on both sides'
    );
  });

  await test('a book deleted on one device is deleted on the other, unless it was changed after', () => {
    const { S } = makeEnv();
    const local = library({
      novels: [novel('n1', 10), novel('n2', 10), novel('n3', 500)],
      chapters: [chapter('n1', 1, 10), chapter('n2', 1, 10), chapter('n2', 2, 10)]
    });
    const remote = library({ deleted: { novels: { n1: 100, n3: 100 }, chapters: { n2_ch2: 100 } } });
    const { library: merged, apply } = S.mergeLibraries(local, remote);
    assert.deepStrictEqual(plain(merged.novels.map((b) => b.id).sort()), ['n2', 'n3'], 'n1 deleted; n3 re-added after the deletion stays');
    assert.deepStrictEqual(plain(merged.chapters.map((c) => c.id)), ['n2_ch1'], 'the deleted book\'s chapters and the deleted chapter go');
    assert.deepStrictEqual(plain(apply.deleteNovels), ['n1']);
    assert.deepStrictEqual(plain(apply.deleteChapters.sort()), ['n1_ch1', 'n2_ch2']);
    assert.deepStrictEqual(plain(merged.deleted.novels), { n1: 100 }, 'the outdated n3 marker is dropped');
    assert.deepStrictEqual(plain(merged.deleted.chapters), { n2_ch2: 100 });

    const back = S.mergeLibraries(library({ novels: [novel('n2', 10)] }), library({ novels: [novel('n1', 10)], deleted: { novels: {}, chapters: {} } }));
    assert(back.library.novels.some((b) => b.id === 'n1'), 'without a marker a book is never dropped');
  });

  await test('settings stay as they are on this device; only missing ones are filled in, never API keys', () => {
    const { S } = makeEnv();
    const local = library({ preferences: { quickconverter_reader_font_size: '20' } });
    const remote = library({ preferences: { quickconverter_reader_font_size: '24', quickconverter_reader_theme: 'sepia', quickconverter_deepseek_key: 'SECRET' } });
    const { library: merged, apply } = S.mergeLibraries(local, remote);
    assert.deepStrictEqual(plain(apply.preferences), { quickconverter_reader_theme: 'sepia' });
    assert.strictEqual(merged.preferences.quickconverter_reader_font_size, '20');
    assert.strictEqual(merged.preferences.quickconverter_deepseek_key, undefined);
  });

  await test('an older backup without times never overwrites this device, but its extra books are added', () => {
    const { S } = makeEnv();
    const local = library({ novels: [novel('n1', 10, { title: 'Mine' })], chapters: [chapter('n1', 1, 10, 'mine')] });
    const old = { format: 'quickconverter-backup', version: 1, novels: [{ id: 'n1', title: 'Old' }, { id: 'n9', title: 'Extra' }], chapters: [{ id: 'n1_ch1', novelId: 'n1', chapterNumber: 1, rawText: 'old' }], preferences: {} };
    const { library: merged, apply } = S.mergeLibraries(local, old);
    assert.strictEqual(merged.novels.find((b) => b.id === 'n1').title, 'Mine');
    assert.strictEqual(merged.chapters.find((c) => c.id === 'n1_ch1').rawText, 'mine');
    assert.deepStrictEqual(plain(apply.novels.map((b) => b.id)), ['n9']);
  });

  // --- Applying a merge on this device ---

  await test('applySync writes the merged changes here, keeping their times, and remembers the markers', async () => {
    const { S, stores, ls } = makeEnv();
    await S.addNovel({ id: 'n1', title: 'One', slug: 'one' });
    await S.addNovel({ id: 'gone', title: 'Gone', slug: 'gone' });
    await S.saveChapter({ novelId: 'gone', chapterNumber: 1, title: 'x', rawText: 'x' });
    await S.applySync({
      novels: [novel('n2', 77, { nameList: [{ id: 'a', original: 'A', translation: 'Á', addedAt: 1 }], listsUpdatedAt: { namelist: 66, locked: 0, soft: 0 } })],
      chapters: [chapter('n2', 1, 88, 'remote')],
      deleteNovels: ['gone'],
      deleteChapters: ['gone_ch1'],
      preferences: { quickconverter_reader_theme: 'sepia' }
    }, { novels: { gone: 99 }, chapters: {} });
    assert.strictEqual(stores.novels.n2.updatedAt, 77, 'the book keeps its time, so it does not look newly changed');
    assert.strictEqual(stores.novels.n2.listsUpdatedAt, undefined, 'list times live on the list records');
    assert.strictEqual(stores.novels['namelist::n2'].updatedAt, 66);
    assert.strictEqual(stores.novels['namelist::n2'].list[0].id, 'a');
    assert.strictEqual(stores.chapters.n2_ch1.updatedAt, 88);
    assert.strictEqual(stores.novels.gone, undefined);
    assert.strictEqual(stores.chapters.gone_ch1, undefined);
    assert.strictEqual(ls.quickconverter_reader_theme, 'sepia');
    assert.deepStrictEqual(plain((await S.exportAll()).deleted), { novels: { gone: 99 }, chapters: {}, names: {}, common: { lists: {}, entries: {} }, tags: {} }, 'markers kept for the next sync');
    assert(stores.novels.n1, 'untouched books stay');
  });

  await test('restoring a backup file keeps list times on the list records', async () => {
    const { S, stores } = makeEnv();
    await S.importAll(library({ novels: [novel('n5', 5, { nameList: [{ id: 'z', original: 'Z', translation: 'Z', addedAt: 1 }], listsUpdatedAt: { namelist: 55, locked: 0, soft: 0 } })] }), { replace: true });
    assert.strictEqual(stores.novels.n5.listsUpdatedAt, undefined);
    assert.strictEqual(stores.novels['namelist::n5'].updatedAt, 55);
  });

  // --- Recycle bin ---

  const DAY = 24 * 60 * 60 * 1000;

  await test('deleting a book moves it to the recycle bin: hidden from the library, chapters kept, restorable', async () => {
    const { S, stores } = makeEnv();
    await S.addNovel({ id: 'n1', title: 'One', slug: 'one' });
    await S.addNovel({ id: 'n2', title: 'Two', slug: 'two' });
    await S.saveChapter({ novelId: 'n1', chapterNumber: 1, title: 'C1', rawText: 'x' });
    await S.moveNovelToBin('n1');
    assert.deepStrictEqual((await S.getManagedNovels()).map((n) => n.id), ['n2'], 'gone from the library');
    assert.strictEqual(await S.isNovelManaged('one'), false, 'no longer counts as a library book');
    assert(stores.chapters.n1_ch1, 'its chapters stay');
    assert(Number.isFinite(stores.novels.n1.deletedAt), 'marked with when it was deleted');
    const bin = await S.getRecycleBin();
    assert.deepStrictEqual(bin.map((b) => [b.id, b.title, b.daysLeft]), [['n1', 'One', 60]], 'in the bin, 60 days left');
    assert.strictEqual((await S.getNovelById('n1')).title, 'One', 'still readable by id while in the bin');
    const book = (await S.exportAll()).novels.find((b) => b.id === 'n1');
    assert(Number.isFinite(book.deletedAt), 'sync carries the bin to other devices');
    await S.restoreNovel('n1');
    assert.deepStrictEqual((await S.getManagedNovels()).map((n) => n.id).sort(), ['n1', 'n2'], 'restored');
    assert.deepStrictEqual(await S.getRecycleBin(), [], 'bin empty again');
    assert(!stores.novels.n1.deletedAt, 'mark cleared');
  });

  await test('adding a book that is in the recycle bin brings it back instead of making a copy', async () => {
    const { S, stores } = makeEnv();
    await S.addNovel({ id: 'n1', title: 'One', slug: 'one' });
    await S.moveNovelToBin('n1');
    await S.addNovel({ id: 'n9', title: 'One', slug: 'one' });
    assert.deepStrictEqual((await S.getManagedNovels()).map((n) => n.id), ['n1'], 'the same book, restored');
    assert.strictEqual(stores.novels.n9, undefined, 'no copy');
  });

  await test('books in the recycle bin for more than 60 days are deleted for good; newer ones stay', async () => {
    const { S, stores } = makeEnv();
    await S.addNovel({ id: 'old', title: 'Old', slug: 'old' });
    await S.addNovel({ id: 'new', title: 'New', slug: 'new' });
    await S.saveChapter({ novelId: 'old', chapterNumber: 1, title: 'C1', rawText: 'x' });
    await S.moveNovelToBin('old');
    await S.moveNovelToBin('new');
    const now = Date.now();
    stores.novels.old.deletedAt = now - 61 * DAY;
    stores.novels.new.deletedAt = now - 10 * DAY;
    assert.deepStrictEqual((await S.getRecycleBin(now)).map((b) => [b.id, b.daysLeft]), [['new', 50], ['old', 0]], 'newest first, days left');
    const purged = await S.purgeRecycleBin(now);
    assert.deepStrictEqual(purged, ['old']);
    assert.strictEqual(stores.novels.old, undefined, 'deleted for good');
    assert.strictEqual(stores.chapters.old_ch1, undefined, 'with its chapters');
    assert(stores.novels.new, 'the newer one stays in the bin');
    assert(Number.isFinite((await S.exportAll()).deleted.novels.old), 'and the deletion syncs');
  });

  await test('Delete forever from the bin removes the book and its chapters now', async () => {
    const { S, stores } = makeEnv();
    await S.addNovel({ id: 'n1', title: 'One', slug: 'one' });
    await S.saveChapter({ novelId: 'n1', chapterNumber: 1, title: 'C1', rawText: 'x' });
    await S.moveNovelToBin('n1');
    await S.deleteNovelForever('n1');
    assert.strictEqual(stores.novels.n1, undefined);
    assert.strictEqual(stores.chapters.n1_ch1, undefined);
    assert.deepStrictEqual(await S.getRecycleBin(), []);
  });

  await test('refreshing a book replaces a placeholder title (the site name, Book <slug>) with the site title, and keeps a real one unless asked', async () => {
    const provider = {
      shortName: 'Sáng Tác Việt',
      name: 'Sáng Tác Việt (sangtacviet.com)',
      formatTitle: (slug, raw) => raw || `Book ${slug}`,
      fetchSeriesMetadata: async () => ({ title: 'Tu chân 4 vạn năm', totalChapters: 3339 })
    };
    const { S } = makeEnv({ ProviderRegistry: { getProviderForUrl: () => provider, getProviderForDomain: () => provider } });
    const url = (id) => `https://sangtacviet.com/truyen/69shu/1/${id}/`;
    await S.addNovel({ id: 'site', title: 'Sáng Tác Việt', slug: '69shu-19254', url: url(19254) });
    await S.addNovel({ id: 'fallback', title: 'Book 69shu-1', slug: '69shu-1', url: url(1) });
    await S.addNovel({ id: 'mine', title: 'My own name', slug: '69shu-2', url: url(2) });
    for (const id of ['site', 'fallback', 'mine']) await S.syncNovelMetadata(id);
    assert.strictEqual((await S.getNovelById('site')).title, 'Tu chân 4 vạn năm', 'the site name is replaced');
    assert.strictEqual((await S.getNovelById('fallback')).title, 'Tu chân 4 vạn năm', 'a Book <slug> fallback is replaced');
    assert.strictEqual((await S.getNovelById('mine')).title, 'My own name', 'a real title stays');
    await S.syncNovelMetadata('mine', { preferSiteTitle: true });
    assert.strictEqual((await S.getNovelById('mine')).title, 'Tu chân 4 vạn năm', 'unless the site title is preferred, as when a book is just added');
  });

  // --- Switching source from a chapter onward ---

  await test('chapter numbers are read from the title formats the sources use', () => {
    const { S } = makeEnv();
    const cases = [
      ['Thứ 2553 chương Trở lại', 2553],
      ['Chương 2553: Trở lại', 2553],
      ['Thứ 2,011 chương Ai?', 2011],
      ['第2553章 回归', 2553],
      ['Chapter 12 - Return', 12],
      ['chương 7', 7],
      ['Xin phép nghỉ 1 thiên', null],
      ['Kết thúc cảm nghĩ cùng báo trước', null]
    ];
    for (const [title, n] of cases) assert.strictEqual(S.chapterNumberOfTitle(title), n, title);
  });

  const sourceList = (slugs, from = 1) => slugs.map((slug, i) => ({ chapterNumber: i + 1, slug, title: `Chương ${from + i}: ${slug}`, url: `https://x/${slug}/` }));

  await test('the start of a new source is guessed from the chapter number in its titles, else its position', () => {
    const { S } = makeEnv();
    const list = [{ title: 'Lên khung thông tri!' }, { title: 'Chương 1: A' }, { title: 'Chương 2: B' }, { title: 'Chương 3: C' }];
    assert.strictEqual(S.guessSwitchStart(list, 2), 2, 'the chapter titled 2, past a notice');
    const untitled = [{ title: 'A' }, { title: 'B' }, { title: 'C' }];
    assert.strictEqual(S.guessSwitchStart(untitled, 2), 1, 'by position when titles have no numbers');
    assert.strictEqual(S.guessSwitchStart(untitled, 99), 2, 'clamped to the list');
    assert.strictEqual(S.guessSwitchStart([], 5), -1, 'nothing to pick');
  });

  await test('a switch keeps the chapters before it and continues from the picked chapter of the new source, renumbered', () => {
    const { S } = makeEnv();
    const main = sourceList(['a1', 'a2', 'a3', 'a4', 'a5']);
    const b = sourceList(['notice', 'b2', 'b3', 'b4', 'b5', 'b6']);
    const sw = { id: 's1', fromChapter: 4, slug: 'uukanshu-1', startSlug: 'b4' };
    const merged = plain(S.mergeSourceSwitches(main, [sw], { s1: b }));
    assert.deepStrictEqual(merged.map((c) => [c.chapterNumber, c.slug, c.source || null, c.sourceSlug || null]), [
      [1, 'a1', null, null], [2, 'a2', null, null], [3, 'a3', null, null],
      [4, 'b4', 's1', 'uukanshu-1'], [5, 'b5', 's1', 'uukanshu-1'], [6, 'b6', 's1', 'uukanshu-1']
    ]);
    assert.strictEqual(merged[3].url, 'https://x/b4/', 'the new source page');
    assert.strictEqual(merged[3].title, 'Chương 4: b4', 'its own title');
  });

  await test('several switches apply in chapter order, each from its own start', () => {
    const { S } = makeEnv();
    const main = sourceList(['a1', 'a2', 'a3', 'a4', 'a5', 'a6']);
    const b = sourceList(['b1', 'b2', 'b3', 'b4', 'b5', 'b6']);
    const c = sourceList(['c1', 'c2', 'c3', 'c4', 'c5', 'c6', 'c7']);
    const later = { id: 's2', fromChapter: 5, slug: 'host-c', startSlug: 'c6' };
    const earlier = { id: 's1', fromChapter: 3, slug: 'host-b', startSlug: 'b3' };
    const merged = plain(S.mergeSourceSwitches(main, [later, earlier], { s1: b, s2: c }));
    assert.deepStrictEqual(merged.map((c2) => `${c2.chapterNumber}:${c2.slug}`), ['1:a1', '2:a2', '3:b3', '4:b4', '5:c6', '6:c7']);
  });

  await test('when a switch source cannot be loaded or its start chapter is gone, the chapters it gave last time stay', () => {
    const { S } = makeEnv();
    const main = sourceList(['a1', 'a2', 'a3']);
    const sw = { id: 's1', fromChapter: 3, slug: 'host-b', startSlug: 'b3' };
    const previous = plain(S.mergeSourceSwitches(main, [sw], { s1: sourceList(['b1', 'b2', 'b3', 'b4']) }));
    const offline = plain(S.mergeSourceSwitches(main, [sw], {}, previous));
    assert.deepStrictEqual(offline.map((c) => `${c.chapterNumber}:${c.slug}`), ['1:a1', '2:a2', '3:b3', '4:b4'], 'not loaded');
    const renamed = plain(S.mergeSourceSwitches(main, [sw], { s1: sourceList(['x1', 'x2']) }, previous));
    assert.deepStrictEqual(renamed.map((c) => `${c.chapterNumber}:${c.slug}`), ['1:a1', '2:a2', '3:b3', '4:b4'], 'start gone');
  });

  function switchEnv() {
    const lists = {
      'qidian-1': sourceList(['a1', 'a2', 'a3', 'a4']).map((c) => ({ ...c, url: `https://sangtacviet.com/truyen/qidian/1/1/${c.slug}/` })),
      'uukanshu-2': [{ chapterNumber: 1, slug: 'note', title: 'Xin phép nghỉ', url: 'https://sangtacviet.com/truyen/uukanshu/1/2/note/' }]
        .concat(sourceList(['b1', 'b2', 'b3', 'b4', 'b5']).map((c, i) => ({ ...c, chapterNumber: i + 2, url: `https://sangtacviet.com/truyen/uukanshu/1/2/${c.slug}/` })))
    };
    const fails = new Set();
    const provider = {
      id: 'sangtacviet',
      fetchMode: 'page',
      parseUrl: (url) => {
        const m = String(url).match(/truyen\/([a-z0-9]+)\/\d+\/(\d+)/);
        return m ? { type: 'series', slug: `${m[1]}-${m[2]}`, seriesUrl: `https://sangtacviet.com/truyen/${m[1]}/1/${m[2]}/` } : null;
      },
      fetchChapterList: async (slug) => {
        if (fails.has(slug)) throw new Error('offline');
        return (lists[slug] || []).map((c) => ({ ...c }));
      }
    };
    const other = { id: 'wetriedtls', parseUrl: () => ({ type: 'series', slug: 'x', seriesUrl: 'https://wetriedtls.com/series/x' }), fetchChapterList: async () => [] };
    const registry = {
      getProviderForUrl: (url) => (/sangtacviet/.test(url) ? provider : (/wetriedtls/.test(url) ? other : null)),
      getProviderForDomain: () => provider
    };
    return { ...makeEnv({ ProviderRegistry: registry }), lists, fails };
  }

  async function switchBook(S) {
    await S.addNovel({ id: 'n1', title: 'Hokage', slug: 'qidian-1', url: 'https://sangtacviet.com/truyen/qidian/1/1/', domain: 'sangtacviet.com' });
    await S.syncNovelChapters('n1');
  }

  await test('previewing a switch loads the new source list and guesses which chapter continues the book', async () => {
    const { S } = switchEnv();
    await switchBook(S);
    const preview = await S.previewSourceSwitch('n1', 'https://sangtacviet.com/truyen/uukanshu/1/2/', 3);
    assert.strictEqual(preview.slug, 'uukanshu-2');
    assert.strictEqual(preview.url, 'https://sangtacviet.com/truyen/uukanshu/1/2/');
    assert.strictEqual(preview.chapters.length, 6, 'the whole list, notices included');
    assert.strictEqual(preview.chapters[preview.guess].slug, 'b3', 'the chapter whose title says 3');
    await assert.rejects(() => S.previewSourceSwitch('n1', 'https://wetriedtls.com/series/x', 3), /same site/i);
    await assert.rejects(() => S.previewSourceSwitch('n1', 'https://sangtacviet.com/truyen/qidian/1/1/', 3), /already the book/i);
    await assert.rejects(() => S.previewSourceSwitch('n1', 'https://sangtacviet.com/truyen/uukanshu/1/2/', 9), /chapter 9/i, 'only a chapter the book has, or the one after its last');
  });

  await test('switching from a chapter continues the list from the picked chapter, Sync Catalog keeps it going, and removing the switch goes back', async () => {
    const { S, lists, fails } = switchEnv();
    await switchBook(S);
    const sw = await S.addSourceSwitch('n1', { fromChapter: 3, url: 'https://sangtacviet.com/truyen/uukanshu/1/2/', slug: 'uukanshu-2', startSlug: 'b3', startTitle: 'Chương 3: b3' });
    assert(sw && sw.id, 'the switch is saved');
    let book = await S.getNovelById('n1');
    const shape = (list) => plain(list.map((c) => `${c.chapterNumber}:${c.slug}${c.source ? '@' + c.sourceSlug : ''}`));
    assert.deepStrictEqual(shape(book.chapterList), ['1:a1', '2:a2', '3:b3@uukanshu-2', '4:b4@uukanshu-2', '5:b5@uukanshu-2']);
    assert.strictEqual(book.totalChapters, 5);
    assert.deepStrictEqual(plain(book.sourceSwitches.map((s) => [s.fromChapter, s.slug, s.startSlug])), [[3, 'uukanshu-2', 'b3']]);

    lists['uukanshu-2'].push({ chapterNumber: 7, slug: 'b6', title: 'Chương 6: b6', url: 'https://sangtacviet.com/truyen/uukanshu/1/2/b6/' });
    await S.syncNovelChapters('n1');
    book = await S.getNovelById('n1');
    assert.deepStrictEqual(shape(book.chapterList).slice(-2), ['5:b5@uukanshu-2', '6:b6@uukanshu-2'], 'new chapters on the new source appear');

    fails.add('uukanshu-2');
    await S.syncNovelChapters('n1');
    assert.strictEqual((await S.getNovelById('n1')).chapterList.length, 6, 'a failed fetch of the new source keeps its chapters');
    fails.delete('uukanshu-2');

    await S.removeSourceSwitch('n1', sw.id);
    book = await S.getNovelById('n1');
    assert.deepStrictEqual(shape(book.chapterList), ['1:a1', '2:a2', '3:a3', '4:a4'], 'back to the book\'s own source');
    assert.deepStrictEqual(plain(book.sourceSwitches), []);
  });

  await test('a switch at the same chapter replaces the earlier one, and switches travel with the book in sync and backups', async () => {
    const { S } = switchEnv();
    await switchBook(S);
    await S.addSourceSwitch('n1', { fromChapter: 3, url: 'https://sangtacviet.com/truyen/uukanshu/1/2/', slug: 'uukanshu-2', startSlug: 'b3' });
    await S.addSourceSwitch('n1', { fromChapter: 3, url: 'https://sangtacviet.com/truyen/uukanshu/1/2/', slug: 'uukanshu-2', startSlug: 'b4' });
    const book = await S.getNovelById('n1');
    assert.strictEqual(book.sourceSwitches.length, 1, 'one switch per chapter');
    assert.strictEqual(book.chapterList[2].slug, 'b4', 'the newer pick');
    const exported = (await S.exportAll()).novels.find((n) => n.id === 'n1');
    assert.strictEqual(exported.sourceSwitches[0].startSlug, 'b4', 'carried by sync and backups');
  });

  // --- Common lists ---

  const entriesOf = (list) => plain(list.entries.map((e) => [e.original, e.translation, e.kind]).sort());

  await test('common lists can be created, renamed and deleted, and a deleted one leaves a sync marker', async () => {
    const { S, stores } = makeEnv();
    const wuxia = await S.createCommonList('Wuxia names');
    const titles = await S.createCommonList('Titles');
    assert(wuxia.id && wuxia.id !== titles.id, 'each list has its own id');
    assert.deepStrictEqual(plain((await S.getCommonLists()).map((l) => [l.name, l.entries.length])), [['Wuxia names', 0], ['Titles', 0]], 'oldest first');
    await wait(5);
    await S.renameCommonList(wuxia.id, 'Martial names');
    const renamed = (await S.getCommonLists()).find((l) => l.id === wuxia.id);
    assert.strictEqual(renamed.name, 'Martial names');
    assert(renamed.updatedAt > wuxia.updatedAt, 'a rename is a change');
    await S.deleteCommonList(titles.id);
    assert.deepStrictEqual(plain((await S.getCommonLists()).map((l) => l.name)), ['Martial names']);
    assert.strictEqual(stores.commonLists[titles.id], undefined);
    assert(Number.isFinite((await S.exportAll()).deleted.common.lists[titles.id]), 'the deletion syncs');
  });

  await test('adding to a common list keeps each entry type, skips the same entry and keeps clashes unless told to replace them', async () => {
    const { S } = makeEnv();
    const list = await S.createCommonList('Mine');
    const first = await S.addToCommonList(list.id, [
      { original: '张郃', translation: 'Trương Cáp', kind: 'namelist' },
      { original: '长老', translation: 'trưởng lão', kind: 'locked' },
      { original: '师兄', translation: 'sư huynh', kind: 'soft' }
    ]);
    assert.deepStrictEqual([first.added, first.replaced, first.unchanged, first.kept], [3, 0, 0, 0]);
    const incoming = [
      { original: '张郃', translation: 'Trương Cáp', kind: 'namelist' },
      { original: '长老', translation: 'Trưởng Lão', kind: 'locked' },
      { original: '师兄', translation: 'sư huynh', kind: 'namelist' },
      { original: '萧炎', translation: 'Tiêu Viêm', kind: 'namelist' }
    ];
    const compared = await S.compareWithCommonList(list.id, incoming);
    assert.deepStrictEqual(plain(compared.fresh.map((e) => e.original)), ['萧炎']);
    assert.deepStrictEqual(plain(compared.same.map((e) => e.original)), ['张郃']);
    assert.deepStrictEqual(plain(compared.clashes.map((c) => [c.entry.original, c.existing.translation, c.existing.kind]).sort()), [['师兄', 'sư huynh', 'soft'], ['长老', 'trưởng lão', 'locked']], 'a different translation or type is a clash');
    const second = await S.addToCommonList(list.id, incoming, { replace: ['长老'] });
    assert.deepStrictEqual([second.added, second.replaced, second.unchanged, second.kept], [1, 1, 1, 1]);
    const [saved] = await S.getCommonLists();
    assert.deepStrictEqual(entriesOf(saved), [['师兄', 'sư huynh', 'soft'], ['张郃', 'Trương Cáp', 'namelist'], ['萧炎', 'Tiêu Viêm', 'namelist'], ['长老', 'Trưởng Lão', 'locked']]);
    assert(saved.entries.every((e) => e.id && Number.isFinite(e.addedAt) && Number.isFinite(e.updatedAt)), 'entries get ids and times');
  });

  await test('common list entries can be edited and removed by hand, and a removed entry leaves a sync marker', async () => {
    const { S } = makeEnv();
    const list = await S.createCommonList('Mine');
    await S.addToCommonList(list.id, [{ original: '张郃', translation: 'Truong Cap', kind: 'namelist' }, { original: '长老', translation: 'trưởng lão', kind: 'locked' }]);
    let [saved] = await S.getCommonLists();
    const zhang = saved.entries.find((e) => e.original === '张郃');
    const elder = saved.entries.find((e) => e.original === '长老');
    await wait(5);
    await S.updateCommonEntry(list.id, zhang.id, { translation: 'Trương Cáp', kind: 'locked' });
    await S.removeCommonEntry(list.id, elder.id);
    await S.addCommonEntry(list.id, { original: '萧炎', translation: 'Tiêu Viêm', kind: 'soft' });
    [saved] = await S.getCommonLists();
    assert.deepStrictEqual(entriesOf(saved), [['张郃', 'Trương Cáp', 'locked'], ['萧炎', 'Tiêu Viêm', 'soft']]);
    assert(saved.entries.find((e) => e.id === zhang.id).updatedAt > zhang.updatedAt, 'the edit is stamped');
    assert(Number.isFinite((await S.exportAll()).deleted.common.entries[list.id][elder.id]), 'the removal syncs');
  });

  await test('applying a common list copies each entry into the novel tab of its type; same entries are skipped and clashes kept unless replaced', async () => {
    const { S } = makeEnv();
    await S.addNovel({ id: 'n1', title: 'One', slug: 'one' });
    await S.addNameEntry('n1', { original: '张郃', translation: 'Trương Cáp' }, 'namelist');
    await S.addNameEntry('n1', { original: '长老', translation: 'trưởng lão' }, 'namelist');
    await S.addNameEntry('n1', { original: '师兄', translation: 'sư ca' }, 'soft');
    const list = await S.createCommonList('Mine');
    await S.addToCommonList(list.id, [
      { original: '张郃', translation: 'Trương Cáp', kind: 'namelist' },
      { original: '长老', translation: 'Trưởng Lão', kind: 'locked' },
      { original: '师兄', translation: 'sư huynh', kind: 'soft' },
      { original: '萧炎', translation: 'Tiêu Viêm', kind: 'namelist' },
      { original: '斗气', translation: 'đấu khí', kind: 'soft' }
    ]);
    const compared = await S.compareCommonListWithNovel(list.id, 'n1');
    assert.deepStrictEqual(plain(compared.fresh.map((e) => e.original).sort()), ['斗气', '萧炎']);
    assert.deepStrictEqual(plain(compared.same.map((e) => e.original)), ['张郃']);
    assert.deepStrictEqual(plain(compared.clashes.map((c) => [c.entry.original, c.existing.translation, c.existingKind]).sort()), [['师兄', 'sư ca', 'soft'], ['长老', 'trưởng lão', 'namelist']]);
    const result = await S.applyCommonList(list.id, 'n1', { replace: ['长老'] });
    assert.deepStrictEqual([result.added, result.replaced, result.unchanged, result.kept], [2, 1, 1, 1]);
    const tab = async (kind) => plain((await S.getNameList('n1', kind)).map((e) => [e.original, e.translation]).sort());
    assert.deepStrictEqual(await tab('namelist'), [['张郃', 'Trương Cáp'], ['萧炎', 'Tiêu Viêm']], 'the replaced term left the Name List');
    assert.deepStrictEqual(await tab('locked'), [['长老', 'Trưởng Lão']], 'and went to Locked, its type in the common list');
    assert.deepStrictEqual(await tab('soft'), [['师兄', 'sư ca'], ['斗气', 'đấu khí']].sort(), 'the kept clash is untouched');
    assert.strictEqual((await S.getCommonLists())[0].entries.length, 5, 'the common list itself is unchanged');
  });

  await test('a sync merges common lists entry by entry, follows the newer name, and drops deleted lists and entries', async () => {
    const { S } = makeEnv();
    const common = (id, name, updatedAt, entries) => ({ id, name, createdAt: 1, updatedAt, entries });
    const entry = (id, original, translation, updatedAt, kind = 'namelist') => ({ id, original, translation, kind, addedAt: 1, updatedAt });
    const local = library({
      commonLists: [
        common('c1', 'Old name', 10, [entry('e1', '张郃', 'Trương Cáp', 10), entry('e2', '长老', 'trưởng lão', 10, 'locked')]),
        common('c2', 'Doomed', 10, [])
      ],
      deleted: { novels: {}, chapters: {}, common: { lists: {}, entries: { c1: { e2: 30 } } } }
    });
    const remote = library({
      commonLists: [
        common('c1', 'New name', 20, [entry('e1', '张郃', 'Trương Cáp', 10), entry('e2', '长老', 'trưởng lão', 10, 'locked'), entry('e3', '萧炎', 'Tiêu Viêm', 20)]),
        common('c3', 'From the other device', 5, [entry('e4', '斗气', 'đấu khí', 5, 'soft')])
      ],
      deleted: { novels: {}, chapters: {}, common: { lists: { c2: 40 }, entries: {} } }
    });
    const { library: merged, apply } = S.mergeLibraries(local, remote);
    const byId = new Map(merged.commonLists.map((l) => [l.id, l]));
    assert.deepStrictEqual(plain([...byId.keys()].sort()), ['c1', 'c3'], 'the deleted list is gone');
    assert.strictEqual(byId.get('c1').name, 'New name', 'the newer name wins');
    assert.deepStrictEqual(entriesOf(byId.get('c1')), [['张郃', 'Trương Cáp', 'namelist'], ['萧炎', 'Tiêu Viêm', 'namelist']], 'entries from both devices, minus the removed one');
    assert.deepStrictEqual(plain(apply.deleteCommonLists), ['c2']);
    assert.deepStrictEqual(plain(apply.commonLists.map((l) => l.id).sort()), ['c1', 'c3']);
    await S.applySync(apply, merged.deleted);
    const after = new Map((await S.getCommonLists()).map((l) => [l.id, l]));
    assert.deepStrictEqual(plain([...after.keys()].sort()), ['c1', 'c3'], 'the device now holds the merged lists');
    assert.strictEqual(after.get('c3').entries[0].kind, 'soft');
  });

  await test('a backup carries common lists and restoring it brings them back', async () => {
    const first = makeEnv();
    const list = await first.S.createCommonList('Mine');
    await first.S.addToCommonList(list.id, [{ original: '张郃', translation: 'Trương Cáp', kind: 'namelist' }]);
    const backup = await first.S.exportAll();
    assert.deepStrictEqual(plain(backup.commonLists.map((l) => [l.name, l.entries.length])), [['Mine', 1]]);
    const second = makeEnv();
    await second.S.createCommonList('Will be replaced');
    await second.S.importAll(plain(backup), { replace: true });
    assert.deepStrictEqual(plain((await second.S.getCommonLists()).map((l) => [l.id, l.name, l.entries[0].translation])), [[list.id, 'Mine', 'Trương Cáp']]);
  });

  await test('the library reads the books once and splits off the recycle bin', async () => {
    const { S, stores, reads } = makeEnv();
    stores.novels.n1 = { id: 'n1', title: 'One', slug: 'one', createdAt: 1 };
    stores.novels.n2 = { id: 'n2', title: 'Two', slug: 'two', createdAt: 2, deletedAt: Date.now() };
    stores.novels.n3 = { id: 'n3', title: 'Three', slug: 'three', createdAt: 3 };
    reads.novelGetAll = 0;
    const { novels, bin } = await S.getLibraryNovels();
    assert.strictEqual(reads.novelGetAll, 1, 'one read of the books');
    assert.deepStrictEqual(plain(novels.map((n) => n.id)), ['n1', 'n3']);
    assert.deepStrictEqual(plain(bin.map((n) => n.id)), ['n2']);
  });

  await test('each book keeps its saved count and size, so the library reads no chapter text', async () => {
    const { S, reads } = makeEnv();
    await S.addNovel({ id: 'n1', title: 'One', slug: 'one' });
    await S.saveChapter({ novelId: 'n1', chapterNumber: 1, title: 'x', rawText: 'ab' });
    await S.saveChapter({ novelId: 'n1', chapterNumber: 2, title: 'x', rawText: 'abcd' });
    await S.updateChapter('n1', 1, { rawText: 'abcdef' });
    await S.deleteChapter('n1', 2);
    await S.applySync({ novels: [], chapters: [chapter('n1', 7, 77)], deleteNovels: [], deleteChapters: [], preferences: {} }, null);
    const synced = (await S.getChaptersByIds(['n1_ch7']))[0];
    const syncedBytes = (synced.rawText || '').length * 2 + (synced.originalRawText || '').length * 2 + (synced.title || '').length * 2 + 256;
    reads.chapterGetAll = 0;
    reads.chapterGet = 0;
    reads.chapterCursor = 0;
    const usage = await S.getDiskUsage();
    assert.deepStrictEqual({ getAll: reads.chapterGetAll, get: reads.chapterGet, cursor: reads.chapterCursor }, { getAll: 0, get: 0, cursor: 0 }, 'no chapter read');
    const bytes = 270 + syncedBytes;
    assert.deepStrictEqual(plain(usage.novelStats), { n1: { downloadedCount: 2, bytes, formattedSize: `${bytes} B` } }, 'save, update, delete and sync keep it current');
    assert.strictEqual(usage.totalDownloadedChapters, 2);
    assert.strictEqual(usage.contentBytes, bytes);
  });

  await test('a library from before saved sizes gets them built in one pass, once', async () => {
    const { S, stores, reads } = makeEnv();
    stores.novels.n1 = { id: 'n1', title: 'One', slug: 'one' };
    stores.novels.n2 = { id: 'n2', title: 'Two', slug: 'two' };
    stores.syncState.n1 = { id: 'n1', chapters: { n1_ch1: [6, 1], n1_ch2: [6, 2] } };
    stores.chapters.n1_ch1 = { id: 'n1_ch1', novelId: 'n1', chapterNumber: 1, title: 'x', rawText: 'ab', updatedAt: 6 };
    stores.chapters.n1_ch2 = { id: 'n1_ch2', novelId: 'n1', chapterNumber: 2, title: 'x', rawText: 'ab', updatedAt: 6 };
    stores.chapters.n2_ch1 = { id: 'n2_ch1', novelId: 'n2', chapterNumber: 1, title: 'x', rawText: 'ab', originalRawText: 'cd', updatedAt: 6 };
    reads.chapterGetAll = 0;
    const expected = {
      n1: { downloadedCount: 2, bytes: 524, formattedSize: '524 B' },
      n2: { downloadedCount: 1, bytes: 266, formattedSize: '266 B' }
    };
    assert.deepStrictEqual(plain((await S.getDiskUsage()).novelStats), expected);
    assert.strictEqual(reads.chapterGetAll, 1, 'one full read to build them');
    assert.deepStrictEqual(plain((await S.getDiskUsage()).novelStats), expected);
    assert.strictEqual(reads.chapterGetAll, 1, 'never again');
    assert.deepStrictEqual(plain((await S.getSyncSnapshot()).chapterTimes), { n1: { n1_ch1: [6, 1], n1_ch2: [6, 2] }, n2: { n2_ch1: [6, 1] } }, 'sync summaries unchanged');
  });

  // --- Tags ---

  await test('a review keeps stars, verdict, stopping chapter and text, with when it was written and edited', async () => {
    const { S } = makeEnv();
    await S.addNovel({ id: 'n1', title: 'One', slug: 'one' });
    const saved = await S.saveReview('n1', { rating: 4, verdict: 'dropped', stoppedAt: { chapterNumber: 120, title: 'Chapter 120' }, text: 'Lost the plot after the tournament.' });
    assert.strictEqual(saved.review.rating, 4);
    assert.strictEqual(saved.review.verdict, 'dropped');
    assert.deepStrictEqual(plain(saved.review.stoppedAt), { chapterNumber: 120, title: 'Chapter 120' });
    assert.strictEqual(saved.review.text, 'Lost the plot after the tournament.');
    assert(saved.review.createdAt > 0 && saved.review.updatedAt >= saved.review.createdAt);
    const written = saved.review.createdAt;
    await new Promise((resolve) => setTimeout(resolve, 5));
    const edited = await S.saveReview('n1', { rating: 5, verdict: 'finished', stoppedAt: null, text: 'Came back and finished it.' });
    assert.strictEqual(edited.review.createdAt, written, 'keeps when it was first written');
    assert(edited.review.updatedAt > written, 'and records the edit');
    assert.deepStrictEqual(plain((await S.getNovelById('n1')).review), plain(edited.review), 'stored on the book');
  });

  await test('a review takes only 1-5 stars and Finished or Dropped, and needs stars, a verdict or text', async () => {
    const { S } = makeEnv();
    await S.addNovel({ id: 'n1', title: 'One', slug: 'one' });
    const odd = await S.saveReview('n1', { rating: 9, verdict: 'meh', text: '  fine  ' });
    assert.strictEqual(odd.review.rating, null, 'stars out of range are dropped');
    assert.strictEqual(odd.review.verdict, null, 'unknown verdicts are dropped');
    assert.strictEqual(odd.review.text, 'fine');
    assert.strictEqual((await S.saveReview('n1', { rating: 3.6 })).review.rating, 4, 'whole stars');
    assert.strictEqual(await S.saveReview('n1', { rating: 0, verdict: '', text: '   ' }), null, 'an empty review is not saved');
    assert.strictEqual((await S.getNovelById('n1')).review.rating, 4, 'the earlier review stays');
    assert.strictEqual(await S.saveReview('missing', { rating: 3 }), null);
  });

  await test('deleting a review leaves a marker, and the reviews list shows live reviews newest first, hidden books too', async () => {
    const { S } = makeEnv();
    await S.addNovel({ id: 'n1', title: 'One', slug: 'one' });
    await S.addNovel({ id: 'n2', title: 'Two', slug: 'two' });
    await S.addNovel({ id: 'n3', title: 'Three', slug: 'three' });
    await S.saveReview('n1', { rating: 2 });
    await new Promise((resolve) => setTimeout(resolve, 5));
    await S.saveReview('n2', { verdict: 'finished' });
    await S.setNovelsHidden(['n2'], true);
    assert.deepStrictEqual(plain((await S.getReviews()).map((n) => n.id)), ['n2', 'n1']);
    assert.strictEqual(await S.deleteReview('n1'), true);
    const gone = (await S.getNovelById('n1')).review;
    assert.strictEqual(gone.removed, true);
    assert(gone.updatedAt > 0, 'the marker has a time, for sync');
    assert.strictEqual(gone.rating, undefined, 'nothing of the review is kept');
    assert.deepStrictEqual(plain((await S.getReviews()).map((n) => n.id)), ['n2']);
    assert.strictEqual(await S.deleteReview('n3'), false, 'no review to delete');
    assert.strictEqual(await S.deleteReview('n1'), false, 'already deleted');
  });

  await test('a backup carries reviews', async () => {
    const first = makeEnv();
    await first.S.addNovel({ id: 'n1', title: 'One', slug: 'one' });
    await first.S.saveReview('n1', { rating: 5, text: 'Great' });
    const second = makeEnv();
    await second.S.importAll(plain(await first.S.exportAll()), { replace: true });
    const review = (await second.S.getNovelById('n1')).review;
    assert.strictEqual(review.rating, 5);
    assert.strictEqual(review.text, 'Great');
  });

  await test('the review follows whichever device edited it last, whatever else changed, and a newer deletion wins', () => {
    const { S } = makeEnv();
    const review = (updatedAt, extra = {}) => ({ rating: 3, verdict: null, stoppedAt: null, text: '', createdAt: 10, updatedAt, ...extra });
    const local = library({ novels: [novel('n1', 50, { title: 'Newer record', review: review(100, { text: 'old note' }) })] });
    const remote = library({ novels: [novel('n1', 40, { title: 'Older record', review: review(200, { text: 'newer note' }) })] });
    const { library: merged, apply } = S.mergeLibraries(local, remote);
    assert.strictEqual(merged.novels[0].title, 'Newer record', 'the newer book record');
    assert.strictEqual(merged.novels[0].review.text, 'newer note', 'with the newer review');
    assert.strictEqual(apply.novels.length, 1, 'written here because the review changed');
    const removedHere = library({ novels: [novel('n1', 40, { review: { removed: true, updatedAt: 300 } })] });
    assert.strictEqual(S.mergeLibraries(removedHere, remote).library.novels[0].review.removed, true, 'a newer deletion wins');
    const removedEarlier = library({ novels: [novel('n1', 60, { review: { removed: true, updatedAt: 150 } })] });
    assert.strictEqual(S.mergeLibraries(removedEarlier, remote).library.novels[0].review.text, 'newer note', 'a review written after the deletion comes back');
    const none = library({ novels: [novel('n1', 60)] });
    assert.strictEqual(S.mergeLibraries(none, remote).library.novels[0].review.text, 'newer note', 'a book without a review takes the other copy');
  });

  await test('books can be hidden and shown again, several at once, and count as changed for sync', async () => {
    const { S } = makeEnv();
    await S.addNovel({ id: 'n1', title: 'One', slug: 'one' });
    await S.addNovel({ id: 'n2', title: 'Two', slug: 'two' });
    await S.addNovel({ id: 'n3', title: 'Three', slug: 'three' });
    const before = (await S.getNovelById('n1')).updatedAt || 0;
    assert.strictEqual(await S.setNovelsHidden(['n1', 'n2', 'missing'], true), 2);
    const hidden = await S.getNovelById('n1');
    assert.strictEqual(hidden.hidden, true);
    assert(hidden.updatedAt >= before, 'the book counts as changed, so sync carries it');
    assert.strictEqual(!!(await S.getNovelById('n3')).hidden, false, 'others untouched');
    assert.strictEqual(await S.setNovelsHidden(['n1'], true), 0, 'already hidden: nothing changes');
    const { novels } = await S.getLibraryNovels();
    assert.deepStrictEqual(plain(novels.map((n) => n.id).sort()), ['n1', 'n2', 'n3'], 'hidden books are still in the library data');
    assert.strictEqual(await S.setNovelsHidden(['n1', 'n3'], false), 1);
    assert.strictEqual(!!(await S.getNovelById('n1')).hidden, false, 'shown again');
    assert.strictEqual((await S.getNovelById('n2')).hidden, true);
    assert.strictEqual(await S.setNovelsHidden([], true), 0);
  });

  await test('a backup carries which books are hidden', async () => {
    const first = makeEnv();
    await first.S.addNovel({ id: 'n1', title: 'One', slug: 'one' });
    await first.S.addNovel({ id: 'n2', title: 'Two', slug: 'two' });
    await first.S.setNovelsHidden(['n1'], true);
    const backup = await first.S.exportAll();
    const second = makeEnv();
    await second.S.importAll(plain(backup), { replace: true });
    assert.strictEqual((await second.S.getNovelById('n1')).hidden, true);
    assert.strictEqual(!!(await second.S.getNovelById('n2')).hidden, false);
  });

  await test('tags are created with a color, reused by name, renamed and recolored', async () => {
    const { S } = makeEnv();
    assert(Array.isArray(S.TAG_COLORS) && S.TAG_COLORS.length >= 6, 'a palette to pick from');
    const done = await S.createTag('  Completed ', 'emerald');
    assert.strictEqual(done.name, 'Completed');
    assert.strictEqual(done.color, 'emerald');
    const again = await S.createTag('completed', 'red');
    assert.strictEqual(again.id, done.id, 'the same name (any case) is the same tag');
    const odd = await S.createTag('Cultivation', 'not-a-color');
    assert(S.TAG_COLORS.includes(odd.color), 'an unknown color falls back to the palette');
    assert.strictEqual(await S.createTag('   '), null, 'no blank tags');
    assert.deepStrictEqual(plain((await S.getTags()).map((t) => t.name)), ['Completed', 'Cultivation'], 'in creation order');

    const renamed = await S.renameTag(odd.id, ' Xianxia ');
    assert.strictEqual(renamed.name, 'Xianxia');
    assert(renamed.updatedAt >= odd.updatedAt);
    assert.strictEqual(await S.renameTag(odd.id, 'COMPLETED'), null, "cannot take another tag's name");
    assert.strictEqual(await S.renameTag(odd.id, ''), null);
    assert.strictEqual((await S.recolorTag(odd.id, 'violet')).color, 'violet');
    assert.strictEqual(await S.recolorTag(odd.id, 'nope'), null);
    assert.deepStrictEqual(plain((await S.getTags()).map((t) => [t.name, t.color])), [['Completed', 'emerald'], ['Xianxia', 'violet']]);
  });

  await test('a book keeps its tags, without duplicates or unknown tags', async () => {
    const { S } = makeEnv();
    await S.addNovel({ id: 'n1', title: 'One', slug: 'one' });
    const a = await S.createTag('A');
    const b = await S.createTag('B');
    const before = (await S.getNovelById('n1')).updatedAt || 0;
    const book = await S.setNovelTags('n1', [b.id, a.id, b.id, 'tag_gone']);
    assert.deepStrictEqual(plain(book.tags), [b.id, a.id]);
    const stored = await S.getNovelById('n1');
    assert.deepStrictEqual(plain(stored.tags), [b.id, a.id]);
    assert(stored.updatedAt >= before, 'the book counts as changed, so sync carries it');
    assert.strictEqual(await S.setNovelTags('missing', [a.id]), null);
  });

  await test('a tag can be added to or removed from several books at once', async () => {
    const { S } = makeEnv();
    await S.addNovel({ id: 'n1', title: 'One', slug: 'one' });
    await S.addNovel({ id: 'n2', title: 'Two', slug: 'two' });
    await S.addNovel({ id: 'n3', title: 'Three', slug: 'three' });
    const a = await S.createTag('A');
    const b = await S.createTag('B');
    await S.setNovelTags('n1', [b.id]);
    assert.strictEqual(await S.addTagToNovels(a.id, ['n1', 'n2', 'missing']), 2);
    assert.deepStrictEqual(plain((await S.getNovelById('n1')).tags), [b.id, a.id], "added after the book's own tags");
    assert.deepStrictEqual(plain((await S.getNovelById('n2')).tags), [a.id]);
    assert.strictEqual(await S.addTagToNovels(a.id, ['n1']), 0, 'already there: nothing changes');
    assert.strictEqual(await S.addTagToNovels('tag_gone', ['n3']), 0, 'unknown tags are not added');
    assert.strictEqual(await S.removeTagFromNovels(a.id, ['n1', 'n2', 'n3']), 2);
    assert.deepStrictEqual(plain((await S.getNovelById('n1')).tags), [b.id]);
    assert.deepStrictEqual(plain((await S.getNovelById('n2')).tags), []);
  });

  await test('deleting a tag takes it off every book', async () => {
    const { S } = makeEnv();
    await S.addNovel({ id: 'n1', title: 'One', slug: 'one' });
    await S.addNovel({ id: 'n2', title: 'Two', slug: 'two' });
    const a = await S.createTag('A');
    const b = await S.createTag('B');
    await S.setNovelTags('n1', [a.id, b.id]);
    await S.setNovelTags('n2', [a.id]);
    assert.strictEqual(await S.deleteTag(a.id), 2, 'says how many books lost it');
    assert.deepStrictEqual(plain((await S.getTags()).map((t) => t.id)), [b.id]);
    assert.deepStrictEqual(plain((await S.getNovelById('n1')).tags), [b.id]);
    assert.deepStrictEqual(plain((await S.getNovelById('n2')).tags), []);
    assert.strictEqual(await S.deleteTag('tag_gone'), 0);
  });

  await test("a backup carries tags and the books' tags, and restoring it brings them back", async () => {
    const first = makeEnv();
    await first.S.addNovel({ id: 'n1', title: 'One', slug: 'one' });
    const tag = await first.S.createTag('Favourite', 'pink');
    await first.S.setNovelTags('n1', [tag.id]);
    const backup = await first.S.exportAll();
    assert.deepStrictEqual(plain(backup.tags.map((t) => [t.id, t.name, t.color])), [[tag.id, 'Favourite', 'pink']]);
    const second = makeEnv();
    await second.S.createTag('Will be replaced');
    await second.S.importAll(plain(backup), { replace: true });
    assert.deepStrictEqual(plain((await second.S.getTags()).map((t) => [t.id, t.name])), [[tag.id, 'Favourite']]);
    assert.deepStrictEqual(plain((await second.S.getNovelById('n1')).tags), [tag.id]);
  });

  await test('the same tag name made on two devices gets the same id', async () => {
    const one = makeEnv();
    const two = makeEnv();
    const a = await one.S.createTag('Completed');
    const b = await two.S.createTag(' completed ');
    assert.strictEqual(a.id, b.id);
    await one.S.renameTag(a.id, 'Finished');
    const again = await one.S.createTag('Completed');
    assert.notStrictEqual(again.id, a.id, 'a new tag when the id is taken by a renamed one');
  });

  await test('deleting a tag leaves a deletion marker for sync', async () => {
    const { S } = makeEnv();
    const tag = await S.createTag('Gone');
    await S.deleteTag(tag.id);
    const backup = await S.exportAll();
    assert(Number.isFinite(backup.deleted.tags[tag.id]), 'marker kept');
  });

  await test('merging libraries keeps the newer copy of each tag, and deletion markers win over older copies', async () => {
    const { S } = makeEnv();
    const t = (id, name, updatedAt) => ({ id, name, color: 'sky', createdAt: 1, updatedAt });
    const local = library({ tags: [t('t1', 'Old', 10), t('t2', 'Mine', 5), t('t4', 'Stale', 5)], deleted: { novels: {}, chapters: {}, tags: { t5: 30 } } });
    const remote = library({ tags: [t('t1', 'New', 20), t('t3', 'Theirs', 7), t('t5', 'Revived?', 20), t('t6', 'Revived', 40)], deleted: { novels: {}, chapters: {}, tags: { t4: 9, t6: 35 } } });
    const { library: merged, apply } = S.mergeLibraries(local, remote);
    assert.deepStrictEqual(plain(merged.tags.map((x) => [x.id, x.name]).sort()), [['t1', 'New'], ['t2', 'Mine'], ['t3', 'Theirs'], ['t6', 'Revived']]);
    assert.deepStrictEqual(plain(apply.tags.map((x) => x.id).sort()), ['t1', 't3', 't6'], 'what this device writes');
    assert.deepStrictEqual(plain(apply.deleteTags), ['t4'], 'what this device deletes');
    assert.strictEqual(merged.deleted.tags.t6, undefined, 'a newer tag clears its marker');
    assert.strictEqual(merged.deleted.tags.t5, 30);
    await S.applySync(apply, merged.deleted);
    assert.deepStrictEqual(plain((await S.getTags()).map((x) => [x.id, x.name]).sort()), [['t1', 'New'], ['t3', 'Theirs'], ['t6', 'Revived']]);
  });

  console.log(`--- Library Sync Test Suite: ${passed}/${passed + failed} passed ---`);
  if (failed > 0) {
    console.error('Library Sync Test Suite FAILED');
    process.exit(1);
  }
  console.log('Library Sync Test Suite: ALL TESTS PASSED!');
  finished = true;
})();
