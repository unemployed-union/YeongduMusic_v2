import { create } from 'zustand';
import { Platform } from 'react-native';
import {
  ProviderError,
  summarizePermissionChanges,
  validateSettingValues,
  type DeclarativeProviderSpec,
  type ModuleManifest,
  type ModulePermissions,
  type PlatformTarget,
  type SdkPlaybackSource,
  type SdkSong,
} from '@yeongdumusic/provider-sdk';
import type {
  DynamicProviderId,
  MusicEntityRef,
  PlaybackSource,
  ServerPlaylist,
  Song,
} from '@/types/music';
import {
  memoSnapshot,
  storedPage,
  type MusicProvider,
} from '@/services/music-providers/contracts';
import {
  registerMusicProvider,
  unregisterMusicProvider,
} from '@/services/music-providers/registry';
import { reuseLibraryItems } from '@/services/music-providers/library-policy';
import { readPreference, writePreference } from '@/services/preferences/storage';
import { createSerialQueue } from '@/services/async/serial-queue';
import {
  buildDeclarativeAuthInjector,
  collectDeclarativeAll,
  createDeclarativeProviderRuntime,
  type ExecutableModuleRuntime,
} from './declarative-runtime';
import {
  createJsModuleRuntime,
  getActiveIsolatedJsRuntime,
  getPlatformModulePolicy,
  type IsolatedJsRuntime,
} from './js-runtime';
import { createExternalAdapterRuntime } from './external-adapter-runtime';
import {
  beginModuleOperation,
  cancelAllModuleOperations,
  createModuleHost,
} from './module-host';
import {
  createIsolatedModuleStorage,
  deleteModuleSecret,
  readModuleSecret,
  writeModuleSecret,
} from './module-storage';
import {
  verifyModulePackageBytes,
  verifySingleJsonModuleText,
  type ModuleSignatureStatus,
  type VerifiedModulePackage,
} from './package-validator';

const STORAGE_KEY_REGISTRY = 'ydmod:registry:v1';

export type InstalledModuleRecord = {
  manifest: ModuleManifest;
  declarativeSpec?: DeclarativeProviderSpec;
  entryCode?: string;
  sha256: string;
  sourceOrigin: string;
  format: 'ydmodule' | 'json';
  signatureStatus: ModuleSignatureStatus;
  grantedPermissions: ModulePermissions;
  enabled: boolean;
  installedAt: number;
  updatedAt: number;
  previousVersion?: {
    manifest: ModuleManifest;
    declarativeSpec?: DeclarativeProviderSpec;
    entryCode?: string;
    sha256: string;
    grantedPermissions: ModulePermissions;
    signatureStatus: ModuleSignatureStatus;
  };
};

export type ModuleInstanceRecord = {
  instanceId: string;
  moduleId: string;
  name: string;
  settings: Record<string, string | number | boolean>;
  secretKeys: string[];
  allowHttpForApprovedServer: boolean;
  enabled: boolean;
  createdAt: number;
  updatedAt: number;
};

type InstanceRuntimeState = {
  connected: boolean;
  accountScope: string;
  generation: number;
  songs: Song[];
  loading: boolean;
  error: string | null;
  stale: boolean;
  validatedAt: number;
};

type PersistedRegistry = {
  version: 1;
  modules: InstalledModuleRecord[];
  instances: ModuleInstanceRecord[];
};

export type ModuleInspectionResult = {
  pkg: VerifiedModulePackage;
  existing?: InstalledModuleRecord;
  permissionDiff: { changed: boolean; added: string[] };
  platformSupported: boolean;
  platformReason?: string;
};

type ModuleStoreState = {
  ready: boolean;
  loading: boolean;
  error: string | null;
  modules: Record<string, InstalledModuleRecord>;
  instances: Record<string, ModuleInstanceRecord>;
  runtimeStates: Record<string, InstanceRuntimeState>;
  bootstrap(): Promise<void>;
  inspectPackageBytes(bytes: Uint8Array, sourceOrigin: string): ModuleInspectionResult;
  inspectJsonModuleText(rawText: string, sourceOrigin: string): ModuleInspectionResult;
  inspectPackageUrl(httpsUrl: string): Promise<ModuleInspectionResult>;
  installModule(
    pkg: VerifiedModulePackage,
    approvedPermissions: ModulePermissions,
    options?: { runtimeOverride?: IsolatedJsRuntime },
  ): Promise<InstalledModuleRecord>;
  rollbackModule(moduleId: string): Promise<void>;
  setModuleEnabled(moduleId: string, enabled: boolean): Promise<void>;
  uninstallModule(moduleId: string, options?: { purgeStorage?: boolean }): Promise<void>;
  createInstance(input: {
    moduleId: string;
    name: string;
    settings: Record<string, string | number | boolean>;
    secrets?: Record<string, string>;
    allowHttpForApprovedServer?: boolean;
  }): Promise<ModuleInstanceRecord>;
  updateInstance(
    instanceId: string,
    patch: {
      name?: string;
      settings?: Record<string, string | number | boolean>;
      secrets?: Record<string, string>;
      allowHttpForApprovedServer?: boolean;
      enabled?: boolean;
    },
  ): Promise<ModuleInstanceRecord>;
  removeInstance(instanceId: string): Promise<void>;
  testInstanceConnection(instanceId: string): Promise<string>;
  refreshInstance(instanceId: string, signal?: AbortSignal): Promise<void>;
};

const persistenceQueue = createSerialQueue();
const instanceListeners = new Map<string, Set<() => void>>();
const runtimeInstances = new Map<string, ExecutableModuleRuntime>();
const injectedRuntimes = new Map<string, IsolatedJsRuntime>();
const customFetchByTest: { fetchImpl?: typeof fetch } = {};

export function setModuleFetchForTesting(fetchImpl: typeof fetch | undefined): void {
  customFetchByTest.fetchImpl = fetchImpl;
}

function currentPlatformTarget(): PlatformTarget | 'web' {
  if (Platform.OS === 'ios') {
    return 'ios';
  }
  if (Platform.OS === 'android') {
    return 'android';
  }
  return 'web';
}

function notifyInstance(instanceId: string): void {
  const listeners = instanceListeners.get(instanceId);
  if (!listeners) {
    return;
  }
  for (const listener of listeners) {
    listener();
  }
}

function emptyRuntimeState(): InstanceRuntimeState {
  return {
    connected: false,
    accountScope: 'default',
    generation: 1,
    songs: [],
    loading: false,
    error: null,
    stale: false,
    validatedAt: 0,
  };
}

function providerIdForInstance(instanceId: string): DynamicProviderId {
  return `module:${instanceId}`;
}

function stableSongId(moduleId: string, accountScope: string, remoteId: string): string {
  return `mod:${moduleId}:${accountScope}:${remoteId}`;
}

function mapSdkSongToSong(
  sdkSong: SdkSong,
  moduleId: string,
  instanceId: string,
  accountScope: string,
): Song {
  const providerId = providerIdForInstance(instanceId);
  const ref: MusicEntityRef = {
    providerId,
    accountScope,
    remoteId: sdkSong.id,
  };
  return {
    id: stableSongId(moduleId, accountScope, sdkSong.id),
    source: providerId,
    ref,
    title: sdkSong.title,
    artist: sdkSong.artist,
    album: sdkSong.album,
    ...(sdkSong.albumId ? { albumId: `mod-album:${moduleId}:${accountScope}:${sdkSong.albumId}` } : {}),
    ...(sdkSong.albumArtist ? { albumArtist: sdkSong.albumArtist } : {}),
    ...(sdkSong.path ? { path: sdkSong.path } : {}),
    ...(sdkSong.discNumber !== undefined ? { discNumber: sdkSong.discNumber } : {}),
    ...(sdkSong.trackNumber !== undefined ? { trackNumber: sdkSong.trackNumber } : {}),
    ...(sdkSong.year !== undefined ? { year: sdkSong.year } : {}),
    duration: sdkSong.duration,
    ...(sdkSong.audioCodec ? { audioCodec: sdkSong.audioCodec } : {}),
    ...(sdkSong.lossless !== undefined ? { lossless: sdkSong.lossless } : {}),
    ...(sdkSong.artworkUrl ? { artworkUrl: sdkSong.artworkUrl } : {}),
    ...(sdkSong.playbackKind ? { playbackKind: sdkSong.playbackKind } : {}),
  };
}

function approvedOriginsFromInstance(
  module: InstalledModuleRecord,
  instance: ModuleInstanceRecord,
): string[] {
  const origins = new Set<string>();
  const urlKeys: string[] = [];
  if (module.declarativeSpec?.baseUrlSetting) {
    urlKeys.push(module.declarativeSpec.baseUrlSetting);
  }
  for (const field of module.manifest.settings) {
    if (field.type === 'url') {
      urlKeys.push(field.key);
    }
  }
  for (const key of urlKeys) {
    const raw = instance.settings[key];
    if (typeof raw === 'string' && raw.trim()) {
      try {
        origins.add(new URL(raw.trim()).origin);
      } catch {
        // Ignore malformed URL until validation catches it.
      }
    }
  }
  if (module.declarativeSpec?.baseUrl) {
    try {
      origins.add(new URL(module.declarativeSpec.baseUrl).origin);
    } catch {
      // Ignore invalid static baseUrl.
    }
  }
  return [...origins];
}

function buildRuntimeForModule(
  record: InstalledModuleRecord,
  runtimeOverride?: IsolatedJsRuntime,
): ExecutableModuleRuntime {
  if (record.manifest.type === 'declarative') {
    if (!record.declarativeSpec) {
      throw new ProviderError('INVALID_MANIFEST', '선언형 provider 정의가 없습니다.');
    }
    return createDeclarativeProviderRuntime(record.declarativeSpec);
  }
  if (record.manifest.type === 'external-adapter') {
    return createExternalAdapterRuntime(record.manifest);
  }
  if (!record.entryCode) {
    throw new ProviderError('INVALID_MANIFEST', 'JavaScript 엔트리 코드가 없습니다.');
  }
  const engine =
    runtimeOverride ??
    injectedRuntimes.get(record.manifest.id) ??
    getActiveIsolatedJsRuntime() ??
    undefined;
  return createJsModuleRuntime(record.manifest, record.entryCode, engine);
}

async function loadSecretsForInstance(
  instance: ModuleInstanceRecord,
): Promise<Record<string, string>> {
  const secrets: Record<string, string> = {};
  for (const key of instance.secretKeys) {
    const value = await readModuleSecret(instance.moduleId, instance.instanceId, key).catch(
      () => null,
    );
    if (value !== null) {
      secrets[key] = value;
    }
  }
  return secrets;
}

async function buildHostContext(
  record: InstalledModuleRecord,
  instance: ModuleInstanceRecord,
  signal: AbortSignal,
) {
  const secrets = await loadSecretsForInstance(instance);
  const injectAuth = record.declarativeSpec
    ? buildDeclarativeAuthInjector(record.declarativeSpec, secrets, instance.settings)
    : undefined;
  const currentRuntime = useModuleStore.getState().runtimeStates[instance.instanceId];
  return createModuleHost({
    moduleId: record.manifest.id,
    instanceId: instance.instanceId,
    permissions: record.grantedPermissions,
    settings: instance.settings,
    secretKeys: new Set(Object.keys(secrets)),
    accountScope: currentRuntime?.accountScope ?? instance.instanceId,
    approvedServerOrigins: approvedOriginsFromInstance(record, instance),
    allowHttpForApprovedServer: instance.allowHttpForApprovedServer,
    injectAuth,
    fetchImpl: customFetchByTest.fetchImpl,
    signal,
  });
}

function createDynamicMusicProvider(instanceId: string): MusicProvider {
  const id = providerIdForInstance(instanceId);

  const readRecord = () => {
    const state = useModuleStore.getState();
    const instance = state.instances[instanceId];
    const module = instance ? state.modules[instance.moduleId] : undefined;
    const runtime = state.runtimeStates[instanceId] ?? emptyRuntimeState();
    return { instance, module, runtime };
  };

  const getRuntime = (module: InstalledModuleRecord): ExecutableModuleRuntime => {
    const key = `${module.manifest.id}@${module.manifest.version}`;
    const existing = runtimeInstances.get(key);
    if (existing) {
      return existing;
    }
    const created = buildRuntimeForModule(module);
    runtimeInstances.set(key, created);
    return created;
  };

  const initial = readRecord();
  const displayName = initial.instance?.name ?? initial.module?.manifest.name ?? id;

  return {
    id,
    name: displayName,
    catalog: 'stored',
    playbackRecovery: 'reload',
    getState: memoSnapshot(() => {
      const { instance, module, runtime } = readRecord();
      const active = Boolean(instance?.enabled && module?.enabled);
      return {
        ready: useModuleStore.getState().ready && active,
        connected: active && runtime.connected,
        selectable: active,
        scope: runtime.accountScope,
        generation: runtime.generation,
        selection: module ? `${module.manifest.id}@${module.manifest.version}` : null,
        songs: runtime.songs,
        loading: runtime.loading,
        error: runtime.error,
        stale: runtime.stale,
        validatedAt: runtime.validatedAt || undefined,
      };
    }),
    subscribe: (listener) => {
      let set = instanceListeners.get(instanceId);
      if (!set) {
        set = new Set();
        instanceListeners.set(instanceId, set);
      }
      set.add(listener);
      return () => {
        instanceListeners.get(instanceId)?.delete(listener);
      };
    },
    bootstrap: async () => {
      await useModuleStore.getState().bootstrap();
    },
    songs: async (page) => {
      const { runtime } = readRecord();
      return {
        ...storedPage(runtime.songs, page),
        stale: runtime.stale,
      };
    },
    refresh: (signal) => useModuleStore.getState().refreshInstance(instanceId, signal),
    cancelLibrary: () => cancelAllModuleOperations(instanceId),
    cache: {
      restore: (songs, stale) => {
        const current = useModuleStore.getState().runtimeStates[instanceId] ?? emptyRuntimeState();
        const valid = songs.filter((song) => song.source === id);
        useModuleStore.setState((state) => ({
          runtimeStates: {
            ...state.runtimeStates,
            [instanceId]: {
              ...current,
              songs: reuseLibraryItems(current.songs, valid),
              stale,
              connected: true,
            },
          },
        }));
        notifyInstance(instanceId);
      },
      fail: (error) => {
        const current = useModuleStore.getState().runtimeStates[instanceId] ?? emptyRuntimeState();
        useModuleStore.setState((state) => ({
          runtimeStates: {
            ...state.runtimeStates,
            [instanceId]: { ...current, error, stale: true },
          },
        }));
        notifyInstance(instanceId);
      },
    },
    streamSource: async (song, options = {}): Promise<PlaybackSource> => {
      const { instance, module } = readRecord();
      if (!instance || !module || !instance.enabled || !module.enabled) {
        throw new ProviderError('NOT_FOUND', '이 음악 모듈이 비활성화되었거나 제거되었습니다.');
      }
      if (!module.grantedPermissions.playback) {
        throw new ProviderError('PERMISSION_DENIED', '이 모듈에는 재생 권한이 없습니다.');
      }
      const remoteId = song.ref?.remoteId;
      if (!remoteId) {
        throw new ProviderError('INVALID_RESPONSE', '곡 참조(remoteId)가 없습니다.');
      }
      const op = beginModuleOperation(instanceId, options.signal);
      try {
        const context = await buildHostContext(module, instance, op.controller.signal);
        const runtime = getRuntime(module);
        if (!runtime.getPlaybackSource) {
          throw new ProviderError('NOT_SUPPORTED', '이 모듈은 재생 소스 조회를 지원하지 않습니다.');
        }
        const source: SdkPlaybackSource = await runtime.getPlaybackSource(context, remoteId);
        return {
          kind: source.kind,
          uri: source.uri,
          embedUrl: source.embedUrl,
          externalUrl: source.externalUrl,
          headers: source.headers,
          lossless: source.lossless,
          positionOffset: source.positionOffset,
          seekMode: source.seekMode,
          reloadOnError: source.reloadOnError,
        };
      } finally {
        op.done();
      }
    },
    entityRef: (song) => {
      if (!song.ref || song.ref.providerId !== id) {
        throw new ProviderError('INVALID_RESPONSE', '모듈 곡 참조가 올바르지 않습니다.');
      }
      return song.ref;
    },
    restore: (song) => {
      const { instance, module } = readRecord();
      if (!instance || !module || !instance.enabled || !module.enabled) {
        return null;
      }
      if (song.source !== id || !song.ref?.remoteId) {
        return null;
      }
      return song;
    },
    ...(initial.module?.manifest.capabilities.playlists
      ? {
          playlists: {
            list: async (signal?: AbortSignal): Promise<ServerPlaylist[]> => {
              const { instance, module, runtime } = readRecord();
              if (!instance || !module || !instance.enabled || !module.enabled) {
                return [];
              }
              const op = beginModuleOperation(instanceId, signal);
              try {
                const context = await buildHostContext(module, instance, op.controller.signal);
                const exec = getRuntime(module);
                if (!exec.getPlaylists) {
                  return [];
                }
                const page = await exec.getPlaylists(context, {
                  offset: 0,
                  limit: 100,
                  signal: op.controller.signal,
                });
                return page.items.map((item) => ({
                  id: item.id,
                  name: item.name,
                  songCount: item.songCount,
                  ref: {
                    providerId: id,
                    accountScope: runtime.accountScope,
                    remoteId: item.id,
                  },
                }));
              } finally {
                op.done();
              }
            },
            songs: async (playlist: ServerPlaylist, signal?: AbortSignal): Promise<Song[]> => {
              const { instance, module, runtime } = readRecord();
              if (!instance || !module || !instance.enabled || !module.enabled) {
                return [];
              }
              const op = beginModuleOperation(instanceId, signal);
              try {
                const context = await buildHostContext(module, instance, op.controller.signal);
                const exec = getRuntime(module);
                if (!exec.getPlaylistSongs) {
                  return [];
                }
                const page = await exec.getPlaylistSongs(context, playlist.ref.remoteId, {
                  offset: 0,
                  limit: 200,
                  signal: op.controller.signal,
                });
                return page.items.map((song) =>
                  mapSdkSongToSong(song, module.manifest.id, instanceId, runtime.accountScope),
                );
              } finally {
                op.done();
              }
            },
          },
        }
      : {}),
    ...(initial.module?.manifest.capabilities.download && initial.module.grantedPermissions.download
      ? {
          download: {
            source: async (song: Song, options = {}) => {
              const { instance, module } = readRecord();
              if (!instance || !module) {
                throw new ProviderError('NOT_FOUND', '모듈을 찾을 수 없습니다.');
              }
              const op = beginModuleOperation(instanceId, options.signal);
              try {
                const context = await buildHostContext(module, instance, op.controller.signal);
                const exec = getRuntime(module);
                if (!exec.getDownloadSource || !song.ref?.remoteId) {
                  throw new ProviderError('NOT_SUPPORTED', '이 모듈은 다운로드를 지원하지 않습니다.');
                }
                const result = await exec.getDownloadSource(context, song.ref.remoteId);
                return { uri: result.uri, headers: result.headers };
              } finally {
                op.done();
              }
            },
          },
        }
      : {}),
  };
}

function registerInstanceInGlobalRegistry(instanceId: string): void {
  const provider = createDynamicMusicProvider(instanceId);
  registerMusicProvider(provider);
}

function unregisterInstanceFromGlobalRegistry(instanceId: string): void {
  cancelAllModuleOperations(instanceId);
  unregisterMusicProvider(providerIdForInstance(instanceId));
}

async function persistRegistry(
  modules: Record<string, InstalledModuleRecord>,
  instances: Record<string, ModuleInstanceRecord>,
): Promise<void> {
  const payload: PersistedRegistry = {
    version: 1,
    modules: Object.values(modules),
    instances: Object.values(instances),
  };
  await persistenceQueue.run(() =>
    writePreference(STORAGE_KEY_REGISTRY, JSON.stringify(payload)),
  );
}

function inspectWithCurrentState(
  pkg: VerifiedModulePackage,
  state: ModuleStoreState,
): ModuleInspectionResult {
  const existing = state.modules[pkg.manifest.id];
  const permissionDiff = summarizePermissionChanges(
    existing?.grantedPermissions,
    pkg.manifest.permissions,
  );
  const policy = getPlatformModulePolicy(currentPlatformTarget());
  const typePolicy = policy[pkg.manifest.type];
  const listedPlatform =
    currentPlatformTarget() === 'web' ||
    pkg.manifest.supportedPlatforms.includes(currentPlatformTarget() as PlatformTarget);

  return {
    pkg,
    existing,
    permissionDiff,
    platformSupported: listedPlatform && typePolicy.supported,
    platformReason: !listedPlatform
      ? '현재 플랫폼은 이 모듈의 supportedPlatforms에 포함되어 있지 않습니다.'
      : typePolicy.reason,
  };
}

export const useModuleStore = create<ModuleStoreState>((set, get) => ({
  ready: false,
  loading: false,
  error: null,
  modules: {},
  instances: {},
  runtimeStates: {},

  async bootstrap() {
    if (get().ready || get().loading) {
      return;
    }
    set({ loading: true, error: null });
    try {
      const raw = await readPreference(STORAGE_KEY_REGISTRY);
      const modules: Record<string, InstalledModuleRecord> = {};
      const instances: Record<string, ModuleInstanceRecord> = {};
      const runtimeStates: Record<string, InstanceRuntimeState> = {};

      if (raw) {
        const parsed = JSON.parse(raw) as PersistedRegistry;
        if (parsed && parsed.version === 1 && Array.isArray(parsed.modules)) {
          for (const mod of parsed.modules) {
            if (mod?.manifest?.id) {
              modules[mod.manifest.id] = mod;
            }
          }
          for (const inst of parsed.instances ?? []) {
            if (inst?.instanceId && modules[inst.moduleId]) {
              instances[inst.instanceId] = inst;
              runtimeStates[inst.instanceId] = {
                ...emptyRuntimeState(),
                connected: inst.enabled && modules[inst.moduleId].enabled,
                accountScope: inst.instanceId,
              };
            }
          }
        }
      }

      set({ ready: true, loading: false, modules, instances, runtimeStates });

      for (const inst of Object.values(instances)) {
        const mod = modules[inst.moduleId];
        if (inst.enabled && mod?.enabled) {
          try {
            registerInstanceInGlobalRegistry(inst.instanceId);
          } catch {
            // Isolate individual corrupt/incompatible module from the rest of the app.
          }
        }
      }
    } catch (cause) {
      set({
        ready: true,
        loading: false,
        error: cause instanceof Error ? cause.message : '모듈 정보를 불러오지 못했습니다.',
      });
    }
  },

  inspectPackageBytes(bytes, sourceOrigin) {
    const pkg = verifyModulePackageBytes(bytes, sourceOrigin);
    return inspectWithCurrentState(pkg, get());
  },

  inspectJsonModuleText(rawText, sourceOrigin) {
    const pkg = verifySingleJsonModuleText(rawText, sourceOrigin);
    return inspectWithCurrentState(pkg, get());
  },

  async inspectPackageUrl(httpsUrl) {
    let parsed: URL;
    try {
      parsed = new URL(httpsUrl.trim());
    } catch {
      throw new ProviderError('INVALID_RESPONSE', '올바른 URL을 입력해 주세요.');
    }
    if (parsed.protocol !== 'https:') {
      throw new ProviderError('PERMISSION_DENIED', '원격 모듈 가져오기는 HTTPS URL만 지원합니다.');
    }
    const fetchFn = customFetchByTest.fetchImpl ?? fetch;
    const response = await fetchFn(parsed.toString(), { method: 'GET' });
    if (!response.ok) {
      throw new ProviderError(
        'NETWORK_ERROR',
        `모듈 패키지를 다운로드하지 못했습니다 (HTTP ${response.status}).`,
      );
    }
    const contentType = response.headers.get('content-type') ?? '';
    if (contentType.includes('application/json') || parsed.pathname.toLowerCase().endsWith('.json')) {
      const text = await response.text();
      return get().inspectJsonModuleText(text, parsed.toString());
    }
    const buffer = await response.arrayBuffer();
    return get().inspectPackageBytes(new Uint8Array(buffer), parsed.toString());
  },

  async installModule(pkg, approvedPermissions, options) {
    const existing = get().modules[pkg.manifest.id];
    const now = Date.now();

    if (options?.runtimeOverride && pkg.manifest.type === 'javascript') {
      injectedRuntimes.set(pkg.manifest.id, options.runtimeOverride);
    }

    const record: InstalledModuleRecord = {
      manifest: pkg.manifest,
      declarativeSpec: pkg.declarativeSpec,
      entryCode: pkg.entryCode,
      sha256: pkg.sha256,
      sourceOrigin: pkg.sourceOrigin,
      format: pkg.format,
      signatureStatus: pkg.signatureStatus,
      grantedPermissions: approvedPermissions,
      enabled: existing ? existing.enabled : true,
      installedAt: existing ? existing.installedAt : now,
      updatedAt: now,
      ...(existing
        ? {
            previousVersion: {
              manifest: existing.manifest,
              declarativeSpec: existing.declarativeSpec,
              entryCode: existing.entryCode,
              sha256: existing.sha256,
              grantedPermissions: existing.grantedPermissions,
              signatureStatus: existing.signatureStatus,
            },
          }
        : {}),
    };

    // Pre-validate runtime initialization before committing the update (rollback safety).
    const newRuntimeKey = `${record.manifest.id}@${record.manifest.version}`;
    const builtRuntime = buildRuntimeForModule(record, options?.runtimeOverride);

    const nextModules = { ...get().modules, [record.manifest.id]: record };
    await persistRegistry(nextModules, get().instances);

    if (existing) {
      runtimeInstances.get(`${existing.manifest.id}@${existing.manifest.version}`)?.dispose?.();
      runtimeInstances.delete(`${existing.manifest.id}@${existing.manifest.version}`);
    }
    runtimeInstances.set(newRuntimeKey, builtRuntime);

    set({ modules: nextModules });

    for (const inst of Object.values(get().instances)) {
      if (inst.moduleId === record.manifest.id) {
        cancelAllModuleOperations(inst.instanceId);
        const current = get().runtimeStates[inst.instanceId] ?? emptyRuntimeState();
        set((state) => ({
          runtimeStates: {
            ...state.runtimeStates,
            [inst.instanceId]: { ...current, generation: current.generation + 1 },
          },
        }));
        if (record.enabled && inst.enabled) {
          registerInstanceInGlobalRegistry(inst.instanceId);
        }
        notifyInstance(inst.instanceId);
      }
    }

    return record;
  },

  async rollbackModule(moduleId) {
    const current = get().modules[moduleId];
    if (!current?.previousVersion) {
      throw new ProviderError('NOT_FOUND', '복구할 이전 버전 정보가 없습니다.');
    }
    const prev = current.previousVersion;
    const restored: InstalledModuleRecord = {
      ...current,
      manifest: prev.manifest,
      declarativeSpec: prev.declarativeSpec,
      entryCode: prev.entryCode,
      sha256: prev.sha256,
      grantedPermissions: prev.grantedPermissions,
      signatureStatus: prev.signatureStatus,
      updatedAt: Date.now(),
      previousVersion: undefined,
    };
    const nextModules = { ...get().modules, [moduleId]: restored };
    await persistRegistry(nextModules, get().instances);
    runtimeInstances.delete(`${current.manifest.id}@${current.manifest.version}`);
    set({ modules: nextModules });

    for (const inst of Object.values(get().instances)) {
      if (inst.moduleId === moduleId) {
        cancelAllModuleOperations(inst.instanceId);
        if (restored.enabled && inst.enabled) {
          registerInstanceInGlobalRegistry(inst.instanceId);
        }
        notifyInstance(inst.instanceId);
      }
    }
  },

  async setModuleEnabled(moduleId, enabled) {
    const mod = get().modules[moduleId];
    if (!mod) {
      return;
    }
    const updated = { ...mod, enabled, updatedAt: Date.now() };
    const nextModules = { ...get().modules, [moduleId]: updated };
    await persistRegistry(nextModules, get().instances);
    set({ modules: nextModules });

    for (const inst of Object.values(get().instances)) {
      if (inst.moduleId === moduleId) {
        if (enabled && inst.enabled) {
          registerInstanceInGlobalRegistry(inst.instanceId);
        } else {
          unregisterInstanceFromGlobalRegistry(inst.instanceId);
        }
        notifyInstance(inst.instanceId);
      }
    }
  },

  async uninstallModule(moduleId, options) {
    const mod = get().modules[moduleId];
    if (!mod) {
      return;
    }
    const nextModules = { ...get().modules };
    delete nextModules[moduleId];

    const nextInstances = { ...get().instances };
    const removedInstanceIds: string[] = [];
    for (const inst of Object.values(get().instances)) {
      if (inst.moduleId === moduleId) {
        removedInstanceIds.push(inst.instanceId);
        delete nextInstances[inst.instanceId];
      }
    }

    await persistRegistry(nextModules, nextInstances);

    for (const instanceId of removedInstanceIds) {
      unregisterInstanceFromGlobalRegistry(instanceId);
      const inst = get().instances[instanceId];
      if (options?.purgeStorage) {
        const storage = createIsolatedModuleStorage(moduleId, instanceId, true);
        await storage.clear().catch(() => {});
      }
      if (inst) {
        for (const secretKey of inst.secretKeys) {
          await deleteModuleSecret(moduleId, instanceId, secretKey).catch(() => {});
        }
      }
    }

    runtimeInstances.get(`${mod.manifest.id}@${mod.manifest.version}`)?.dispose?.();
    runtimeInstances.delete(`${mod.manifest.id}@${mod.manifest.version}`);
    injectedRuntimes.delete(moduleId);

    set({ modules: nextModules, instances: nextInstances });
  },

  async createInstance(input) {
    const mod = get().modules[input.moduleId];
    if (!mod) {
      throw new ProviderError('NOT_FOUND', '설치된 모듈을 찾을 수 없습니다.');
    }
    const secretKeys = Object.entries(input.secrets ?? {})
      .filter(([, value]) => typeof value === 'string' && value.length > 0)
      .map(([key]) => key);
    const validation = validateSettingValues(
      mod.manifest.settings,
      input.settings,
      new Set(secretKeys),
    );
    if (!validation.valid) {
      throw new ProviderError('INVALID_MANIFEST', Object.values(validation.errors)[0]);
    }

    const instanceId = `${input.moduleId.replace(/[^a-z0-9_-]/g, '_')}-${Date.now().toString(36)}`;
    const now = Date.now();
    const record: ModuleInstanceRecord = {
      instanceId,
      moduleId: input.moduleId,
      name: input.name.trim() || mod.manifest.name,
      settings: { ...input.settings },
      secretKeys,
      allowHttpForApprovedServer: Boolean(input.allowHttpForApprovedServer),
      enabled: true,
      createdAt: now,
      updatedAt: now,
    };

    for (const [key, value] of Object.entries(input.secrets ?? {})) {
      if (value) {
        await writeModuleSecret(input.moduleId, instanceId, key, value);
      }
    }

    const nextInstances = { ...get().instances, [instanceId]: record };
    await persistRegistry(get().modules, nextInstances);

    set((state) => ({
      instances: nextInstances,
      runtimeStates: {
        ...state.runtimeStates,
        [instanceId]: {
          ...emptyRuntimeState(),
          connected: mod.enabled,
          accountScope: instanceId,
        },
      },
    }));

    if (mod.enabled) {
      registerInstanceInGlobalRegistry(instanceId);
    }
    return record;
  },

  async updateInstance(instanceId, patch) {
    const existing = get().instances[instanceId];
    if (!existing) {
      throw new ProviderError('NOT_FOUND', 'Provider 인스턴스를 찾을 수 없습니다.');
    }
    const mod = get().modules[existing.moduleId];
    if (!mod) {
      throw new ProviderError('NOT_FOUND', '연결된 모듈을 찾을 수 없습니다.');
    }
    const secretSet = new Set(existing.secretKeys);
    for (const [key, value] of Object.entries(patch.secrets ?? {})) {
      if (value) {
        await writeModuleSecret(existing.moduleId, instanceId, key, value);
        secretSet.add(key);
      }
    }
    const updated: ModuleInstanceRecord = {
      ...existing,
      name: patch.name !== undefined ? patch.name.trim() || existing.name : existing.name,
      settings: patch.settings !== undefined ? { ...patch.settings } : existing.settings,
      secretKeys: [...secretSet],
      allowHttpForApprovedServer:
        patch.allowHttpForApprovedServer ?? existing.allowHttpForApprovedServer,
      enabled: patch.enabled ?? existing.enabled,
      updatedAt: Date.now(),
    };
    const nextInstances = { ...get().instances, [instanceId]: updated };
    await persistRegistry(get().modules, nextInstances);
    set({ instances: nextInstances });

    cancelAllModuleOperations(instanceId);
    const current = get().runtimeStates[instanceId] ?? emptyRuntimeState();
    set((state) => ({
      runtimeStates: {
        ...state.runtimeStates,
        [instanceId]: { ...current, generation: current.generation + 1 },
      },
    }));
    if (updated.enabled && mod.enabled) {
      registerInstanceInGlobalRegistry(instanceId);
    } else {
      unregisterInstanceFromGlobalRegistry(instanceId);
    }
    notifyInstance(instanceId);
    return updated;
  },

  async removeInstance(instanceId) {
    const existing = get().instances[instanceId];
    if (!existing) {
      return;
    }
    const nextInstances = { ...get().instances };
    delete nextInstances[instanceId];
    await persistRegistry(get().modules, nextInstances);
    unregisterInstanceFromGlobalRegistry(instanceId);
    for (const key of existing.secretKeys) {
      await deleteModuleSecret(existing.moduleId, instanceId, key).catch(() => {});
    }
    set({ instances: nextInstances });
  },

  async testInstanceConnection(instanceId) {
    const instance = get().instances[instanceId];
    const mod = instance ? get().modules[instance.moduleId] : undefined;
    if (!instance || !mod) {
      throw new ProviderError('NOT_FOUND', 'Provider 인스턴스를 찾을 수 없습니다.');
    }
    const op = beginModuleOperation(instanceId);
    try {
      const context = await buildHostContext(mod, instance, op.controller.signal);
      const exec =
        runtimeInstances.get(`${mod.manifest.id}@${mod.manifest.version}`) ??
        buildRuntimeForModule(mod);
      runtimeInstances.set(`${mod.manifest.id}@${mod.manifest.version}`, exec);
      const status = await exec.checkConnection(context);
      const current = get().runtimeStates[instanceId] ?? emptyRuntimeState();
      set((state) => ({
        runtimeStates: {
          ...state.runtimeStates,
          [instanceId]: {
            ...current,
            connected: status.connected,
            accountScope: status.accountScope ?? instanceId,
            error: status.connected ? null : status.message ?? '연결되지 않았습니다.',
          },
        },
      }));
      notifyInstance(instanceId);
      if (!status.connected) {
        throw new ProviderError('NETWORK_ERROR', status.message ?? '연결에 실패했습니다.');
      }
      return status.label ? `${status.label} 연결됨` : '연결 확인 완료';
    } finally {
      op.done();
    }
  },

  async refreshInstance(instanceId, signal) {
    const instance = get().instances[instanceId];
    const mod = instance ? get().modules[instance.moduleId] : undefined;
    if (!instance || !mod || !instance.enabled || !mod.enabled) {
      return;
    }
    const current = get().runtimeStates[instanceId] ?? emptyRuntimeState();
    const generation = current.generation;
    const op = beginModuleOperation(instanceId, signal);
    set((state) => ({
      runtimeStates: {
        ...state.runtimeStates,
        [instanceId]: { ...current, loading: true, error: null },
      },
    }));
    notifyInstance(instanceId);

    try {
      const context = await buildHostContext(mod, instance, op.controller.signal);
      const exec =
        runtimeInstances.get(`${mod.manifest.id}@${mod.manifest.version}`) ??
        buildRuntimeForModule(mod);
      runtimeInstances.set(`${mod.manifest.id}@${mod.manifest.version}`, exec);

      let sdkSongs: SdkSong[] = [];
      if (mod.declarativeSpec?.endpoints.songs) {
        const page = await collectDeclarativeAll(
          mod.declarativeSpec,
          mod.declarativeSpec.endpoints.songs,
          context,
          {},
          context.validate.song,
        );
        sdkSongs = page.items;
      } else if (exec.getSongs) {
        const page = await exec.getSongs(context, {
          offset: 0,
          limit: 100,
          signal: op.controller.signal,
        });
        sdkSongs = page.items.map(context.validate.song);
      }

      if (op.controller.signal.aborted) {
        throw new ProviderError('CANCELLED', '음악 목록 요청이 취소되었습니다.');
      }
      const latest = get().runtimeStates[instanceId] ?? emptyRuntimeState();
      if (latest.generation !== generation) {
        return;
      }
      const mapped = sdkSongs.map((song) =>
        mapSdkSongToSong(song, mod.manifest.id, instanceId, latest.accountScope),
      );
      set((state) => ({
        runtimeStates: {
          ...state.runtimeStates,
          [instanceId]: {
            ...latest,
            songs: reuseLibraryItems(latest.songs, mapped),
            loading: false,
            error: null,
            stale: false,
            connected: true,
            validatedAt: Date.now(),
          },
        },
      }));
      notifyInstance(instanceId);
    } catch (cause) {
      const latest = get().runtimeStates[instanceId] ?? emptyRuntimeState();
      if (latest.generation === generation) {
        set((state) => ({
          runtimeStates: {
            ...state.runtimeStates,
            [instanceId]: {
              ...latest,
              loading: false,
              stale: true,
              error:
                cause instanceof Error
                  ? cause.message
                  : '모듈 음악 목록을 불러오지 못했습니다.',
            },
          },
        }));
        notifyInstance(instanceId);
      }
      throw cause;
    } finally {
      op.done();
    }
  },
}));
