import type { QueryClient } from '@tanstack/react-query';
import type { MusicSourceFilter, Page, Song } from '@/types/music';
import { musicProviders } from './registry';
import { markNasLibraryDirty } from './nas-library-task';
import { markStoredLibraryDirty, storedLibraryTask } from './stored-library-task';

/** A completed task retains timestamps; only active consumers own timers and requests. */
export function acquireProviderLibraries(source: MusicSourceFilter): () => void {
  const releases = musicProviders.filter((provider) => {
    const state = provider.getState();
    return (source === 'all' || source === provider.id) && provider.catalog === 'stored' &&
      provider.id !== 'local' && state.ready && state.connected;
  }).map((provider) => storedLibraryTask(provider).acquire());
  return () => releases.forEach((release) => release());
}

/** Mark the owning provider catalog dirty and patch the active NAS query snapshot when applicable. */
export function commitWrittenSongToLibrary(
  queryClient: QueryClient,
  identity: string,
  song: Song,
): void {
  if (!song.source || song.source === 'nas') {
    markNasLibraryDirty();
    queryClient.setQueryData<Page<Song>>(['song-library', identity], (page) =>
      page
        ? {
            ...page,
            items: page.items.map((item) => (item.id === song.id ? song : item)),
          }
        : page,
    );
    return;
  }
  markStoredLibraryDirty(song.source);
}

export { refreshStoredLibrary, markStoredLibraryDirty } from './stored-library-task';
