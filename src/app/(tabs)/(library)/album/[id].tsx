import { TabScrollEdgeFade } from '@/components/tab-scroll-edge-fade';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  View,
  useWindowDimensions,
} from 'react-native';
import { Text } from '@/components/text';
import { Stack, useIsFocused, useLocalSearchParams } from 'expo-router';
import { useHeaderHeight } from 'expo-router/react-navigation';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Ionicons from '@expo/vector-icons/Ionicons';
import { Artwork } from '@/components/artwork';
import { AsyncState } from '@/components/async-state';
import { SongRow } from '@/components/song-row';
import { mockAlbums } from '@/features/library/mock-repository';
import { playAndOpenPlayer } from '@/features/playback/play-and-open-player';
import { useAlbumSongs } from '@/features/library/queries';
import { albumArtistLabel, albumTitleFromId } from '@/features/library/album-library';
import { albumDiscLayout, type AlbumTrackRow } from '@/features/library/album-disc-layout';
import { foregroundColor } from '@/theme/appearance';
import { useAppColorScheme, useColors } from '@/theme/tokens';
import { japaneseMetadataLocale } from '@/theme/typography';
import type { Album, Song } from '@/types/music';
import { LinearGradient } from 'expo-linear-gradient';
import { useLibraryDetailPreferences } from '@/stores/library-detail-preferences';
import { useDisplayPreferences } from '@/stores/display-preferences';
import {
  AlbumBackground,
  useAlbumBackground,
  useAlbumBackgroundOptions,
} from '@/features/library/album-background';
import { useAlbumColors } from '@/features/library/use-album-colors';
import { AlbumArtworkEditor } from '@/features/artwork/album-artwork-editor';
import { useAlbumHeader } from '@/features/library/use-album-header';
import Animated from 'react-native-reanimated';
import { StatusBar } from 'expo-status-bar';
import { playHaptic } from '@/services/haptics';
import { detailSplitLayout, libraryGrid, workspaceLayout } from '@/theme/layout';

const EMPTY_SONGS: Song[] = [];

export default function AlbumScreen() {
  const params = useLocalSearchParams<{
    id: string;
    title?: string;
    artist?: string;
    artworkUrl?: string;
  }>();
  const colors = useColors();
  const playColor = foregroundColor(colors.tint);
  const scheme = useAppColorScheme();
  const focused = useIsFocused();
  const headerHeight = useHeaderHeight();
  const insets = useSafeAreaInsets();
  const window = useWindowDimensions();
  const safeLeft = insets.left ?? 0;
  const safeRight = insets.right ?? 0;
  const safeBottom = insets.bottom ?? 0;
  const safeHeight = window.height ?? 800;
  const safeFontScale = window.fontScale ?? 1;
  const usableWidth = window.width - safeLeft - safeRight;
  const width = workspaceLayout(usableWidth, safeHeight, safeFontScale).contentWidth;
  const detail = detailSplitLayout(width, safeHeight, safeFontScale);
  const columns = detail.split ? 1 : libraryGrid(width, false).columns;
  const wide = width >= 700;
  const detailReady = useLibraryDetailPreferences((state) => state.ready);
  const detailLoadError = useLibraryDetailPreferences((state) => state.loadError);
  const albumColorsEnabled = useLibraryDetailPreferences((state) => state.preferences.albumColors);
  const loadDetail = useLibraryDetailPreferences((state) => state.load);
  useEffect(() => {
    void loadDetail();
  }, [loadDetail]);
  const hideArtwork = useDisplayPreferences((state) => state.hideArtwork);
  const album: Album = useMemo(
    () =>
      mockAlbums.find((item) => item.id === params.id) ?? {
        id: params.id,
        title: params.title ?? '앨범',
        artist: params.artist ?? '',
        artworkUrl: params.artworkUrl || undefined,
      },
    [params.id, params.title, params.artist, params.artworkUrl],
  );
  const query = useAlbumSongs(album);
  const songs = query.data?.items ?? EMPTY_SONGS;
  const discLayout = useMemo(() => albumDiscLayout(songs, columns), [songs, columns]);
  const artist = useMemo(
    () =>
      albumTitleFromId(album.id) !== null && songs.length ? albumArtistLabel(songs) : album.artist,
    [album.id, album.artist, songs],
  );
  const artworkSong =
    songs.find((song) => song.artworkOriginal && song.artworkUrl) ??
    songs.find((song) => song.artworkUrl);
  const artworkAlbum = {
    ...album,
    artworkUrl: artworkSong?.artworkUrl,
    palette: artworkSong ? artworkSong.palette : album.palette,
  };
  const options = useAlbumBackgroundOptions();
  const legacy = options.mode === 'default';
  const enabled =
    detailReady &&
    !detailLoadError &&
    (legacy ? albumColorsEnabled : options.mode !== 'solid') &&
    !hideArtwork &&
    !!(artworkAlbum.artworkUrl || artworkAlbum.palette);
  const { colors: albumColors, ready: colorsReady } = useAlbumColors(
    artworkAlbum.artworkUrl,
    artworkAlbum.palette,
    enabled,
  );
  const { ambient, artworkUri } = useAlbumBackground(
    enabled && colorsReady && !legacy ? artworkAlbum.artworkUrl : undefined,
    enabled && !legacy ? artworkAlbum.palette : undefined,
  );
  const enhanced = enabled && !legacy && !!ambient && colorsReady && songs.length > 0;
  const decorated = legacy ? enabled : enhanced;
  const rowSurface = enhanced ? colors.background + 'E0' : colors.background;
  const trackSurface = enhanced && detail.split ? 'transparent' : rowSurface;
  const appearanceReady = detailReady && colorsReady;
  const artworkSize = Math.max(100, Math.min(width - 100, 292));
  const [heroHeight, setHeroHeight] = useState(artworkSize + 170 + headerHeight);
  const { listRef, onScroll, gradientStyle, backdropStyle, overSongs } = useAlbumHeader(
    album.id,
    heroHeight,
    headerHeight,
  );
  const backdrop = legacy && appearanceReady && decorated && songs.length > 0 && (
    <LinearGradient
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      colors={albumColors}
      start={{ x: 0, y: 0 }}
      end={{ x: 1, y: 1 }}
      style={[styles.backdrop, { height: heroHeight }]}
    />
  );
  const lightHeader = appearanceReady && decorated && songs.length > 0 && !overSongs;
  const [starting, setStarting] = useState(false);
  const [playError, setPlayError] = useState<string | null>(null);
  const [editingArtwork, setEditingArtwork] = useState(false);
  const play = useCallback(
    async (selected = 0) => {
      setStarting(true);
      setPlayError(null);
      try {
        await playAndOpenPlayer(songs, selected, true);
      } catch (error) {
        setPlayError(error instanceof Error ? error.message : '앨범을 재생할 수 없습니다.');
      } finally {
        setStarting(false);
      }
    },
    [songs],
  );
  const renderSong = useCallback(
    ({ item }: { item: AlbumTrackRow }) => (
      <View style={{ backgroundColor: trackSurface }}>
        {item.showDiscHeading && (
          <Text accessibilityRole="header" style={[styles.discHeading, { color: colors.muted }]}>
            DISC {item.discNumber}
          </Text>
        )}
        <View style={styles.trackRow}>
          {item.tracks.map((track) => (
            <View
              key={track.song.id}
              style={[styles.song, detail.split ? styles.splitSong : { width: width / columns }]}
            >
              <SongRow
                song={track.song}
                index={track.trackNumber - 1}
                favoriteLocation="album"
                onPress={() => void play(track.queueIndex)}
              />
            </View>
          ))}
        </View>
      </View>
    ),
    [trackSurface, colors.muted, play, width, columns, detail.split],
  );
  const playActionFeedback = (
    <>
      {query.data?.stale && (
        <Text
          style={[styles.count, { color: detail.split && decorated ? '#E5E5EB' : colors.muted }]}
        >
          오프라인 보관함 · 마지막으로 저장된 목록
        </Text>
      )}
      {query.isRefetchError && (
        <Pressable onPress={() => void query.refetch()}>
          <Text
            style={[styles.count, { color: detail.split && decorated ? '#FFFFFF' : colors.tint }]}
          >
            {query.error.message} · 다시 시도
          </Text>
        </Pressable>
      )}
      {playError && (
        <Text
          style={[styles.count, { color: detail.split && decorated ? '#FFE2E7' : colors.tint }]}
        >
          {playError}
        </Text>
      )}
    </>
  );
  const playButton = (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={album.title + ' 전체 재생'}
      disabled={starting || !songs.length}
      onPress={() => void play()}
      style={[
        styles.play,
        {
          width: '100%',
          maxWidth: detail.split ? undefined : 600,
          alignSelf: 'center',
          backgroundColor: colors.tint,
          opacity: starting || !songs.length ? 0.65 : 1,
        },
      ]}
    >
      {starting ? (
        <ActivityIndicator color={playColor} />
      ) : (
        <Ionicons name="play" size={21} color={playColor} />
      )}
      <Text style={[styles.playText, { color: playColor }]}>전체 재생</Text>
    </Pressable>
  );
  const splitHeroBackground = legacy && appearanceReady && decorated && songs.length > 0 && (
    <LinearGradient
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      colors={albumColors}
      start={{ x: 0, y: 0 }}
      end={{ x: 1, y: 1 }}
      style={StyleSheet.absoluteFill}
    />
  );
  const emptyAlbumMessage = (
    <Text
      style={[
        styles.empty,
        {
          paddingTop: detail.split ? 36 : headerHeight + 30,
          color: colors.muted,
          backgroundColor: colors.background,
        },
      ]}
    >
      이 앨범의 곡이 없습니다. 아래로 당겨 다시 확인하세요.
    </Text>
  );
  const showOverlayBackdrop = !detail.split && backdrop;
  let renderedBackdrop: React.ReactNode = null;
  if (showOverlayBackdrop) {
    if (Platform.OS === 'ios') {
      renderedBackdrop = (
        <Animated.View
          pointerEvents="none"
          style={[styles.backdrop, styles.stretchOrigin, { height: heroHeight }, backdropStyle]}
        >
          {backdrop}
        </Animated.View>
      );
    } else {
      renderedBackdrop = backdrop;
    }
  }
  let albumContent: React.ReactNode;
  if (detail.split && songs.length) {
    albumContent = (
      <View style={[styles.splitContainer, { maxWidth: detail.maxWidth, gap: detail.gap }]}>
        <View
          style={[
            styles.splitHeroCard,
            {
              width: detail.paneWidth,
              marginBottom: Math.max(24, safeBottom + 96),
              backgroundColor: decorated ? 'transparent' : colors.surface,
              borderColor: colors.separator,
              borderWidth: decorated ? 0 : StyleSheet.hairlineWidth,
            },
          ]}
        >
          {splitHeroBackground}
          <ScrollView
            showsVerticalScrollIndicator={false}
            bounces={false}
            contentContainerStyle={styles.splitHeroContent}
          >
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="앨범 이미지 선택"
              accessibilityHint="길게 누르면 이미지 파일을 선택하거나 웹에서 앨범아트를 검색할 수 있습니다"
              delayLongPress={400}
              onLongPress={() => {
                playHaptic('longPress');
                setEditingArtwork(true);
              }}
              style={[styles.artShadow, { width: detail.artworkSize, height: detail.artworkSize }]}
            >
              <Artwork item={artworkAlbum} size={detail.artworkSize} radius={14} />
            </Pressable>
            <View style={styles.splitMeta}>
              <Text
                musicTitle
                textLocale={japaneseMetadataLocale(artist)}
                style={[styles.splitTitle, { color: decorated ? '#FFFFFF' : colors.text }]}
              >
                {album.title}
              </Text>
              <Text
                musicMetadata
                style={[styles.splitArtist, { color: decorated ? '#FFFFFF' : colors.tint }]}
              >
                {artist}
              </Text>
              <Text style={[styles.count, { color: decorated ? '#E5E5EB' : colors.muted }]}>
                {discLayout.showDiscs ? `${discLayout.discCount}개 디스크 · ` : ''}
                {query.data?.total ?? 0}곡
              </Text>
            </View>
            <View style={styles.splitActions}>
              {playButton}
              {playActionFeedback}
            </View>
          </ScrollView>
        </View>
        <View style={styles.splitTracks}>
          <TabScrollEdgeFade>
            <FlatList
              key={`${album.id}-split`}
              data={discLayout.rows}
              keyExtractor={(row) => row.key}
              contentContainerStyle={[styles.splitList, { paddingBottom: 180 + safeBottom }]}
              alwaysBounceVertical
              refreshControl={
                <RefreshControl
                  refreshing={query.isRefetching}
                  onRefresh={() => void query.refetch()}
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
    albumContent = emptyAlbumMessage;
  } else {
    albumContent = (
      <TabScrollEdgeFade topEnabled={false}>
        <FlatList
          key={`${album.id}-${columns}`}
          ref={listRef}
          data={discLayout.rows}
          keyExtractor={(row) => row.key}
          contentContainerStyle={styles.list}
          alwaysBounceVertical
          contentInsetAdjustmentBehavior="never"
          automaticallyAdjustContentInsets={false}
          scrollIndicatorInsets={{ top: headerHeight }}
          onScroll={onScroll}
          scrollEventThrottle={16}
          refreshControl={
            <RefreshControl
              refreshing={query.isRefetching}
              onRefresh={() => void query.refetch()}
              progressViewOffset={headerHeight}
              colors={[colors.tint]}
              tintColor={colors.tint}
              progressBackgroundColor={colors.surface}
            />
          }
          ListHeaderComponent={
            songs.length ? (
              <View>
                <View
                  onLayout={(event) => setHeroHeight(event.nativeEvent.layout.height)}
                  style={[
                    styles.hero,
                    { paddingTop: headerHeight + 27 },
                    wide && { flexDirection: 'row', justifyContent: 'center', gap: 36 },
                    !decorated && { backgroundColor: colors.background },
                  ]}
                >
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="앨범 이미지 선택"
                    accessibilityHint="길게 누르면 이미지 파일을 선택하거나 웹에서 앨범아트를 검색할 수 있습니다"
                    delayLongPress={400}
                    onLongPress={() => {
                      playHaptic('longPress');
                      setEditingArtwork(true);
                    }}
                    style={[styles.artShadow, { width: artworkSize, height: artworkSize }]}
                  >
                    <Artwork item={artworkAlbum} size={artworkSize} radius={14} />
                  </Pressable>
                  <View
                    style={
                      wide
                        ? { maxWidth: 440, flexShrink: 1, alignItems: 'flex-start' }
                        : { alignItems: 'center' }
                    }
                  >
                    <Text
                      musicTitle
                      textLocale={japaneseMetadataLocale(artist)}
                      style={[
                        styles.title,
                        wide && { textAlign: 'left', marginTop: 0 },
                        { color: decorated ? '#FFFFFF' : colors.text },
                      ]}
                    >
                      {album.title}
                    </Text>
                    <Text
                      musicMetadata
                      style={[
                        styles.artist,
                        wide && { textAlign: 'left' },
                        { color: decorated ? '#FFFFFF' : colors.tint },
                      ]}
                    >
                      {artist}
                    </Text>
                    <Text style={[styles.count, { color: decorated ? '#E5E5EB' : colors.muted }]}>
                      {discLayout.showDiscs ? `${discLayout.discCount}개 디스크 · ` : ''}
                      {query.data?.total ?? 0}곡
                    </Text>
                  </View>
                </View>
                <View style={[styles.actions, !enhanced && { backgroundColor: colors.background }]}>
                  {enhanced && (
                    <LinearGradient
                      pointerEvents="none"
                      colors={[colors.background + '00', rowSurface]}
                      style={StyleSheet.absoluteFill}
                    />
                  )}
                  {playButton}
                  {playActionFeedback}
                </View>
              </View>
            ) : undefined
          }
          ListEmptyComponent={emptyAlbumMessage}
          ListFooterComponent={
            <View
              style={{
                flex: 1,
                minHeight: 180 + safeBottom,
                backgroundColor: rowSurface,
              }}
            />
          }
          ListFooterComponentStyle={styles.footer}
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
      <Stack.Screen
        options={{
          headerTintColor: lightHeader && (!detail.split || enhanced) ? '#FFFFFF' : colors.tint,
          headerTitleStyle: { color: !detail.split && lightHeader ? '#FFFFFF' : colors.text },
        }}
      />
      {focused && (
        <StatusBar
          style={(!detail.split && lightHeader) || scheme === 'dark' ? 'light' : 'dark'}
          animated
        />
      )}
      {enhanced && ambient && (
        <AlbumBackground
          options={options}
          ambient={ambient}
          artworkUri={artworkUri}
          theme={colors.background}
          split={detail.split}
          paneWidth={detail.paneWidth}
          maxWidth={detail.maxWidth}
          covered={editingArtwork}
        />
      )}
      {renderedBackdrop}
      <AsyncState
        loading={query.isPending || !appearanceReady}
        error={query.isError && !query.data ? query.error.message : null}
        retry={() => void query.refetch()}
      >
        {albumContent}
      </AsyncState>
      {!detail.split && (
        <Animated.View
          pointerEvents="none"
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          style={[styles.headerGradient, { height: headerHeight + 28 }, gradientStyle]}
        >
          <LinearGradient
            colors={[colors.background, colors.background, colors.background + '00']}
            locations={[0, headerHeight / (headerHeight + 28), 1]}
            style={StyleSheet.absoluteFill}
          />
        </Animated.View>
      )}
      {editingArtwork && songs.length > 0 && (
        <AlbumArtworkEditor
          key={album.id}
          album={{ ...album, artist }}
          songs={songs}
          onClose={() => setEditingArtwork(false)}
        />
      )}
    </View>
  );
}
const styles = StyleSheet.create({
  artShadow: {
    borderRadius: 14,
    backgroundColor: '#35354D',
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 9 },
    shadowOpacity: 0.3,
    shadowRadius: 16,
    elevation: 12,
  },
  screen: { flex: 1 },
  backdrop: { position: 'absolute', top: 0, left: 0, right: 0 },
  stretchOrigin: { transformOrigin: 'top center' },
  headerGradient: { position: 'absolute', top: 0, left: 0, right: 0 },
  empty: { padding: 30, textAlign: 'center' },
  list: { flexGrow: 1 },
  hero: { alignItems: 'center', paddingBottom: 23, paddingHorizontal: 22 },
  actions: { alignItems: 'center', paddingHorizontal: 22, paddingTop: 15, paddingBottom: 19 },
  song: { paddingHorizontal: 22 },
  splitSong: { flex: 1, paddingHorizontal: 8 },
  splitContainer: {
    flex: 1,
    width: '100%',
    alignSelf: 'center',
    flexDirection: 'row',
    paddingHorizontal: 22,
    paddingTop: 12,
  },
  splitHeroCard: {
    borderRadius: 24,
    overflow: 'hidden',
    alignSelf: 'flex-start',
    maxHeight: '92%',
  },
  splitHeroContent: {
    padding: 24,
    alignItems: 'center',
    gap: 16,
  },
  splitMeta: { width: '100%', alignItems: 'center' },
  splitTitle: { fontSize: 22, fontWeight: '800', textAlign: 'center', lineHeight: 28 },
  splitArtist: { fontSize: 15, fontWeight: '600', marginTop: 4, textAlign: 'center' },
  splitActions: { width: '100%', alignItems: 'center', gap: 6, marginTop: 4 },
  splitTracks: { flex: 1, minWidth: 0 },
  splitList: { flexGrow: 1, paddingHorizontal: 6 },
  trackRow: { flexDirection: 'row' },
  discHeading: {
    paddingHorizontal: 22,
    paddingTop: 20,
    paddingBottom: 8,
    fontSize: 14,
    fontWeight: '700',
  },
  footer: { flexGrow: 1 },
  title: { fontSize: 26, fontWeight: '800', marginTop: 20, textAlign: 'center' },
  artist: { fontSize: 16, fontWeight: '600', marginTop: 5, textAlign: 'center' },
  count: { fontSize: 13, marginTop: 6 },
  play: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 7,
    height: 44,
    borderRadius: 11,
    alignSelf: 'stretch',
  },
  playText: { fontSize: 15, fontWeight: '800' },
});
