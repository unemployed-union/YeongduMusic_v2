import { isSdkVersionCompatible } from './sdk-version';
import type {
  DeclarativeEndpointSpec,
  DeclarativeFieldRule,
  DeclarativeProviderSpec,
} from './declarative';
import {
  ProviderError,
  type ModuleManifest,
  type ModulePermissions,
  type ModuleType,
  type PlatformTarget,
  type PlaybackSourceKind,
  type ProviderCapabilityKey,
  type SdkAlbum,
  type SdkArtist,
  type SdkPlaybackSource,
  type SdkPlaylist,
  type SdkSong,
  type SettingFieldSchema,
  type SettingFieldType,
} from './types';

const MODULE_ID_PATTERN = /^[a-z0-9][a-z0-9._-]{2,63}$/;
const VERSION_PATTERN = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;
const UNSAFE_EXPRESSION_PATTERN = /(=>|function\b|\beval\b|\bnew\s+|\bprocess\b|\brequire\b|;|\()/;
const FORBIDDEN_PATH_SEGMENTS = new Set(['__proto__', 'constructor', 'prototype']);

const VALID_MODULE_TYPES = new Set<ModuleType>(['declarative', 'javascript', 'external-adapter']);
const VALID_PLATFORMS = new Set<PlatformTarget>(['ios', 'android']);
const VALID_PLAYBACK_KINDS = new Set<PlaybackSourceKind>([
  'direct-audio',
  'local-file',
  'embedded-player',
  'external-link',
]);
const VALID_SETTING_TYPES = new Set<SettingFieldType>([
  'string',
  'number',
  'boolean',
  'url',
  'password',
  'select',
  'oauth',
  'file',
]);
const VALID_CAPABILITIES = new Set<ProviderCapabilityKey>([
  'connect',
  'songs',
  'albums',
  'artists',
  'folders',
  'search',
  'playlists',
  'playlistWrite',
  'streaming',
  'artwork',
  'metadataRead',
  'metadataWrite',
  'download',
  'loudness',
  'lyrics',
  'auth',
]);

export function assertSafeExpressionPath(path: string, fieldLabel: string): void {
  if (typeof path !== 'string' || !path.trim()) {
    throw new ProviderError('INVALID_MANIFEST', `${fieldLabel} 경로가 비어 있습니다.`);
  }
  if (UNSAFE_EXPRESSION_PATTERN.test(path)) {
    throw new ProviderError(
      'INVALID_MANIFEST',
      `${fieldLabel}에 허용되지 않는 표현식이 포함되어 있습니다: ${path}`,
    );
  }
  const segments = path.split(/[.[\]]/).filter(Boolean);
  for (const segment of segments) {
    if (FORBIDDEN_PATH_SEGMENTS.has(segment)) {
      throw new ProviderError(
        'INVALID_MANIFEST',
        `${fieldLabel}에 금지된 속성 경로가 포함되어 있습니다: ${segment}`,
      );
    }
  }
}

export function isValidEntryPath(entry: string): boolean {
  if (typeof entry !== 'string' || !entry.trim()) {
    return false;
  }
  if (entry.includes('\\') || entry.includes('\0') || entry.startsWith('/')) {
    return false;
  }
  if (/^[a-zA-Z]:/.test(entry)) {
    return false;
  }
  const segments = entry.split('/');
  if (segments.some((part) => !part || part === '.' || part === '..')) {
    return false;
  }
  return true;
}

function validateSettingField(field: unknown, index: number): SettingFieldSchema {
  if (!field || typeof field !== 'object') {
    throw new ProviderError('INVALID_MANIFEST', `settings[${index}] 항목이 객체가 아닙니다.`);
  }
  const raw = field as Record<string, unknown>;
  if (typeof raw.key !== 'string' || !/^[a-zA-Z][a-zA-Z0-9_-]{0,63}$/.test(raw.key)) {
    throw new ProviderError('INVALID_MANIFEST', `settings[${index}].key 형식이 올바르지 않습니다.`);
  }
  if (typeof raw.label !== 'string' || !raw.label.trim()) {
    throw new ProviderError('INVALID_MANIFEST', `settings[${index}].label이 비어 있습니다.`);
  }
  if (typeof raw.type !== 'string' || !VALID_SETTING_TYPES.has(raw.type as SettingFieldType)) {
    throw new ProviderError('INVALID_MANIFEST', `지원하지 않는 설정 타입입니다: ${String(raw.type)}`);
  }
  if (raw.type === 'select') {
    if (!Array.isArray(raw.options) || raw.options.length === 0) {
      throw new ProviderError('INVALID_MANIFEST', `settings[${index}] select 항목에 options가 필요합니다.`);
    }
  }
  return raw as unknown as SettingFieldSchema;
}

export function validateManifest(value: unknown): ModuleManifest {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new ProviderError('INVALID_MANIFEST', 'manifest.json이 올바른 JSON 객체가 아닙니다.');
  }
  const raw = value as Record<string, unknown>;

  if (typeof raw.id !== 'string' || !MODULE_ID_PATTERN.test(raw.id)) {
    throw new ProviderError(
      'INVALID_MANIFEST',
      'manifest.id는 소문자 영문/숫자/점/하이픈/밑줄로 이루어진 3~64자여야 합니다.',
    );
  }
  if (typeof raw.name !== 'string' || !raw.name.trim()) {
    throw new ProviderError('INVALID_MANIFEST', 'manifest.name이 비어 있습니다.');
  }
  if (typeof raw.description !== 'string') {
    throw new ProviderError('INVALID_MANIFEST', 'manifest.description은 문자열이어야 합니다.');
  }
  if (typeof raw.author !== 'string' || !raw.author.trim()) {
    throw new ProviderError('INVALID_MANIFEST', 'manifest.author가 비어 있습니다.');
  }
  if (typeof raw.version !== 'string' || !VERSION_PATTERN.test(raw.version)) {
    throw new ProviderError('INVALID_MANIFEST', 'manifest.version은 SemVer 형식(예: 1.0.0)이어야 합니다.');
  }
  if (typeof raw.sdkVersion !== 'string' || !raw.sdkVersion.trim()) {
    throw new ProviderError('INVALID_MANIFEST', 'manifest.sdkVersion이 비어 있습니다.');
  }
  const sdkCheck = isSdkVersionCompatible(raw.sdkVersion);
  if (!sdkCheck.compatible) {
    throw new ProviderError(
      'INCOMPATIBLE_SDK',
      sdkCheck.reason ?? '호환되지 않는 SDK 버전입니다.',
    );
  }
  if (typeof raw.type !== 'string' || !VALID_MODULE_TYPES.has(raw.type as ModuleType)) {
    throw new ProviderError('INVALID_MANIFEST', `지원하지 않는 모듈 타입입니다: ${String(raw.type)}`);
  }
  if (raw.type !== 'external-adapter') {
    if (typeof raw.entry !== 'string' || !isValidEntryPath(raw.entry)) {
      throw new ProviderError('INVALID_MANIFEST', 'manifest.entry 경로가 올바르지 않습니다.');
    }
  } else if (raw.entry !== undefined && raw.entry !== '' && typeof raw.entry !== 'string') {
    throw new ProviderError('INVALID_MANIFEST', 'manifest.entry 형식이 올바르지 않습니다.');
  }

  if (raw.icon !== undefined && (typeof raw.icon !== 'string' || !isValidEntryPath(raw.icon))) {
    throw new ProviderError('INVALID_MANIFEST', 'manifest.icon 경로가 올바르지 않습니다.');
  }

  if (!raw.capabilities || typeof raw.capabilities !== 'object' || Array.isArray(raw.capabilities)) {
    throw new ProviderError('INVALID_MANIFEST', 'manifest.capabilities 객체가 필요합니다.');
  }
  const capabilitiesRaw = raw.capabilities as Record<string, unknown>;
  for (const [key, enabled] of Object.entries(capabilitiesRaw)) {
    if (!VALID_CAPABILITIES.has(key as ProviderCapabilityKey)) {
      throw new ProviderError('INVALID_MANIFEST', `알 수 없는 capability입니다: ${key}`);
    }
    if (typeof enabled !== 'boolean') {
      throw new ProviderError('INVALID_MANIFEST', `capability '${key}' 값은 boolean이어야 합니다.`);
    }
  }

  if (!raw.permissions || typeof raw.permissions !== 'object' || Array.isArray(raw.permissions)) {
    throw new ProviderError('INVALID_MANIFEST', 'manifest.permissions 객체가 필요합니다.');
  }
  const permissions = raw.permissions as ModulePermissions;
  if (permissions.network !== undefined) {
    if (
      permissions.network.allowedHosts !== undefined &&
      (!Array.isArray(permissions.network.allowedHosts) ||
        permissions.network.allowedHosts.some((host) => typeof host !== 'string' || !host.trim()))
    ) {
      throw new ProviderError('INVALID_MANIFEST', 'permissions.network.allowedHosts 형식이 올바르지 않습니다.');
    }
  }

  if (!Array.isArray(raw.settings)) {
    throw new ProviderError('INVALID_MANIFEST', 'manifest.settings 배열이 필요합니다.');
  }
  const settings = raw.settings.map((field, index) => validateSettingField(field, index));
  const settingKeys = new Set(settings.map((item) => item.key));
  if (settingKeys.size !== settings.length) {
    throw new ProviderError('INVALID_MANIFEST', 'manifest.settings에 중복된 key가 있습니다.');
  }

  if (!Array.isArray(raw.supportedPlatforms) || raw.supportedPlatforms.length === 0) {
    throw new ProviderError('INVALID_MANIFEST', 'manifest.supportedPlatforms에 최소 1개 플랫폼이 필요합니다.');
  }
  for (const platform of raw.supportedPlatforms) {
    if (!VALID_PLATFORMS.has(platform as PlatformTarget)) {
      throw new ProviderError('INVALID_MANIFEST', `지원하지 않는 플랫폼입니다: ${String(platform)}`);
    }
  }

  return raw as unknown as ModuleManifest;
}

function validateFieldRule(rule: DeclarativeFieldRule, label: string): void {
  if (!rule || typeof rule !== 'object') {
    throw new ProviderError('INVALID_MANIFEST', `${label} 매핑 규칙이 객체가 아닙니다.`);
  }
  if (rule.path !== undefined) {
    assertSafeExpressionPath(rule.path, `${label}.path`);
  }
  if (rule.fallbackPaths !== undefined) {
    if (!Array.isArray(rule.fallbackPaths)) {
      throw new ProviderError('INVALID_MANIFEST', `${label}.fallbackPaths는 배열이어야 합니다.`);
    }
    for (const fallback of rule.fallbackPaths) {
      assertSafeExpressionPath(fallback, `${label}.fallbackPaths`);
    }
  }
  if (rule.when !== undefined) {
    assertSafeExpressionPath(rule.when.path, `${label}.when.path`);
  }
}

function validateEndpointSpec(name: string, endpoint: DeclarativeEndpointSpec): void {
  if (!endpoint || typeof endpoint !== 'object') {
    throw new ProviderError('INVALID_MANIFEST', `endpoints.${name} 정의가 올바르지 않습니다.`);
  }
  if (endpoint.workflow) {
    if (!Array.isArray(endpoint.workflow) || endpoint.workflow.length > 8) {
      throw new ProviderError('INVALID_MANIFEST', `endpoints.${name}.workflow는 최대 8단계까지 허용됩니다.`);
    }
    for (const step of endpoint.workflow) {
      if (!step.id || !step.request?.endpoint) {
        throw new ProviderError('INVALID_MANIFEST', `endpoints.${name}.workflow 단계에 id와 request.endpoint가 필요합니다.`);
      }
      if (step.when) {
        assertSafeExpressionPath(step.when.path, `endpoints.${name}.workflow.${step.id}.when.path`);
      }
    }
  }
  if (endpoint.response) {
    if (endpoint.response.itemsPath) {
      assertSafeExpressionPath(endpoint.response.itemsPath, `endpoints.${name}.response.itemsPath`);
    }
    if (endpoint.response.totalPath) {
      assertSafeExpressionPath(endpoint.response.totalPath, `endpoints.${name}.response.totalPath`);
    }
    if (endpoint.response.nextCursorPath) {
      assertSafeExpressionPath(
        endpoint.response.nextCursorPath,
        `endpoints.${name}.response.nextCursorPath`,
      );
    }
    if (endpoint.response.filter) {
      assertSafeExpressionPath(endpoint.response.filter.path, `endpoints.${name}.response.filter.path`);
    }
    for (const [field, rule] of Object.entries(endpoint.response.fields ?? {})) {
      validateFieldRule(rule, `endpoints.${name}.response.fields.${field}`);
    }
  }
  if (endpoint.playbackKind && !VALID_PLAYBACK_KINDS.has(endpoint.playbackKind)) {
    throw new ProviderError(
      'INVALID_MANIFEST',
      `지원하지 않는 playbackKind입니다: ${endpoint.playbackKind}`,
    );
  }
}

export function validateDeclarativeSpec(value: unknown): DeclarativeProviderSpec {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new ProviderError('INVALID_MANIFEST', '선언형 provider.json이 올바른 JSON 객체가 아닙니다.');
  }
  const spec = value as DeclarativeProviderSpec;
  if (spec.schemaVersion !== 1) {
    throw new ProviderError('INVALID_MANIFEST', '지원하지 않는 선언형 schemaVersion입니다. (지원: 1)');
  }
  if (!spec.endpoints || typeof spec.endpoints !== 'object') {
    throw new ProviderError('INVALID_MANIFEST', '선언형 provider.json에 endpoints 객체가 필요합니다.');
  }
  for (const [name, endpoint] of Object.entries(spec.endpoints)) {
    if (endpoint) {
      validateEndpointSpec(name, endpoint);
    }
  }
  return spec;
}

export function validateSdkSong(value: unknown): SdkSong {
  if (!value || typeof value !== 'object') {
    throw new ProviderError('INVALID_RESPONSE', '곡 객체가 올바르지 않습니다.');
  }
  const raw = value as Record<string, unknown>;
  if (typeof raw.id !== 'string' || !raw.id.trim()) {
    throw new ProviderError('INVALID_RESPONSE', '곡 id가 비어 있습니다.');
  }
  if (typeof raw.title !== 'string' || !raw.title.trim()) {
    throw new ProviderError('INVALID_RESPONSE', '곡 title이 비어 있습니다.');
  }
  const duration = Number(raw.duration ?? 0);
  if (!Number.isFinite(duration) || duration < 0) {
    throw new ProviderError('INVALID_RESPONSE', `곡 '${raw.title}'의 duration이 올바르지 않습니다.`);
  }
  const playbackKind = raw.playbackKind as PlaybackSourceKind | undefined;
  if (playbackKind !== undefined && !VALID_PLAYBACK_KINDS.has(playbackKind)) {
    throw new ProviderError('INVALID_RESPONSE', `지원하지 않는 playbackKind입니다: ${String(playbackKind)}`);
  }
  return {
    id: raw.id,
    title: raw.title,
    artist: typeof raw.artist === 'string' && raw.artist.trim() ? raw.artist : '알 수 없는 아티스트',
    album: typeof raw.album === 'string' && raw.album.trim() ? raw.album : '알 수 없는 앨범',
    ...(typeof raw.albumId === 'string' ? { albumId: raw.albumId } : {}),
    ...(typeof raw.albumArtist === 'string' ? { albumArtist: raw.albumArtist } : {}),
    ...(typeof raw.path === 'string' ? { path: raw.path } : {}),
    ...(typeof raw.discNumber === 'number' && Number.isFinite(raw.discNumber)
      ? { discNumber: raw.discNumber }
      : {}),
    ...(typeof raw.trackNumber === 'number' && Number.isFinite(raw.trackNumber)
      ? { trackNumber: raw.trackNumber }
      : {}),
    ...(typeof raw.year === 'number' && Number.isFinite(raw.year) ? { year: raw.year } : {}),
    duration,
    ...(typeof raw.audioCodec === 'string' ? { audioCodec: raw.audioCodec } : {}),
    ...(typeof raw.lossless === 'boolean' ? { lossless: raw.lossless } : {}),
    ...(typeof raw.artworkUrl === 'string' ? { artworkUrl: raw.artworkUrl } : {}),
    ...(playbackKind ? { playbackKind } : {}),
  };
}

export function validateSdkAlbum(value: unknown): SdkAlbum {
  if (!value || typeof value !== 'object') {
    throw new ProviderError('INVALID_RESPONSE', '앨범 객체가 올바르지 않습니다.');
  }
  const raw = value as Record<string, unknown>;
  if (typeof raw.id !== 'string' || !raw.id.trim() || typeof raw.title !== 'string' || !raw.title.trim()) {
    throw new ProviderError('INVALID_RESPONSE', '앨범 id/title이 비어 있습니다.');
  }
  return {
    id: raw.id,
    title: raw.title,
    artist: typeof raw.artist === 'string' && raw.artist.trim() ? raw.artist : '알 수 없는 아티스트',
    ...(typeof raw.year === 'number' && Number.isFinite(raw.year) ? { year: raw.year } : {}),
    ...(typeof raw.artworkUrl === 'string' ? { artworkUrl: raw.artworkUrl } : {}),
    ...(typeof raw.songCount === 'number' && Number.isFinite(raw.songCount)
      ? { songCount: raw.songCount }
      : {}),
  };
}

export function validateSdkArtist(value: unknown): SdkArtist {
  if (!value || typeof value !== 'object') {
    throw new ProviderError('INVALID_RESPONSE', '아티스트 객체가 올바르지 않습니다.');
  }
  const raw = value as Record<string, unknown>;
  if (typeof raw.id !== 'string' || !raw.id.trim() || typeof raw.name !== 'string' || !raw.name.trim()) {
    throw new ProviderError('INVALID_RESPONSE', '아티스트 id/name이 비어 있습니다.');
  }
  return {
    id: raw.id,
    name: raw.name,
    ...(typeof raw.albumCount === 'number' && Number.isFinite(raw.albumCount)
      ? { albumCount: raw.albumCount }
      : {}),
    ...(typeof raw.artworkUrl === 'string' ? { artworkUrl: raw.artworkUrl } : {}),
  };
}

export function validateSdkPlaylist(value: unknown): SdkPlaylist {
  if (!value || typeof value !== 'object') {
    throw new ProviderError('INVALID_RESPONSE', '플레이리스트 객체가 올바르지 않습니다.');
  }
  const raw = value as Record<string, unknown>;
  if (typeof raw.id !== 'string' || !raw.id.trim() || typeof raw.name !== 'string' || !raw.name.trim()) {
    throw new ProviderError('INVALID_RESPONSE', '플레이리스트 id/name이 비어 있습니다.');
  }
  return {
    id: raw.id,
    name: raw.name,
    ...(typeof raw.description === 'string' ? { description: raw.description } : {}),
    ...(typeof raw.songCount === 'number' && Number.isFinite(raw.songCount)
      ? { songCount: raw.songCount }
      : {}),
    ...(typeof raw.readOnly === 'boolean' ? { readOnly: raw.readOnly } : {}),
    ...(typeof raw.artworkUrl === 'string' ? { artworkUrl: raw.artworkUrl } : {}),
  };
}

export function validateSdkPlaybackSource(value: unknown): SdkPlaybackSource {
  if (!value || typeof value !== 'object') {
    throw new ProviderError('INVALID_RESPONSE', '재생 소스 객체가 올바르지 않습니다.');
  }
  const raw = value as Record<string, unknown>;
  const kind = (raw.kind ?? 'direct-audio') as PlaybackSourceKind;
  if (!VALID_PLAYBACK_KINDS.has(kind)) {
    throw new ProviderError('INVALID_RESPONSE', `지원하지 않는 재생 소스 종류입니다: ${String(kind)}`);
  }
  if ((kind === 'direct-audio' || kind === 'local-file') && (typeof raw.uri !== 'string' || !raw.uri.trim())) {
    throw new ProviderError('INVALID_RESPONSE', '직접 재생 소스에 uri가 필요합니다.');
  }
  if (kind === 'embedded-player' && (typeof raw.embedUrl !== 'string' || !raw.embedUrl.trim())) {
    throw new ProviderError('INVALID_RESPONSE', '임베드 재생 소스에 embedUrl이 필요합니다.');
  }
  if (kind === 'external-link' && (typeof raw.externalUrl !== 'string' || !raw.externalUrl.trim())) {
    throw new ProviderError('INVALID_RESPONSE', '외부 링크 재생 소스에 externalUrl이 필요합니다.');
  }
  return {
    kind,
    ...(typeof raw.uri === 'string' ? { uri: raw.uri } : {}),
    ...(typeof raw.embedUrl === 'string' ? { embedUrl: raw.embedUrl } : {}),
    ...(typeof raw.externalUrl === 'string' ? { externalUrl: raw.externalUrl } : {}),
    ...(raw.headers && typeof raw.headers === 'object'
      ? { headers: raw.headers as Record<string, string> }
      : {}),
    ...(typeof raw.mimeType === 'string' ? { mimeType: raw.mimeType } : {}),
    ...(typeof raw.lossless === 'boolean' ? { lossless: raw.lossless } : {}),
    ...(typeof raw.positionOffset === 'number' && Number.isFinite(raw.positionOffset)
      ? { positionOffset: raw.positionOffset }
      : {}),
    ...(raw.seekMode === 'native' || raw.seekMode === 'reload' ? { seekMode: raw.seekMode } : {}),
    ...(typeof raw.reloadOnError === 'boolean' ? { reloadOnError: raw.reloadOnError } : {}),
    ...(typeof raw.expiresAt === 'number' && Number.isFinite(raw.expiresAt)
      ? { expiresAt: raw.expiresAt }
      : {}),
  };
}

export function validateSettingValues(
  schema: readonly SettingFieldSchema[],
  values: Record<string, unknown>,
  secretKeys: ReadonlySet<string> = new Set(),
): { valid: boolean; errors: Record<string, string> } {
  const errors: Record<string, string> = {};
  for (const field of schema) {
    const value = values[field.key];
    const hasValue =
      field.secret || field.type === 'password'
        ? secretKeys.has(field.key) || (typeof value === 'string' && value.length > 0)
        : value !== undefined && value !== null && value !== '';

    if (field.required && !hasValue) {
      errors[field.key] = `${field.label} 항목을 입력해 주세요.`;
      continue;
    }
    if (!hasValue) {
      continue;
    }
    if (field.type === 'url') {
      try {
        const parsed = new URL(String(value));
        if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
          errors[field.key] = `${field.label}은 http:// 또는 https:// 주소여야 합니다.`;
        }
      } catch {
        errors[field.key] = `${field.label}의 URL 형식이 올바르지 않습니다.`;
      }
    } else if (field.type === 'number') {
      const numeric = Number(value);
      if (!Number.isFinite(numeric)) {
        errors[field.key] = `${field.label}은 숫자여야 합니다.`;
      } else if (field.min !== undefined && numeric < field.min) {
        errors[field.key] = `${field.label}은 ${field.min} 이상이어야 합니다.`;
      } else if (field.max !== undefined && numeric > field.max) {
        errors[field.key] = `${field.label}은 ${field.max} 이하여야 합니다.`;
      }
    } else if (field.type === 'select' && field.options) {
      if (!field.options.some((option) => option.value === String(value))) {
        errors[field.key] = `${field.label}에서 허용된 값을 선택해 주세요.`;
      }
    }
  }
  return { valid: Object.keys(errors).length === 0, errors };
}

export function summarizePermissionChanges(
  previous: ModulePermissions | undefined,
  next: ModulePermissions,
): { changed: boolean; added: string[] } {
  if (!previous) {
    return { changed: false, added: [] };
  }
  const added: string[] = [];

  const previousHosts = new Set((previous.network?.allowedHosts ?? []).map((h) => h.toLowerCase()));
  for (const host of next.network?.allowedHosts ?? []) {
    if (!previousHosts.has(host.toLowerCase())) {
      added.push(`네트워크 호스트: ${host}`);
    }
  }
  if (next.network?.allowLocalNetwork && !previous.network?.allowLocalNetwork) {
    added.push('로컬 네트워크(NAS/내부망) 접근');
  }
  if (next.network?.allowHttp && !previous.network?.allowHttp) {
    added.push('비암호화 HTTP 연결');
  }
  if (next.auth && !previous.auth) {
    added.push('인증 정보 사용');
  }
  if (next.storage && !previous.storage) {
    added.push('모듈 전용 저장소');
  }
  if (next.libraryRead && !previous.libraryRead) {
    added.push('음악 데이터 조회');
  }
  if (next.playback && !previous.playback) {
    added.push('음악 재생');
  }
  if (next.download && !previous.download) {
    added.push('음악 다운로드');
  }
  if (next.filePicker && !previous.filePicker) {
    added.push('제한된 파일 선택기');
  }

  return { changed: added.length > 0, added };
}
