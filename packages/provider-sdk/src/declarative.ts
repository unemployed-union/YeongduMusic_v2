import type { PlaybackSourceKind } from './types';

export type DeclarativeAuthConfig =
  | { type: 'none' }
  | { type: 'bearer'; tokenSetting: string; scheme?: string }
  | { type: 'basic'; usernameSetting: string; passwordSetting: string }
  | { type: 'api-key'; header: string; valueSetting: string; prefix?: string }
  | { type: 'query-token'; param: string; valueSetting: string };

export type DeclarativeCondition =
  | { path: string; op: 'eq'; value: string | number | boolean | null }
  | { path: string; op: 'neq'; value: string | number | boolean | null }
  | { path: string; op: 'exists'; value: boolean }
  | { path: string; op: 'in'; value: (string | number | boolean)[] }
  | { path: string; op: 'contains'; value: string }
  | { path: string; op: 'gt'; value: number }
  | { path: string; op: 'lt'; value: number };

export type DeclarativeFieldType =
  | 'string'
  | 'number'
  | 'boolean'
  | 'duration-ms'
  | 'duration-sec'
  | 'iso-date'
  | 'url';

export type DeclarativeFieldRule = {
  path?: string;
  fallbackPaths?: string[];
  template?: string;
  default?: string | number | boolean;
  type?: DeclarativeFieldType;
  when?: DeclarativeCondition;
  then?: string | number | boolean;
  else?: string | number | boolean;
};

export type DeclarativeMapping = {
  itemsPath?: string;
  totalPath?: string;
  nextCursorPath?: string;
  hasMorePath?: string;
  filter?: DeclarativeCondition;
  fields: Record<string, DeclarativeFieldRule>;
};

export type DeclarativeRequest = {
  endpoint: string;
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE' | 'HEAD';
  query?: Record<string, string | number | boolean>;
  headers?: Record<string, string>;
  body?: Record<string, unknown>;
  timeoutMs?: number;
  maxRetries?: number;
};

export type DeclarativePagination =
  | { mode: 'none' }
  | { mode: 'offset'; offsetParam: string; limitParam: string; pageSize?: number }
  | { mode: 'page'; pageParam: string; limitParam: string; startPage?: number; pageSize?: number }
  | { mode: 'cursor'; cursorParam: string; limitParam?: string; nextCursorPath: string; pageSize?: number };

export type DeclarativeWorkflowStep = {
  id: string;
  request: DeclarativeRequest;
  when?: DeclarativeCondition;
  saveAs?: string;
  mergeItemsFrom?: string;
};

export type DeclarativeEndpointSpec = {
  request?: DeclarativeRequest;
  workflow?: DeclarativeWorkflowStep[];
  pagination?: DeclarativePagination;
  response?: DeclarativeMapping;
  playbackKind?: PlaybackSourceKind;
  staticPlaybackTemplate?: string;
};

export type DeclarativeProviderSpec = {
  schemaVersion: 1;
  baseUrlSetting?: string;
  baseUrl?: string;
  defaultHeaders?: Record<string, string>;
  timeoutMs?: number;
  maxRetries?: number;
  auth?: DeclarativeAuthConfig;
  endpoints: {
    health?: DeclarativeEndpointSpec;
    songs?: DeclarativeEndpointSpec;
    albums?: DeclarativeEndpointSpec;
    artists?: DeclarativeEndpointSpec;
    folders?: DeclarativeEndpointSpec;
    search?: DeclarativeEndpointSpec;
    playlists?: DeclarativeEndpointSpec;
    playlistSongs?: DeclarativeEndpointSpec;
    playback?: DeclarativeEndpointSpec;
    artwork?: DeclarativeEndpointSpec;
    download?: DeclarativeEndpointSpec;
  };
};
