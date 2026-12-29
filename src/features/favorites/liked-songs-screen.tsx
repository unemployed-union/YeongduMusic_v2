import { useCallback, useMemo, useState } from 'react';
import type { NativeScrollEvent, NativeSyntheticEvent } from 'react-native';
import { LibraryPage, type LibraryTab } from '@/features/library/library-page';
import { useSongs } from '@/features/library/queries';
import { privacyScope } from '@/features/hidden-music/rules';
import { useAuthStore } from '@/stores/auth';
import { useFavoritesStore } from '@/stores/favorites';
import { favoriteKey, favoriteSongs } from './rules';
import type { LibrarySortOrder } from '@/features/library/sort-library';
import type { Album, Artist, Song } from '@/types/music';

type Props = {
  width?: number;
  active?: boolean;
  sortOrder?: LibrarySortOrder;
  spacious?: boolean;
  contentInset?: number;
  onListScroll?: (tab: LibraryTab, event: NativeSyntheticEvent<NativeScrollEvent>) => void;
};

export function LikedSongsScreen({
  width,
  active = true,
  sortOrder = 'default',
  spacious = false,
  contentInset,
  onListScroll,
}: Props = {}) {
  const favoritesReady = useFavoritesStore((state) => state.ready);
  const favoritesLoadError = useFavoritesStore((state) => state.loadError);
  const favoritesError = useFavoritesStore((state) => state.error);
  const favoriteSongsMap = useFavoritesStore((state) => state.songs);
  const loadFavorites = useFavoritesStore((state) => state.load);
  const mode = useAuthStore((state) => state.mode);
  const session = useAuthStore((state) => state.session);
  const scope = privacyScope(mode, session);
  // A library source filter must not hide likes from other connected sources.
  const library = useSongs(active && favoritesReady && !favoritesLoadError, 'all');
  const data = useMemo(() => {
    if (!favoritesReady || favoritesLoadError || !library.data) {
      return undefined;
    }
    const items = favoriteSongs(library.data.items, favoriteSongsMap, scope);
    return { ...library.data, items, total: items.length };
  }, [library.data, favoritesReady, favoritesLoadError, favoriteSongsMap, scope]);
  const keyExtractor = useCallback(
    (item: Album | Artist | Song) => favoriteKey(item as Song, scope) ?? item.id,
    [scope],
  );
  const [refreshing, setRefreshing] = useState(false);
  async function refresh() {
    if (refreshing) {
      return;
    }
    setRefreshing(true);
    try {
      await Promise.all([loadFavorites(true), library.refetch()]);
    } finally {
      setRefreshing(false);
    }
  }
  const error = favoritesLoadError
    ? new Error(favoritesError ?? '좋아요한 곡을 불러오지 못했습니다.')
    : library.error;
  return (
    <LibraryPage
      tab="favorites"
      width={width}
      active={active}
      sortOrder={sortOrder}
      spacious={spacious}
      contentInset={contentInset}
      data={data}
      isPending={!favoritesReady || (!favoritesLoadError && library.isPending && !library.data)}
      isError={favoritesLoadError || library.isError}
      error={error}
      isRefetchError={!favoritesLoadError && library.isRefetchError}
      refreshing={refreshing}
      onRefresh={refresh}
      onListScroll={onListScroll}
      keyExtractor={keyExtractor}
    />
  );
}
