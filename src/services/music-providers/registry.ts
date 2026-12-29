import type { MusicProviderId, MusicSourceFilter, Song } from '@/types/music';
import { fallbackMusicSourceIcon, fallbackMusicSourceLabel } from '@/services/music-source';
import type { MusicProvider, ProviderState } from './contracts';
import { synologyProvider } from './synology';
import { localProvider, driveProvider, s3Provider, myboxProvider } from './file-providers';
import { jellyfinProvider } from './jellyfin';

const builtInProviders: readonly MusicProvider[] = [
  synologyProvider,
  localProvider,
  driveProvider,
  s3Provider,
  myboxProvider,
  jellyfinProvider,
];

const builtInIds = new Set<string>(builtInProviders.map((provider) => provider.id));
const registry = new Map<string, MusicProvider>(
  builtInProviders.map((provider) => [provider.id, provider]),
);

export const musicProviders: MusicProvider[] = [...builtInProviders];

const registryListeners = new Set<() => void>();
const providerUnsubscribers = new Map<string, () => void>();
let snapshots: readonly ProviderState[] = [];

function notifyRegistryListeners(): void {
  snapshots = [];
  for (const listener of registryListeners) {
    listener();
  }
}

export function isBuiltInProvider(id: string): boolean {
  return builtInIds.has(id);
}

export function hasMusicProvider(id: string): boolean {
  return registry.has(id);
}

export function registerMusicProvider(provider: MusicProvider): void {
  if (builtInIds.has(provider.id)) {
    throw new Error(`내장 음악 서비스(${provider.id})는 동적으로 덮어쓸 수 없습니다.`);
  }
  const previousIndex = musicProviders.findIndex((item) => item.id === provider.id);
  const previousUnsub = providerUnsubscribers.get(provider.id);
  if (previousUnsub) {
    previousUnsub();
    providerUnsubscribers.delete(provider.id);
  }
  registry.set(provider.id, provider);
  if (previousIndex >= 0) {
    musicProviders[previousIndex] = provider;
  } else {
    musicProviders.push(provider);
  }
  if (registryListeners.size > 0) {
    providerUnsubscribers.set(provider.id, provider.subscribe(notifyRegistryListeners));
  }
  notifyRegistryListeners();
}

export function unregisterMusicProvider(id: string): boolean {
  if (builtInIds.has(id)) {
    return false;
  }
  const existing = registry.get(id);
  if (!existing) {
    return false;
  }
  const unsub = providerUnsubscribers.get(id);
  if (unsub) {
    unsub();
    providerUnsubscribers.delete(id);
  }
  registry.delete(id);
  const index = musicProviders.findIndex((item) => item.id === id);
  if (index >= 0) {
    musicProviders.splice(index, 1);
  }
  notifyRegistryListeners();
  return true;
}

export function musicProvider(id: MusicProviderId): MusicProvider {
  const provider = registry.get(id);
  if (!provider) {
    throw new Error('지원하지 않는 음악 서비스입니다.');
  }
  return provider;
}

export function tryMusicProvider(id: MusicProviderId): MusicProvider | undefined {
  return registry.get(id);
}

export function providerForSong(song: Song): MusicProvider {
  return musicProvider(song.source ?? 'nas');
}

export function musicProviderLabel(source: MusicSourceFilter): string {
  if (source === 'all') {
    return fallbackMusicSourceLabel('all');
  }
  const provider = registry.get(source);
  if (provider && !builtInIds.has(provider.id)) {
    return provider.name;
  }
  return fallbackMusicSourceLabel(source);
}

export function musicProviderIcon(source: MusicSourceFilter): string {
  return fallbackMusicSourceIcon(source);
}

export function providerSnapshots(): readonly ProviderState[] {
  const next = musicProviders.map((provider) => provider.getState());
  if (
    next.length !== snapshots.length ||
    next.some((state, index) => snapshots[index] !== state)
  ) {
    snapshots = next;
  }
  return snapshots;
}

export function subscribeProviders(listener: () => void): () => void {
  const wasEmpty = registryListeners.size === 0;
  registryListeners.add(listener);
  if (wasEmpty) {
    for (const provider of musicProviders) {
      if (!providerUnsubscribers.has(provider.id)) {
        providerUnsubscribers.set(provider.id, provider.subscribe(notifyRegistryListeners));
      }
    }
  }
  return () => {
    registryListeners.delete(listener);
    if (registryListeners.size === 0) {
      for (const unsub of providerUnsubscribers.values()) {
        unsub();
      }
      providerUnsubscribers.clear();
    }
  };
}
