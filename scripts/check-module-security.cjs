const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const ts = require('typescript');
const { create } = require('zustand');
const { createNodeIsolatedJsRuntime } = require('../packages/provider-sdk/src/node-sandbox.cjs');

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

const validManifest = {
  id: 'sec.test',
  name: 'Security Test',
  description: 'desc',
  author: 'tester',
  version: '1.0.0',
  sdkVersion: '^1.0.0',
  type: 'declarative',
  entry: 'provider.json',
  capabilities: { songs: true },
  permissions: {
    network: { allowedHosts: ['allowed.example.com'], allowLocalNetwork: false, allowHttp: false },
    storage: true,
    libraryRead: true,
  },
  settings: [],
  supportedPlatforms: ['ios', 'android'],
};

const validSpec = {
  schemaVersion: 1,
  baseUrl: 'https://allowed.example.com',
  endpoints: {
    songs: {
      request: { endpoint: '/songs' },
      response: { itemsPath: 'items', fields: { id: { path: 'id' }, title: { path: 'title' } } },
    },
  },
};

async function main() {
  const kv = new Map();
  const secure = new Map();
  const load = createLoader({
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
    zustand: { create },
    'expo-secure-store': {
      getItemAsync: async (key) => secure.get(key) ?? null,
      setItemAsync: async (key, val) => { secure.set(key, val); },
      deleteItemAsync: async (key) => { secure.delete(key); },
    },
    '@/services/preferences/storage': {
      readPreference: async (key) => kv.get(key) ?? null,
      writePreference: async (key, val) => { kv.set(key, val); },
    },
    '@/services/music-providers/synology': { synologyProvider: { id: 'nas', name: 'NAS', catalog: 'remote', getState: () => ({ ready: true, connected: false, scope: '', generation: 0, songs: [], loading: false, error: null }), subscribe: () => () => {} } },
    '@/services/music-providers/file-providers': {
      localProvider: { id: 'local', name: 'Local', catalog: 'stored', getState: () => ({ ready: true, connected: false, scope: '', generation: 0, songs: [], loading: false, error: null }), subscribe: () => () => {} },
      driveProvider: { id: 'drive', name: 'Drive', catalog: 'stored', getState: () => ({ ready: true, connected: false, scope: '', generation: 0, songs: [], loading: false, error: null }), subscribe: () => () => {} },
      s3Provider: { id: 's3', name: 'S3', catalog: 'stored', getState: () => ({ ready: true, connected: false, scope: '', generation: 0, songs: [], loading: false, error: null }), subscribe: () => () => {} },
      myboxProvider: { id: 'mybox', name: 'MYBOX', catalog: 'stored', getState: () => ({ ready: true, connected: false, scope: '', generation: 0, songs: [], loading: false, error: null }), subscribe: () => () => {} },
    },
    '@/services/music-providers/jellyfin': { jellyfinProvider: { id: 'jellyfin', name: 'Jellyfin', catalog: 'stored', getState: () => ({ ready: true, connected: false, scope: '', generation: 0, songs: [], loading: false, error: null }), subscribe: () => () => {} } },
  });

  const archive = load('src/services/modules/package-archive.ts');
  const validator = load('src/services/modules/package-validator.ts');
  const network = load('src/services/modules/network-guard.ts');
  const storageMod = load('src/services/modules/module-storage.ts');
  const hostMod = load('src/services/modules/module-host.ts');
  const sdk = load('packages/provider-sdk/src/index.ts');
  const { useModuleStore } = load('src/services/modules/module-manager.ts');

  // 1. Invalid manifest & incompatible SDK
  assert.throws(() => validator.verifyModulePackageBytes(
    archive.createZipArchive([{ path: 'manifest.json', data: archive.encodeUtf8('{}') }]),
    'bad',
  ), /manifest/);

  assert.throws(() => validator.verifyModulePackageBytes(
    archive.createZipArchive([
      { path: 'manifest.json', data: archive.encodeUtf8(JSON.stringify({ ...validManifest, sdkVersion: '^9.0.0' })) },
      { path: 'provider.json', data: archive.encodeUtf8(JSON.stringify(validSpec)) },
    ]),
    'old-sdk',
  ), /호환/);

  // 2. Malformed ZIP
  assert.throws(() => validator.verifyModulePackageBytes(new Uint8Array([1, 2, 3, 4]), 'corrupt'));

  // 3. Path traversal & absolute path & symlink & forbidden executable
  for (const evilPath of ['../evil.json', '/etc/passwd', 'sub\\win.json']) {
    const zip = archive.createZipArchive([
      { path: 'manifest.json', data: archive.encodeUtf8(JSON.stringify(validManifest)) },
      { path: evilPath, data: archive.encodeUtf8('{}') },
    ]);
    assert.throws(() => validator.verifyModulePackageBytes(zip, 'evil'), `Blocked ${evilPath}`);
  }
  const symlinkZip = archive.createZipArchive([
    { path: 'manifest.json', data: archive.encodeUtf8(JSON.stringify(validManifest)) },
    { path: 'provider.json', data: archive.encodeUtf8(JSON.stringify(validSpec)), isSymlink: true },
  ]);
  assert.throws(() => validator.verifyModulePackageBytes(symlinkZip, 'symlink'), /심볼릭 링크/);

  const exeZip = archive.createZipArchive([
    { path: 'manifest.json', data: archive.encodeUtf8(JSON.stringify(validManifest)) },
    { path: 'provider.json', data: archive.encodeUtf8(JSON.stringify(validSpec)) },
    { path: 'malware.exe', data: archive.encodeUtf8('MZ') },
  ]);
  assert.throws(() => validator.verifyModulePackageBytes(exeZip, 'exe'), /실행 파일/);

  // 4. ZIP bomb / oversized entry
  const oversized = new Uint8Array(validator.PACKAGE_LIMITS.maxEntryBytes + 10);
  const bigZip = archive.createZipArchive([
    { path: 'manifest.json', data: archive.encodeUtf8(JSON.stringify(validManifest)) },
    { path: 'provider.json', data: oversized },
  ]);
  assert.throws(() => validator.verifyModulePackageBytes(bigZip, 'bomb'), /한도/);

  // 5. Unsafe declarative expressions blocked (no eval)
  assert.throws(() => sdk.validateDeclarativeSpec({
    schemaVersion: 1,
    endpoints: {
      songs: {
        request: { endpoint: '/songs' },
        response: { itemsPath: 'items', fields: { id: { path: 'constructor.prototype.polluted' } } },
      },
    },
  }), /금지/);
  assert.throws(() => sdk.validateDeclarativeSpec({
    schemaVersion: 1,
    endpoints: {
      songs: {
        request: { endpoint: '/songs' },
        response: { itemsPath: 'items', fields: { id: { path: 'eval("1+1")' } } },
      },
    },
  }), /허용되지 않는/);

  // 6. Network guard: unapproved host, local IP, HTTP, credential stripping on redirect, request flooding
  const strictPolicy = {
    permissions: validManifest.permissions,
    approvedServerOrigins: ['https://allowed.example.com'],
  };
  assert.throws(() => network.assertUrlAllowed('https://evil.example.com/steal', strictPolicy), /차단/);
  assert.throws(() => network.assertUrlAllowed('http://allowed.example.com/plain', strictPolicy), /HTTP/);
  assert.throws(() => network.assertUrlAllowed('https://127.0.0.1/secret', {
    permissions: { network: { allowedHosts: ['127.0.0.1'], allowLocalNetwork: false } },
  }), /내부망/);
  assert.throws(() => network.assertUrlAllowed('https://169.254.169.254/latest/meta-data', {
    permissions: { network: { allowedHosts: ['169.254.169.254'], allowLocalNetwork: false } },
  }), /내부망/);

  const seenHeaders = [];
  const redirectClient = network.createModuleHttpClient({
    policy: {
      permissions: { network: { allowedHosts: ['allowed.example.com', 'cdn.example.com'] } },
      approvedServerOrigins: ['https://allowed.example.com'],
    },
    injectAuth: (_u, h) => ({ headers: { ...h, Authorization: 'Bearer SECRET' } }),
    fetchImpl: async (url, init) => {
      seenHeaders.push({ url, auth: init.headers.Authorization || null });
      if (url.startsWith('https://allowed.example.com')) {
        return new Response('', { status: 302, headers: { location: 'https://cdn.example.com/file' } });
      }
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    },
  });
  await redirectClient.request({ url: 'https://allowed.example.com/start' });
  assert.equal(seenHeaders[0].auth, 'Bearer SECRET');
  assert.equal(seenHeaders[1].auth, null, 'Cross-origin redirect strips Authorization header');

  // Flooding budget
  const floodClient = network.createModuleHttpClient({
    policy: strictPolicy,
    maxRequests: 2,
    fetchImpl: async () => new Response('{}', { status: 200 }),
  });
  await floodClient.request({ url: 'https://allowed.example.com/1' });
  await floodClient.request({ url: 'https://allowed.example.com/2' });
  await assert.rejects(() => floodClient.request({ url: 'https://allowed.example.com/3' }), /한도/);

  // 7. Cross-module storage isolation & secret protection
  const storeA = storageMod.createIsolatedModuleStorage('mod-a', 'inst-1', true);
  const storeB = storageMod.createIsolatedModuleStorage('mod-b', 'inst-1', true);
  await storeA.set('token', 'value-a');
  assert.equal(await storeB.get('token'), null, 'Modules cannot read each other storage');
  await assert.rejects(() => storeA.set('../escape', 'x'), /유효하지 않은/);
  await storageMod.writeModuleSecret('mod-a', 'inst-1', 'apiKey', 'super-secret');
  assert.equal(await storageMod.readModuleSecret('mod-b', 'inst-1', 'apiKey'), null);

  // 8. Isolated Worker+VM sandbox: infinite loop killed & memory bomb contained & crash isolated
  const sandbox = createNodeIsolatedJsRuntime({ memoryLimitMb: 24 });
  const ctx = hostMod.createModuleHost({
    moduleId: 'sec.js',
    instanceId: 'i1',
    permissions: { network: { allowedHosts: ['allowed.example.com'] }, storage: true },
    settings: {},
    secretKeys: new Set(),
    accountScope: 'i1',
    fetchImpl: async () => new Response('{}', { status: 200 }),
  });

  const started = Date.now();
  await assert.rejects(() => sandbox.invoke({
    moduleId: 'sec.loop',
    entryCode: 'module.exports = { getSongs() { while (true) {} } };',
    method: 'getSongs',
    args: [],
    context: ctx,
    timeoutMs: 300,
    memoryLimitMb: 24,
  }), /시간 초과|Script execution timed out/);
  assert(Date.now() - started < 3000, 'Infinite loop terminated promptly');

  await assert.rejects(() => sandbox.invoke({
    moduleId: 'sec.oom',
    entryCode: 'module.exports = { getSongs() { const a = []; while (true) { a.push(new Array(50000).fill("x")); } } };',
    method: 'getSongs',
    args: [],
    context: ctx,
    timeoutMs: 1500,
    memoryLimitMb: 24,
  }));

  await assert.rejects(() => sandbox.invoke({
    moduleId: 'sec.escape',
    entryCode: 'module.exports = { getSongs() { return require("node:fs"); } };',
    method: 'getSongs',
    args: [],
    context: ctx,
    timeoutMs: 1000,
    memoryLimitMb: 24,
  }), /허용되지 않는/);

  // 9. AbortSignal cancellation
  const abortController = new AbortController();
  const slowServer = http.createServer((_req, res) => {
    setTimeout(() => { res.writeHead(200); res.end('{}'); }, 5000);
  });
  await new Promise((r) => slowServer.listen(0, '127.0.0.1', r));
  try {
    const cancelClient = network.createModuleHttpClient({
      policy: { permissions: { network: { allowedHosts: ['127.0.0.1'], allowLocalNetwork: true, allowHttp: true } } },
      signal: abortController.signal,
    });
    const pending = cancelClient.request({ url: `http://127.0.0.1:${slowServer.address().port}/slow` });
    setTimeout(() => abortController.abort(), 50);
    await assert.rejects(() => pending, /취소/);
  } finally {
    slowServer.close();
  }

  // 10. Permission expansion re-approval & failed update rollback
  await useModuleStore.getState().bootstrap();
  const v1 = validator.verifyModulePackageBytes(
    archive.createZipArchive([
      { path: 'manifest.json', data: archive.encodeUtf8(JSON.stringify(validManifest)) },
      { path: 'provider.json', data: archive.encodeUtf8(JSON.stringify(validSpec)) },
    ]),
    'v1',
  );
  await useModuleStore.getState().installModule(v1, v1.manifest.permissions);

  const v2Manifest = {
    ...validManifest,
    version: '1.1.0',
    permissions: {
      ...validManifest.permissions,
      download: true,
      network: { allowedHosts: ['allowed.example.com', 'new-cdn.example.com'] },
    },
  };
  const v2Inspect = useModuleStore.getState().inspectPackageBytes(
    archive.createZipArchive([
      { path: 'manifest.json', data: archive.encodeUtf8(JSON.stringify(v2Manifest)) },
      { path: 'provider.json', data: archive.encodeUtf8(JSON.stringify(validSpec)) },
    ]),
    'v2',
  );
  assert.equal(v2Inspect.permissionDiff.changed, true);
  assert(v2Inspect.permissionDiff.added.some((line) => line.includes('new-cdn.example.com')));
  assert(v2Inspect.permissionDiff.added.some((line) => line.includes('다운로드')));

  await useModuleStore.getState().installModule(v2Inspect.pkg, v2Inspect.pkg.manifest.permissions);
  assert.equal(useModuleStore.getState().modules['sec.test'].manifest.version, '1.1.0');
  await useModuleStore.getState().rollbackModule('sec.test');
  assert.equal(useModuleStore.getState().modules['sec.test'].manifest.version, '1.0.0');

  console.log(
    'PASS: invalid manifest/SDK, corrupt ZIP, path traversal, symlink, exe block, ZIP bomb, unsafe expression block, network allowlist/local-IP/HTTP/redirect-strip/flood guard, storage/secret isolation, Worker+VM loop/OOM/escape isolation, cancellation, permission diff & rollback.',
  );
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
