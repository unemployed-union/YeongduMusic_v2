import { requireOptionalNativeModule } from 'expo';
import {
  ProviderError,
  type ModuleManifest,
  type ModuleType,
  type MusicProviderDefinition,
  type PlatformTarget,
  type ProviderContext,
} from '@yeongdumusic/provider-sdk';
import type { ExecutableModuleRuntime } from './declarative-runtime';

export type JsRuntimeCapabilities = {
  engineName: string;
  isolated: boolean;
  interruptible: boolean;
  memoryLimited: boolean;
  asyncBridge: boolean;
};

export interface IsolatedJsRuntime {
  readonly capabilities: JsRuntimeCapabilities;
  invoke<T = unknown>(options: {
    moduleId: string;
    entryCode: string;
    method: string;
    args: unknown[];
    context: ProviderContext;
    timeoutMs: number;
    memoryLimitMb: number;
    signal?: AbortSignal;
  }): Promise<T>;
  disposeModule?(moduleId: string): void;
}

export type ModuleTypePolicy = {
  supported: boolean;
  dynamicInstall: boolean;
  engine?: string;
  reason?: string;
};

export type PlatformModulePolicy = Record<ModuleType, ModuleTypePolicy>;

const IOS_JS_POLICY_REASON =
  'iOS App Review 가이드라인(2.5.2)에 따라 외부 JavaScript 동적 실행을 지원하지 않습니다. JSON 선언형 모듈, 외부 어댑터 또는 빌드 시 통합 방식을 사용해 주세요.';

const ANDROID_MISSING_ENGINE_REASON =
  '이 빌드에는 격리된 네이티브 JavaScript 실행 엔진(QuickJS / AndroidX JavaScriptEngine)이 포함되어 있지 않습니다. 메인 Hermes 런타임에서의 직접 실행은 보안상 비활성화되어 있으며, JSON 모듈 또는 외부 어댑터를 사용할 수 있습니다.';

let customJsRuntime: IsolatedJsRuntime | null = null;

export function setIsolatedJsRuntime(runtime: IsolatedJsRuntime | null): void {
  customJsRuntime = runtime;
}

export function getActiveIsolatedJsRuntime(): IsolatedJsRuntime | null {
  if (customJsRuntime) {
    return customJsRuntime;
  }
  try {
    const native = requireOptionalNativeModule<IsolatedJsRuntime>('YeongduModuleRuntime');
    if (native && native.capabilities) {
      return native;
    }
  } catch {
    return null;
  }
  return null;
}

export function assertSafeJsRuntime(runtime: IsolatedJsRuntime | null): asserts runtime is IsolatedJsRuntime {
  if (!runtime) {
    throw new ProviderError('NOT_SUPPORTED', ANDROID_MISSING_ENGINE_REASON);
  }
  const caps = runtime.capabilities;
  if (!caps.isolated || !caps.interruptible || !caps.memoryLimited) {
    throw new ProviderError(
      'PERMISSION_DENIED',
      `안전하지 않은 JavaScript 실행 엔진(${caps.engineName})은 차단되었습니다. 격리·중단·메모리 제한 기능이 모두 필요합니다.`,
    );
  }
}

export function getPlatformModulePolicy(
  platform: PlatformTarget | 'web',
  injectedRuntime: IsolatedJsRuntime | null = getActiveIsolatedJsRuntime(),
): PlatformModulePolicy {
  const safeEngine =
    injectedRuntime &&
    injectedRuntime.capabilities.isolated &&
    injectedRuntime.capabilities.interruptible &&
    injectedRuntime.capabilities.memoryLimited
      ? injectedRuntime
      : null;

  if (platform === 'ios') {
    return {
      declarative: { supported: true, dynamicInstall: true, engine: 'Yeongdu Declarative Runtime' },
      'external-adapter': { supported: true, dynamicInstall: true, engine: 'HTTPS/REST Adapter v1' },
      javascript: {
        supported: false,
        dynamicInstall: false,
        reason: IOS_JS_POLICY_REASON,
      },
    };
  }

  return {
    declarative: { supported: true, dynamicInstall: true, engine: 'Yeongdu Declarative Runtime' },
    'external-adapter': { supported: true, dynamicInstall: true, engine: 'HTTPS/REST Adapter v1' },
    javascript: safeEngine
      ? {
          supported: true,
          dynamicInstall: true,
          engine: safeEngine.capabilities.engineName,
        }
      : {
          supported: false,
          dynamicInstall: false,
          reason: ANDROID_MISSING_ENGINE_REASON,
        },
  };
}

const buildTimeModules = new Map<
  string,
  { manifest: ModuleManifest; definition: Readonly<MusicProviderDefinition> }
>();

export function registerBuildTimeJsModule(
  manifest: ModuleManifest,
  definition: Readonly<MusicProviderDefinition>,
): void {
  buildTimeModules.set(manifest.id, { manifest, definition });
}

export function getBuildTimeJsModule(moduleId: string) {
  return buildTimeModules.get(moduleId) ?? null;
}

export function listBuildTimeJsModules() {
  return [...buildTimeModules.values()];
}

export function createJsModuleRuntime(
  manifest: ModuleManifest,
  entryCode: string,
  runtimeOverride?: IsolatedJsRuntime,
  options?: { timeoutMs?: number; memoryLimitMb?: number },
): ExecutableModuleRuntime {
  const runtime = runtimeOverride ?? getActiveIsolatedJsRuntime();
  assertSafeJsRuntime(runtime);

  const timeoutMs = options?.timeoutMs ?? 15000;
  const memoryLimitMb = options?.memoryLimitMb ?? 32;

  const call = async <T>(
    method: string,
    args: unknown[],
    context: ProviderContext,
  ): Promise<T> => {
    return runtime.invoke<T>({
      moduleId: manifest.id,
      entryCode,
      method,
      args,
      context,
      timeoutMs,
      memoryLimitMb,
      signal: context.signal,
    });
  };

  return {
    checkConnection: async (context) => {
      if (manifest.capabilities.connect === false) {
        return { connected: true, accountScope: 'default' };
      }
      return call('checkConnection', [], context);
    },
    getSongs: manifest.capabilities.songs
      ? (context, page) => call('getSongs', [{ offset: page.offset, limit: page.limit, cursor: page.cursor, folderPath: page.folderPath }], context)
      : undefined,
    getAlbums: manifest.capabilities.albums
      ? (context, page) => call('getAlbums', [{ offset: page.offset, limit: page.limit, cursor: page.cursor }], context)
      : undefined,
    getArtists: manifest.capabilities.artists
      ? (context, page) => call('getArtists', [{ offset: page.offset, limit: page.limit, cursor: page.cursor }], context)
      : undefined,
    getFolders: manifest.capabilities.folders
      ? (context, path, page) =>
          call('getFolders', [path ?? '', page ? { offset: page.offset, limit: page.limit, cursor: page.cursor } : undefined], context)
      : undefined,
    search: manifest.capabilities.search
      ? (context, query, page) =>
          call('search', [query, page ? { offset: page.offset, limit: page.limit, cursor: page.cursor } : undefined], context)
      : undefined,
    getPlaylists: manifest.capabilities.playlists
      ? (context, page = { offset: 0, limit: 100 }) =>
          call('getPlaylists', [{ offset: page.offset, limit: page.limit, cursor: page.cursor }], context)
      : undefined,
    getPlaylistSongs: manifest.capabilities.playlists
      ? (context, playlistId, page = { offset: 0, limit: 100 }) =>
          call('getPlaylistSongs', [playlistId, { offset: page.offset, limit: page.limit, cursor: page.cursor }], context)
      : undefined,
    getPlaybackSource: manifest.capabilities.streaming
      ? async (context, songId) => {
          const source = await call('getPlaybackSource', [songId], context);
          return context.validate.playbackSource(source);
        }
      : undefined,
    getArtwork: manifest.capabilities.artwork
      ? (context, itemId) => call('getArtwork', [itemId], context)
      : undefined,
    getDownloadSource: manifest.capabilities.download
      ? (context, songId) => call('getDownloadSource', [songId], context)
      : undefined,
    dispose: () => {
      runtime.disposeModule?.(manifest.id);
    },
  };
}
