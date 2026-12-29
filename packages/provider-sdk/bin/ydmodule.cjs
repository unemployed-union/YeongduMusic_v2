#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const SDK_ROOT = path.resolve(__dirname, '..');
const REPO_ROOT = path.resolve(SDK_ROOT, '..', '..');

function loadTsModule(filePath) {
  const ts = require(path.join(REPO_ROOT, 'node_modules/typescript'));
  const cache = new Map();
  function resolveLocal(fromFile, specifier) {
    if (specifier === '@yeongdumusic/provider-sdk') {
      return path.join(SDK_ROOT, 'src/index.ts');
    }
    if (specifier.startsWith('./') || specifier.startsWith('../')) {
      const base = path.resolve(path.dirname(fromFile), specifier);
      for (const candidate of [base, `${base}.ts`, `${base}.js`, path.join(base, 'index.ts')]) {
        if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
          return candidate;
        }
      }
    }
    return null;
  }
  function load(target) {
    const abs = path.resolve(target);
    if (cache.has(abs)) {
      return cache.get(abs);
    }
    const source = fs.readFileSync(abs, 'utf8');
    const output = ts.transpileModule(source, {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
        esModuleInterop: true,
      },
    }).outputText;
    const exports = {};
    cache.set(abs, exports);
    const fn = new Function('require', 'exports', 'module', output);
    fn(
      (spec) => {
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
  return load(filePath);
}

function getSdk() {
  return loadTsModule(path.join(SDK_ROOT, 'src/index.ts'));
}

function getArchive() {
  return loadTsModule(path.join(REPO_ROOT, 'src/services/modules/package-archive.ts'));
}

function getValidator() {
  return loadTsModule(path.join(REPO_ROOT, 'src/services/modules/package-validator.ts'));
}

function copyDir(src, dest) {
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const from = path.join(src, entry.name);
    const to = path.join(dest, entry.name);
    if (entry.isDirectory()) {
      copyDir(from, to);
    } else {
      fs.copyFileSync(from, to);
    }
  }
}

function cmdInit(args) {
  const [template, targetDir] = args;
  const allowed = ['json', 'js', 'ts', 'adapter'];
  if (!allowed.includes(template) || !targetDir) {
    console.error('사용법: ydmodule init <json|js|ts|adapter> <directory>');
    process.exit(1);
  }
  const src = path.join(SDK_ROOT, 'templates', template);
  const dest = path.resolve(targetDir);
  if (fs.existsSync(dest) && fs.readdirSync(dest).length > 0) {
    console.error(`대상 디렉터리가 비어 있지 않습니다: ${dest}`);
    process.exit(1);
  }
  copyDir(src, dest);
  console.log(`생성 완료: ${dest} (템플릿: ${template})`);
}

function cmdValidate(args) {
  const target = path.resolve(args[0] || '.');
  const sdk = getSdk();
  const validator = getValidator();

  if (target.endsWith('.ydmodule')) {
    const bytes = new Uint8Array(fs.readFileSync(target));
    const verified = validator.verifyModulePackageBytes(bytes, target);
    console.log(`유효한 패키지: ${verified.manifest.id}@${verified.manifest.version} (SHA-256: ${verified.sha256})`);
    return;
  }

  const manifestPath = path.join(target, 'manifest.json');
  if (!fs.existsSync(manifestPath)) {
    throw new Error(`manifest.json을 찾을 수 없습니다: ${manifestPath}`);
  }
  const manifestRaw = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  const manifest = sdk.validateManifest(manifestRaw);
  if (manifest.type === 'declarative') {
    const entryPath = path.join(target, manifest.entry);
    const specRaw = JSON.parse(fs.readFileSync(entryPath, 'utf8'));
    sdk.validateDeclarativeSpec(specRaw);
  }
  console.log(`검증 통과: ${manifest.id}@${manifest.version} (${manifest.type}, SDK ${manifest.sdkVersion})`);
}

function cmdBuild(args) {
  const dir = path.resolve(args[0] || '.');
  const manifestPath = path.join(dir, 'manifest.json');
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  const tsEntry = path.join(dir, 'src/index.ts');
  if (manifest.type !== 'javascript' || !fs.existsSync(tsEntry)) {
    console.log(`빌드할 TypeScript 엔트리가 없어 건너뜁니다: ${dir}`);
    return;
  }
  const ts = require(path.join(REPO_ROOT, 'node_modules/typescript'));
  const source = fs.readFileSync(tsEntry, 'utf8');
  const output = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
    },
  }).outputText;
  const outPath = path.join(dir, manifest.entry);
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, output, 'utf8');
  console.log(`빌드 완료: ${outPath}`);
}

function cmdPack(args) {
  const dir = path.resolve(args[0] || '.');
  const outIndex = args.indexOf('--out');
  const manifestPath = path.join(dir, 'manifest.json');
  const manifestRaw = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  const sdk = getSdk();
  const manifest = sdk.validateManifest(manifestRaw);

  const archive = getArchive();
  const validator = getValidator();

  const fileNames = ['manifest.json'];
  if (manifest.entry && fs.existsSync(path.join(dir, manifest.entry))) {
    fileNames.push(manifest.entry);
  }
  for (const optional of ['icon.png', 'icon.jpg', 'icon.webp', 'README.md', 'LICENSE', 'signature.json']) {
    if (fs.existsSync(path.join(dir, optional))) {
      fileNames.push(optional);
    }
  }

  const entries = fileNames.map((relPath) => ({
    path: relPath.replace(/\\/g, '/'),
    data: new Uint8Array(fs.readFileSync(path.join(dir, relPath))),
  }));
  const bytes = archive.createZipArchive(entries);
  const verified = validator.verifyModulePackageBytes(bytes, dir);

  const outFile =
    outIndex >= 0 && args[outIndex + 1]
      ? path.resolve(args[outIndex + 1])
      : path.join(dir, `${manifest.id}-${manifest.version}.ydmodule`);
  fs.mkdirSync(path.dirname(outFile), { recursive: true });
  fs.writeFileSync(outFile, bytes);

  const sha = crypto.createHash('sha256').update(bytes).digest('hex');
  console.log(`패키징 완료: ${outFile} (${bytes.length} bytes, SHA-256: ${sha}, verified: ${verified.manifest.id})`);
}

function cmdTest(args) {
  const dir = path.resolve(args[0] || '.');
  cmdValidate([dir]);
  const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
  if (manifest.type === 'declarative') {
    const spec = JSON.parse(fs.readFileSync(path.join(dir, manifest.entry), 'utf8'));
    const sdk = getSdk();
    sdk.validateDeclarativeSpec(spec);
    console.log('선언형 엔드포인트 확인:', Object.keys(spec.endpoints).join(', '));
  } else if (manifest.type === 'javascript') {
    const entryPath = path.join(dir, manifest.entry);
    if (!fs.existsSync(entryPath)) {
      throw new Error(`엔트리 파일이 없습니다. 먼저 'ydmodule build'를 실행하세요: ${entryPath}`);
    }
    console.log(`JavaScript 엔트리 확인 완료: ${entryPath}`);
  } else {
    console.log('외부 어댑터 Manifest 확인 완료');
  }
}

const [command, ...rest] = process.argv.slice(2);
try {
  if (command === 'init') {
    cmdInit(rest);
  } else if (command === 'validate') {
    cmdValidate(rest);
  } else if (command === 'build') {
    cmdBuild(rest);
  } else if (command === 'pack') {
    cmdPack(rest);
  } else if (command === 'test') {
    cmdTest(rest);
  } else {
    console.log('사용법: ydmodule <init|validate|build|pack|test> [options]');
    process.exit(command ? 1 : 0);
  }
} catch (error) {
  console.error('오류:', error && error.message ? error.message : error);
  process.exit(1);
}
