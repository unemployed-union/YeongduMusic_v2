import type { ProviderCapabilities } from './types';

export const ADAPTER_PROTOCOL_VERSION = '1';
export const ADAPTER_SDK_HEADER = 'X-Yeongdu-SDK-Version';
export const ADAPTER_PROTOCOL_HEADER = 'X-Yeongdu-Adapter-Protocol';

export const ADAPTER_PATHS = {
  manifest: '/ydmodule/v1/manifest',
  capabilities: '/ydmodule/v1/capabilities',
  health: '/ydmodule/v1/health',
  connect: '/ydmodule/v1/connect',
  disconnect: '/ydmodule/v1/disconnect',
  songs: '/ydmodule/v1/songs',
  albums: '/ydmodule/v1/albums',
  artists: '/ydmodule/v1/artists',
  folders: '/ydmodule/v1/folders',
  search: '/ydmodule/v1/search',
  playlists: '/ydmodule/v1/playlists',
  playlistSongs: (playlistId: string) =>
    `/ydmodule/v1/playlists/${encodeURIComponent(playlistId)}/songs`,
  songPlayback: (songId: string) =>
    `/ydmodule/v1/songs/${encodeURIComponent(songId)}/playback`,
  songArtwork: (songId: string) =>
    `/ydmodule/v1/songs/${encodeURIComponent(songId)}/artwork`,
  songDownload: (songId: string) =>
    `/ydmodule/v1/songs/${encodeURIComponent(songId)}/download`,
} as const;

export type AdapterHandshakeResponse = {
  protocolVersion: string;
  sdkVersion: string;
  providerId: string;
  name: string;
  version: string;
  capabilities: ProviderCapabilities;
  accountScope?: string;
  serverVersion?: string;
};

export type AdapterErrorBody = {
  code: string;
  message: string;
  retryable?: boolean;
};
