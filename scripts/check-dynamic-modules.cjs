const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const ts = require('typescript');
const { create } = require('zustand');
const { createNodeIsolatedJsRuntime } = require('../packages/provider-sdk/src/node-sandbox.cjs');
const { createAdapterServer } = require('../examples/modules/external-adapter-server/server.cjs');

const ROOT = path.resolve(__dirname, '..');

function createLoader(extraMocks = {}) {
  const cache = new Map();
  function resolveLocal(fromFile, spec) {
    if (spec === '@yeongdumusic/provider-sdk') {
      return path.join(ROOT, 'packages/provider-sdk/src/index.ts');
    }
    if (spec.startsWith('@/')) {
      const base = path.join(ROOT, 'src', spec.slice(2));
      for (const candidate of [base, `${base}.ts`, path.join(base, 'index.ts')]) {
        if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
          return candidate;
        }
      }
    }
    if (spec.startsWith('./') || spec.startsWith('../')) {
      const base = path.resolve(path.dirname(fromFile), spec);
      for (const candidate of [base, `${base}.ts`, path.join(base, 'index.ts')]) {
        if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
          return candidate;
        }
      }
    }
    return null;
  }
  function load(relOrAbs) {
    const abs = path.isAbsolute(relOrAbs) ? relOrAbs : path.join(ROOT, relOrAbs);
    if (cache.has(abs)) {
      return cache.get(abs);
    }
    const source = fs.readFileSync(abs, 'utf8');
    const code = ts.transpileModule(source, {
      compilerOptions: {
        target: ts.ScriptTarget.ES2022,
        module: ts.ModuleKind.CommonJS,
        esModuleInterop: true,
      },
    }).outputText;
    const exports = {};
    cache.set(abs, exports);
    new Function('require', 'exports', 'module', code)(
      (spec) => {
        if (spec in extraMocks) {
          return extraMocks[spec];
        }
        const local = resolveLocal(abs, spec);
        if (local) {
          return load(local);
        }
        return require(spec);
      },
      exports,
      { exports },
    );
    return exports;
  }
  return load;
}

function createMemoryStorageMocks() {
  const kv = new Map();
  const secure = new Map();
  return {
    kv,
    secure,
    mocks: {
      'react-native': { Platform: { OS: 'android' } },
      expo: { requireOptionalNativeModule: () => null },
      'expo/fetch': { fetch: globalThis.fetch },
      'expo-sqlite': { openDatabaseAsync: async () => ({}) },
      'expo-file-system': {},
      'expo-file-system/legacy': {},
      'expo-document-picker': {},
      'expo-media-library': {},
      'expo-constants': { default: {} },
      'expo-sqlite/kv-store': { default: { getItem: async () => null, setItem: async () => {} } },
      'expo-secure-store': {
        getItemAsync: async (key) => secure.get(key) ?? null,
        setItemAsync: async (key, value) => {
          secure.set(key, value);
        },
        deleteItemAsync: async (key) => {
          secure.delete(key);
        },
      },
      zustand: { create },
      '@/services/preferences/storage': {
        readPreference: async (key) => kv.get(key) ?? null,
        writePreference: async (key, value) => {
          kv.set(key, value);
        },
      },
      '@/services/music-providers/synology': {
        synologyProvider: { id: 'nas', name: 'NAS', catalog: 'remote', getState: () => ({ ready: true, connected: false, scope: '', generation: 0, songs: [], loading: false, error: null }), subscribe: () => () => {} },
      },
      '@/services/music-providers/file-providers': {
        localProvider: { id: 'local', name: 'Local', catalog: 'stored', getState: () => ({ ready: true, connected: false, scope: '', generation: 0, songs: [], loading: false, error: null }), subscribe: () => () => {} },
        driveProvider: { id: 'drive', name: 'Drive', catalog: 'stored', getState: () => ({ ready: true, connected: false, scope: '', generation: 0, songs: [], loading: false, error: null }), subscribe: () => () => {} },
        s3Provider: { id: 's3', name: 'S3', catalog: 'stored', getState: () => ({ ready: true, connected: false, scope: '', generation: 0, songs: [], loading: false, error: null }), subscribe: () => () => {} },
        myboxProvider: { id: 'mybox', name: 'MYBOX', catalog: 'stored', getState: () => ({ ready: true, connected: false, scope: '', generation: 0, songs: [], loading: false, error: null }), subscribe: () => () => {} },
      },
      '@/services/music-providers/jellyfin': {
        jellyfinProvider: { id: 'jellyfin', name: 'Jellyfin', catalog: 'stored', getState: () => ({ ready: true, connected: false, scope: '', generation: 0, songs: [], loading: false, error: null }), subscribe: () => () => {} },
      },
    },
  };
}

function startMusicServer(wavBytes) {
  const apiTracks = [
    {
      id: 't1',
      title: 'Morning Echo',
      artistName: 'Yuna',
      albumTitle: 'First Light',
      durationMs: 4000,
      releasedAt: '2026-03-01T00:00:00Z',
      coverPath: '/covers/t1.png',
    },
    {
      id: 't2',
      title: 'Night Walk',
      artistName: 'Mira',
      albumTitle: 'City Tone',
      durationMs: 5500,
      releasedAt: '2025-11-15T00:00:00Z',
      coverPath: '/covers/t2.png',
    },
  ];
  const cursorPages = {
    '': {
      data: {
        total: 3,
        nextCursor: 'page-2',
        entries: [
          { kind: 'audio', meta: { id: 'c1', name: 'Cursor One', creator: 'A', group: 'G1', lengthMs: 3000, codec: 'flac' } },
          { kind: 'video', meta: { id: 'v1', name: 'Skip Me', creator: 'X', group: 'G1', lengthMs: 9000, codec: 'mp4' } },
        ],
      },
    },
    'page-2': {
      data: {
        total: 3,
        nextCursor: null,
        entries: [
          { kind: 'audio', meta: { id: 'c2', name: 'Cursor Two', owner: 'B', group: 'G2', lengthMs: 2500, codec: 'mp3' } },
        ],
      },
    },
  };

  let lastAuthHeader = '';
  const server = http.createServer((req, res) => {
    const url = new URL(req.url || '/', 'http://127.0.0.1');
    if (req.headers.authorization) {
      lastAuthHeader = String(req.headers.authorization);
    }
    const sendJson = (body) => {
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify(body));
    };

    if (url.pathname === '/api/health') {
      sendJson({ ok: true });
      return;
    }
    if (url.pathname === '/api/songs') {
      sendJson({ tracks: apiTracks, total: apiTracks.length });
      return;
    }
    if (url.pathname === '/api/search') {
      const q = (url.searchParams.get('q') || '').toLowerCase();
      const matched = apiTracks.filter((t) => t.title.toLowerCase().includes(q));
      sendJson({ tracks: matched, total: matched.length });
      return;
    }
    if (url.pathname === '/api/playlists') {
      sendJson({ playlists: [{ id: 'pl1', name: 'Test List', count: 1 }], total: 1 });
      return;
    }
    if (url.pathname === '/api/playlists/pl1/tracks') {
      sendJson({ tracks: [apiTracks[0]], total: 1 });
      return;
    }
    if (url.pathname === '/api/catalog/info') {
      sendJson({ enabled: true, collection: 'Archive' });
      return;
    }
    if (url.pathname === '/api/catalog/cursor') {
      const cursor = url.searchParams.get('cursor') || '';
      sendJson(cursorPages[cursor] || { data: { total: 0, nextCursor: null, entries: [] } });
      return;
    }
    if (url.pathname.startsWith('/api/stream/')) {
      res.writeHead(200, { 'Content-Type': 'audio/wav', 'Content-Length': wavBytes.length });
      res.end(wavBytes);
      return;
    }
    res.writeHead(404);
    res.end('Not found');
  });

  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({
        server,
        baseUrl: `http://127.0.0.1:${addr.port}`,
        getLastAuthHeader: () => lastAuthHeader,
      });
    });
  });
}

async function main() {
  const wavPath = path.join(ROOT, 'assets/audio/mock-tone.wav');
  const wavBytes = fs.readFileSync(wavPath);
  const music = await startMusicServer(wavBytes);

  const adapterServer = createAdapterServer([
    {
      id: 'ad-1',
      title: 'Adapter Song',
      artist: 'Yeongdu',
      album: 'External',
      duration: 4,
      streamUrl: `${music.baseUrl}/api/stream/t1.wav`,
    },
  ]);
  await new Promise((resolve) => adapterServer.listen(0, '127.0.0.1', resolve));
  const adapterBaseUrl = `http://127.0.0.1:${adapterServer.address().port}`;

  try {
    const env = createMemoryStorageMocks();
    const load = createLoader(env.mocks);
    const archive = load('src/services/modules/package-archive.ts');
    const registry = load('src/services/music-providers/registry.ts');
    const { useModuleStore } = load('src/services/modules/module-manager.ts');
    const { getPlatformModulePolicy } = load('src/services/modules/js-runtime.ts');

    // Platform policy checks
    const iosPolicy = getPlatformModulePolicy('ios', null);
    assert.equal(iosPolicy.declarative.supported, true);
    assert.equal(iosPolicy['external-adapter'].supported, true);
    assert.equal(iosPolicy.javascript.supported, false);

    const androidNoEngine = getPlatformModulePolicy('android', null);
    assert.equal(androidNoEngine.declarative.supported, true);
    assert.equal(androidNoEngine.javascript.supported, false);

    const nodeSandbox = createNodeIsolatedJsRuntime();
    const androidWithEngine = getPlatformModulePolicy('android', nodeSandbox);
    assert.equal(androidWithEngine.javascript.supported, true);

    await useModuleStore.getState().bootstrap();
    assert.equal(registry.musicProviders.length, 6);

    // ===== TEST A: JSON Dynamic Module (no host rebuild) =====
    const jsonDir = path.join(ROOT, 'examples/modules/rest-json-music');
    const jsonManifest = JSON.parse(fs.readFileSync(path.join(jsonDir, 'manifest.json'), 'utf8'));
    const jsonSpec = JSON.parse(fs.readFileSync(path.join(jsonDir, 'provider.json'), 'utf8'));
    const jsonZip = archive.createZipArchive([
      { path: 'manifest.json', data: archive.encodeUtf8(JSON.stringify(jsonManifest)) },
      { path: 'provider.json', data: archive.encodeUtf8(JSON.stringify(jsonSpec)) },
    ]);

    const jsonInspected = useModuleStore.getState().inspectPackageBytes(jsonZip, 'local:rest-json-music.ydmodule');
    await useModuleStore.getState().installModule(jsonInspected.pkg, jsonInspected.pkg.manifest.permissions);
    const jsonInst = await useModuleStore.getState().createInstance({
      moduleId: jsonManifest.id,
      name: 'My REST JSON',
      settings: { baseUrl: music.baseUrl },
      secrets: { apiToken: 'secret-token-123' },
      allowHttpForApprovedServer: true,
    });

    const jsonProvider = registry.musicProvider(`module:${jsonInst.instanceId}`);
    const statusText = await useModuleStore.getState().testInstanceConnection(jsonInst.instanceId);
    assert(statusText.includes('연결'));
    assert.equal(music.getLastAuthHeader(), 'Bearer secret-token-123', 'Host injects secret token from SecureStore');

    await jsonProvider.refresh();
    const jsonSongs = await jsonProvider.songs({ offset: 0, limit: 100 });
    assert.equal(jsonSongs.total, 2);
    assert.equal(jsonSongs.items[0].title, 'Morning Echo');
    assert.equal(jsonSongs.items[0].duration, 4);
    assert.equal(jsonSongs.items[0].year, 2026);
    assert.equal(jsonSongs.items[0].artworkUrl, `${music.baseUrl}/covers/t1.png`);

    const jsonPlaylists = await jsonProvider.playlists.list();
    assert.equal(jsonPlaylists.length, 1);
    const plSongs = await jsonProvider.playlists.songs(jsonPlaylists[0]);
    assert.equal(plSongs.length, 1);

    const stream = await jsonProvider.streamSource(jsonSongs.items[0]);
    assert.equal(stream.kind, 'direct-audio');
    const wavRes = await fetch(stream.uri);
    assert.equal(wavRes.status, 200);
    const wavDownloaded = new Uint8Array(await wavRes.arrayBuffer());
    assert.equal(wavDownloaded.length, wavBytes.length, 'Streamed WAV matches real audio file');

    // Update JSON module v1.0.0 -> v1.1.0 without rebuild; ID & user data preserved.
    const origSongId = jsonSongs.items[0].id;
    const jsonManifestV11 = { ...jsonManifest, version: '1.1.0', description: 'Updated v1.1.0' };
    const jsonZipV11 = archive.createZipArchive([
      { path: 'manifest.json', data: archive.encodeUtf8(JSON.stringify(jsonManifestV11)) },
      { path: 'provider.json', data: archive.encodeUtf8(JSON.stringify(jsonSpec)) },
    ]);
    const inspectedV11 = useModuleStore.getState().inspectPackageBytes(jsonZipV11, 'local:rest-json-v1.1.0.ydmodule');
    await useModuleStore.getState().installModule(inspectedV11.pkg, inspectedV11.pkg.manifest.permissions);
    await jsonProvider.refresh();
    const afterUpdateSongs = await jsonProvider.songs({ offset: 0, limit: 100 });
    assert.equal(afterUpdateSongs.items[0].id, origSongId, 'Stable song ID preserved across module update');
    assert.equal(useModuleStore.getState().modules[jsonManifest.id].manifest.version, '1.1.0');

    // Paginated multi-step workflow JSON example
    const pageDir = path.join(ROOT, 'examples/modules/paginated-catalog-json');
    const pageManifest = JSON.parse(fs.readFileSync(path.join(pageDir, 'manifest.json'), 'utf8'));
    const pageSpec = JSON.parse(fs.readFileSync(path.join(pageDir, 'provider.json'), 'utf8'));
    const pageZip = archive.createZipArchive([
      { path: 'manifest.json', data: archive.encodeUtf8(JSON.stringify(pageManifest)) },
      { path: 'provider.json', data: archive.encodeUtf8(JSON.stringify(pageSpec)) },
    ]);
    const pageInspected = useModuleStore.getState().inspectPackageBytes(pageZip, 'local:paginated.ydmodule');
    await useModuleStore.getState().installModule(pageInspected.pkg, pageInspected.pkg.manifest.permissions);
    const pageInst = await useModuleStore.getState().createInstance({
      moduleId: pageManifest.id,
      name: 'Paginated Catalog',
      settings: { baseUrl: music.baseUrl },
      allowHttpForApprovedServer: true,
    });
    const pageProvider = registry.musicProvider(`module:${pageInst.instanceId}`);
    await pageProvider.refresh();
    const pagedSongs = await pageProvider.songs({ offset: 0, limit: 100 });
    assert.equal(pagedSongs.items.length, 2, 'Video entry filtered out; 2 cursor pages merged');
    assert.equal(pagedSongs.items[0].album, 'Archive · G1');
    assert.equal(pagedSongs.items[0].lossless, true);
    assert.equal(pagedSongs.items[1].artist, 'B');
    assert.equal(pagedSongs.items[1].lossless, false);

    // ===== TEST B: JS Dynamic Module (isolated Worker+VM sandbox, no rebuild) =====
    const jsDir = path.join(ROOT, 'examples/modules/rest-js-music');
    const jsManifest = JSON.parse(fs.readFileSync(path.join(jsDir, 'manifest.json'), 'utf8'));
    const jsCode = fs.readFileSync(path.join(jsDir, 'index.js'), 'utf8');
    const jsZip = archive.createZipArchive([
      { path: 'manifest.json', data: archive.encodeUtf8(JSON.stringify(jsManifest)) },
      { path: 'index.js', data: archive.encodeUtf8(jsCode) },
    ]);
    const jsInspected = useModuleStore.getState().inspectPackageBytes(jsZip, 'local:rest-js-music.ydmodule');

    // Without isolated engine -> must refuse (zero eval fallback)
    await assert.rejects(
      () => useModuleStore.getState().installModule(jsInspected.pkg, jsInspected.pkg.manifest.permissions),
      /격리된 네이티브/,
    );

    // With verified isolated Worker+VM sandbox -> succeeds dynamically!
    await useModuleStore.getState().installModule(jsInspected.pkg, jsInspected.pkg.manifest.permissions, {
      runtimeOverride: nodeSandbox,
    });
    const jsInst = await useModuleStore.getState().createInstance({
      moduleId: jsManifest.id,
      name: 'My REST JS',
      settings: { baseUrl: music.baseUrl },
      allowHttpForApprovedServer: true,
    });
    const jsProvider = registry.musicProvider(`module:${jsInst.instanceId}`);
    await jsProvider.refresh();
    const jsSongs = await jsProvider.songs({ offset: 0, limit: 100 });
    assert.equal(jsSongs.total, 2);

    // Parity check between JSON and JS examples against the exact same API!
    assert.deepEqual(
      jsSongs.items.map((s) => ({ title: s.title, artist: s.artist, album: s.album, duration: s.duration, year: s.year })),
      jsonSongs.items.map((s) => ({ title: s.title, artist: s.artist, album: s.album, duration: s.duration, year: s.year })),
      'JSON and JS modules produce identical normalized songs against the same REST API',
    );

    // Update JS module v1.0.0 -> v1.1.0 without rebuild
    const jsManifestV11 = { ...jsManifest, version: '1.1.0' };
    const jsCodeV11 = jsCode.replace("artistName || 'Unknown'", "artistName || 'Updated'");
    const jsZipV11 = archive.createZipArchive([
      { path: 'manifest.json', data: archive.encodeUtf8(JSON.stringify(jsManifestV11)) },
      { path: 'index.js', data: archive.encodeUtf8(jsCodeV11) },
    ]);
    const jsInspectedV11 = useModuleStore.getState().inspectPackageBytes(jsZipV11, 'local:rest-js-v1.1.0.ydmodule');
    await useModuleStore.getState().installModule(jsInspectedV11.pkg, jsInspectedV11.pkg.manifest.permissions, {
      runtimeOverride: nodeSandbox,
    });
    const jsStream = await jsProvider.streamSource(jsSongs.items[0]);
    assert.equal(jsStream.uri, `${music.baseUrl}/api/stream/t1.wav`);

    // ===== TEST C: External Provider Adapter (/ydmodule/v1/*) =====
    const adapterDir = path.join(ROOT, 'examples/modules/external-adapter-server');
    const adapterManifest = JSON.parse(fs.readFileSync(path.join(adapterDir, 'manifest.json'), 'utf8'));
    const adapterZip = archive.createZipArchive([
      { path: 'manifest.json', data: archive.encodeUtf8(JSON.stringify(adapterManifest)) },
    ]);
    const adapterInspected = useModuleStore.getState().inspectPackageBytes(adapterZip, 'local:adapter.ydmodule');
    await useModuleStore.getState().installModule(adapterInspected.pkg, adapterInspected.pkg.manifest.permissions);
    const adapterInst = await useModuleStore.getState().createInstance({
      moduleId: adapterManifest.id,
      name: 'External Adapter',
      settings: { adapterUrl: adapterBaseUrl },
      allowHttpForApprovedServer: true,
    });
    const adapterProvider = registry.musicProvider(`module:${adapterInst.instanceId}`);
    await useModuleStore.getState().testInstanceConnection(adapterInst.instanceId);
    await adapterProvider.refresh();
    const adapterSongs = await adapterProvider.songs({ offset: 0, limit: 100 });
    assert.equal(adapterSongs.items.length, 1);
    assert.equal(adapterSongs.items[0].title, 'Adapter Song');
    const adapterStream = await adapterProvider.streamSource(adapterSongs.items[0]);
    assert.equal(adapterStream.uri, `${music.baseUrl}/api/stream/t1.wav`);

    console.log(
      'PASS: Test A (JSON dynamic install/stream/update + multi-step cursor pagination), Test B (JS dynamic install/update in isolated Worker+VM + no-eval gate), and Test C (JSON/JS parity + External Adapter v1 + platform policy).',
    );
  } finally {
    music.server.close();
    adapterServer.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
