const assert = require('node:assert/strict');
const { DatabaseSync } = require('node:sqlite');
const { create } = require('zustand');
const { loadSource } = require('./test-source-loader.cjs');
const { defaults, fromTags, gainFor } = loadSource('src/services/loudness/gain.ts');
const { embeddedLoudness, localTags } = loadSource('src/services/loudness/tags.ts');
const enabled = { ...defaults, enabled: true };
const tags = (values) => fromTags(new Map(Object.entries(values)));
const near = (value, expected) =>
  assert(Math.abs(value - expected) < 1e-8, value + ' vs ' + expected);

function number(value, little = false) {
  const result = Buffer.alloc(4);
  if (little) {
    result.writeUInt32LE(value);
  } else {
    result.writeUInt32BE(value);
  }
  return result;
}

function atom(name, ...contents) {
  const body = Buffer.concat(contents);
  return Buffer.concat([number(8 + body.length), Buffer.from(name), body]);
}

const fields = [
  'REPLAYGAIN_TRACK_GAIN=-6 dB',
  'REPLAYGAIN_ALBUM_GAIN=-4 dB',
  'REPLAYGAIN_TRACK_PEAK=0.5',
  'REPLAYGAIN_ALBUM_PEAK=1.0',
];

function comments(values) {
  return Buffer.concat([
    number(0),
    number(values.length, true),
    ...values.flatMap((entry) => [number(entry.length, true), Buffer.from(entry)]),
  ]);
}

function ogg(header, values) {
  const data = Buffer.concat([Buffer.from(header), comments(values)]);
  const page = Buffer.alloc(28);
  page.write('OggS');
  page[26] = 1;
  page[27] = data.length;
  return Buffer.concat([page, data]);
}

const body = comments(fields);
const flac = Buffer.concat([Buffer.from('fLaC'), number(0x84000000 + body.length), body]);
const frame = Buffer.from('\x03REPLAYGAIN_TRACK_GAIN\x00-6 dB');
const id3 = Buffer.concat([
  Buffer.from('ID3\x03\0\0'),
  number(frame.length + 10),
  Buffer.from('TXXX'),
  number(frame.length),
  Buffer.alloc(2),
  frame,
]);

async function verifyTags() {
  const both = embeddedLoudness(flac);
  assert.equal(both.track, -12);
  assert.equal(both.album, -14);
  near(both.trackPeak, -6.020599913);
  assert.equal(both.albumPeak, 0);
  assert.deepEqual(embeddedLoudness(ogg('\x03vorbis', fields)), both);
  assert.deepEqual(
    embeddedLoudness(ogg('OpusTags', ['R128_TRACK_GAIN=-2816', 'R128_ALBUM_GAIN=-2304'])),
    { track: -12, album: -14 },
  );
  assert.equal(embeddedLoudness(id3).track, -12);
  const mp4 = Buffer.concat([
    atom('ftyp', Buffer.from('M4A ')),
    atom('mdat', Buffer.alloc(300000)),
    atom(
      'moov',
      atom(
        'udta',
        atom(
          'meta',
          number(0),
          atom(
            'ilst',
            atom(
              '----',
              atom('name', number(0), Buffer.from('replaygain_track_gain')),
              atom('data', number(1), number(0), Buffer.from('-6 dB')),
            ),
          ),
        ),
      ),
    ),
  ]);
  const m4a = await localTags(mp4.length, async (offset, size) =>
    mp4.subarray(offset, offset + size),
  );
  assert.equal(m4a.track, -12);
  assert.equal(embeddedLoudness(Buffer.from('not an audio file')), undefined);
  assert.equal(embeddedLoudness(id3.subarray(0, 21)), undefined);
  assert.equal(tags({ R128_TRACK_GAIN: '32768' }), undefined);
  assert.equal(tags({ R128_TRACK_GAIN: '-2.5' }), undefined);
  assert.equal(tags({ REPLAYGAIN_TRACK_GAIN: '9xyz' }), undefined);
  assert.equal(tags({ R128_TRACK_GAIN: '256' }).track, -24);
  const peak = tags({ INTEGRATED_LOUDNESS: '-20 LUFS', TRUE_PEAK: '+1 dBTP' });
  near(gainFor(enabled, peak, false).volume, 10 ** (-2 / 20));
  assert.equal(gainFor(enabled, undefined, true).volume, 1);
  assert.equal(gainFor(defaults, both, true).volume, 1);
  assert.equal(gainFor(enabled, { track: -32 }, false).volume, 1);
  assert.equal(gainFor(enabled, { track: NaN }, false).volume, 1);
  near(gainFor(enabled, both, false).volume, 10 ** (-6 / 20));
  near(gainFor(enabled, both, true).volume, 10 ** (-4 / 20));
  near(gainFor({ ...enabled, mode: 'album' }, both, false).volume, 10 ** (-4 / 20));
  near(gainFor({ ...enabled, mode: 'track', target: -23 }, both, true).volume, 10 ** (-11 / 20));
  near(gainFor({ ...enabled, target: -14 }, { track: -12 }, true).volume, 10 ** (-2 / 20));
}

async function verifyRemote() {
  let calls = 0;
  let wifi = false;
  const source = loadSource('src/services/loudness/source.ts', {
    'expo-file-system': {},
    expo: { requireOptionalNativeModule: () => ({ wifi: () => wifi }) },
    'expo/fetch': {
      fetch: async (uri, options) => {
        calls++;
        assert.equal(options.headers.Range, 'bytes=0-65535');
        assert.equal(options.redirect, 'error');
        return new Response(flac, {
          status: 206,
          headers: { 'content-range': 'bytes 0-' + (flac.length - 1) + '/' + flac.length },
        });
      },
    },
  });
  const signal = new AbortController().signal;
  const original = { uri: 'https://example.invalid/audio' };
  await source.remoteTags(original, true, signal);
  await source.remoteTags({ ...original, seekMode: 'reload' }, false, signal);
  await source.remoteTags({ uri: original.uri + '?method=transcode' }, false, signal);
  assert.equal(calls, 0);
  wifi = true;
  assert.equal((await source.remoteTags(original, true, signal)).track, -12);
  assert.equal(calls, 1);
}

async function verifyRuntime() {
  const sql = new DatabaseSync(':memory:');
  let version = 1;
  class File {
    modificationTime = version;
    size = 120;
  }
  const mocks = {
    'expo-file-system': { File },
    'expo-sqlite': {
      openDatabaseAsync: async () => ({
        execAsync: async (statement) => sql.exec(statement),
        runAsync: async (statement, ...args) => sql.prepare(statement).run(...args),
        getAllAsync: async (statement) => sql.prepare(statement).all(),
      }),
    },
  };
  const cache = loadSource('src/services/loudness/cache.ts', mocks);
  const song = { id: 'A', source: 'local', local: { fileName: 'A.flac' } };
  const source = { uri: 'file:///A.flac' };
  const key = cache.cacheKey(song, source.uri);
  const state = create(() => ({ preferences: defaults, load() {} }));
  const queue = { albumQueue: true, shuffle: false };
  const updates = [];
  const player = { setVolume: (volume) => updates.push(volume) };
  const pending = [];
  const cancelled = [];
  let appState;
  const { normalization } = loadSource('src/services/loudness/runtime.ts', {
    'react-native': {
      AppState: {
        currentState: 'active',
        addEventListener: (_, callback) => {
          appState = callback;
        },
      },
      Platform: { OS: 'android' },
    },
    '@/stores/loudness': { useLoudness: state },
    '@/stores/playback': { usePlaybackStore: { getState: () => queue } },
    './cache': cache,
    './source': {
      analyzer: {
        measure: () => new Promise((resolve) => pending.push(resolve)),
        cancel: (id) => cancelled.push(id),
      },
      deviceTags: async () => undefined,
      isDeviceFile: () => true,
    },
  });
  const flush = () => new Promise((resolve) => setImmediate(resolve));
  const play = (item) => {
    const value = normalization.open(item, source, player);
    normalization.start();
    return value;
  };
  assert.equal(play(song), 1);
  await flush();
  assert.equal(pending.length, 0);
  state.setState({ preferences: enabled });
  normalization.start();
  await flush();
  assert.equal(pending.length, 1);
  appState('background');
  assert.deepEqual(cancelled, [1]);
  appState('active');
  await flush();
  assert.equal(pending.length, 2);
  near(play({ id: 'B', loudness: { track: -12, album: -10 } }), 10 ** (-8 / 20));
  assert.deepEqual(cancelled, [1, 2]);
  queue.shuffle = true;
  normalization.refresh();
  const count = updates.length;
  pending[0]({ track: -4 });
  pending[1]({ track: -6 });
  await flush();
  assert.equal(count, updates.length);
  near(updates.at(-1), 10 ** (-6 / 20));
  assert.equal(cache.cached(key), undefined);
  play(song);
  await flush();
  pending[2]({ track: -12, trackPeak: -2 });
  await flush();
  assert.equal(updates.at(-1), 1);
  near(play(song), 10 ** (-6 / 20));
  const restart = loadSource('src/services/loudness/cache.ts', mocks);
  await restart.warmCache();
  assert.equal(restart.cached(key).track, -12);
  near(play({ ...song, loudness: { track: -16 } }), 10 ** (-2 / 20));
  assert.equal(pending.length, 3);
  version++;
  assert.equal(play(song), 1);
  await flush();
  assert.equal(pending.length, 4);
  await normalization.clear();
  pending[3]({ track: -8 });
  await flush();
  assert.equal(sql.prepare('select count(*) as n from measurements').get().n, 0);
  normalization.close();
  sql.close();
}

async function main() {
  await verifyTags();
  await verifyRemote();
  await verifyRuntime();
  console.log('PASS: loudness metadata, gain, Wi-Fi, cancellation, stale results and SQLite cache');
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
