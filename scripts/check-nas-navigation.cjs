const assert = require('node:assert/strict');
const { QueryClient, QueryObserver } = require('@tanstack/react-query');
const { loadSource } = require('./test-source-loader.cjs');

// Run with --baseline against the old source tree to record counts without
// enforcing the new limits. Visits model hook lifetimes, not native UI frames.
const baseline = process.argv.includes('--baseline');
const snapshots = new Map();
const records = Array.from({ length: 1546 }, (_, i) => ({
  id: String(i), source: 'nas', title: 'Song ' + i, album: 'Album', artist: 'Artist', duration: 60,
}));
let now = Date.now();
let account = 'a';
let offline = false;
let calls = [];
let bytes = 0;
let hits = 0;
let visits = 0;
let notifications = 0;
let gate;
let rejectLargePages = false;
const tick = () => new Promise(resolve => setImmediate(resolve));

function app() {
  const client = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity, retry: false } } });
  const auth = () => ({ mode: 'nas', session: { account, baseUrl: 'https://fixture.invalid' }, ensureApis: async () => {} });
  const provider = {
    getState: () => ({ scope: account }),
    restore: item => item,
    async songs({ offset, limit }) {
      calls.push([account, offset, limit]);
      await gate;
      if (offline) {
        throw Error('offline');
      }
      if (rejectLargePages && limit > 100) {
        throw Object.assign(Error('unsupported limit'), { code: 101 });
      }
      const page = { items: records.slice(offset, offset + limit), total: records.length };
      bytes += Buffer.byteLength(JSON.stringify(page));
      return page;
    },
  };
  let effect;
  const ready = select => select({ ready: true, profile: { presets: [] } });
  const mocks = {
    react: { useMemo: fn => fn(), useCallback: fn => fn, useEffect: fn => { effect = fn; } },
    '@tanstack/react-query': { useQuery: options => options, useQueryClient: () => client },
    '@/stores/auth': { useAuthStore: Object.assign(select => select(auth()), { getState: auth }) },
    '@/stores/hidden-music': { useHiddenMusicStore: ready },
    '@/stores/song-metadata': { useSongMetadataStore: ready },
    '@/stores/song-artwork': { useSongArtworkStore: ready },
    '@/stores/library-preferences': { useLibraryPreferences: ready },
    './use-library-activity': { useLibraryActivity: enabled => enabled },
    './use-source-libraries': { useSourceLibraries: () => ({ ready: true, preferredSource: 'nas', libraries: {} }) },
    './repository': { libraryIdentity: () => account },
    './song-library': { prepareSongLibrary: page => page },
    './library-result': { libraryResult: query => query },
    './refresh-music-library': {},
    '../hidden-music/rules': { privacyScope: () => account, visibleSongs: page => page },
    '@/services/music-providers/registry': { musicProvider: () => provider },
    './registry': { musicProvider: () => provider },
    '@/services/music-providers/library-snapshots': {
      librarySnapshotKey: (...key) => JSON.stringify(key),
      readLibrarySnapshot: async key => snapshots.get(key),
      readLegacyNasLibrary: async () => null,
      writeLibrarySnapshot: async (key, value, current) => {
        assert(current());
        snapshots.set(key, structuredClone(value));
      },
    },
  };
  const cache = new Map();
  const load = file => loadSource(file, mocks, { Date: { now: () => now } }, cache);
  const hooks = load('src/features/library/queries.ts');
  const tasks = load('src/services/music-providers/nas-library-task.ts');
  function mount(hook = 'useSongs', arg) {
    const observer = new QueryObserver(client, hooks[hook](arg));
    const unsubscribe = observer.subscribe(() => { notifications++; });
    const release = effect();
    return {
      data: () => observer.getCurrentResult().data,
      close() {
        unsubscribe();
        release();
      },
    };
  }
  return { client, mount, refresh: () => tasks.refreshNasTask(client, account) };
}

async function main() {
  let instance = app();
  let count = 0;
  async function visit(hook, arg) {
    const start = performance.now();
    const before = calls.length;
    const screen = instance.mount(hook, arg);
    if (!screen.data()) {
      await tick();
    }
    const delay = performance.now() - start;
    await tick();
    visits++;
    if (calls.length === before && screen.data()) {
      hits++;
    }
    const data = screen.data();
    screen.close();
    return { delay, data };
  }
  function report(label, expectedCalls = 0) {
    const delta = calls.length - count;
    count = calls.length;
    console.log(label, delta);
    if (!baseline) {
      assert.equal(delta, expectedCalls);
    }
  }
  const first = await visit();
  assert.equal(first.data.total, records.length);
  report('cold', 4);
  const delays = [];
  for (let i = 0; i < 10; i++) {
    delays.push((await visit()).delay);
  }
  report('tabs x10');
  const album = (await visit('useAlbums')).data.items[0];
  await visit('useAlbumSongs', album);
  await visit('useAlbums');
  report('album round trip');
  for (let i = 0; i < 5; i++) {
    await visit('useAlbumSongs', album);
  }
  report('repeat album x5');
  await visit();
  await visit();
  report('folder round trip');
  await visit();
  report('picker');
  now += 16 * 60_000;
  const active = instance.mount();
  const prior = active.data();
  assert(prior);
  await tick();
  assert.equal(active.data(), prior);
  report('stale', 4);
  await Promise.all([instance.refresh(), instance.refresh()]);
  report('manual x2 concurrent', 4);
  active.close();
  await visit();
  report('return after local playlist edit');
  offline = true;
  assert((await visit()).data);
  report('offline fresh');
  offline = false;
  instance.client.clear();
  instance = app();
  const restored = (await visit()).data;
  assert(restored);
  if (!baseline) {
    assert.equal(restored.stale, false);
  }
  report('restart');
  account = 'b';
  await visit();
  report('switch account', 4);
  console.log({ count, hits, visits, bytes, notifications, firstMs: first.delay, tabMeanMs: delays.reduce((a,b) => a+b) / delays.length });

  offline = true;
  now += 16 * 60_000;
  assert((await visit()).data);
  assert((await visit()).data);
  report('offline stale x2', 1);
  account = 'c';
  for (let i = 0; i < 5; i++) {
    assert.equal((await visit()).data, undefined);
  }
  report('offline cold x5', 1);
  offline = false;
  account = 'd';
  let resume;
  gate = new Promise(resolve => { resume = resolve; });
  const old = instance.mount();
  await tick();
  old.close();
  await tick();
  const next = instance.mount();
  await tick();
  resume();
  await tick();
  console.log('handoff', calls.length - count, 'complete', !!next.data());
  next.close();
  instance.client.clear();
  if (!baseline) {
    assert(next.data());
    report('handoff calls', 4);
    account = 'limited';
    rejectLargePages = true;
    assert.equal((await visit()).data.total, records.length);
    report('fallback to 100', 17);
    await instance.refresh();
    report('remember limit', 16);
    rejectLargePages = false;
    now += 16 * 60_000;
    gate = new Promise(resolve => { resume = resolve; });
    const stale = instance.mount();
    await tick();
    const previous = stale.data();
    assert(previous);
    stale.close();
    await tick();
    const replacement = instance.mount();
    assert.equal(replacement.data(), previous);
    resume();
    await tick();
    assert.equal(replacement.data(), previous);
    replacement.close();
    report('stale handoff', 16);

    account = 'old';
    gate = new Promise(resolve => { resume = resolve; });
    const oldAccount = instance.mount();
    await tick();
    oldAccount.close();
    account = 'new';
    gate = undefined;
    const newAccount = instance.mount();
    assert.equal(newAccount.data(), undefined);
    await tick();
    resume();
    await tick();
    assert.equal(newAccount.data().total, records.length);
    assert.equal(snapshots.has(JSON.stringify(['nas', 'old', 'all'])), false);
    newAccount.close();
    report('account switch during scan', 5);
    instance.client.clear();
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
