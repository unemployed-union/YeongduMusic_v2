/* global __dirname */
const assert = require('node:assert/strict');
const { DatabaseSync } = require('node:sqlite');
const { create } = require('zustand');
const { loadSource } = require('./test-source-loader.cjs');
const { cloudFixtures } = require('./test-cloud-fixtures.cjs');

async function flush(times = 30) {
  for (let i = 0; i < times; i++) {
    await Promise.resolve();
  }
}

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((ok, fail) => {
    resolve = ok;
    reject = fail;
  });
  return { promise, resolve, reject };
}

function load(file, overrides = {}, globals = {}) {
  const modules = { zustand: { create }, ...cloudFixtures(globals, overrides), ...overrides };
  return loadSource(file, modules, globals);
}

async function testControllerRegressions() {
  const playback = load('src/stores/playback.ts').usePlaybackStore;
  let engines = [];
  let sourceFactory = async () => ({ uri: 'https://example.invalid/stream.mp3' });
  let releaseCalls = 0;
  let loadCalls = [];
  let seekCalls = [];
  let sessionChecks = 0;
  let normOpens = 0;
  let normCloses = 0;

  class Engine {
    constructor() {
      engines.push(this);
      this.position = 0;
      this.playing = false;
      this.paused = 0;
      this.plays = 0;
    }
    subscribe(listener) {
      this.listener = listener;
      return () => {};
    }
    subscribeRemoteNavigation() {
      return () => {};
    }
    emit(patch = {}) {
      this.position = patch.position ?? this.position;
      this.playing = patch.playing ?? this.playing;
      this.listener({
        playing: this.playing,
        buffering: false,
        position: this.position,
        duration: 180,
        ended: false,
        error: null,
        ...patch,
      });
    }
    getPosition() {
      return this.position;
    }
    async load(source, song, initialPosition = 0) {
      loadCalls.push({ source, song, initialPosition });
      if (source.failLoad) {
        throw new Error('native load failed');
      }
      this.position = initialPosition;
      this.emit({ playing: true, position: initialPosition });
    }
    play() {
      this.plays++;
      this.emit({ playing: true });
    }
    pause() {
      this.paused++;
      this.emit({ playing: false });
    }
    async seek(seconds) {
      seekCalls.push(seconds);
      this.position = seconds;
    }
    setPlaybackRate() {}
    setPreservePitch() {}
    updateMetadata() {}
    getAudioSessionId() {
      return null;
    }
    release() {}
  }

  const controller = load('src/services/playback/controller.ts', {
    './audio-engine': { ExpoAudioEngine: Engine },
    '@/stores/playback': { usePlaybackStore: playback },
    '@/stores/auth': { useAuthStore: { getState: () => ({ mode: 'mock', session: null }) } },
    '@/stores/hidden-music': {
      useHiddenMusicStore: create(() => ({ ready: true, scope: 'demo', profile: { presets: [] } })),
    },
    '@/features/hidden-music/rules': { hiddenMatcher: () => () => false, privacyScope: () => 'demo' },
    '@/features/library/repository': {
      musicRepository: () => ({ streamSource: (song, opts) => sourceFactory(song, opts) }),
    },
    '@/services/playback/source': {
      resolvePlaybackSource: (song, opts) => sourceFactory(song, opts),
    },
    './source': {
      resolvePlaybackSource: (song, opts) => sourceFactory(song, opts),
    },
    '@/services/loudness/runtime': {
      normalization: {
        open: () => {
          normOpens++;
          return 1;
        },
        close: () => {
          normCloses++;
        },
        start() {},
        refresh() {},
      },
    },
    '@/services/music-providers/registry': {
      providerForSong: () => ({
        playbackRecovery: 'check',
        checkSession: async () => {
          sessionChecks++;
        },
      }),
    },
    '@/stores/player-background': {
      usePlayerBackgroundStore: { getState: () => ({ selectArtwork() {}, reset() {} }) },
    },
  });

  const trackA = { id: 'a', title: 'A', artist: 'Artist', album: 'Album', duration: 180 };
  const trackB = { id: 'b', title: 'B', artist: 'Artist', album: 'Album', duration: 180 };

  // 1. P0: repeat === 'one' with seekMode === 'reload' must reload and resume cleanly.
  sourceFactory = async (_song, opts) => ({
    uri: 'https://example.invalid/transcode.mp3?t=' + (opts?.position ?? 0),
    seekMode: 'reload',
    release: async () => {
      releaseCalls++;
    },
  });
  await controller.playQueue([trackA]);
  playback.setState({ repeat: 'one' });
  const loadsBeforeRepeat = loadCalls.length;
  engines.at(-1).emit({ playing: false, position: 180, ended: true });
  await flush();
  assert.equal(loadCalls.length, loadsBeforeRepeat + 1, 'repeat=one reloads transcoded stream');
  assert.equal(loadCalls.at(-1).initialPosition, 0);
  assert.equal(playback.getState().playing, true);
  assert(releaseCalls >= 1, 'Previous transcode session is released on reload');

  // 2. P1: next() at queue end (repeat=off) clears loadedSongId so replay re-opens normalization.
  playback.setState({ repeat: 'off' });
  const opensBeforeEnd = normOpens;
  const closesBeforeEnd = normCloses;
  await controller.next(true);
  assert(normCloses > closesBeforeEnd, 'Queue end closes normalization');
  controller.togglePlayback();
  await flush();
  assert(normOpens > opensBeforeEnd, 'Replaying after queue end reloads and re-opens normalization');

  // 3. P1: loadIndex failure clears loadedSongId and preserves pendingSavedPosition.
  sourceFactory = async () => ({ uri: 'https://example.invalid/broken.mp3', failLoad: true });
  await controller.restorePlayback([trackA], 0, 42, false, false, 'off');
  controller.stopPlayback();
  await controller.playQueue([trackA]);
  // Force a seek-and-play load failure from position 42
  await controller.restorePlayback([trackA], 0, 42, false, false, 'off');
  await controller.seek(42, true);
  assert(playback.getState().error);
  sourceFactory = async () => ({ uri: 'https://example.invalid/fixed.mp3' });
  loadCalls = [];
  controller.togglePlayback();
  await flush();
  assert.equal(loadCalls.length, 1);
  assert.equal(loadCalls[0].initialPosition, 42, 'Retry after failed load preserves resume position');

  // 4. P1: Shifted queue index during resolvePlaybackSource must release source and abort safely.
  const gate = deferred();
  sourceFactory = async () => gate.promise;
  const pendingLoad = controller.playQueue([trackA, trackB], 1);
  await flush(5);
  playback.setState({ queue: [trackB], index: 0 });
  playback.setState({ queue: [trackA], index: 0 });
  let leakedReleased = false;
  gate.resolve({
    uri: 'https://example.invalid/b.mp3',
    release: async () => {
      leakedReleased = true;
    },
  });
  await pendingLoad;
  assert.equal(leakedReleased, true, 'Obsolete shifted-index source is released');

  // 5. P1: Healthy playback >= 30s resets session check lockout.
  sourceFactory = async () => ({ uri: 'https://example.invalid/a.mp3' });
  await controller.playQueue([trackA]);
  const engine = engines.at(-1);
  engine.emit({ playing: true, position: 0 });
  engine.emit({ error: 'temporary' });
  await flush();
  assert.equal(sessionChecks, 1);
  engine.emit({ error: 'temporary' });
  await flush();
  assert.equal(sessionChecks, 1, 'Immediate repeated error is suppressed');
  engine.emit({ playing: true, error: null, position: 10 });
  engine.emit({ playing: true, error: null, position: 45 });
  engine.emit({ error: 'later' });
  await flush();
  assert.equal(sessionChecks, 2, '30s healthy playback resets recovery lockout');

  controller.stopPlayback();
  assert.deepEqual(seekCalls, []);
  console.log('PASS: controller regressions (repeat-one reload, queue-end cleanup, failed-load position, shifted-index guard, 30s recovery reset).');
}

async function testAudioEngineRegressions() {
  let modeAttempts = 0;
  let listener;
  let releaseCalled = false;
  const fakePlayer = {
    volume: 1,
    currentTime: 0,
    isLoaded: true,
    addListener: (event, cb) => {
      if (event === 'playbackStatusUpdate') {
        listener = cb;
      }
      return { remove() {} };
    },
    replace() {},
    play() {},
    pause() {},
    setActiveForLockScreen: (active) => {
      if (!active) {
        throw new Error('lockscreen teardown failed');
      }
    },
    release: () => {
      releaseCalled = true;
    },
  };
  const { ExpoAudioEngine } = load('src/services/playback/audio-engine.ts', {
    'react-native': { Platform: { OS: 'android' } },
    'expo-constants': { __esModule: true, default: { appOwnership: 'standalone' }, AppOwnership: { Expo: 'expo' } },
    'expo-audio': {
      createAudioPlayer: () => fakePlayer,
      setAudioModeAsync: async () => {
        modeAttempts++;
        if (modeAttempts === 1) {
          throw new Error('transient audio session error');
        }
      },
    },
    './playback-rate': load('src/services/playback/playback-rate.ts'),
  }, { __DEV__: false });
  const engine = new ExpoAudioEngine();
  const statuses = [];
  engine.subscribe((status) => statuses.push(status));
  const track = { id: 't1', source: 'local', title: 'T', artist: 'A', album: 'B', duration: 60 };

  await assert.rejects(engine.load({ uri: 'file:///a.mp3' }, track));
  await engine.load({ uri: 'file:///a.mp3' }, track);
  assert.equal(modeAttempts, 2, 'setup() retries setAudioModeAsync after transient rejection');

  statuses.length = 0;
  listener({ playing: false, isBuffering: false, isLoaded: true, currentTime: 5, duration: 60, error: 'boom' });
  assert.equal(statuses.length, 1, 'status.error publishes exactly once');

  engine.release();
  assert.equal(releaseCalled, true, 'player.release() runs even when lockscreen teardown throws');
  listener({ playing: false, isBuffering: false, isLoaded: true, currentTime: 5, duration: 60, error: null });
  assert.equal(statuses.length, 1, 'Listener set is cleared on release()');
  console.log('PASS: ExpoAudioEngine regressions (setup recovery, single error publish, safe release).');
}

async function testSectionRepeatTolerance() {
  const playback = load('src/stores/playback.ts').usePlaybackStore;
  const track = { id: 's1', title: 'S', artist: 'A', album: 'B', duration: 120 };
  playback.setState({
    queue: [track],
    index: 0,
    playing: true,
    buffering: false,
    error: null,
    duration: 120,
    position: 10,
    sectionRepeat: { songId: 's1', start: 10, end: 20, enabled: true },
  });
  let seeks = 0;
  const controller = load('src/services/playback/section-repeat-controller.ts', {
    '@/stores/playback': { usePlaybackStore: playback },
  }).createSectionRepeatController({
    getLoadedSongId: () => 's1',
    getGeneration: () => 1,
    getPosition: () => 9.95,
    getEngine: () => ({ seek: async () => { seeks++; }, play() {} }),
    checkSleepTimer: () => false,
  });
  assert.equal(controller.check(false), false, 'Minor frame jitter below A does not loop seek');
  assert.equal(seeks, 0);
  console.log('PASS: section repeat frame-boundary jitter tolerance.');
}

async function testLoudnessRegressions() {
  let mtime = 100;
  class File {
    get modificationTime() {
      return mtime;
    }
    get size() {
      return 12345;
    }
  }
  const sql = new DatabaseSync(':memory:');
  const cache = load('src/services/loudness/cache.ts', {
    'expo-file-system': { File },
    'expo-sqlite': {
      openDatabaseAsync: async () => ({
        execAsync: async (s) => sql.exec(s),
        runAsync: async (s, ...args) => sql.prepare(s).run(...args),
        getAllAsync: async (s) => sql.prepare(s).all(...args),
      }),
    },
  });
  const myboxSong = {
    id: 'mybox:c1:f1',
    source: 'mybox',
    title: 'M',
    artist: 'A',
    album: 'B',
    duration: 60,
    mybox: { connectionId: 'c1', fileId: 'f1', fileName: 'M.flac', size: 12345, modifiedTime: '2026-01-01T00:00:00Z' },
  };
  const key1 = cache.cacheKey(myboxSong, 'file:///cache/mybox-playback/a.flac');
  mtime = 9999;
  const key2 = cache.cacheKey(myboxSong, 'file:///cache/mybox-playback/b.flac');
  assert.equal(key1, key2, 'MYBOX cache key stays stable across temp file mtime changes');
  sql.close();

  let remoteReads = 0;
  let appStateListener;
  const state = create(() => ({ preferences: { enabled: true, mode: 'track', target: -18, wifiOnly: false }, status: '', load() {} }));
  const { normalization } = load('src/services/loudness/runtime.ts', {
    'react-native': {
      Platform: { OS: 'android' },
      AppState: { currentState: 'active', addEventListener: (_, cb) => { appStateListener = cb; } },
    },
    '@/stores/loudness': { useLoudness: state },
    '@/stores/playback': { usePlaybackStore: { getState: () => ({ albumQueue: false, shuffle: false }) } },
    './cache': { cached: () => undefined, cacheKey: () => undefined, clearCache: async () => {}, remember: async () => {}, warmCache: async () => {} },
    './source': {
      analyzer: null,
      deviceTags: async () => undefined,
      isDeviceFile: () => false,
      remoteTags: async () => {
        remoteReads++;
        return undefined;
      },
    },
  });
  normalization.open({ id: 'remote-1', source: 'nas', title: 'R', artist: 'A', album: 'B', duration: 60 }, { uri: 'https://example.invalid/r.flac' }, { setVolume() {} });
  normalization.start();
  await flush();
  assert.equal(remoteReads, 1);
  appStateListener('background');
  appStateListener('active');
  await flush();
  assert.equal(remoteReads, 1, 'Foreground resume after finished inspection does not re-fetch remote tags');
  normalization.close();
  console.log('PASS: loudness regressions (MYBOX stable key, foreground resume deduplication).');
}

async function testPersistenceAndProviders() {
  const playback = load('src/stores/playback.ts').usePlaybackStore;
  const jfSong = {
    id: 'jf:scope:1',
    source: 'jellyfin',
    title: 'JF',
    artist: 'A',
    album: 'B',
    duration: 120,
    artworkUrl: 'jellyfin-artwork:["scope","1","tag"]',
    ref: { providerId: 'jellyfin', accountScope: 'scope', remoteId: '1' },
  };
  playback.setState({ queue: [jfSong], index: 0, duration: 125, playing: false, shuffle: false, repeat: 'off' });
  let saved;
  const persistence = load('src/services/playback/persistence.ts', {
    'react-native': { Platform: { OS: 'android' } },
    'expo-sqlite/kv-store': {
      __esModule: true,
      default: { getItem: async () => saved, setItem: async (_k, v) => { saved = v; }, removeItem: async () => { saved = null; } },
    },
    '@/stores/playback': { usePlaybackStore: playback },
    '@/stores/auth': { useAuthStore: { getState: () => ({ mode: 'setup', session: null }) } },
    '@/stores/google-drive': { useGoogleDriveStore: { getState: () => ({ account: null }) } },
    '@/stores/hidden-music': { useHiddenMusicStore: { getState: () => ({ ready: true, scope: null, profile: { presets: [] } }) } },
    '@/services/music-providers/registry': { musicProviders: [], providerForSong: () => null },
  });
  const stop = persistence.startPlaybackPersistence();
  await flush();
  stop();
  const parsed = JSON.parse(saved);
  assert.equal(parsed.queue[0].artworkUrl, jfSong.artworkUrl, 'Current Jellyfin song retains jellyfin-artwork URI');
  assert.equal(parsed.queue[0].duration, 125);

  const s3KeyA = load('src/services/music-providers/stored-library-task.ts', {
    './library-snapshots': load('src/services/music-providers/library-snapshots.ts', {
      'react-native': { Platform: { OS: 'android' } },
      './cache': { cachedPage: async () => null, openLibraryCache: async () => ({}), libraryCacheWrites: { run: (fn) => fn() } },
    }),
  }).providerLibraryKey({ id: 's3', getState: () => ({ scope: 'conn-1', selection: { id: 'conn-1', prefix: 'a/' } }) });
  const s3KeyB = load('src/services/music-providers/stored-library-task.ts', {
    './library-snapshots': load('src/services/music-providers/library-snapshots.ts', {
      'react-native': { Platform: { OS: 'android' } },
      './cache': { cachedPage: async () => null, openLibraryCache: async () => ({}), libraryCacheWrites: { run: (fn) => fn() } },
    }),
  }).providerLibraryKey({ id: 's3', getState: () => ({ scope: 'conn-1', selection: { id: 'conn-1', prefix: 'b/' } }) });
  assert.notEqual(s3KeyA, s3KeyB, 'Different S3 prefixes produce distinct snapshot keys');

  const mbKeyA = load('src/services/music-providers/stored-library-task.ts', {
    './library-snapshots': load('src/services/music-providers/library-snapshots.ts', {
      'react-native': { Platform: { OS: 'android' } },
      './cache': { cachedPage: async () => null, openLibraryCache: async () => ({}), libraryCacheWrites: { run: (fn) => fn() } },
    }),
  }).providerLibraryKey({ id: 'mybox', getState: () => ({ scope: 'mbx-1', selection: { id: 'mbx-1', folder: '/A/' } }) });
  const mbKeyB = load('src/services/music-providers/stored-library-task.ts', {
    './library-snapshots': load('src/services/music-providers/library-snapshots.ts', {
      'react-native': { Platform: { OS: 'android' } },
      './cache': { cachedPage: async () => null, openLibraryCache: async () => ({}), libraryCacheWrites: { run: (fn) => fn() } },
    }),
  }).providerLibraryKey({ id: 'mybox', getState: () => ({ scope: 'mbx-1', selection: { id: 'mbx-1', folder: '/B/' } }) });
  assert.notEqual(mbKeyA, mbKeyB, 'Different MYBOX folders produce distinct snapshot keys');

  // Fresh snapshot hydrates with stale: false
  let restoredStale = null;
  const freshTask = load('src/services/music-providers/stored-library-task.ts', {
    './library-snapshots': {
      librarySnapshotKey: (...p) => JSON.stringify(p),
      readLibrarySnapshot: async () => ({ version: 1, items: [], validatedAt: Date.now() }),
      writeLibrarySnapshot: async () => {},
    },
  }).storedLibraryTask({
    id: 'jellyfin',
    getState: () => ({ scope: 'jf', generation: 1, selection: null, songs: [], validatedAt: 0 }),
    cache: { restore: (_items, stale) => { restoredStale = stale; } },
    refresh: async () => {},
  });
  const release = freshTask.acquire();
  await flush();
  release();
  assert.equal(restoredStale, false, 'Fresh stored snapshot hydrates as non-stale');

  // clearLibraryCache('jellyfin:') deletes only Jellyfin snapshots
  const sql = new DatabaseSync(':memory:');
  const cache = load('src/services/music-providers/cache.ts', {
    'react-native': { Platform: { OS: 'android' } },
    'expo-sqlite': {
      openDatabaseAsync: async () => ({
        execAsync: async (s) => sql.exec(s),
        runAsync: async (s, ...args) => sql.prepare(s).run(...args),
        getFirstAsync: async (s, ...args) => sql.prepare(s).get(...args) ?? null,
      }),
    },
  });
  const db = await cache.openLibraryCache();
  await db.runAsync('INSERT INTO library_snapshots VALUES (?, ?)', '[1,"jellyfin","a",null]', '{}');
  await db.runAsync('INSERT INTO library_snapshots VALUES (?, ?)', '[1,"drive","b",[]]', '{}');
  await cache.clearLibraryCache('jellyfin:');
  assert.equal(await db.getFirstAsync('SELECT key FROM library_snapshots WHERE key = ?', '[1,"jellyfin","a",null]'), null);
  assert.ok(await db.getFirstAsync('SELECT key FROM library_snapshots WHERE key = ?', '[1,"drive","b",[]]'));
  sql.close();

  console.log('PASS: persistence & provider regressions (Jellyfin artwork, S3/MYBOX keys, fresh hydration, scoped cache clearing).');
}

async function testSecureSlotAndLibraryPerf() {
  const disk = new Map([['k', 'previous']]);
  let current = true;
  const serialQueue = load('src/services/async/serial-queue.ts');
  const secureSlot = load('src/services/preferences/secure-slot.ts', {
    '@/services/async/serial-queue': serialQueue,
    'expo-secure-store': {
      getItemAsync: async (k) => disk.get(k) ?? null,
      setItemAsync: async (k, v) => {
        disk.set(k, v);
        if (v === 'new') {
          current = false;
        }
      },
      deleteItemAsync: async (k) => {
        disk.delete(k);
      },
    },
  });
  await secureSlot.writeSecureValueWithRollback('k', 'new', () => current);
  assert.equal(disk.get('k'), 'previous', 'Stale write restores prior SecureStore value instead of deleting');

  // Per-key serialization: concurrent delete waits for active write and respects current ownership.
  const order = [];
  const slowSet = deferred();
  const sDisk = new Map([['sk', 'old']]);
  let owner = 'gen1';
  const serialSlot = load('src/services/preferences/secure-slot.ts', {
    '@/services/async/serial-queue': load('src/services/async/serial-queue.ts'),
    'expo-secure-store': {
      getItemAsync: async (k) => { order.push('get'); return sDisk.get(k) ?? null; },
      setItemAsync: async (k, v) => { order.push('set:' + v); sDisk.set(k, v); if (v === 'w1') { await slowSet.promise; } },
      deleteItemAsync: async (k) => { order.push('del'); sDisk.delete(k); },
    },
  });
  const writeP = serialSlot.writeSecureValueWithRollback('sk', 'w1', () => owner === 'gen1');
  const delP = serialSlot.deleteSecureValue('sk', () => owner === 'gen2');
  await flush();
  assert.deepEqual(order, ['get', 'set:w1'], 'Delete waits behind in-flight write on same key');
  owner = 'gen2';
  slowSet.resolve();
  await Promise.all([writeP, delP]);
  assert.deepEqual(order, ['get', 'set:w1', 'set:old', 'del'], 'Rollback completes before queued delete runs');
  assert.equal(sDisk.has('sk'), false);

  // Artwork cleanup removes only replaced/removed committed files, never uncommitted previews.
  const artFiles = new Set([
    'art-0123456789abcdef0123456789abcdef.jpg', // removed
    'art-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.png', // still referenced
    'art-bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb.webp', // uncommitted / in-flight
    'unrelated.txt',
  ]);
  const deletedFiles = [];
  class FakeArtFile {
    constructor(_dir, name) { this.name = name; }
    get exists() { return artFiles.has(this.name); }
    delete() { artFiles.delete(this.name); deletedFiles.push(this.name); }
  }
  class FakeArtDir {
    get exists() { return true; }
    list() { throw new Error('cleanupRemovedArtwork must not scan album-art directory'); }
  }
  const artService = load('src/services/artwork/files.ts', {
    'react-native': { Platform: { OS: 'android' }, Image: {} },
    'expo-file-system': { Directory: FakeArtDir, File: FakeArtFile, FileMode: {}, Paths: { document: 'file:///doc/', cache: { uri: 'file:///cache/' } } },
    'expo-document-picker': {},
    '@/services/cloud-music/request': { cloudRequest: async (_n, fn) => fn(), CloudRequestError: Error },
    '@/services/local-music/file-copy': {},
    './search': {},
    '@/features/artwork/rules': {},
  });
  artService.cleanupRemovedArtwork(
    ['art-0123456789abcdef0123456789abcdef.jpg', 'art-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.png', 'unrelated.txt'],
    ['art-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.png'],
  );
  assert.deepEqual(deletedFiles, ['art-0123456789abcdef0123456789abcdef.jpg'], 'Only replaced committed file is deleted');
  assert.ok(artFiles.has('art-bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb.webp'), 'Uncommitted preview stays untouched');

  // Legacy S3 snapshot compatibility: hydrates legacy null-selection key as stale: true,
  // then immediately refreshes and writes the new prefix-scoped key.
  const restoreStales = [];
  let wroteKey = null;
  const legacySnapshot = { version: 1, items: [{ id: 's3:1', source: 's3', title: 'S', artist: 'A', album: 'B', duration: 10, s3: { connectionId: 'c1', key: 'music/a.mp3' } }], validatedAt: Date.now() };
  const compatTask = load('src/services/music-providers/stored-library-task.ts', {
    './library-snapshots': {
      librarySnapshotKey: (...p) => JSON.stringify([1, ...p]),
      readLibrarySnapshot: async (k) => (k === '[1,"s3","c1",null]' ? legacySnapshot : null),
      writeLibrarySnapshot: async (k) => { wroteKey = k; },
    },
  }).storedLibraryTask({
    id: 's3',
    getState: () => ({ scope: 'c1', generation: 1, selection: { id: 'c1', prefix: 'music/' }, songs: [], validatedAt: 0 }),
    cache: { restore: (_items, stale) => { restoreStales.push(stale); } },
    refresh: async () => {},
  });
  const releaseCompat = compatTask.acquire();
  await flush();
  releaseCompat();
  assert.equal(restoreStales[0], true, 'Legacy S3 snapshot hydrates as stale so scoped key refreshes');
  assert.equal(wroteKey, '[1,"s3","c1","music/"]', 'Refresh writes under the new prefix-scoped key');

  const { reuseLibraryItems } = load('src/services/music-providers/library-policy.ts');
  const prev = [{ id: '1', title: 'A', artist: 'X', optional: undefined }];
  const next = [{ id: '1', title: 'A', artist: 'X' }];
  assert.equal(reuseLibraryItems(prev, next), prev, 'Structural equality ignores undefined fields like JSON.stringify');

  const { prepareSongLibrary } = load('src/features/library/song-library.ts');
  const page = { items: [{ id: 'n1', title: 'N', artist: 'A', album: 'B', duration: 10 }], total: 1 };
  const edits = { metadata: {}, artwork: {}, scope: 's', artworkBaseUri: '' };
  const libs = { local: [{ id: 'l1', source: 'local', title: 'L', artist: 'A', album: 'B', duration: 10, local: { fileName: 'l.mp3' } }] };
  const r1 = prepareSongLibrary(page, { libraries: libs, source: 'nas', includeNas: true, nasOnly: false, edits, stale: false, accountKey: 'k' });
  const r2 = prepareSongLibrary(page, { libraries: libs, source: 'all', includeNas: true, nasOnly: false, edits, stale: false, accountKey: 'k' });
  const r1Again = prepareSongLibrary(page, { libraries: libs, source: 'nas', includeNas: true, nasOnly: false, edits, stale: false, accountKey: 'k' });
  assert.equal(r1Again, r1, 'Dual source views keep independent WeakMap slots');
  assert.equal(r2.total, 2);

  console.log('PASS: secure-slot rollback, structural reuseLibraryItems, and multi-slot prepareSongLibrary.');
}

async function testSettingsBackupRollback() {
  const hiddenRules = load('src/features/hidden-music/rules.ts');
  let authCalls = 0;
  let storedHidden = { ...hiddenRules.emptyProfile(), biometricLock: true };
  const hiddenStore = load('src/stores/hidden-music.ts', {
    '@/features/hidden-music/rules': hiddenRules,
    '@/services/hidden-music/biometrics': {
      authenticateHiddenSettings: async () => {
        authCalls++;
      },
    },
    '@/services/hidden-music/storage': {
      readHiddenProfile: async () => hiddenRules.parseProfile(JSON.stringify(storedHidden)),
      writeHiddenProfile: async (_scope, profile) => {
        storedHidden = profile;
      },
    },
  }).useHiddenMusicStore;
  await hiddenStore.getState().load('demo');
  await hiddenStore.getState().unlock();
  assert.equal(authCalls, 1);
  // Restore unlocked profile (biometricLock: false), then roll back with skipBiometricVerify
  await hiddenStore.getState().restoreProfile({ ...hiddenRules.emptyProfile(), biometricLock: false }, 'demo');
  assert.equal(hiddenStore.getState().profile.biometricLock, false);
  await hiddenStore.getState().restoreProfile({ ...hiddenRules.emptyProfile(), biometricLock: true }, 'demo', { skipBiometricVerify: true });
  assert.equal(hiddenStore.getState().profile.biometricLock, true);
  assert.equal(authCalls, 1, 'Rollback restores biometricLock without triggering a second prompt');
  console.log('PASS: biometricLock rollback skips duplicate prompt.');
}

async function main() {
  await testControllerRegressions();
  await testAudioEngineRegressions();
  await testSectionRepeatTolerance();
  await testLoudnessRegressions();
  await testPersistenceAndProviders();
  await testSecureSlotAndLibraryPerf();
  await testSettingsBackupRollback();
  console.log('PASS: all refactoring regressions verified.');
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
