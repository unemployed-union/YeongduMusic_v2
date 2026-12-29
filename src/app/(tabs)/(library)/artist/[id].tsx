import { TabScrollEdgeFade } from '@/components/tab-scroll-edge-fade';
import {
  FlatList,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  View,
  useWindowDimensions,
} from 'react-native';
import { Text } from '@/components/text';
import { useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Ionicons from '@expo/vector-icons/Ionicons';
import { AsyncState } from '@/components/async-state';
import { SongRow } from '@/components/song-row';
import { useArtistSongs } from '@/features/library/queries';
import { playAndOpenPlayer } from '@/features/playback/play-and-open-player';
import { foregroundColor } from '@/theme/appearance';
import { useColors } from '@/theme/tokens';
import { useCallback, useEffect } from 'react';
import type { Song } from '@/types/music';
import { ArtistPhoto } from '@/features/library/artist-photo';
import { useLibraryDetailPreferences } from '@/stores/library-detail-preferences';
import { detailSplitLayout, libraryGrid, workspaceLayout } from '@/theme/layout';

const EMPTY_SONGS: Song[] = [];

export default function ArtistScreen() {
  const params = useLocalSearchParams<{ id: string; name?: string }>();
  const artist = { id: params.id, name: params.name ?? params.id };
  const colors = useColors();
  const playColor = foregroundColor(colors.tint);
  const insets = useSafeAreaInsets();
  const window = useWindowDimensions();
  const safeLeft = insets.left ?? 0;
  const safeRight = insets.right ?? 0;
  const safeBottom = insets.bottom ?? 0;
  const safeHeight = window.height ?? 800;
  const safeFontScale = window.fontScale ?? 1;
  const usableWidth = window.width - safeLeft - safeRight;
  const contentWidth = workspaceLayout(usableWidth, safeHeight, safeFontScale).contentWidth;
  const detail = detailSplitLayout(contentWidth, safeHeight, safeFontScale);
  const grid = libraryGrid(detail.split ? contentWidth - detail.paneWidth : contentWidth, false);
  const activeColumns = detail.split ? 1 : grid.columns;
  const detailReady = useLibraryDetailPreferences((state) => state.ready);
  const detailLoadError = useLibraryDetailPreferences((state) => state.loadError);
  const artistPhotosEnabled = useLibraryDetailPreferences(
    (state) => state.preferences.artistPhotos,
  );
  const loadDetail = useLibraryDetailPreferences((state) => state.load);
  const detailPrefsValid = detailReady && !detailLoadError && artistPhotosEnabled;
  useEffect(() => {
    void loadDetail();
  }, [loadDetail]);
  const query = useArtistSongs(artist);
  const songs = query.data?.items ?? EMPTY_SONGS;
  const renderSong = useCallback(
    ({ item, index }: { item: Song; index: number }) => (
      <View style={activeColumns > 1 ? { width: grid.itemWidth } : undefined}>
        <SongRow song={item} onPress={() => void playAndOpenPlayer(songs, index)} />
      </View>
    ),
    [songs, activeColumns, grid.itemWidth],
  );
  const refresh = () => {
    void query.refetch();
  };
  const playAllButton = (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={artist.name + ' 노래 전체 재생'}
      disabled={!songs.length}
      onPress={() => void playAndOpenPlayer(songs)}
      style={[
        styles.play,
        {
          width: '100%',
          maxWidth: detail.split ? undefined : 600,
          alignSelf: 'center',
          backgroundColor: colors.tint,
          opacity: songs.length ? 1 : 0.5,
        },
      ]}
    >
      <Ionicons name="play" size={21} color={playColor} />
      <Text style={[styles.playText, { color: playColor }]}>전체 재생</Text>
    </Pressable>
  );
  const refetchError = query.isRefetchError && (
    <Pressable accessibilityRole="button" onPress={refresh} style={styles.error}>
      <Text style={{ color: colors.text }}>{query.error.message}</Text>
      <Text style={{ color: colors.tint }}>다시 시도</Text>
    </Pressable>
  );
  const emptyMessage = (
    <Text style={[styles.empty, { color: colors.muted }]}>
      이 아티스트의 노래가 없습니다. 아래로 당겨 다시 확인하세요.
    </Text>
  );
  let artistContent: React.ReactNode;
  if (detail.split && songs.length) {
    artistContent = (
      <View style={[styles.splitContainer, { maxWidth: detail.maxWidth, gap: detail.gap }]}>
        <View
          style={[
            styles.splitSummaryCard,
            {
              width: detail.paneWidth,
              marginBottom: Math.max(24, safeBottom + 96),
              backgroundColor: colors.surface,
              borderColor: colors.separator,
            },
          ]}
        >
          <ScrollView
            showsVerticalScrollIndicator={false}
            bounces={false}
            contentContainerStyle={styles.splitSummaryContent}
          >
            <ArtistPhoto name={artist.name} enabled={detailPrefsValid} />
            <Text musicMetadata style={[styles.splitTitle, { color: colors.text }]}>
              {artist.name}
            </Text>
            <Text style={[styles.count, { color: colors.muted }]}>
              {query.data?.total ?? 0}곡
            </Text>
            {query.data?.stale && (
              <Text style={[styles.message, { color: colors.muted }]}>
                오프라인 보관함 · 마지막으로 저장된 목록
              </Text>
            )}
            {playAllButton}
            {refetchError}
          </ScrollView>
        </View>
        <View style={styles.splitTracks}>
          <TabScrollEdgeFade>
            <FlatList
              key={`${artist.id}-split`}
              data={songs}
              keyExtractor={(song) => song.id}
              contentContainerStyle={[
                styles.splitList,
                { paddingBottom: 180 + safeBottom },
              ]}
              alwaysBounceVertical
              refreshControl={
                <RefreshControl
                  refreshing={query.isRefetching}
                  onRefresh={refresh}
                  colors={[colors.tint]}
                  tintColor={colors.tint}
                  progressBackgroundColor={colors.surface}
                />
              }
              initialNumToRender={10}
              maxToRenderPerBatch={10}
              windowSize={7}
              renderItem={renderSong}
            />
          </TabScrollEdgeFade>
        </View>
      </View>
    );
  } else if (detail.split) {
    artistContent = emptyMessage;
  } else {
    artistContent = (
      <TabScrollEdgeFade>
        <FlatList
          key={activeColumns}
          numColumns={activeColumns}
          columnWrapperStyle={activeColumns > 1 ? { gap: grid.gap } : undefined}
          data={songs}
          keyExtractor={(song) => song.id}
          contentContainerStyle={[styles.list, { paddingBottom: 180 + safeBottom }]}
          alwaysBounceVertical
          refreshControl={
            <RefreshControl
              refreshing={query.isRefetching}
              onRefresh={refresh}
              colors={[colors.tint]}
              tintColor={colors.tint}
              progressBackgroundColor={colors.surface}
            />
          }
          ListHeaderComponent={
            songs.length ? (
              <View style={styles.header}>
                <ArtistPhoto name={artist.name} enabled={detailPrefsValid} />
                <Text musicMetadata style={[styles.title, { color: colors.text }]}>
                  {artist.name}
                </Text>
                <Text style={[styles.count, { color: colors.muted }]}>
                  {query.data?.total ?? 0}곡
                </Text>
                {query.data?.stale && (
                  <Text style={[styles.message, { color: colors.muted }]}>
                    오프라인 보관함 · 마지막으로 저장된 목록
                  </Text>
                )}
                {playAllButton}
                {refetchError}
              </View>
            ) : undefined
          }
          ListEmptyComponent={emptyMessage}
          initialNumToRender={6}
          maxToRenderPerBatch={6}
          windowSize={7}
          renderItem={renderSong}
        />
      </TabScrollEdgeFade>
    );
  }
  return (
    <View style={[styles.screen, { backgroundColor: colors.background }]}>
      <AsyncState
        loading={query.isPending}
        error={query.isError && !query.data ? query.error.message : null}
        retry={refresh}
      >
        {artistContent}
      </AsyncState>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  list: { flexGrow: 1, paddingHorizontal: 22, paddingBottom: 110 },
  header: { alignItems: 'center', paddingTop: 27, paddingBottom: 19 },
  title: { fontSize: 30, fontWeight: '800', marginTop: 20, textAlign: 'center' },
  count: { fontSize: 13, marginTop: 6 },
  message: { fontSize: 12, marginTop: 10, textAlign: 'center' },
  play: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 7,
    height: 44,
    borderRadius: 11,
    alignSelf: 'stretch',
    marginTop: 23,
  },
  playText: { fontSize: 15, fontWeight: '800' },
  error: { alignSelf: 'stretch', marginTop: 16, gap: 6 },
  empty: { paddingVertical: 30, textAlign: 'center' },
  splitContainer: {
    flex: 1,
    width: '100%',
    alignSelf: 'center',
    flexDirection: 'row',
    paddingHorizontal: 22,
    paddingTop: 12,
  },
  splitSummaryCard: {
    borderRadius: 24,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
    alignSelf: 'flex-start',
    maxHeight: '92%',
  },
  splitSummaryContent: {
    padding: 24,
    alignItems: 'center',
  },
  splitTitle: { fontSize: 24, fontWeight: '800', marginTop: 16, textAlign: 'center' },
  splitTracks: { flex: 1, minWidth: 0 },
  splitList: { flexGrow: 1, paddingHorizontal: 8 },
});
