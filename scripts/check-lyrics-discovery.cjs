/* global __dirname */
// Synthetic metadata and numbered markers only. All network calls terminate here.
const assert = require('node:assert/strict');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { DatabaseSync } = require('node:sqlite');
const ts = require('typescript');
const { loadSource } = require('./test-source-loader.cjs');

const db = new DatabaseSync(':memory:');
const sqlite = {
  execAsync: async (sql) => db.exec(sql),
  getFirstAsync: async (sql, ...args) => db.prepare(sql).get(...args),
  runAsync: async (sql, ...args) => db.prepare(sql).run(...args),
};
let generation = 1;
let nas;
let requestCount = 0;
let bytes = 0;
let respond;
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const native = { Platform: { OS: 'android' } };
const modules = {
  'react-native': native,
  'expo-sqlite': { openDatabaseAsync: async () => sqlite },
  '@aws-crypto/sha256-js': require('@aws-crypto/sha256-js'),
  '@/services/music-providers/registry': {
    providerForSong: () => ({
      getState: () => ({ scope: 'test', generation }),
      lyrics: nas && { read: nas },
    }),
  },
  './local-lyrics': {
    readLocalLyrics: () => assert.fail('No local file access for remote tracks'),
  },
};
let offset = 0;
class TestDate extends Date {
  static now() {
    return Date.now() + offset;
  }
}
async function fetchStub(url, { signal }) {
  assert.equal(signal.aborted, false);
  requestCount++;
  await wait(5);
  const result = respond(new URL(url));
  const body = JSON.stringify(result ?? {});
  bytes += Buffer.byteLength(body);
  return new Response(body, { status: result ? 200 : 404 });
}
const cache = new Map();
function load(name, context = cache) {
  return loadSource(
    'src/services/lyrics/' + name + '.ts',
    modules,
    { fetch: fetchStub, Date: TestDate },
    context,
  );
}
function loader(context = cache) {
  return loadSource(
    'src/features/lyrics/load-lyrics.ts',
    modules,
    { fetch: fetchStub, Date: TestDate },
    context,
  ).loadLyrics;
}
const loadLyrics = loader();
const { normalize, variants, matchCandidate } = load('matching');
const { parseLyrics } = load('parse-lyrics');
const { withinDeadline, searchSource, SearchBudget } = load('discover');
const { defaultDiscovery, parseDiscovery } = load('discovery-options');
const { lyricsAdapters } = load('discovery-providers');
const storage = load('discovery-cache');
const { embeddedLyrics, decodeLyricText } = load('embedded');
const base = { artist: 'Test Artist', album: 'Test Album', duration: 120, source: 'drive' };
const input = (song, options = defaultDiscovery) => ({
  song,
  source: 'auto',
  duration: song.duration,
  options,
});
const plain = parseLyrics('marker', 'lrclib');
const synced = parseLyrics('[00:02]marker', 'lrclib');

function baseline() {
  // Pin the real pre-discovery client and parser so this comparison survives later edits.
  const revision = 'e0844226c8347da2b07e5f272e44b6edb061b545';
  const imports = { 'react-native': native };
  for (const name of ['parse-lyrics', 'lrclib']) {
    const source = execFileSync(
      'git',
      ['show', revision + ':src/services/lyrics/' + name + '.ts'],
      { cwd: path.resolve(__dirname, '..'), encoding: 'utf8' },
    );
    const js = ts.transpileModule(source, {
      compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
    }).outputText;
    const result = {};
    new Function('exports', 'require', 'fetch', js)(result, (key) => imports[key], fetchStub);
    imports['./' + name] = result;
  }
  return (song) => imports['./lrclib'].onlineLyrics(song, song.duration);
}

function row(song, changes = {}) {
  const marker = 'fixture-' + song.id;
  return {
    id: Number(song.id),
    trackName: song.title,
    artistName: song.artist,
    albumName: song.album,
    duration: 120,
    instrumental: false,
    plainLyrics: marker,
    syncedLyrics: '[00:01]' + marker,
    ...changes,
  };
}
const wrong = { syncedLyrics: '[00:01]decoy', plainLyrics: 'decoy' };
// Expected outcome is labelled separately from what the mock server returns.
const samples = [
  ['달력', 'synced'],
  ['Paper Zero', 'plain', { plainOnly: true }],
  ['コトリ', 'synced', { artist: '試験班' }],
  ['電波Ａ', 'synced', { exact: { trackName: '電波A' } }],
  ['미로 (小さな迷路)', 'synced', { term: '小さな迷路', hit: { trackName: '小さな迷路' } }],
  ['가상 정원 (Game OST)', 'synced', { term: '가상 정원', hit: { trackName: '가상 정원' } }],
  [
    '風の頁',
    'synced',
    { artist: '架空 (CV: 試験班)', performer: '試験班', hit: { artistName: '試験班' } },
  ],
  [
    'Test (Feat. Bee)',
    'synced',
    { artist: 'Kay', term: 'Test', hit: { artistName: 'Kay & Bee', trackName: 'Test' } },
  ],
  [
    'Duo',
    'synced',
    { artist: 'Alpha、Beta', performer: 'Alpha', hit: { artistName: 'Alpha & Beta' } },
  ],
  ['01 - Segment', 'plain', { term: 'Segment', hit: { trackName: 'Segment', syncedLyrics: null } }],
  ['Loose Album', 'synced', { hit: { albumName: 'Second Edition' } }],
  ['Plain Upgrade', 'synced', { exact: { syncedLyrics: null }, hit: { id: 800 } }],
  ['Duplicate Name', 'missing', { exact: { artistName: 'Elsewhere', ...wrong } }],
  ['Concert', 'missing', { exact: { albumName: 'Sessions Live', ...wrong } }],
  ['Short Cut', 'missing', { exact: { albumName: 'TV Size', ...wrong } }],
  ['Duration', 'missing', { exact: { duration: 130, ...wrong } }],
  ['Clock', 'missing', { exact: { syncedLyrics: '[05:35]decoy', plainLyrics: null } }],
  [
    'Backing',
    'instrumental',
    { exact: { instrumental: true, syncedLyrics: null, plainLyrics: null } },
  ],
  ['Absent', 'missing', { absent: true }],
  ['Unknown', 'missing', { artist: '' }],
  ['Line (Live)', 'synced'],
  ['場面 (TV Size)', 'synced'],
].map(([title, expected, config = {}], index) => {
  const song = { ...base, id: String(index + 1), title, artist: config.artist ?? base.artist };
  const exact = config.plainOnly ? { syncedLyrics: null } : config.exact;
  const get = config.absent || (config.hit && !exact) ? null : row(song, exact);
  return {
    song,
    expected,
    reply(url) {
      const param = url.searchParams;
      if (url.pathname === '/api/get') {
        assert.equal(param.get('duration'), '120');
        return get;
      }
      assert.equal(url.pathname, '/api/search');
      assert(!param.has('duration') && !param.has('album_name'));
      if (config.term && normalize(param.get('track_name')) !== normalize(config.term)) {
        return [];
      }
      if (config.performer && normalize(param.get('artist_name')) !== normalize(config.performer)) {
        return [];
      }
      if (config.hit) {
        return [row(song, { id: 9999, artistName: 'Unrelated', ...wrong }), row(song, config.hit)];
      }
      return get ? [get] : [];
    },
  };
});

async function measure(label, read, verify) {
  const times = [];
  let plain = 0,
    synced = 0,
    wrong = 0,
    hit = 0,
    avoidedMiss = 0;
  requestCount = 0;
  bytes = 0;
  for (const { song, reply, expected } of samples) {
    respond = reply;
    const before = requestCount;
    const start = performance.now();
    const document = await read(song);
    times.push(performance.now() - start);
    const requests = requestCount - before;
    if (verify) {
      assert.equal(document.kind, expected, song.title);
      assert(requests <= 3);
      if (song.id === '1') {
        assert(requests <= 1);
      }
    }
    if (!requests && song.artist) {
      hit++;
      if (document.kind === 'missing') {
        avoidedMiss++;
      }
    }
    if (['synced', 'plain'].includes(document.kind)) {
      if (
        document.lines[0]?.text !== 'fixture-' + song.id ||
        !['synced', 'plain'].includes(expected)
      ) {
        wrong++;
      } else if (document.kind === 'plain') {
        plain++;
      } else {
        synced++;
      }
    }
  }
  times.sort((a, b) => a - b);
  const count = times.length;
  const correct = plain + synced;
  const stats = {
    label,
    count,
    plain,
    synced,
    correct,
    wrong,
    hit,
    avoidedMiss,
    requestCount,
    bytes,
    mean: times.reduce((a, b) => a + b, 0) / count,
    p95: times[Math.ceil(count * 0.95) - 1],
  };
  console.log(JSON.stringify(stats));
  return stats;
}

function checkFiles() {
  assert.equal(decodeLyricText(Buffer.from('\ufeff가', 'utf16le')), '가');
  const enhanced = parseLyrics('[offset:100]\n[00:01]<00:01>A <00:02>B', 'custom');
  assert.deepEqual(
    enhanced.lines[0].words.map((word) => word.time),
    [0.9, 1.9],
  );
  const id3 = (name, payload) =>
    Buffer.concat([
      Buffer.from([73, 68, 51, 4, 0, 0, 0, 0, 0, payload.length + 10]),
      Buffer.from(name),
      Buffer.from([0, 0, 0, payload.length, 0, 0]),
      payload,
    ]);
  const uslt = id3('USLT', Buffer.from('\x03eng\0example'));
  assert.equal(embeddedLyrics(uslt).lines[0].text, 'example');
  assert.equal(embeddedLyrics(uslt.subarray(0, 20)), undefined);
  const sylt = id3(
    'SYLT',
    Buffer.from('\x03eng\x02\x01\0A\0\0\0\x03\xe8 B\0\0\0\x07\xd0', 'latin1'),
  );
  assert.deepEqual(
    embeddedLyrics(sylt).lines[0].words.map((word) => word.time),
    [1, 2],
  );
  const payload = Buffer.from('LYRICS=[00:04]가');
  const comment = Buffer.concat([
    Buffer.from([0, 0, 0, 0, 1, 0, 0, 0, payload.length, 0, 0, 0]),
    payload,
  ]);
  const flac = Buffer.concat([
    Buffer.from('fLaC'),
    Buffer.from([132, 0, 0, comment.length]),
    comment,
  ]);
  assert.equal(embeddedLyrics(flac).lines[0].time, 4);
  const page = Buffer.alloc(28);
  page.write('OggS');
  page[26] = 1;
  page[27] = 8 + comment.length;
  assert.equal(
    embeddedLyrics(Buffer.concat([page, Buffer.from('OpusTags'), comment])).lines[0].text,
    '가',
  );
}

async function checkPolicy() {
  assert.deepEqual(Object.keys(lyricsAdapters).sort(), [
    'custom',
    'embedded',
    'lrclib',
    'nas',
    'sidecar',
  ]);
  assert.throws(() => parseDiscovery({ ...defaultDiscovery, order: ['paid'] }));
  assert.equal(normalize('　ＡＢＣ—ｶﾞ\u200b  '), 'abc-ガ');
  const song = { ...base, id: '123', title: 'Title' };
  assert.equal(variants(song).length, 1);
  for (const variant of [
    'Live',
    'Acoustic',
    'Karaoke',
    'Instrumental',
    'TV Size',
    'Short Version',
    'Extended Version',
    'Remix',
    'Remaster',
    'Alternate Version',
    'Cover',
  ]) {
    assert.equal(
      matchCandidate(song, { ...song, album: variant }, synced).confidence,
      'low',
      variant,
    );
  }
  assert.equal(matchCandidate(song, { ...song, duration: 123 }, synced).confidence, 'medium');
  assert.equal(
    matchCandidate({ ...song, title: 'Title feat. A' }, { ...song, title: 'Title feat. B' }, synced)
      .confidence,
    'low',
  );
  const signal = new AbortController().signal;
  const budget = new SearchBudget(1, signal);
  let count = 0;
  const mock = {
    exact: async () => {
      count++;
      return [];
    },
    search: async () => {
      count++;
      return [];
    },
  };
  await searchSource(mock, song, budget, 'synced');
  assert.equal(count, 1);
  assert.throws(
    () => budget.take(),
    (error) => error.kind === 'budget',
  );
  await assert.rejects(
    withinDeadline(signal, 4, () => new Promise(() => {}), 5),
    (error) => error.kind === 'timeout',
  );
  const preview = [];
  const fallback = await searchSource(
    {
      exact: async () => [matchCandidate(song, song, plain, 100)],
      search: async () => {
        throw Error('offline');
      },
    },
    song,
    new SearchBudget(3, signal),
    'synced',
    undefined,
    (doc) => preview.push(doc),
  );
  assert.equal(fallback.best.document, plain);
  assert.deepEqual(preview, [plain]);
  assert(fallback.partial);
  const manual = await searchSource(
    { search: async () => [matchCandidate(song, { ...song, duration: 124 }, synced, 101)] },
    song,
    new SearchBudget(5, signal),
    'manual',
  );
  assert.equal(manual.candidates[0].confidence, 'medium');
  assert.equal(manual.best, undefined);

  const options = { ...defaultDiscovery, disabled: ['lrclib'] };
  const before = requestCount;
  assert.equal((await loadLyrics(input(song, options))).reason, 'disabled');
  assert.equal(
    (await loadLyrics(input(song, { ...defaultDiscovery, policy: 'manual' }))).reason,
    'manual',
  );
  assert.equal(requestCount, before);
  const pinned = parseLyrics('chosen', 'custom');
  const key = storage.trackKey(song, 'test');
  await storage.saveSource(key, lyricsAdapters.custom, pinned, undefined, 100, true);
  await storage.clearDiscovery(false);
  assert.deepEqual(await loader(new Map())(input(song)), pinned);
  assert.equal(requestCount, before);
  await storage.unpinSource(key);
  respond = () => row(song, { syncedLyrics: null });
  assert.equal(
    (await loadLyrics(input(song, { ...defaultDiscovery, policy: 'quick' }))).kind,
    'plain',
  );
  assert.equal(requestCount, before + 1);
  respond = (url) => (url.pathname.endsWith('search') ? [] : null);
  const miss = { ...song, id: '124' };
  await loadLyrics(input(miss));
  const first = requestCount;
  await loadLyrics(input(miss));
  assert.equal(requestCount, first);
  await loadLyrics({ ...input(miss), searchOnline: true });
  assert.equal(requestCount, first + 2);
  await loadLyrics(input({ ...miss, title: 'Changed' }));
  assert.equal(requestCount, first + 4);
  offset += 86400001;
  await loadLyrics(input(miss));
  assert.equal(requestCount, first + 6);
  await storage.clearDiscovery(true, 'nas');
  await loadLyrics(input(miss));
  assert.equal(requestCount, first + 6);
  await storage.clearDiscovery(true, 'lrclib');
  await loadLyrics(input(miss));
  assert.equal(requestCount, first + 8);
  let reads = 0;
  nas = async () => {
    reads++;
    return parseLyrics('[00:02]NAS', 'nas');
  };
  assert.equal((await loadLyrics(input(miss))).provider, 'nas');
  assert.equal(reads, 1);
  assert.equal(requestCount, first + 8);
  nas = async () => {
    generation++;
    return synced;
  };
  await assert.rejects(
    loadLyrics(input({ ...song, id: '125' })),
    (error) => error.kind === 'cancelled',
  );
  let authRequests = 0;
  nas = async () => {
    authRequests++;
    throw Object.assign(Error('authentication'), { httpStatus: 401 });
  };
  for (let i = 0; i < 2; i++) {
    await assert.rejects(loadLyrics(input(song)), (error) => error.status === 401);
  }
  assert.equal(authRequests, 1);
  generation++;
  await assert.rejects(loadLyrics(input(song)), (error) => error.status === 401);
  assert.equal(authRequests, 2);
  generation++;
  nas = async () => {
    authRequests++;
    throw Object.assign(Error('cooldown'), { httpStatus: 429, retryAfter: '30' });
  };
  await assert.rejects(loadLyrics(input(song)), (error) => error.kind === 'rate-limit');
  await assert.rejects(loadLyrics(input(song)), (error) => error.kind === 'rate-limit');
  assert.equal(authRequests, 3);
  offset += 30001;
  await assert.rejects(loadLyrics(input(song)), (error) => error.kind === 'rate-limit');
  assert.equal(authRequests, 4);
  nas = undefined;
  await storage.saveSource(key, lyricsAdapters.lrclib, synced, 123, 90, true);
  const getPin = loader(new Map());
  respond = (url) => {
    assert.equal(url.pathname, '/api/get/123');
    return row(song);
  };
  assert.equal((await getPin(input(song))).kind, 'synced');
  assert.equal(requestCount, first + 9);
  await storage.unpinSource(key);
  respond = () => {
    throw Error('offline');
  };
  for (let i = 0; i < 2; i++) {
    await assert.rejects(
      loadLyrics(input({ ...song, id: '126' })),
      (error) => error.kind === 'network',
    );
  }
  assert.equal(requestCount, first + 11);
}

async function checkLocalAccess() {
  let copied = 0,
    opened = 0,
    closed = 0;
  class File {
    constructor(uri) {
      this.uri = uri;
      this.exists = uri === 'file:///library/song.lrc';
      this.size = 16;
    }
    async bytes() {
      return Buffer.from('[00:03]marker');
    }
    delete() {
      assert.equal(this.uri, 'file:///cache/pick.lrc');
      copied++;
    }
    open() {
      opened++;
      return {
        size: 32000000,
        readBytes: async (length) => {
          assert.equal(length, 1024 * 1024);
          return Buffer.alloc(16);
        },
        close: () => {
          closed++;
        },
      };
    }
  }
  const local = loadSource('src/services/lyrics/local-lyrics.ts', {
    ...modules,
    'expo-file-system': {
      File,
      FileMode: { ReadOnly: 'read' },
      Paths: { cache: { uri: 'file:///cache/' } },
    },
    'expo-document-picker': {
      getDocumentAsync: async () => ({
        assets: [{ name: 'pick.lrc', uri: 'file:///cache/pick.lrc' }],
      }),
    },
    '@/services/local-music/files': {
      localSource: async (song) => {
        assert.equal(song.source, 'local');
        return { uri: 'file:///library/song.mp3' };
      },
    },
  });
  const signal = new AbortController().signal;
  const song = { source: 'local' };
  assert.equal(await local.readLocalLyrics(base, 'embedded', signal), undefined);
  assert.equal((await local.readLocalLyrics(song, 'sidecar', signal)).lines[0].time, 3);
  assert.equal(opened, 0);
  await local.readLocalLyrics(song, 'embedded', signal);
  assert.equal(opened, 1);
  assert.equal(closed, 1);
  assert.equal((await local.pickLyrics()).provider, 'custom');
  assert.equal(copied, 1);
  assert.throws(() => local.providedLyrics(' '.repeat(262145)));
  assert.equal(local.providedLyrics('typed').kind, 'plain');
}

async function compare(label, read, verify) {
  const { QueryClient } = require('@tanstack/react-query');
  const client = new QueryClient();
  let started = 0;
  function fetchOnce(song) {
    return client.fetchQuery({
      queryKey: ['lyrics', label, song.id],
      staleTime: 3600000,
      retry: false,
      queryFn: async () => {
        started++;
        return read(song);
      },
    });
  }
  try {
    const stats = await measure(
      label,
      async (song) => {
        const [left, right] = await Promise.all([fetchOnce(song), fetchOnce(song)]);
        assert.equal(left, right);
        return left;
      },
      verify,
    );
    assert.equal(started, samples.length);
    for (const sample of samples) {
      await fetchOnce(sample.song);
    }
    assert.equal(started, samples.length);
    console.log(
      label,
      'coalesced',
      samples.length * 2 - started,
      'warm query hits',
      samples.length,
    );
    return stats;
  } finally {
    client.clear();
  }
}

async function main() {
  checkFiles();
  await checkLocalAccess();
  const old = await compare('original', baseline(), false);
  const current = await compare('discovery', (song) => loadLyrics(input(song)), true);
  const warm = await measure('repeat', (song) => loadLyrics(input(song)), true);
  assert.equal(current.wrong, 0);
  assert(current.correct > old.correct);
  assert.equal(warm.requestCount, 0);
  assert.equal(warm.hit, samples.length - 1);
  const rows = db.prepare('SELECT value FROM discovery').all();
  assert(rows.length > 0 && rows.every((row) => !row.value.includes('fixture-')));
  const restart = loader(new Map());
  const before = requestCount;
  for (const sample of samples.filter((item) => item.expected === 'missing')) {
    await restart(input(sample.song));
  }
  assert.equal(requestCount, before);
  await checkPolicy();
  console.log(
    'PASS discovery, version controls, bounded local tags, pins, expiry, cache policy, cancellation and budgets',
  );
}
main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => db.close());
