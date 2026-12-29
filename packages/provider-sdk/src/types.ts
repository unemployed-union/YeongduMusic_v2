export type ModuleType = 'declarative' | 'javascript' | 'external-adapter';

export type PlatformTarget = 'ios' | 'android';

export type ProviderCapabilityKey =
  | 'connect'
  | 'songs'
  | 'albums'
  | 'artists'
  | 'folders'
  | 'search'
  | 'playlists'
  | 'playlistWrite'
  | 'streaming'
  | 'artwork'
  | 'metadataRead'
  | 'metadataWrite'
  | 'download'
  | 'loudness'
  | 'lyrics'
  | 'auth';

export type ProviderCapabilities = Partial<Record<ProviderCapabilityKey, boolean>>;

export type PlaybackSourceKind =
  | 'direct-audio'
  | 'local-file'
  | 'embedded-player'
  | 'external-link';

export type SdkLoudnessInfo = {
  integratedLufs?: number;
  truePeakDb?: number;
  gainDb?: number;
  albumGainDb?: number;
  albumPeak?: number;
};

export type SdkSong = {
  id: string;
  title: string;
  artist: string;
  album: string;
  albumId?: string;
  albumArtist?: string;
  path?: string;
  discNumber?: number;
  trackNumber?: number;
  year?: number;
  duration: number;
  audioCodec?: string;
  lossless?: boolean;
  artworkUrl?: string;
  loudness?: SdkLoudnessInfo;
  playbackKind?: PlaybackSourceKind;
  extra?: Record<string, unknown>;
};

export type SdkAlbum = {
  id: string;
  title: string;
  artist: string;
  year?: number;
  artworkUrl?: string;
  songCount?: number;
};

export type SdkArtist = {
  id: string;
  name: string;
  albumCount?: number;
  artworkUrl?: string;
};

export type SdkFolder = {
  id: string;
  name: string;
  path: string;
  parentPath?: string;
  itemCount?: number;
};

export type SdkPlaylist = {
  id: string;
  name: string;
  description?: string;
  songCount?: number;
  readOnly?: boolean;
  artworkUrl?: string;
};

export type SdkPage<T> = {
  items: T[];
  total: number;
  nextCursor?: string;
  hasMore?: boolean;
  stale?: boolean;
};

export type SdkPageRequest = {
  offset: number;
  limit: number;
  cursor?: string;
  folderPath?: string;
  signal?: AbortSignal;
};

export type SdkPlaybackSource = {
  kind: PlaybackSourceKind;
  uri?: string;
  embedUrl?: string;
  externalUrl?: string;
  headers?: Record<string, string>;
  mimeType?: string;
  lossless?: boolean;
  positionOffset?: number;
  seekMode?: 'native' | 'reload';
  reloadOnError?: boolean;
  expiresAt?: number;
};

export type SdkDownloadSource = {
  uri: string;
  headers?: Record<string, string>;
  fileName?: string;
  mimeType?: string;
};

export type SdkArtworkSource = {
  uri: string;
  headers?: Record<string, string>;
  mimeType?: string;
};

export type SdkMetadataPatch = {
  title?: string;
  artist?: string;
  album?: string;
  albumArtist?: string;
  year?: number;
  trackNumber?: number;
  discNumber?: number;
};

export type ConnectionStatus = {
  connected: boolean;
  accountScope?: string;
  label?: string;
  message?: string;
  serverVersion?: string;
};

export type SettingFieldType =
  | 'string'
  | 'number'
  | 'boolean'
  | 'url'
  | 'password'
  | 'select'
  | 'oauth'
  | 'file';

export type SettingSelectOption = {
  label: string;
  value: string;
};

export type SettingFieldSchema = {
  key: string;
  label: string;
  type: SettingFieldType;
  description?: string;
  placeholder?: string;
  required?: boolean;
  secret?: boolean;
  default?: string | number | boolean;
  options?: SettingSelectOption[];
  min?: number;
  max?: number;
};

export type NetworkPermission = {
  allowedHosts?: string[];
  allowLocalNetwork?: boolean;
  allowHttp?: boolean;
};

export type ModulePermissions = {
  network?: NetworkPermission;
  auth?: boolean;
  storage?: boolean;
  libraryRead?: boolean;
  playback?: boolean;
  download?: boolean;
  filePicker?: boolean;
};

export type ModuleSignature = {
  algorithm: 'ed25519' | 'sha256-rsa';
  keyId: string;
  signature: string;
  signedAt?: string;
};

export type ModuleManifest = {
  id: string;
  name: string;
  description: string;
  author: string;
  version: string;
  sdkVersion: string;
  type: ModuleType;
  entry: string;
  icon?: string;
  capabilities: ProviderCapabilities;
  permissions: ModulePermissions;
  settings: SettingFieldSchema[];
  supportedPlatforms: PlatformTarget[];
  homepage?: string;
  repository?: string;
  license?: string;
  signature?: ModuleSignature;
};

export type ProviderErrorCode =
  | 'INVALID_MANIFEST'
  | 'INCOMPATIBLE_SDK'
  | 'PERMISSION_DENIED'
  | 'AUTH_REQUIRED'
  | 'NETWORK_ERROR'
  | 'TIMEOUT'
  | 'CANCELLED'
  | 'NOT_SUPPORTED'
  | 'INVALID_RESPONSE'
  | 'STORAGE_LIMIT'
  | 'RESOURCE_LIMIT'
  | 'RUNTIME_ERROR'
  | 'NOT_FOUND';

export class ProviderError extends Error {
  readonly code: ProviderErrorCode;
  readonly status?: number;
  readonly retryable: boolean;

  constructor(
    code: ProviderErrorCode,
    message: string,
    options?: { status?: number; retryable?: boolean },
  ) {
    super(message);
    this.name = 'ProviderError';
    this.code = code;
    this.status = options?.status;
    this.retryable = options?.retryable ?? false;
  }
}

export type HttpRequestOptions = {
  url: string;
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE' | 'HEAD';
  headers?: Record<string, string>;
  query?: Record<string, string | number | boolean | undefined>;
  body?: unknown;
  timeoutMs?: number;
  maxRetries?: number;
  responseType?: 'json' | 'text';
  signal?: AbortSignal;
};

export type HttpResponse<T = unknown> = {
  ok: boolean;
  status: number;
  url: string;
  headers: Record<string, string>;
  data: T;
  text: string;
};

export interface HttpClient {
  request<T = unknown>(options: HttpRequestOptions): Promise<HttpResponse<T>>;
}

export interface SettingsReader {
  get<T = string | number | boolean | undefined>(key: string): T | undefined;
  all(): Record<string, string | number | boolean>;
  hasSecret(key: string): boolean;
}

export type AuthSessionInfo = {
  connected: boolean;
  accountScope: string;
  hasToken: boolean;
  label?: string;
};

export interface AuthAccessor {
  getSession(): AuthSessionInfo;
  isConfigured(): boolean;
}

export interface ModuleStorage {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
  remove(key: string): Promise<void>;
  keys(): Promise<string[]>;
}

export interface ModuleLogger {
  debug(message: string, detail?: Record<string, unknown>): void;
  info(message: string, detail?: Record<string, unknown>): void;
  warn(message: string, detail?: Record<string, unknown>): void;
  error(message: string, detail?: Record<string, unknown>): void;
}

export interface ProviderValidators {
  song(value: unknown): SdkSong;
  album(value: unknown): SdkAlbum;
  artist(value: unknown): SdkArtist;
  playlist(value: unknown): SdkPlaylist;
  playbackSource(value: unknown): SdkPlaybackSource;
}

export type ProviderContext = {
  readonly moduleId: string;
  readonly instanceId: string;
  readonly sdkVersion: string;
  readonly http: HttpClient;
  readonly settings: SettingsReader;
  readonly auth: AuthAccessor;
  readonly storage: ModuleStorage;
  readonly logger: ModuleLogger;
  readonly signal?: AbortSignal;
  readonly validate: ProviderValidators;
};

export type MusicProviderDefinition = {
  id: string;
  name: string;
  version: string;
  capabilities: ProviderCapabilities;
  connect?: (context: ProviderContext) => Promise<ConnectionStatus>;
  disconnect?: (context: ProviderContext) => Promise<void>;
  checkConnection?: (context: ProviderContext) => Promise<ConnectionStatus>;
  getSongs?: (context: ProviderContext, options: SdkPageRequest) => Promise<SdkPage<SdkSong>>;
  getAlbums?: (context: ProviderContext, options: SdkPageRequest) => Promise<SdkPage<SdkAlbum>>;
  getArtists?: (context: ProviderContext, options: SdkPageRequest) => Promise<SdkPage<SdkArtist>>;
  getFolders?: (
    context: ProviderContext,
    path?: string,
    options?: SdkPageRequest,
  ) => Promise<SdkPage<SdkFolder>>;
  search?: (
    context: ProviderContext,
    query: string,
    options?: SdkPageRequest,
  ) => Promise<SdkPage<SdkSong>>;
  getPlaylists?: (
    context: ProviderContext,
    options?: SdkPageRequest,
  ) => Promise<SdkPage<SdkPlaylist>>;
  getPlaylistSongs?: (
    context: ProviderContext,
    playlistId: string,
    options?: SdkPageRequest,
  ) => Promise<SdkPage<SdkSong>>;
  createPlaylist?: (
    context: ProviderContext,
    name: string,
    songIds?: string[],
  ) => Promise<SdkPlaylist>;
  getPlaybackSource?: (context: ProviderContext, songId: string) => Promise<SdkPlaybackSource>;
  getArtwork?: (context: ProviderContext, itemId: string) => Promise<SdkArtworkSource | null>;
  getMetadata?: (context: ProviderContext, songId: string) => Promise<SdkSong>;
  updateMetadata?: (
    context: ProviderContext,
    songId: string,
    patch: SdkMetadataPatch,
  ) => Promise<SdkSong>;
  getDownloadSource?: (context: ProviderContext, songId: string) => Promise<SdkDownloadSource>;
  getLoudness?: (context: ProviderContext, songId: string) => Promise<SdkLoudnessInfo | null>;
};
