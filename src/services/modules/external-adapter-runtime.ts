import {
  ADAPTER_PATHS,
  ADAPTER_PROTOCOL_HEADER,
  ADAPTER_PROTOCOL_VERSION,
  ADAPTER_SDK_HEADER,
  isSdkVersionCompatible,
  ProviderError,
  SDK_VERSION,
  validateSdkAlbum,
  validateSdkArtist,
  validateSdkPlaybackSource,
  validateSdkPlaylist,
  validateSdkSong,
  type AdapterHandshakeResponse,
  type ConnectionStatus,
  type ModuleManifest,
  type ProviderContext,
  type SdkPage,
  type SdkPageRequest,
} from '@yeongdumusic/provider-sdk';
import type { ExecutableModuleRuntime } from './declarative-runtime';

function resolveAdapterBaseUrl(context: ProviderContext): string {
  const value = context.settings.get<string>('adapterUrl') ?? context.settings.get<string>('baseUrl');
  if (typeof value !== 'string' || !value.trim()) {
    throw new ProviderError('INVALID_RESPONSE', '외부 어댑터 서버 URL이 설정되지 않았습니다.');
  }
  return value.trim().replace(/\/+$/, '');
}

function adapterHeaders(): Record<string, string> {
  return {
    Accept: 'application/json',
    [ADAPTER_SDK_HEADER]: SDK_VERSION,
    [ADAPTER_PROTOCOL_HEADER]: ADAPTER_PROTOCOL_VERSION,
  };
}

async function requestAdapterJson<T>(
  context: ProviderContext,
  path: string,
  options?: {
    method?: 'GET' | 'POST';
    query?: Record<string, string | number | boolean | undefined>;
    body?: unknown;
  },
): Promise<T> {
  const baseUrl = resolveAdapterBaseUrl(context);
  const response = await context.http.request<T>({
    url: `${baseUrl}${path}`,
    method: options?.method ?? 'GET',
    headers: adapterHeaders(),
    query: options?.query,
    body: options?.body,
    signal: context.signal,
  });
  if (response.status === 401 || response.status === 403) {
    throw new ProviderError(
      'AUTH_REQUIRED',
      '외부 어댑터 인증이 필요하거나 접근이 거부되었습니다.',
      { status: response.status },
    );
  }
  if (!response.ok) {
    throw new ProviderError(
      'NETWORK_ERROR',
      `외부 어댑터가 오류(${response.status})를 반환했습니다.`,
      { status: response.status, retryable: response.status >= 500 },
    );
  }
  return response.data;
}

function validatePage<T>(
  raw: unknown,
  itemValidator: (item: unknown) => T,
  req: SdkPageRequest,
): SdkPage<T> {
  if (!raw || typeof raw !== 'object') {
    throw new ProviderError('INVALID_RESPONSE', '어댑터 페이지 응답이 올바르지 않습니다.');
  }
  const data = raw as Record<string, unknown>;
  if (!Array.isArray(data.items)) {
    throw new ProviderError('INVALID_RESPONSE', '어댑터 응답에 items 배열이 없습니다.');
  }
  const items = data.items.map(itemValidator);
  const total =
    typeof data.total === 'number' && Number.isFinite(data.total)
      ? data.total
      : req.offset + items.length;
  return {
    items,
    total,
    ...(typeof data.nextCursor === 'string' ? { nextCursor: data.nextCursor } : {}),
    ...(typeof data.hasMore === 'boolean' ? { hasMore: data.hasMore } : {}),
  };
}

export async function handshakeExternalAdapter(
  context: ProviderContext,
): Promise<AdapterHandshakeResponse> {
  const data = await requestAdapterJson<AdapterHandshakeResponse>(context, ADAPTER_PATHS.health);
  if (!data || typeof data !== 'object' || typeof data.sdkVersion !== 'string') {
    throw new ProviderError('INVALID_RESPONSE', '외부 어댑터 핸드셰이크 응답이 올바르지 않습니다.');
  }
  if (data.protocolVersion !== ADAPTER_PROTOCOL_VERSION) {
    throw new ProviderError(
      'INCOMPATIBLE_SDK',
      `지원하지 않는 어댑터 프로토콜 버전입니다: ${String(data.protocolVersion)}`,
    );
  }
  const compat = isSdkVersionCompatible(data.sdkVersion);
  if (!compat.compatible) {
    throw new ProviderError(
      'INCOMPATIBLE_SDK',
      compat.reason ?? '어댑터 SDK 버전이 호환되지 않습니다.',
    );
  }
  return data;
}

export function createExternalAdapterRuntime(manifest: ModuleManifest): ExecutableModuleRuntime {
  const caps = manifest.capabilities;

  return {
    async checkConnection(context): Promise<ConnectionStatus> {
      const handshake = await handshakeExternalAdapter(context);
      return {
        connected: true,
        accountScope: handshake.accountScope ?? resolveAdapterBaseUrl(context),
        label: handshake.name,
        serverVersion: handshake.serverVersion,
      };
    },
    getSongs: caps.songs
      ? async (context, req) => {
          const data = await requestAdapterJson(context, ADAPTER_PATHS.songs, {
            query: { offset: req.offset, limit: req.limit, cursor: req.cursor },
          });
          return validatePage(data, validateSdkSong, req);
        }
      : undefined,
    getAlbums: caps.albums
      ? async (context, req) => {
          const data = await requestAdapterJson(context, ADAPTER_PATHS.albums, {
            query: { offset: req.offset, limit: req.limit, cursor: req.cursor },
          });
          return validatePage(data, validateSdkAlbum, req);
        }
      : undefined,
    getArtists: caps.artists
      ? async (context, req) => {
          const data = await requestAdapterJson(context, ADAPTER_PATHS.artists, {
            query: { offset: req.offset, limit: req.limit, cursor: req.cursor },
          });
          return validatePage(data, validateSdkArtist, req);
        }
      : undefined,
    search: caps.search
      ? async (context, query, req = { offset: 0, limit: 100 }) => {
          const data = await requestAdapterJson(context, ADAPTER_PATHS.search, {
            query: { q: query, offset: req.offset, limit: req.limit, cursor: req.cursor },
          });
          return validatePage(data, validateSdkSong, req);
        }
      : undefined,
    getPlaylists: caps.playlists
      ? async (context, req = { offset: 0, limit: 100 }) => {
          const data = await requestAdapterJson(context, ADAPTER_PATHS.playlists, {
            query: { offset: req.offset, limit: req.limit, cursor: req.cursor },
          });
          return validatePage(data, validateSdkPlaylist, req);
        }
      : undefined,
    getPlaylistSongs: caps.playlists
      ? async (context, playlistId, req = { offset: 0, limit: 100 }) => {
          const data = await requestAdapterJson(
            context,
            ADAPTER_PATHS.playlistSongs(playlistId),
            { query: { offset: req.offset, limit: req.limit, cursor: req.cursor } },
          );
          return validatePage(data, validateSdkSong, req);
        }
      : undefined,
    getPlaybackSource: caps.streaming
      ? async (context, songId) => {
          const data = await requestAdapterJson(context, ADAPTER_PATHS.songPlayback(songId));
          return validateSdkPlaybackSource(data);
        }
      : undefined,
    getArtwork: caps.artwork
      ? async (context, itemId) => {
          const data = await requestAdapterJson<{ uri?: string; headers?: Record<string, string> }>(
            context,
            ADAPTER_PATHS.songArtwork(itemId),
          );
          if (!data || typeof data.uri !== 'string' || !data.uri) {
            return null;
          }
          return { uri: data.uri, headers: data.headers };
        }
      : undefined,
    getDownloadSource: caps.download
      ? async (context, songId) => {
          const data = await requestAdapterJson<{ uri?: string; headers?: Record<string, string>; fileName?: string; mimeType?: string }>(
            context,
            ADAPTER_PATHS.songDownload(songId),
          );
          if (!data || typeof data.uri !== 'string' || !data.uri) {
            throw new ProviderError('INVALID_RESPONSE', '다운로드 URL이 비어 있습니다.');
          }
          return {
            uri: data.uri,
            headers: data.headers,
            fileName: data.fileName,
            mimeType: data.mimeType,
          };
        }
      : undefined,
  };
}
