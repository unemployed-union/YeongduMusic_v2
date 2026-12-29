import type { ModuleLogger } from './types';

export const SDK_VERSION = '1.0.0';
export const SDK_API_LEVEL = 1;

export type SemverVersion = {
  major: number;
  minor: number;
  patch: number;
  prerelease?: string;
};

const SEMVER_PATTERN = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/;

export function parseSemver(version: string): SemverVersion | null {
  if (typeof version !== 'string') {
    return null;
  }
  const trimmed = version.trim();
  const match = SEMVER_PATTERN.exec(trimmed);
  if (!match) {
    return null;
  }
  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
    ...(match[4] ? { prerelease: match[4] } : {}),
  };
}

export function compareSemver(a: SemverVersion, b: SemverVersion): number {
  if (a.major !== b.major) {
    return a.major - b.major;
  }
  if (a.minor !== b.minor) {
    return a.minor - b.minor;
  }
  if (a.patch !== b.patch) {
    return a.patch - b.patch;
  }
  return 0;
}

function matchSingleComparator(target: SemverVersion, rawToken: string): boolean {
  const token = rawToken.trim();
  if (!token || token === '*') {
    return true;
  }

  if (token.startsWith('^')) {
    const base = parseSemver(token.slice(1));
    if (!base) {
      return false;
    }
    if (compareSemver(target, base) < 0) {
      return false;
    }
    if (base.major > 0) {
      return target.major === base.major;
    }
    if (base.minor > 0) {
      return target.major === 0 && target.minor === base.minor;
    }
    return target.major === 0 && target.minor === 0 && target.patch === base.patch;
  }

  if (token.startsWith('~')) {
    const base = parseSemver(token.slice(1));
    if (!base) {
      return false;
    }
    return (
      compareSemver(target, base) >= 0 &&
      target.major === base.major &&
      target.minor === base.minor
    );
  }

  const wildcardMatch = /^(\d+)\.([xX*])(?:\.([xX*]))?$/.exec(token);
  if (wildcardMatch) {
    return target.major === Number(wildcardMatch[1]);
  }

  const minorWildcardMatch = /^(\d+)\.(\d+)\.([xX*])$/.exec(token);
  if (minorWildcardMatch) {
    return (
      target.major === Number(minorWildcardMatch[1]) &&
      target.minor === Number(minorWildcardMatch[2])
    );
  }

  const rangeMatch = /^(>=|<=|>|<|=)\s*(.+)$/.exec(token);
  if (rangeMatch) {
    const op = rangeMatch[1];
    const base = parseSemver(rangeMatch[2]);
    if (!base) {
      return false;
    }
    const diff = compareSemver(target, base);
    if (op === '>=') {
      return diff >= 0;
    }
    if (op === '<=') {
      return diff <= 0;
    }
    if (op === '>') {
      return diff > 0;
    }
    if (op === '<') {
      return diff < 0;
    }
    return diff === 0;
  }

  const exact = parseSemver(token);
  if (!exact) {
    return false;
  }
  return compareSemver(target, exact) === 0;
}

export function isSdkVersionCompatible(
  requiredRange: string,
  currentVersion: string = SDK_VERSION,
): { compatible: boolean; reason?: string } {
  const current = parseSemver(currentVersion);
  if (!current) {
    return {
      compatible: false,
      reason: `현재 SDK 버전(${currentVersion})을 해석할 수 없습니다.`,
    };
  }
  if (typeof requiredRange !== 'string' || !requiredRange.trim()) {
    return {
      compatible: false,
      reason: '모듈 manifest에 유효한 sdkVersion 범위가 없습니다.',
    };
  }

  const trimmed = requiredRange.trim();
  const normalized = trimmed.replace(/(>=|<=|>|<|=)\s+/g, '$1');
  const tokens = normalized.split(/\s+/).filter(Boolean);
  if (tokens.length === 0) {
    return {
      compatible: false,
      reason: '모듈 sdkVersion 범위가 비어 있습니다.',
    };
  }

  const allValid = tokens.every((token) => matchSingleComparator(current, token));
  if (!allValid) {
    return {
      compatible: false,
      reason: `모듈이 요구하는 SDK 버전(${trimmed})이 현재 앱 SDK(${currentVersion})와 호환되지 않습니다.`,
    };
  }

  return { compatible: true };
}

export type DeprecatedApiInfo = {
  since: string;
  removedIn?: string;
  replacement: string;
};

export const DEPRECATED_APIS: Record<string, DeprecatedApiInfo> = {};

const warnedApis = new Set<string>();

export function reportDeprecatedApi(apiName: string, logger?: ModuleLogger): void {
  const info = DEPRECATED_APIS[apiName];
  if (!info || warnedApis.has(apiName)) {
    return;
  }
  warnedApis.add(apiName);
  const removalNote = info.removedIn ? ` (제거 예정: ${info.removedIn})` : '';
  const message = `SDK API '${apiName}'는 ${info.since}부터 사용 중단 예정입니다${removalNote}. 대체 API: ${info.replacement}`;
  if (logger) {
    logger.warn(message);
  }
}
