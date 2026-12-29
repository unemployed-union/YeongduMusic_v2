import { Sha256 } from '@aws-crypto/sha256-js';
import {
  ProviderError,
  validateDeclarativeSpec,
  validateManifest,
  type DeclarativeProviderSpec,
  type ModuleManifest,
  type ModuleSignature,
} from '@yeongdumusic/provider-sdk';
import {
  decodeUtf8,
  encodeUtf8,
  parseSingleFileJsonModule,
  parseZipArchive,
} from './package-archive';

export const PACKAGE_LIMITS = {
  maxArchiveBytes: 2 * 1024 * 1024,
  maxEntryBytes: 1024 * 1024,
  maxTotalBytes: 4 * 1024 * 1024,
  maxEntries: 32,
  maxCompressionRatio: 20,
} as const;

const FORBIDDEN_EXTENSIONS = [
  '.exe',
  '.dll',
  '.so',
  '.dylib',
  '.sh',
  '.bat',
  '.cmd',
  '.ps1',
  '.apk',
  '.ipa',
  '.dex',
  '.jar',
  '.wasm',
  '.node',
  '.py',
  '.rb',
];

const OPTIONAL_WHITELIST = new Set([
  'manifest.json',
  'icon.png',
  'icon.jpg',
  'icon.jpeg',
  'icon.webp',
  'readme.md',
  'license',
  'license.md',
  'license.txt',
  'signature.json',
]);

export type ModuleSignatureStatus = {
  present: boolean;
  verified: boolean;
  algorithm?: string;
  keyId?: string;
  reason?: string;
};

export type VerifiedModulePackage = {
  manifest: ModuleManifest;
  declarativeSpec?: DeclarativeProviderSpec;
  entryCode?: string;
  readme?: string;
  sha256: string;
  sourceOrigin: string;
  format: 'ydmodule' | 'json';
  signatureStatus: ModuleSignatureStatus;
  verifiedAt: number;
};

export function sha256Hex(bytes: Uint8Array): string {
  const hash = new Sha256();
  hash.update(bytes);
  const digest = hash.digestSync();
  let hex = '';
  for (let i = 0; i < digest.length; i++) {
    hex += digest[i].toString(16).padStart(2, '0');
  }
  return hex;
}

function assertSafeArchivePath(entryPath: string): string {
  if (!entryPath || entryPath.includes('\0') || entryPath.includes('\\')) {
    throw new ProviderError('INVALID_MANIFEST', `허용되지 않는 패키지 경로입니다: ${entryPath}`);
  }
  if (entryPath.startsWith('/') || /^[a-zA-Z]:/.test(entryPath)) {
    throw new ProviderError('INVALID_MANIFEST', `절대 경로는 허용되지 않습니다: ${entryPath}`);
  }
  const normalized = entryPath.replace(/^\.\//, '');
  const segments = normalized.split('/');
  if (segments.some((part) => !part || part === '.' || part === '..')) {
    throw new ProviderError('INVALID_MANIFEST', `경로 순회가 감지되었습니다: ${entryPath}`);
  }
  const lower = normalized.toLowerCase();
  for (const ext of FORBIDDEN_EXTENSIONS) {
    if (lower.endsWith(ext)) {
      throw new ProviderError('INVALID_MANIFEST', `허용되지 않는 실행 파일 형식입니다: ${entryPath}`);
    }
  }
  return normalized;
}

function parseSignatureStatus(
  manifestSignature: ModuleSignature | undefined,
  signatureJsonText: string | undefined,
): ModuleSignatureStatus {
  let raw: unknown = manifestSignature;
  if (!raw && signatureJsonText) {
    try {
      raw = JSON.parse(signatureJsonText);
    } catch {
      return {
        present: true,
        verified: false,
        reason: 'signature.json 형식이 올바르지 않습니다.',
      };
    }
  }
  if (!raw || typeof raw !== 'object') {
    return { present: false, verified: false, reason: '서명되지 않은 패키지입니다.' };
  }
  const sig = raw as Partial<ModuleSignature>;
  if (!sig.algorithm || !sig.keyId || !sig.signature) {
    return {
      present: true,
      verified: false,
      reason: '서명 메타데이터가 불완전합니다.',
    };
  }
  return {
    present: true,
    verified: false,
    algorithm: sig.algorithm,
    keyId: sig.keyId,
    reason: '신뢰할 수 있는 배포자 공개키 검증이 아직 구성되지 않았습니다.',
  };
}

export function verifyModulePackageBytes(
  bytes: Uint8Array,
  sourceOrigin: string,
): VerifiedModulePackage {
  if (!(bytes instanceof Uint8Array) || bytes.length === 0) {
    throw new ProviderError('INVALID_MANIFEST', '모듈 패키지 데이터가 비어 있습니다.');
  }
  if (bytes.length > PACKAGE_LIMITS.maxArchiveBytes) {
    throw new ProviderError(
      'RESOURCE_LIMIT',
      `모듈 패키지 크기가 허용 한도(${PACKAGE_LIMITS.maxArchiveBytes} bytes)를 초과했습니다.`,
    );
  }

  const entries = parseZipArchive(bytes, PACKAGE_LIMITS);
  const files = new Map<string, Uint8Array>();

  for (const entry of entries) {
    if (entry.isSymlink) {
      throw new ProviderError('INVALID_MANIFEST', `심볼릭 링크는 허용되지 않습니다: ${entry.path}`);
    }
    const safePath = assertSafeArchivePath(entry.path);
    const lowerKey = safePath.toLowerCase();
    if (files.has(lowerKey)) {
      throw new ProviderError('INVALID_MANIFEST', `중복된 패키지 파일 경로입니다: ${safePath}`);
    }
    files.set(lowerKey, entry.data);
  }

  const manifestBytes = files.get('manifest.json');
  if (!manifestBytes) {
    throw new ProviderError('INVALID_MANIFEST', '패키지 루트에 manifest.json이 없습니다.');
  }
  let manifestRaw: unknown;
  try {
    manifestRaw = JSON.parse(decodeUtf8(manifestBytes));
  } catch {
    throw new ProviderError('INVALID_MANIFEST', 'manifest.json 문법이 올바르지 않습니다.');
  }

  const manifest = validateManifest(manifestRaw);
  const entryLower = manifest.entry ? manifest.entry.toLowerCase() : '';
  const iconLower = manifest.icon ? manifest.icon.toLowerCase() : '';

  for (const filePath of files.keys()) {
    const allowed =
      OPTIONAL_WHITELIST.has(filePath) ||
      (entryLower !== '' && filePath === entryLower) ||
      (iconLower !== '' && filePath === iconLower);
    if (!allowed) {
      throw new ProviderError(
        'INVALID_MANIFEST',
        `허용되지 않은 파일이 패키지에 포함되어 있습니다: ${filePath}`,
      );
    }
  }

  let declarativeSpec: DeclarativeProviderSpec | undefined;
  let entryCode: string | undefined;

  if (manifest.type === 'declarative') {
    const entryBytes = files.get(entryLower);
    if (!entryBytes) {
      throw new ProviderError('INVALID_MANIFEST', `엔트리 파일을 찾을 수 없습니다: ${manifest.entry}`);
    }
    let specRaw: unknown;
    try {
      specRaw = JSON.parse(decodeUtf8(entryBytes));
    } catch {
      throw new ProviderError('INVALID_MANIFEST', `${manifest.entry} JSON 문법이 올바르지 않습니다.`);
    }
    declarativeSpec = validateDeclarativeSpec(specRaw);
  } else if (manifest.type === 'javascript') {
    const entryBytes = files.get(entryLower);
    if (!entryBytes) {
      throw new ProviderError('INVALID_MANIFEST', `엔트리 파일을 찾을 수 없습니다: ${manifest.entry}`);
    }
    entryCode = decodeUtf8(entryBytes);
    if (!entryCode.trim()) {
      throw new ProviderError('INVALID_MANIFEST', 'JavaScript 엔트리 파일이 비어 있습니다.');
    }
  }

  const readmeBytes = files.get('readme.md');
  const signatureBytes = files.get('signature.json');
  const signatureStatus = parseSignatureStatus(
    manifest.signature,
    signatureBytes ? decodeUtf8(signatureBytes) : undefined,
  );

  return {
    manifest,
    declarativeSpec,
    entryCode,
    readme: readmeBytes ? decodeUtf8(readmeBytes) : undefined,
    sha256: sha256Hex(bytes),
    sourceOrigin,
    format: 'ydmodule',
    signatureStatus,
    verifiedAt: Date.now(),
  };
}

export function verifySingleJsonModuleText(
  rawText: string,
  sourceOrigin: string,
): VerifiedModulePackage {
  const bytes = encodeUtf8(rawText);
  if (bytes.length > PACKAGE_LIMITS.maxEntryBytes) {
    throw new ProviderError('RESOURCE_LIMIT', 'JSON 모듈 크기가 허용 한도(1 MB)를 초과했습니다.');
  }

  const { manifest: manifestRaw, provider: specRaw } = parseSingleFileJsonModule(rawText);
  const manifest = validateManifest(manifestRaw);
  if (manifest.type !== 'declarative') {
    throw new ProviderError(
      'INVALID_MANIFEST',
      '단일 JSON 가져오기는 declarative 타입 모듈만 지원합니다.',
    );
  }
  const declarativeSpec = validateDeclarativeSpec(specRaw);

  return {
    manifest,
    declarativeSpec,
    sha256: sha256Hex(bytes),
    sourceOrigin,
    format: 'json',
    signatureStatus: parseSignatureStatus(manifest.signature, undefined),
    verifiedAt: Date.now(),
  };
}
