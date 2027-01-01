import { PlayerHeader } from './player-header';
import { providerForSong } from '@/services/music-providers/registry';
import { PlayerQueue } from './player-queue';
import { PlayerSongDetails } from './player-song-details';
import {
  PlayerMenu,
  PlayerMenuLayer,
  type PlayerMenuAction,
} from '@/features/playback/player-menu';
import { useCallback, useMemo, useRef, useState } from 'react';
import { BlurTargetView } from 'expo-blur';
import {
  Alert,
  BackHandler,
  Platform,
  Pressable,
  ScrollView,
  View,
  useWindowDimensions,
  type ViewInstance,
} from 'react-native';
import { Text } from '@/components/text';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { router, useFocusEffect, type Href } from 'expo-router';
import { albumId } from '@/features/library/album-library';
import { artistName } from '@/features/library/load-song-library';
import { PlayerBackground } from '@/features/playback/player-background';
import { useArtworkColors } from '@/features/playback/use-artwork-colors';
import { StatusBar } from 'expo-status-bar';
import Animated from 'react-native-reanimated';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { usePlayerDismiss } from '@/features/playback/use-player-dismiss';
import { useArtworkSwipe, type ArtworkSwipeDirection } from '@/features/playback/use-artwork-swipe';
import { Artwork } from '@/components/artwork';
import { openSystemEqualizer } from '@/services/playback/equalizer';
import { cancelSectionRepeat, next, playQueue, previous } from '@/services/playback/controller';
import { sectionClock } from '@/services/playback/section-repeat';
import { usePlaybackStore } from '@/stores/playback';
import { useLibraryPreferences } from '@/stores/library-preferences';
import { usePlayerBackgroundStore } from '@/stores/player-background';
import { AddToPlaylistDialog } from '@/features/playlists/dialogs';
import { LyricsPanel } from '@/features/lyrics/lyrics-panel';
import { useOfflineMusicStore } from '@/stores/offline-music';
import { DownloadStatus } from '@/features/offline-music/download-status';
import type { LyricsSource } from '@/types/lyrics';
import type { Song } from '@/types/music';
import { MetadataEditor } from '@/features/metadata/metadata-editor';
import { playHaptic } from '@/services/haptics';
import { usePlayerAccent } from '@/theme/use-player-colors';
import { usePlaybackVisibility } from '@/features/playback/use-playback-visibility';
import { playerLayout } from '@/theme/layout';
import { useLiquidGlass } from '@/theme/liquid-glass';
import { PlayerProgress } from './player-progress';
import { PlayerTransportControls } from './player-transport-controls';
import { playerScreenStyles as styles } from './player-screen-styles';

export function PlayerScreen({
  initialPanel,
}: {
  initialPanel?: 'artwork' | 'queue' | 'lyrics';
} = {}) {
  const ios = Platform.OS === 'ios';
  const queue = usePlaybackStore((state) => state.queue);
  const index = usePlaybackStore((state) => state.index);
  const playing = usePlaybackStore((state) => state.playing);
  const buffering = usePlaybackStore((state) => state.buffering);
  const shuffle = usePlaybackStore((state) => state.shuffle);
  const repeat = usePlaybackStore((state) => state.repeat);
  const error = usePlaybackStore((state) => state.error);
  const toggleShuffle = usePlaybackStore((state) => state.toggleShuffle);
  const cycleRepeat = usePlaybackStore((state) => state.cycleRepeat);
  const visible = usePlaybackVisibility();
  const glass = useLiquidGlass();
  const song = queue[index];
  const section = usePlaybackStore((state) => state.sectionRepeat);
  const artist = song ? artistName(song.artist) : '';
  const insets = useSafeAreaInsets();
  const { width, height, fontScale } = useWindowDimensions();
  const layout = playerLayout(width, height, insets, fontScale);
  const accessibleText = Platform.OS === 'ios' && fontScale >= 1.3;
  const scrollArtwork = layout.compact || accessibleText;
  const controlsRef = useRef<ViewInstance | null>(null);
  const [panel, setPanel] = useState<'artwork' | 'queue' | 'lyrics'>(initialPanel ?? 'artwork');
  const [splitPanelHidden, setSplitPanelHidden] = useState(false);
  const [lyricsSource, setLyricsSource] = useState<LyricsSource>('auto');
  const showQueue = panel === 'queue';
  const showSplitSecondary = layout.split && !splitPanelHidden;
  const focusedStage = layout.split && splitPanelHidden;
  const [menu, setMenu] = useState<'playback' | 'details' | null>(null);
  const [previousVisibility, setPreviousVisibility] = useState(visible);
  if (previousVisibility !== visible) {
    setPreviousVisibility(visible);
    if (!visible) {
      setMenu(null);
    }
  }
  const menuOpen = menu !== null;
  const menuBlurTarget = useRef<ViewInstance | null>(null);
  const [screenHeight, setScreenHeight] = useState(height);
  const [controlsTop, setControlsTop] = useState(0);
  const [saveList, setSaveList] = useState<'song' | 'queue' | null>(null);
  const [editingSong, setEditingSong] = useState<Song | null>(null);
  const detailTarget = useRef<Href | null>(null);
  const dismissPlayer = useCallback(() => {
    if (detailTarget.current) {
      router.dismissTo(detailTarget.current);
    } else if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/(tabs)/(library)');
    }
  }, []);
  const { gesture, animatedStyle, close, ready, closing } = usePlayerDismiss(
    height + insets.bottom,
    dismissPlayer,
    visible,
    visible && !menuOpen,
  );
  const openDetail = (detail: 'artist' | 'album') => {
    if (!song || closing.get()) {
      return;
    }
    detailTarget.current =
      detail === 'artist'
        ? { pathname: '/(tabs)/(library)/artist/[id]', params: { id: artist, name: artist } }
        : {
            pathname: '/(tabs)/(library)/album/[id]',
            params: {
              id: albumId(song, useLibraryPreferences.getState().groupAlbumsByTitle),
              title: song.album,
              artist: song.albumArtist || song.artist,
              artworkUrl: song.artworkUrl ?? '',
            },
          };
    setMenu(null);
    close();
  };
  useFocusEffect(
    useCallback(() => {
      const state = usePlaybackStore.getState();
      const current = state.queue[state.index];
      if (current) {
        usePlayerBackgroundStore.getState().selectArtwork(current, { immediate: true });
      }
    }, []),
  );
  useFocusEffect(
    useCallback(() => {
      if (!menuOpen) {
        return;
      }
      const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
        setMenu(null);
        return true;
      });
      return () => subscription.remove();
    }, [menuOpen]),
  );
  const openMenu = (kind: 'playback' | 'details') => {
    playHaptic('menu');
    controlsRef.current?.measureInWindow((_x, y) => setControlsTop(y));
    setMenu(kind);
  };
  const selectMenuAction = (action: PlayerMenuAction) => {
    setMenu(null);
    if (action === 'album' || action === 'artist') {
      openDetail(action);
    } else if (action === 'lyrics') {
      if (layout.split) {
        if (!showQueue && !splitPanelHidden) {
          setSplitPanelHidden(true);
        } else {
          setSplitPanelHidden(false);
          setPanel('lyrics');
        }
      } else if (panel === 'lyrics') {
        setPanel('artwork');
      } else {
        setPanel('lyrics');
      }
    } else if (action === 'download' && song) {
      void useOfflineMusicStore.getState().download(song);
    } else if (action === 'edit-metadata' && song) {
      setEditingSong(song);
    } else if (action === 'delete-local' && song) {
      Alert.alert(
        '기기 음악 삭제',
        '앱에 저장된 복사본을 삭제합니다. NAS·Drive·S3·휴대전화의 원본은 유지됩니다.',
        [
          { text: '취소', style: 'cancel' },
          {
            text: '삭제',
            style: 'destructive',
            onPress: () => {
              void useOfflineMusicStore.getState().remove(song);
            },
          },
        ],
      );
    } else if (action === 'equalizer') {
      void openSystemEqualizer();
    } else {
      setSaveList(action === 'add-song' ? 'song' : 'queue');
    }
  };
  const artSize = focusedStage ? layout.stageArtworkSize : layout.artworkSize;
  const changeTrack = useCallback(async (direction: ArtworkSwipeDirection) => {
    playHaptic('playback');
    try {
      await (direction === 'next' ? next() : previous(false));
    } catch (failure) {
      usePlaybackStore.getState().setStatus({
        buffering: false,
        error: failure instanceof Error ? failure.message : '곡을 변경할 수 없습니다.',
      });
    }
  }, []);
  const artworkSwipe = useArtworkSwipe(artSize, ready, closing, changeTrack, visible);
  const artworkGesture = useMemo(
    () => Gesture.Race(gesture, artworkSwipe.gesture),
    [gesture, artworkSwipe.gesture],
  );
  const colors = useArtworkColors();
  const controlColors = usePlayerAccent(colors);
  const menuAboveControls = controlsTop - insets.top >= 180;
  const menuBottom = menuAboveControls
    ? Math.max(insets.bottom + 18, screenHeight - controlsTop + 8)
    : insets.bottom + 18;
  const menuMaxHeight = Math.max(
    80,
    menuAboveControls
      ? controlsTop - insets.top - 16
      : screenHeight - insets.top - insets.bottom - 90,
  );
  let artworkRadius = glass.supported ? 28 : 17;
  if (ios) {
    artworkRadius = 12;
  }
  let artworkContainerStyle: (
    | { minHeight?: number; flex?: number; marginBottom?: number }
    | false
  )[];
  if (layout.split) {
    artworkContainerStyle = [{ minHeight: artSize, flex: 0 }];
  } else {
    artworkContainerStyle = [{ minHeight: artSize + 24 }];
  }
  const artworkPanel = song ? (
    <GestureDetector gesture={artworkGesture}>
      <View
        collapsable={false}
        style={[
          styles.artContainer,
          artworkContainerStyle,
          accessibleText && { flexGrow: 0, flexShrink: 0, flexBasis: 'auto' },
        ]}
      >
        <Animated.View
          style={[
            styles.artShadow,
            ios && { shadowOpacity: 0.18, shadowRadius: 16, shadowOffset: { width: 0, height: 8 } },
            {
              width: artSize,
              height: artSize,
              backgroundColor: colors[0],
              borderRadius: artworkRadius,
            },
            artworkSwipe.animatedStyle,
          ]}
        >
          <Artwork item={song} size={artSize} radius={artworkRadius} fullResolution />
        </Animated.View>
      </View>
    </GestureDetector>
  ) : null;
  const lyricsPanel = song ? (
    <LyricsPanel
      largeText={layout.split && layout.secondaryPaneWidth >= 480}
      split={layout.split}
      maxWidth={layout.split ? layout.secondaryMaxWidth : undefined}
      accentColor={controlColors.accent}
      highlightColor={controlColors.highlight}
      key={song.id}
      song={song}
      source={lyricsSource}
      onSourceChange={setLyricsSource}
    />
  ) : null;
  const queuePanel = (
    <PlayerQueue
      queue={queue}
      index={index}
      controlColors={controlColors}
      split={layout.split}
      largeText={layout.split && layout.secondaryPaneWidth >= 480}
      maxWidth={layout.split ? layout.secondaryMaxWidth : undefined}
      onSelect={(row) => {
        playHaptic('playback');
        void playQueue(queue, row, usePlaybackStore.getState().albumQueue);
      }}
    />
  );
  let bottomStyle = null;
  if (layout.split) {
    bottomStyle = styles.splitBottom;
  } else if (scrollArtwork) {
    bottomStyle = styles.compactBottom;
  }
  const controlsBottomOffset = layout.split
    ? insets.bottom + layout.bodyBottomPadding
    : insets.bottom + 18;
  const playbackControls = song ? (
    <View
      ref={controlsRef}
      style={[
        styles.bottom,
        ios && styles.iosBottom,
        bottomStyle,
      ]}
      onLayout={(event) =>
        setControlsTop(screenHeight - controlsBottomOffset - event.nativeEvent.layout.height)
      }
    >
      <PlayerSongDetails
        song={song}
        artist={artist}
        highlight={controlColors.highlight}
        menu={menu}
        onOpenMenu={openMenu}
        split={layout.split}
        tabletScale={layout.tabletScale}
      />
      <DownloadStatus dark />
      {error ? (
        <Pressable onPress={() => void playQueue(queue, index, usePlaybackStore.getState().albumQueue)}>
          <Text style={styles.error}>{error} · 다시 시도</Text>
        </Pressable>
      ) : null}
      <PlayerProgress
        key={song.id}
        active={visible}
        width={layout.primaryColumnWidth}
        fallbackDuration={song.duration}
        accent={controlColors.accent}
        tabletScale={layout.tabletScale}
      />
      {section?.enabled && section.end !== null && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="구간 반복 해제"
          onPress={cancelSectionRepeat}
          style={{ minHeight: 32, justifyContent: 'center' }}
        >
          <Text style={{ color: controlColors.highlight, fontSize: 12 }}>
            구간 반복 {sectionClock(section.start)}–{sectionClock(section.end)} · 해제
          </Text>
        </Pressable>
      )}
      <PlayerTransportControls
        width={layout.primaryColumnWidth}
        maxWidth={layout.controlsMaxWidth}
        split={layout.split}
        tabletScale={layout.tabletScale}
        playing={playing}
        buffering={buffering}
        shuffle={shuffle}
        repeat={repeat}
        colors={controlColors}
        glass={glass}
        onToggleShuffle={toggleShuffle}
        onCycleRepeat={cycleRepeat}
      />
    </View>
  ) : null;
  let playerContent: React.ReactNode;
  if (!song) {
    playerContent = (
      <View style={styles.empty}>
        <Text style={styles.emptyText}>재생 중인 음악이 없습니다.</Text>
      </View>
    );
  } else if (focusedStage) {
    playerContent = (
      <View style={[styles.focusedStage, { gap: layout.gap }]}>
        <View style={[styles.focusedArtColumn, { maxWidth: artSize }]}>
          {artworkPanel}
        </View>
        <View style={[styles.focusedControlsColumn, { width: layout.primaryColumnWidth }]}>
          {playbackControls}
        </View>
      </View>
    );
  } else if (showSplitSecondary) {
    let activePanel: React.ReactNode;
    if (showQueue) {
      activePanel = queuePanel;
    } else {
      activePanel = lyricsPanel;
    }
    const scrollPrimary =
      layout.compact ||
      accessibleText ||
      fontScale > 1.25 ||
      (Boolean(section?.enabled) && layout.sharedContentHeight < 520);
    const primaryColumn = (
      <View
        style={[
          styles.primarySplitColumn,
          !scrollPrimary && { flex: 1 },
          { width: layout.primaryColumnWidth },
        ]}
      >
        {artworkPanel}
        {playbackControls}
      </View>
    );
    playerContent = (
      <>
        <View style={[styles.primaryPane, { width: layout.primaryPaneWidth }]}>
          {scrollPrimary ? (
            <ScrollView
              style={styles.primaryScroll}
              contentContainerStyle={styles.primarySplitScrollContent}
              bounces={false}
              overScrollMode="never"
              showsVerticalScrollIndicator={false}
            >
              {primaryColumn}
            </ScrollView>
          ) : (
            <View style={styles.primarySplitStatic}>{primaryColumn}</View>
          )}
        </View>
        <View style={[styles.secondary, { width: layout.secondaryPaneWidth }]}>{activePanel}</View>
      </>
    );
  } else if (scrollArtwork && panel === 'artwork') {
    playerContent = (
      <ScrollView
        contentContainerStyle={styles.primaryContent}
        showsVerticalScrollIndicator={false}
      >
        {artworkPanel}
        {playbackControls}
      </ScrollView>
    );
  } else {
    let activePanel: React.ReactNode;
    if (showQueue) {
      activePanel = queuePanel;
    } else if (panel === 'lyrics') {
      activePanel = lyricsPanel;
    } else {
      activePanel = artworkPanel;
    }

    playerContent = (
      <>
        {activePanel}
        {playbackControls}
      </>
    );
  }
  let menuLeft: number | undefined;
  if (layout.split) {
    const contentOriginX = (width - layout.contentWidth + insets.left - insets.right) / 2;
    const menuOffset = menu === 'details' ? 0 : Math.max(0, layout.primaryColumnWidth - 300);
    if (focusedStage) {
      const stageWidth = artSize + layout.gap + layout.primaryColumnWidth;
      const stageOffset = Math.max(0, (layout.contentWidth - stageWidth) / 2);
      menuLeft = Math.max(
        insets.left + layout.padding,
        contentOriginX + stageOffset + artSize + layout.gap + menuOffset,
      );
    } else {
      const groupOriginX = (width - layout.splitGroupWidth + insets.left - insets.right) / 2;
      menuLeft = Math.max(
        insets.left + layout.padding,
        groupOriginX + menuOffset,
      );
    }
  }
  let bodyWidth = layout.primaryWidth;
  if (showSplitSecondary) {
    bodyWidth = layout.splitGroupWidth;
  } else if (layout.split) {
    bodyWidth = layout.contentWidth;
  }
  const screenPaddingStyle = layout.split
    ? {
        paddingTop: insets.top + layout.toolbarTopInset,
        paddingBottom: insets.bottom,
        paddingLeft: insets.left + layout.padding,
        paddingRight: insets.right + layout.padding,
      }
    : {
        paddingTop: insets.top + 8,
        paddingBottom: insets.bottom + 18,
        paddingLeft: insets.left + layout.padding,
        paddingRight: insets.right + layout.padding,
      };
  return (
    <Animated.View style={[styles.player, animatedStyle]}>
      <BlurTargetView ref={menuBlurTarget} collapsable={false} style={styles.player}>
        <PlayerBackground
          colors={colors}
          active={visible}
          split={layout.split}
          width={width}
          height={height}
        />
        <View
          onLayout={(event) => setScreenHeight(event.nativeEvent.layout.height)}
          accessibilityElementsHidden={menuOpen}
          importantForAccessibility={menuOpen ? 'no-hide-descendants' : 'auto'}
          style={[styles.screen, screenPaddingStyle]}
        >
          <StatusBar style="light" />
          <PlayerHeader
            width={layout.split ? layout.contentWidth : layout.primaryWidth}
            split={layout.split}
            splitPanelHidden={splitPanelHidden}
            showQueue={showQueue}
            onClose={close}
            onShowLyrics={() => {
              playHaptic('menu');
              if (layout.split) {
                if (!showQueue && !splitPanelHidden) {
                  setSplitPanelHidden(true);
                } else {
                  setSplitPanelHidden(false);
                  setPanel('lyrics');
                }
              } else {
                setPanel('lyrics');
              }
            }}
            onToggleQueue={() => {
              playHaptic('menu');
              if (layout.split) {
                if (showQueue && !splitPanelHidden) {
                  setSplitPanelHidden(true);
                } else {
                  setSplitPanelHidden(false);
                  setPanel('queue');
                }
              } else {
                setPanel(showQueue ? 'artwork' : 'queue');
              }
            }}
          />
          <View
            style={[
              styles.body,
              { width: bodyWidth },
              layout.split && {
                flexDirection: 'row',
                gap: layout.gap,
                paddingTop: layout.bodyTopPadding,
                paddingBottom: layout.bodyBottomPadding,
              },
            ]}
          >
            {playerContent}
          </View>
        </View>
      </BlurTargetView>
      <PlayerMenuLayer active={visible}>
        {menuOpen && song && (
          <PlayerMenu
            key={`${menu}-${song.id}`}
            canDownload={
              !!providerForSong(song).download && providerForSong(song).getState().connected
            }
            localSong={song.source === 'local'}
            kind={menu ?? 'playback'}
            blurTarget={menuBlurTarget}
            panel={layout.split && !showQueue ? 'lyrics' : panel}
            left={menuLeft}
            bottom={menuBottom}
            maxHeight={menuMaxHeight}
            onClose={() => setMenu(null)}
            onSelect={selectMenuAction}
          />
        )}
      </PlayerMenuLayer>
      {saveList && song && (
        <AddToPlaylistDialog
          songs={saveList === 'queue' ? queue : [song]}
          onClose={() => setSaveList(null)}
        />
      )}
      {editingSong && <MetadataEditor song={editingSong} onClose={() => setEditingSong(null)} />}
    </Animated.View>
  );
}
