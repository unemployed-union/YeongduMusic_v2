import {
  SDK_VERSION,
  validateSdkAlbum,
  validateSdkArtist,
  validateSdkPlaybackSource,
  validateSdkPlaylist,
  validateSdkSong,
  type AuthAccessor,
  type ModuleLogger,
  type ModulePermissions,
  type ProviderContext,
  type SettingsReader,
} from '@yeongdumusic/provider-sdk';
import { createModuleHttpClient } from './network-guard';
import { createIsolatedModuleStorage } from './module-storage';

export type ModuleLogEntry = {
  level: 'debug' | 'info' | 'warn' | 'error';
  message: string;
  timestamp: number;
};

const MAX_LOG_ENTRIES = 80;
const REDACT_PATTERN = /(bearer\s+|token=|api[_-]?key=|password=)[^\s&]+/gi;

function redact(text: string): string {
  return text.replace(REDACT_PATTERN, '$1[REDACTED]');
}

const instanceControllers = new Map<string, Set<AbortController>>();

export function beginModuleOperation(
  instanceId: string,
  parentSignal?: AbortSignal,
): { controller: AbortController; done(): void } {
  const controller = new AbortController();
  let set = instanceControllers.get(instanceId);
  if (!set) {
    set = new Set();
    instanceControllers.set(instanceId, set);
  }
  set.add(controller);

  const abortFromParent = () => controller.abort();
  parentSignal?.addEventListener('abort', abortFromParent, { once: true });
  if (parentSignal?.aborted) {
    controller.abort();
  }

  return {
    controller,
    done() {
      parentSignal?.removeEventListener('abort', abortFromParent);
      instanceControllers.get(instanceId)?.delete(controller);
    },
  };
}

export function cancelAllModuleOperations(instanceId: string): void {
  const set = instanceControllers.get(instanceId);
  if (!set) {
    return;
  }
  for (const controller of set) {
    controller.abort();
  }
  set.clear();
  instanceControllers.delete(instanceId);
}

export function createModuleLogger(moduleId: string, instanceId: string): {
  logger: ModuleLogger;
  entries(): readonly ModuleLogEntry[];
} {
  const buffer: ModuleLogEntry[] = [];
  const push = (level: ModuleLogEntry['level'], message: string) => {
    if (buffer.length >= MAX_LOG_ENTRIES) {
      buffer.shift();
    }
    buffer.push({
      level,
      message: redact(`[${moduleId}:${instanceId}] ${String(message)}`),
      timestamp: Date.now(),
    });
  };
  return {
    logger: {
      debug: (msg) => push('debug', msg),
      info: (msg) => push('info', msg),
      warn: (msg) => push('warn', msg),
      error: (msg) => push('error', msg),
    },
    entries: () => buffer,
  };
}

export type CreateModuleHostOptions = {
  moduleId: string;
  instanceId: string;
  permissions: ModulePermissions;
  settings: Record<string, string | number | boolean>;
  secretKeys: ReadonlySet<string>;
  accountScope: string;
  approvedServerOrigins?: readonly string[];
  allowHttpForApprovedServer?: boolean;
  injectAuth?: (
    url: URL,
    headers: Record<string, string>,
  ) => { headers: Record<string, string>; query?: Record<string, string> };
  fetchImpl?: typeof fetch;
  signal?: AbortSignal;
  maxRequests?: number;
  maxConcurrent?: number;
};

export function createModuleHost(options: CreateModuleHostOptions): ProviderContext {
  const frozenSettings = Object.freeze({ ...options.settings });
  const settingsReader: SettingsReader = {
    get<T = string | number | boolean | undefined>(key: string): T | undefined {
      return frozenSettings[key] as T | undefined;
    },
    all() {
      return { ...frozenSettings };
    },
    hasSecret(key: string) {
      return options.secretKeys.has(key);
    },
  };

  const authAccessor: AuthAccessor = {
    getSession() {
      return {
        connected: options.permissions.auth === true || options.secretKeys.size > 0,
        accountScope: options.accountScope,
        hasToken: options.secretKeys.size > 0,
      };
    },
    isConfigured() {
      return options.secretKeys.size > 0;
    },
  };

  const http = createModuleHttpClient({
    policy: {
      permissions: options.permissions,
      approvedServerOrigins: options.approvedServerOrigins,
      allowHttpForApprovedServer: options.allowHttpForApprovedServer,
    },
    injectAuth: options.injectAuth,
    fetchImpl: options.fetchImpl,
    signal: options.signal,
    maxRequests: options.maxRequests,
    maxConcurrent: options.maxConcurrent,
  });

  const storage = createIsolatedModuleStorage(
    options.moduleId,
    options.instanceId,
    options.permissions.storage === true,
  );
  const { logger } = createModuleLogger(options.moduleId, options.instanceId);

  return {
    moduleId: options.moduleId,
    instanceId: options.instanceId,
    sdkVersion: SDK_VERSION,
    http,
    settings: settingsReader,
    auth: authAccessor,
    storage,
    logger,
    signal: options.signal,
    validate: {
      song: validateSdkSong,
      album: validateSdkAlbum,
      artist: validateSdkArtist,
      playlist: validateSdkPlaylist,
      playbackSource: validateSdkPlaybackSource,
    },
  };
}
