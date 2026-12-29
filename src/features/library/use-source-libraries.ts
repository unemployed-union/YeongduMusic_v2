import { useEffect, useMemo, useSyncExternalStore } from 'react';
import {
  musicProviders,
  providerSnapshots,
  subscribeProviders,
} from '@/services/music-providers/registry';
import { useLocalMusicStore } from '@/stores/local-music';
import { createSourceLibrarySelection } from './source-library-selection';
import type { MusicSourceFilter } from '@/types/music';
import { acquireProviderLibraries } from '@/services/music-providers/library-tasks';

const selectionTokens = new WeakMap<object, string>();

function selectionToken(value: unknown): string {
  if (value === null || value === undefined) {
    return '';
  }
  if (typeof value !== 'object') {
    return String(value);
  }
  const cached = selectionTokens.get(value);
  if (cached !== undefined) {
    return cached;
  }
  let token: string;
  if (Array.isArray(value)) {
    const parts = new Array<string>(value.length);
    for (let i = 0; i < value.length; i++) {
      const entry = value[i];
      if (entry && typeof entry === 'object' && 'id' in entry && typeof entry.id === 'string') {
        parts[i] = entry.id;
      } else {
        parts[i] = String(entry ?? '');
      }
    }
    token = parts.join('\u001f');
  } else {
    token = JSON.stringify(value);
  }
  selectionTokens.set(value, token);
  return token;
}

export function useProviderStates() {
  return useSyncExternalStore(subscribeProviders, providerSnapshots, providerSnapshots);
}

export function useSourceLibraries(enabled = true, sourceOverride?: MusicSourceFilter) {
  const preferredSource = useLocalMusicStore((state) => state.source);
  const states = useProviderStates();
  const source = sourceOverride ?? preferredSource;
  const providerSignature = musicProviders.map((provider) => provider.id).join('\u001e');
  const connectionKey = states
    .map(
      (state) =>
        `${state.ready ? 1 : 0}:${state.connected ? 1 : 0}:${state.scope}:${state.generation}:${selectionToken(state.selection)}`,
    )
    .join('\u001e');
  const accountKey = states
    .filter((_state, index) => {
      const provider = musicProviders[index];
      return !!provider && (source === 'all' || source === provider.id);
    })
    .map(
      (state, index) =>
        `${index}:${state.ready ? 1 : 0}:${state.connected ? 1 : 0}:${state.scope}:${state.generation}:${selectionToken(state.selection)}`,
    )
    .join('\u001e');
  useEffect(() => {
    if (enabled) {
      return acquireProviderLibraries(source);
    }
  }, [enabled, source, connectionKey, providerSignature]);
  const selectLibraries = useMemo(
    () => createSourceLibrarySelection(musicProviders),
    // Re-create selector whenever dynamic providers are registered/removed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [providerSignature],
  );
  const libraries = selectLibraries(states, source);
  const selected = states.filter((_state, index) => {
    const provider = musicProviders[index];
    return (
      !!provider &&
      provider.catalog === 'stored' &&
      (source === 'all' || source === provider.id)
    );
  });
  return {
    preferredSource,
    accountKey,
    libraries,
    ready: states.some((state, index) => {
      const provider = musicProviders[index];
      return !!provider && (source === 'all' || source === provider.id) && state.ready;
    }),
    error: selected
      .map((state) => state.error)
      .filter(Boolean)
      .join('\n'),
    loading: selected.some((state) => state.loading),
    stale: selected.some((state) => state.connected && state.stale),
    pending: selected.some((state) => state.connected && state.loading && !state.songs.length),
  };
}
