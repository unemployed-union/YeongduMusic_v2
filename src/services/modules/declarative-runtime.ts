import {
  assertSafeExpressionPath,
  ProviderError,
  validateSdkAlbum,
  validateSdkArtist,
  validateSdkPlaybackSource,
  validateSdkPlaylist,
  validateSdkSong,
  type ConnectionStatus,
  type DeclarativeCondition,
  type DeclarativeEndpointSpec,
  type DeclarativeFieldRule,
  type DeclarativeMapping,
  type DeclarativeProviderSpec,
  type DeclarativeRequest,
  type ProviderContext,
  type SdkAlbum,
  type SdkArtist,
  type SdkArtworkSource,
  type SdkDownloadSource,
  type SdkFolder,
  type SdkPage,
  type SdkPageRequest,
  type SdkPlaybackSource,
  type SdkPlaylist,
  type SdkSong,
} from '@yeongdumusic/provider-sdk';

const MAX_WORKFLOW_STEPS = 8;
const MAX_PAGES = 50;
const DEFAULT_PAGE_SIZE = 100;

type Scope = {
  root?: unknown;
  item?: unknown;
  prev?: unknown;
  steps: Record<string, unknown>;
  settings: Record<string, unknown>;
  params: Record<string, unknown>;
  baseUrl: string;
};

export function resolvePath(source: unknown, rawPath: string): unknown {
  assertSafeExpressionPath(rawPath, '응답 경로');
  const trimmed = rawPath.trim();
  const segments = trimmed
    .replace(/\[(\d+)\]/g, '.$1')
    .split('.')
    .filter(Boolean);

  let current: unknown = source;
  for (const segment of segments) {
    if (current === null || current === undefined) {
      return undefined;
    }
    if (typeof current !== 'object') {
      return undefined;
    }
    const record = current as Record<string, unknown>;
    if (!Object.prototype.hasOwnProperty.call(record, segment)) {
      return undefined;
    }
    current = record[segment];
  }
  return current;
}

function resolveScopedPath(scope: Scope, rawPath: string): unknown {
  if (rawPath === '$item') {
    return scope.item;
  }
  if (rawPath.startsWith('$item.')) {
    return resolvePath(scope.item, rawPath.slice(6));
  }
  if (rawPath === '$root') {
    return scope.root;
  }
  if (rawPath.startsWith('$root.')) {
    return resolvePath(scope.root, rawPath.slice(6));
  }
  if (rawPath === '$prev') {
    return scope.prev;
  }
  if (rawPath.startsWith('$prev.')) {
    return resolvePath(scope.prev, rawPath.slice(6));
  }
  if (rawPath.startsWith('$steps.')) {
    return resolvePath(scope.steps, rawPath.slice(7));
  }
  if (rawPath.startsWith('$settings.')) {
    return resolvePath(scope.settings, rawPath.slice(10));
  }
  if (rawPath.startsWith('$params.')) {
    return resolvePath(scope.params, rawPath.slice(8));
  }
  const fromItem = resolvePath(scope.item, rawPath);
  if (fromItem !== undefined) {
    return fromItem;
  }
  return resolvePath(scope.root, rawPath);
}

export function interpolateTemplate(
  template: string,
  scope: Scope,
  encodeValue = false,
): string {
  return template.replace(/\{\{\s*([^}]+?)\s*\}\}/g, (_match, expr: string) => {
    const value = resolveScopedPath(scope, expr);
    if (value === undefined || value === null) {
      return '';
    }
    const str = String(value);
    return encodeValue ? encodeURIComponent(str) : str;
  });
}

export function evaluateCondition(condition: DeclarativeCondition, scope: Scope): boolean {
  const actual = resolveScopedPath(scope, condition.path);
  if (condition.op === 'exists') {
    const exists = actual !== undefined && actual !== null && actual !== '';
    return condition.value ? exists : !exists;
  }
  if (condition.op === 'eq') {
    return actual === condition.value;
  }
  if (condition.op === 'neq') {
    return actual !== condition.value;
  }
  if (condition.op === 'in') {
    return condition.value.includes(actual as string | number | boolean);
  }
  if (condition.op === 'contains') {
    return typeof actual === 'string' && actual.includes(condition.value);
  }
  if (condition.op === 'gt') {
    return typeof actual === 'number' && actual > condition.value;
  }
  if (condition.op === 'lt') {
    return typeof actual === 'number' && actual < condition.value;
  }
  throw new ProviderError('INVALID_RESPONSE', '지원하지 않는 조건 연산자입니다.');
}

function resolveRelativeUrl(value: string, baseUrl: string): string {
  const trimmed = value.trim();
  if (!trimmed) {
    return '';
  }
  if (/^https?:\/\//i.test(trimmed)) {
    return trimmed;
  }
  if (!baseUrl) {
    return trimmed;
  }
  try {
    return new URL(trimmed, baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`).toString();
  } catch {
    return trimmed;
  }
}

function coerceFieldType(
  value: unknown,
  type: DeclarativeFieldRule['type'],
  baseUrl: string,
): unknown {
  if (value === undefined || value === null) {
    return undefined;
  }
  if (!type) {
    return value;
  }
  if (type === 'string') {
    return String(value);
  }
  if (type === 'number') {
    const num = Number(value);
    return Number.isFinite(num) ? num : undefined;
  }
  if (type === 'boolean') {
    if (typeof value === 'boolean') {
      return value;
    }
    if (typeof value === 'number') {
      return value !== 0;
    }
    const lower = String(value).toLowerCase();
    return lower === 'true' || lower === '1' || lower === 'yes';
  }
  if (type === 'duration-ms') {
    const num = Number(value);
    return Number.isFinite(num) && num >= 0 ? num / 1000 : 0;
  }
  if (type === 'duration-sec') {
    const num = Number(value);
    return Number.isFinite(num) && num >= 0 ? num : 0;
  }
  if (type === 'iso-date') {
    const date = new Date(String(value));
    if (Number.isNaN(date.getTime())) {
      return undefined;
    }
    return date.getUTCFullYear();
  }
  if (type === 'url') {
    return resolveRelativeUrl(String(value), baseUrl);
  }
  return value;
}

function evaluateFieldRule(rule: DeclarativeFieldRule, scope: Scope): unknown {
  if (rule.when) {
    const matched = evaluateCondition(rule.when, scope);
    if (matched && rule.then !== undefined) {
      return coerceFieldType(rule.then, rule.type, scope.baseUrl);
    }
    if (!matched && rule.else !== undefined) {
      return coerceFieldType(rule.else, rule.type, scope.baseUrl);
    }
    if (!matched && rule.then !== undefined) {
      return coerceFieldType(rule.default, rule.type, scope.baseUrl);
    }
  }

  let raw: unknown;
  if (rule.template) {
    raw = interpolateTemplate(rule.template, scope, false);
  } else if (rule.path) {
    raw = resolveScopedPath(scope, rule.path);
  }

  if ((raw === undefined || raw === null || raw === '') && rule.fallbackPaths) {
    for (const fallback of rule.fallbackPaths) {
      const candidate = resolveScopedPath(scope, fallback);
      if (candidate !== undefined && candidate !== null && candidate !== '') {
        raw = candidate;
        break;
      }
    }
  }

  if (raw === undefined || raw === null || raw === '') {
    raw = rule.default;
  }

  return coerceFieldType(raw, rule.type, scope.baseUrl);
}

function transformRecord(
  item: unknown,
  mapping: DeclarativeMapping,
  baseScope: Scope,
): Record<string, unknown> {
  const itemScope: Scope = { ...baseScope, item };
  const result: Record<string, unknown> = {};
  for (const [key, rule] of Object.entries(mapping.fields)) {
    const value = evaluateFieldRule(rule, itemScope);
    if (value !== undefined) {
      result[key] = value;
    }
  }
  return result;
}

function base64EncodeAscii(input: string): string {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  let output = '';
  for (let i = 0; i < input.length; i += 3) {
    const a = input.charCodeAt(i);
    const b = i + 1 < input.length ? input.charCodeAt(i + 1) : 0;
    const c = i + 2 < input.length ? input.charCodeAt(i + 2) : 0;
    const triple = (a << 16) | (b << 8) | c;
    output += chars[(triple >> 18) & 63];
    output += chars[(triple >> 12) & 63];
    output += i + 1 < input.length ? chars[(triple >> 6) & 63] : '=';
    output += i + 2 < input.length ? chars[triple & 63] : '=';
  }
  return output;
}

export function buildDeclarativeAuthInjector(
  spec: DeclarativeProviderSpec,
  secrets: Readonly<Record<string, string>>,
  settings: Readonly<Record<string, string | number | boolean>>,
) {
  const auth = spec.auth;
  if (!auth || auth.type === 'none') {
    return undefined;
  }
  return (
    _url: URL,
    headers: Record<string, string>,
  ): { headers: Record<string, string>; query?: Record<string, string> } => {
    const nextHeaders = { ...headers };
    if (auth.type === 'bearer') {
      const token = secrets[auth.tokenSetting];
      if (token) {
        nextHeaders.Authorization = `${auth.scheme ?? 'Bearer'} ${token}`;
      }
      return { headers: nextHeaders };
    }
    if (auth.type === 'basic') {
      const username = String(settings[auth.usernameSetting] ?? secrets[auth.usernameSetting] ?? '');
      const password = secrets[auth.passwordSetting] ?? '';
      if (username || password) {
        nextHeaders.Authorization = `Basic ${base64EncodeAscii(`${username}:${password}`)}`;
      }
      return { headers: nextHeaders };
    }
    if (auth.type === 'api-key') {
      const value = secrets[auth.valueSetting] ?? String(settings[auth.valueSetting] ?? '');
      if (value) {
        nextHeaders[auth.header] = auth.prefix ? `${auth.prefix}${value}` : value;
      }
      return { headers: nextHeaders };
    }
    if (auth.type === 'query-token') {
      const value = secrets[auth.valueSetting] ?? '';
      if (value) {
        return { headers: nextHeaders, query: { [auth.param]: value } };
      }
    }
    return { headers: nextHeaders };
  };
}

function resolveBaseUrl(
  spec: DeclarativeProviderSpec,
  settings: Record<string, string | number | boolean>,
): string {
  if (spec.baseUrlSetting && typeof settings[spec.baseUrlSetting] === 'string') {
    const configured = String(settings[spec.baseUrlSetting]).trim();
    if (configured) {
      return configured.replace(/\/+$/, '');
    }
  }
  return (spec.baseUrl ?? '').trim().replace(/\/+$/, '');
}

function buildRequestUrl(
  request: DeclarativeRequest,
  scope: Scope,
): string {
  const interpolated = interpolateTemplate(request.endpoint, scope, true);
  if (/^https?:\/\//i.test(interpolated)) {
    return interpolated;
  }
  if (!scope.baseUrl) {
    throw new ProviderError('INVALID_RESPONSE', '서버 기본 URL이 설정되지 않았습니다.');
  }
  const path = interpolated.startsWith('/') ? interpolated : `/${interpolated}`;
  return `${scope.baseUrl}${path}`;
}

function interpolateHeaders(
  defaultHeaders: Record<string, string> | undefined,
  requestHeaders: Record<string, string> | undefined,
  scope: Scope,
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(defaultHeaders ?? {})) {
    out[key] = interpolateTemplate(value, scope, false);
  }
  for (const [key, value] of Object.entries(requestHeaders ?? {})) {
    out[key] = interpolateTemplate(value, scope, false);
  }
  return out;
}

function interpolateQuery(
  query: Record<string, string | number | boolean> | undefined,
  scope: Scope,
  extraQuery: Record<string, string | number | boolean | undefined>,
): Record<string, string | number | boolean | undefined> {
  const out: Record<string, string | number | boolean | undefined> = {};
  for (const [key, value] of Object.entries(query ?? {})) {
    if (typeof value === 'string') {
      out[key] = interpolateTemplate(value, scope, false);
    } else {
      out[key] = value;
    }
  }
  for (const [key, value] of Object.entries(extraQuery)) {
    if (value !== undefined) {
      out[key] = value;
    }
  }
  return out;
}

function interpolateBody(
  body: Record<string, unknown> | undefined,
  scope: Scope,
): Record<string, unknown> | undefined {
  if (!body) {
    return undefined;
  }
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(body)) {
    if (typeof value === 'string') {
      out[key] = interpolateTemplate(value, scope, false);
    } else {
      out[key] = value;
    }
  }
  return out;
}

async function executeEndpointRequest(
  spec: DeclarativeProviderSpec,
  endpoint: DeclarativeEndpointSpec,
  context: ProviderContext,
  params: Record<string, unknown>,
  extraQuery: Record<string, string | number | boolean | undefined> = {},
): Promise<{ root: unknown; scope: Scope; mergedItems?: unknown[] }> {
  const settings = context.settings.all();
  const baseUrl = resolveBaseUrl(spec, settings);
  const scope: Scope = {
    steps: {},
    settings,
    params,
    baseUrl,
  };

  let steps: NonNullable<DeclarativeEndpointSpec['workflow']> = [];
  if (endpoint.workflow) {
    steps = endpoint.workflow.slice(0, MAX_WORKFLOW_STEPS);
  } else if (endpoint.request) {
    steps = [{ id: 'main', request: endpoint.request }];
  }

  if (steps.length === 0) {
    throw new ProviderError('NOT_SUPPORTED', '이 엔드포인트에 요청 정의가 없습니다.');
  }

  let lastData: unknown = null;
  let mergedItems: unknown[] | undefined;

  for (const step of steps) {
    if (step.when && !evaluateCondition(step.when, scope)) {
      continue;
    }
    const url = buildRequestUrl(step.request, scope);
    const headers = interpolateHeaders(spec.defaultHeaders, step.request.headers, scope);
    const query = interpolateQuery(step.request.query, scope, extraQuery);
    const body = interpolateBody(step.request.body, scope);

    const response = await context.http.request({
      url,
      method: step.request.method ?? 'GET',
      headers,
      query,
      body,
      timeoutMs: step.request.timeoutMs ?? spec.timeoutMs,
      maxRetries: step.request.maxRetries ?? spec.maxRetries,
      signal: context.signal,
    });

    if (response.status === 401 || response.status === 403) {
      throw new ProviderError(
        'AUTH_REQUIRED',
        '인증이 필요하거나 접근 권한이 없습니다. 설정을 확인해 주세요.',
        { status: response.status },
      );
    }
    if (!response.ok) {
      throw new ProviderError(
        'NETWORK_ERROR',
        `서버가 오류 응답(${response.status})을 반환했습니다.`,
        { status: response.status, retryable: response.status >= 500 },
      );
    }

    lastData = response.data;
    scope.prev = response.data;
    scope.root = response.data;
    if (step.saveAs) {
      scope.steps[step.saveAs] = response.data;
    }
    if (step.mergeItemsFrom) {
      const incoming = resolvePath(response.data, step.mergeItemsFrom);
      if (Array.isArray(incoming)) {
        mergedItems = [...(mergedItems ?? []), ...incoming];
      }
    }
  }

  return { root: lastData, scope, mergedItems };
}

async function fetchMappedPage<T>(
  spec: DeclarativeProviderSpec,
  endpoint: DeclarativeEndpointSpec,
  context: ProviderContext,
  params: Record<string, unknown>,
  pageReq: SdkPageRequest,
  validate: (record: unknown) => T,
): Promise<SdkPage<T>> {
  const mapping = endpoint.response;
  if (!mapping) {
    throw new ProviderError('INVALID_MANIFEST', '응답 매핑 정의(response)가 없습니다.');
  }

  const pagination = endpoint.pagination ?? { mode: 'none' as const };
  const pageSize =
    pagination.mode === 'none'
      ? Math.max(1, pageReq.limit || DEFAULT_PAGE_SIZE)
      : pagination.pageSize ?? Math.max(1, pageReq.limit || DEFAULT_PAGE_SIZE);

  const extraQuery: Record<string, string | number | boolean | undefined> = {};
  if (pagination.mode === 'offset') {
    extraQuery[pagination.offsetParam] = pageReq.offset;
    extraQuery[pagination.limitParam] = pageSize;
  } else if (pagination.mode === 'page') {
    const startPage = pagination.startPage ?? 1;
    extraQuery[pagination.pageParam] = startPage + Math.floor(pageReq.offset / pageSize);
    extraQuery[pagination.limitParam] = pageSize;
  } else if (pagination.mode === 'cursor') {
    if (pageReq.cursor) {
      extraQuery[pagination.cursorParam] = pageReq.cursor;
    }
    if (pagination.limitParam) {
      extraQuery[pagination.limitParam] = pageSize;
    }
  }

  const { root, scope, mergedItems } = await executeEndpointRequest(
    spec,
    endpoint,
    context,
    { ...params, offset: pageReq.offset, limit: pageSize, cursor: pageReq.cursor ?? '' },
    extraQuery,
  );

  let rawItems: unknown = mergedItems;
  if (!rawItems) {
    rawItems = mapping.itemsPath ? resolvePath(root, mapping.itemsPath) : root;
  }
  if (!Array.isArray(rawItems)) {
    throw new ProviderError('INVALID_RESPONSE', '응답에서 목록 배열을 찾을 수 없습니다.');
  }

  const items: T[] = [];
  for (const item of rawItems) {
    if (mapping.filter && !evaluateCondition(mapping.filter, { ...scope, item })) {
      continue;
    }
    const mapped = transformRecord(item, mapping, scope);
    items.push(validate(mapped));
  }

  const totalRaw = mapping.totalPath ? resolvePath(root, mapping.totalPath) : undefined;
  const total =
    typeof totalRaw === 'number' && Number.isFinite(totalRaw) ? totalRaw : pageReq.offset + items.length;

  let nextCursor: string | undefined;
  if (pagination.mode === 'cursor') {
    const cursorRaw = resolvePath(root, pagination.nextCursorPath);
    if (typeof cursorRaw === 'string' && cursorRaw.length > 0) {
      nextCursor = cursorRaw;
    }
  } else if (mapping.nextCursorPath) {
    const cursorRaw = resolvePath(root, mapping.nextCursorPath);
    if (typeof cursorRaw === 'string' && cursorRaw.length > 0) {
      nextCursor = cursorRaw;
    }
  }

  const hasMoreRaw = mapping.hasMorePath ? resolvePath(root, mapping.hasMorePath) : undefined;
  const hasMore =
    typeof hasMoreRaw === 'boolean'
      ? hasMoreRaw
      : Boolean(nextCursor) || pageReq.offset + items.length < total;

  return { items, total, nextCursor, hasMore };
}

export async function collectDeclarativeAll<T>(
  spec: DeclarativeProviderSpec,
  endpoint: DeclarativeEndpointSpec,
  context: ProviderContext,
  params: Record<string, unknown>,
  validate: (record: unknown) => T,
): Promise<SdkPage<T>> {
  const pagination = endpoint.pagination ?? { mode: 'none' as const };
  const allItems: T[] = [];
  const seenCursors = new Set<string>();
  let offset = 0;
  let cursor: string | undefined;
  let total = 0;

  for (let pageIndex = 0; pageIndex < MAX_PAGES; pageIndex++) {
    const page = await fetchMappedPage(
      spec,
      endpoint,
      context,
      params,
      { offset, limit: DEFAULT_PAGE_SIZE, cursor, signal: context.signal },
      validate,
    );
    allItems.push(...page.items);
    total = Math.max(total, page.total, allItems.length);

    if (pagination.mode === 'none') {
      break;
    }
    if (pagination.mode === 'cursor') {
      if (!page.nextCursor || seenCursors.has(page.nextCursor) || page.items.length === 0) {
        break;
      }
      seenCursors.add(page.nextCursor);
      cursor = page.nextCursor;
      offset += page.items.length;
    } else {
      offset += page.items.length;
      if (!page.hasMore || page.items.length === 0 || offset >= total) {
        break;
      }
    }
  }

  return { items: allItems, total: allItems.length, hasMore: false };
}

function validateFolder(record: unknown): SdkFolder {
  const raw = record as Record<string, unknown>;
  if (typeof raw.id !== 'string' || typeof raw.name !== 'string' || typeof raw.path !== 'string') {
    throw new ProviderError('INVALID_RESPONSE', '폴더 응답에 id/name/path가 필요합니다.');
  }
  return {
    id: raw.id,
    name: raw.name,
    path: raw.path,
    ...(typeof raw.parentPath === 'string' ? { parentPath: raw.parentPath } : {}),
    ...(typeof raw.itemCount === 'number' ? { itemCount: raw.itemCount } : {}),
  };
}

export type ExecutableModuleRuntime = {
  checkConnection(context: ProviderContext): Promise<ConnectionStatus>;
  getSongs?(context: ProviderContext, options: SdkPageRequest): Promise<SdkPage<SdkSong>>;
  getAlbums?(context: ProviderContext, options: SdkPageRequest): Promise<SdkPage<SdkAlbum>>;
  getArtists?(context: ProviderContext, options: SdkPageRequest): Promise<SdkPage<SdkArtist>>;
  getFolders?(
    context: ProviderContext,
    path?: string,
    options?: SdkPageRequest,
  ): Promise<SdkPage<SdkFolder>>;
  search?(
    context: ProviderContext,
    query: string,
    options?: SdkPageRequest,
  ): Promise<SdkPage<SdkSong>>;
  getPlaylists?(
    context: ProviderContext,
    options?: SdkPageRequest,
  ): Promise<SdkPage<SdkPlaylist>>;
  getPlaylistSongs?(
    context: ProviderContext,
    playlistId: string,
    options?: SdkPageRequest,
  ): Promise<SdkPage<SdkSong>>;
  getPlaybackSource?(context: ProviderContext, songId: string): Promise<SdkPlaybackSource>;
  getArtwork?(context: ProviderContext, itemId: string): Promise<SdkArtworkSource | null>;
  getDownloadSource?(context: ProviderContext, songId: string): Promise<SdkDownloadSource>;
  dispose?(): void;
};

export function createDeclarativeProviderRuntime(
  spec: DeclarativeProviderSpec,
): ExecutableModuleRuntime {
  const endpoints = spec.endpoints;

  return {
    async checkConnection(context) {
      const target = endpoints.health ?? endpoints.songs;
      if (!target) {
        return { connected: false, message: '연결 확인 엔드포인트가 없습니다.' };
      }
      await executeEndpointRequest(spec, target, context, { offset: 0, limit: 1 });
      const baseUrl = resolveBaseUrl(spec, context.settings.all());
      return { connected: true, accountScope: baseUrl || 'default' };
    },

    getSongs: endpoints.songs
      ? (context, options) =>
          fetchMappedPage(spec, endpoints.songs!, context, {}, options, validateSdkSong)
      : undefined,

    getAlbums: endpoints.albums
      ? (context, options) =>
          fetchMappedPage(spec, endpoints.albums!, context, {}, options, validateSdkAlbum)
      : undefined,

    getArtists: endpoints.artists
      ? (context, options) =>
          fetchMappedPage(spec, endpoints.artists!, context, {}, options, validateSdkArtist)
      : undefined,

    getFolders: endpoints.folders
      ? (context, path = '', options = { offset: 0, limit: DEFAULT_PAGE_SIZE }) =>
          fetchMappedPage(spec, endpoints.folders!, context, { path }, options, validateFolder)
      : undefined,

    search: endpoints.search
      ? (context, query, options = { offset: 0, limit: DEFAULT_PAGE_SIZE }) =>
          fetchMappedPage(
            spec,
            endpoints.search!,
            context,
            { query },
            options,
            validateSdkSong,
          )
      : undefined,

    getPlaylists: endpoints.playlists
      ? (context, options = { offset: 0, limit: DEFAULT_PAGE_SIZE }) =>
          fetchMappedPage(spec, endpoints.playlists!, context, {}, options, validateSdkPlaylist)
      : undefined,

    getPlaylistSongs: endpoints.playlistSongs
      ? (context, playlistId, options = { offset: 0, limit: DEFAULT_PAGE_SIZE }) =>
          fetchMappedPage(
            spec,
            endpoints.playlistSongs!,
            context,
            { playlistId },
            options,
            validateSdkSong,
          )
      : undefined,

    getPlaybackSource: endpoints.playback
      ? async (context, songId) => {
          const playbackSpec = endpoints.playback!;
          const settings = context.settings.all();
          const baseUrl = resolveBaseUrl(spec, settings);
          const scope: Scope = {
            steps: {},
            settings,
            params: { songId },
            baseUrl,
          };

          if (playbackSpec.staticPlaybackTemplate) {
            const rawUri = interpolateTemplate(playbackSpec.staticPlaybackTemplate, scope, true);
            const resolved = resolveRelativeUrl(rawUri, baseUrl);
            const kind = playbackSpec.playbackKind ?? 'direct-audio';
            const sourcePayload: Record<string, unknown> = { kind };
            if (kind === 'embedded-player') {
              sourcePayload.embedUrl = resolved;
            } else if (kind === 'external-link') {
              sourcePayload.externalUrl = resolved;
            } else {
              sourcePayload.uri = resolved;
            }
            return validateSdkPlaybackSource(sourcePayload);
          }

          const { root, scope: resultScope } = await executeEndpointRequest(
            spec,
            playbackSpec,
            context,
            { songId },
          );
          if (!playbackSpec.response) {
            throw new ProviderError('INVALID_MANIFEST', 'playback.response 매핑이 필요합니다.');
          }
          const mapped = transformRecord(root, playbackSpec.response, { ...resultScope, root });
          if (!mapped.kind && playbackSpec.playbackKind) {
            mapped.kind = playbackSpec.playbackKind;
          }
          return validateSdkPlaybackSource(mapped);
        }
      : undefined,

    getArtwork: endpoints.artwork
      ? async (context, itemId) => {
          const { root, scope } = await executeEndpointRequest(spec, endpoints.artwork!, context, {
            itemId,
          });
          if (!endpoints.artwork!.response) {
            return null;
          }
          const mapped = transformRecord(root, endpoints.artwork!.response, { ...scope, root });
          if (typeof mapped.uri !== 'string' || !mapped.uri) {
            return null;
          }
          return { uri: mapped.uri };
        }
      : undefined,

    getDownloadSource: endpoints.download
      ? async (context, songId) => {
          const { root, scope } = await executeEndpointRequest(
            spec,
            endpoints.download!,
            context,
            { songId },
          );
          if (!endpoints.download!.response) {
            throw new ProviderError('INVALID_MANIFEST', 'download.response 매핑이 필요합니다.');
          }
          const mapped = transformRecord(root, endpoints.download!.response, { ...scope, root });
          if (typeof mapped.uri !== 'string' || !mapped.uri) {
            throw new ProviderError('INVALID_RESPONSE', '다운로드 URL이 비어 있습니다.');
          }
          return {
            uri: mapped.uri,
            ...(typeof mapped.fileName === 'string' ? { fileName: mapped.fileName } : {}),
            ...(typeof mapped.mimeType === 'string' ? { mimeType: mapped.mimeType } : {}),
          };
        }
      : undefined,
  };
}
