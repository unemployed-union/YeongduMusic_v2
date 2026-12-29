const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const ts = require('typescript');

const ROOT = path.resolve(__dirname, '..');

function loadTs(relPath, extraMocks = {}) {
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
  function load(abs) {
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
  return load(path.join(ROOT, relPath));
}

function main() {
  const sdk = loadTs('packages/provider-sdk/src/index.ts');
  assert.equal(sdk.SDK_VERSION, '1.0.0');
  assert.equal(sdk.isSdkVersionCompatible('^1.0.0').compatible, true);
  assert.equal(sdk.isSdkVersionCompatible('~1.0.0').compatible, true);
  assert.equal(sdk.isSdkVersionCompatible('1.x').compatible, true);
  assert.equal(sdk.isSdkVersionCompatible('>=1.0.0 <2.0.0').compatible, true);
  assert.equal(sdk.isSdkVersionCompatible('^2.0.0').compatible, false);
  assert.equal(sdk.isSdkVersionCompatible('>=1.1.0').compatible, false);

  const defined = sdk.defineMusicProvider({
    id: 'test.provider',
    name: 'Test Provider',
    version: '1.0.0',
    capabilities: { songs: true, streaming: true },
  });
  assert(Object.isFrozen(defined));
  assert(Object.isFrozen(defined.capabilities));
  assert.throws(() =>
    sdk.defineMusicProvider({
      id: 'INVALID ID',
      name: 'Bad',
      version: '1.0.0',
      capabilities: {},
    }),
  );

  // Manifest & declarative validation
  const exampleJsonDir = path.join(ROOT, 'examples/modules/rest-json-music');
  const manifest = sdk.validateManifest(
    JSON.parse(fs.readFileSync(path.join(exampleJsonDir, 'manifest.json'), 'utf8')),
  );
  assert.equal(manifest.id, 'yeongdu.example.rest-json');
  const spec = sdk.validateDeclarativeSpec(
    JSON.parse(fs.readFileSync(path.join(exampleJsonDir, 'provider.json'), 'utf8')),
  );
  assert.equal(spec.schemaVersion, 1);

  // CLI round-trip in temp directory
  const cli = path.join(ROOT, 'packages/provider-sdk/bin/ydmodule.cjs');
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ydmod-sdk-test-'));
  try {
    const jsonProj = path.join(tmpDir, 'my-json');
    execFileSync(process.execPath, [cli, 'init', 'json', jsonProj], { stdio: 'pipe' });
    execFileSync(process.execPath, [cli, 'validate', jsonProj], { stdio: 'pipe' });
    execFileSync(process.execPath, [cli, 'test', jsonProj], { stdio: 'pipe' });
    const outZip = path.join(tmpDir, 'my-json.ydmodule');
    execFileSync(process.execPath, [cli, 'pack', jsonProj, '--out', outZip], { stdio: 'pipe' });
    assert(fs.existsSync(outZip));
    execFileSync(process.execPath, [cli, 'validate', outZip], { stdio: 'pipe' });

    const tsProj = path.join(tmpDir, 'my-ts');
    execFileSync(process.execPath, [cli, 'init', 'ts', tsProj], { stdio: 'pipe' });
    execFileSync(process.execPath, [cli, 'build', tsProj], { stdio: 'pipe' });
    assert(fs.existsSync(path.join(tsProj, 'index.js')));
    const tsZip = path.join(tmpDir, 'my-ts.ydmodule');
    execFileSync(process.execPath, [cli, 'pack', tsProj, '--out', tsZip], { stdio: 'pipe' });
    execFileSync(process.execPath, [cli, 'validate', tsZip], { stdio: 'pipe' });

    // Verify archive SHA-256 and pure-TS unzip
    const archive = loadTs('src/services/modules/package-archive.ts');
    const validator = loadTs('src/services/modules/package-validator.ts');
    const verified = validator.verifyModulePackageBytes(
      new Uint8Array(fs.readFileSync(outZip)),
      outZip,
    );
    assert.equal(verified.manifest.id, 'example.json-template');
    assert.equal(verified.sha256.length, 64);

    // Verify CRC-32 consistency
    const entries = archive.parseZipArchive(new Uint8Array(fs.readFileSync(outZip)));
    assert(entries.some((entry) => entry.path === 'manifest.json'));
    assert(entries.some((entry) => entry.path === 'provider.json'));

    console.log(
      'PASS: Provider SDK SemVer, defineMusicProvider, manifest/declarative validation, ydmodule CLI (init/validate/test/build/pack), and .ydmodule ZIP/SHA-256 verification.',
    );
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

main();
