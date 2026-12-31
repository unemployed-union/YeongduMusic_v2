import { LyricsEdgeFade } from './lyrics-edge-fade';
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  StyleSheet,
  View,
  type ListRenderItem,
} from 'react-native';
import { Text } from '@/components/text';
import { japaneseMetadataLocale } from '@/theme/typography';
import {
  createAnimatedComponent,
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useActiveLyricIndex } from './use-active-lyric-index';
import { useLyricScroll } from './use-lyric-scroll';
import { useLyrics } from './use-lyrics';
import { useLyricsTranslation } from './use-lyrics-translation';
import { LyricsTranslationControls } from './lyrics-translation-controls';
import { LyricsTimingControls } from './lyrics-timing-controls';
import { LyricsSearch } from './lyrics-search';
import { providerLabels } from '@/services/lyrics/discovery-options';
import { LyricsSourceControl } from './lyrics-source-control';
import { providerForSong } from '@/services/music-providers/registry';
import { useLyricTiming } from './use-lyric-timing';
import { lyricPlaybackTime } from './timing';
import { playHaptic } from '@/services/haptics';
import type { TranslatedLyrics } from '@/services/lyrics/translate-lyrics';
import { usePlaybackStore } from '@/stores/playback';
import { seek } from '@/services/playback/controller';
import type { LyricLine, LyricsSource } from '@/types/lyrics';
import type { Song } from '@/types/music';

const AnimatedRow = createAnimatedComponent(View);
const lyricKey = (line: LyricLine) => line.id;
// Wrap the native list directly to retain its measured CellRendererComponent.
const AnimatedLyricList = createAnimatedComponent(FlatList<LyricLine>);

const LyricRow = memo(function LyricRow({
  line,
  active,
  past,
  synced,
  seekable,
  onSeek,
  translation,
  textLocale,
  translationLocale,
  accentColor,
  highlightColor,
  largeText,
}: {
  line: LyricLine;
  active: boolean;
  past: boolean;
  synced: boolean;
  seekable: boolean;
  onSeek: (time: number) => void;
  translation?: string;
  textLocale?: string;
  translationLocale?: string;
  accentColor?: string;
  highlightColor?: string;
  largeText?: boolean;
}) {
  let level: 1 | 0.5 | 0.3 | 0.9;
  if (synced) {
    if (active) {
      level = 1;
    } else if (past) {
      level = 0.5;
    } else {
      level = 0.3;
    }
  } else {
    level = 0.9;
  }

  const opacity = useSharedValue(level);
  const lastLevel = useRef(level);
  useEffect(() => {
    if (lastLevel.current === level) {
      return;
    }
    lastLevel.current = level;
    opacity.set(withTiming(level, { duration: 280, easing: Easing.inOut(Easing.quad) }));
  }, [level, opacity]);
  const animatedStyle = useAnimatedStyle(() => ({ opacity: opacity.get() }));
  return (
    <Pressable
      disabled={!seekable}
      accessibilityRole={seekable ? 'button' : 'text'}
      accessibilityLabel={
        translation ? `${line.text}\n${translation}` : line.text || (synced ? '간주' : '문단 구분')
      }
      accessibilityHint={seekable ? '이 가사가 시작되는 위치로 이동' : undefined}
      accessibilityState={synced ? { selected: active } : undefined}
      onPress={() => {
        if (line.time !== null) {
          onSeek(line.time);
        }
      }}
      style={styles.row}
    >
      <AnimatedRow style={animatedStyle}>
        <Text
          textLocale={textLocale}
          style={[
            styles.lyric,
            largeText && styles.largeLyric,
            active && accentColor ? { color: accentColor } : undefined,
          ]}
        >
          {line.text || (synced ? '···' : ' ')}
        </Text>
        {!!translation && (
          <Text
            textLocale={translationLocale}
            style={[
              styles.translation,
              largeText && styles.largeTranslation,
              highlightColor ? { color: highlightColor } : undefined,
            ]}
          >
            {translation}
          </Text>
        )}
      </AnimatedRow>
    </Pressable>
  );
});

// Own the scrolling state per track/source so returning to the player starts
// at the current engine position, without briefly rendering another track.
const LyricLines = memo(function LyricLines({
  lines,
  synced,
  translations,
  textLocale,
  translationLocale,
  offsetMs = 0,
  accentColor,
  highlightColor,
  largeText,
  split,
}: {
  lines: LyricLine[];
  synced: boolean;
  translations?: TranslatedLyrics;
  textLocale?: string;
  translationLocale?: string;
  offsetMs?: number;
  accentColor?: string;
  highlightColor?: string;
  largeText?: boolean;
  split?: boolean;
}) {
  const duration = usePlaybackStore((state) => state.duration);
  const buffering = usePlaybackStore((state) => state.buffering);
  const active = useActiveLyricIndex(lines, synced, offsetMs);
  const {
    listRef,
    following,
    resume,
    CellRenderer,
    onScroll,
    onLayout,
    onContentSizeChange,
    onScrollBeginDrag,
    onScrollToIndexFailed,
  } = useLyricScroll(active, synced, translations);
  const [error, setError] = useState<string | null>(null);
  const seekToLine = useCallback(
    (time: number) => {
      const target = lyricPlaybackTime(time, offsetMs);
      if (buffering || duration <= 0 || target > duration) {
        return;
      }
      playHaptic('seek');
      setError(null);
      void seek(target)
        .then(resume)
        .catch(() => setError('재생 위치를 변경하지 못했습니다. 다시 눌러 주세요.'));
    },
    [buffering, duration, offsetMs, resume],
  );
  const extraData = useMemo(
    () => ({
      active,
      duration,
      buffering,
      translations,
      offsetMs,
      accentColor,
      highlightColor,
      largeText,
    }),
    [active, duration, buffering, translations, offsetMs, accentColor, highlightColor, largeText],
  );
  const renderItem = useCallback<ListRenderItem<LyricLine>>(
    ({ item, index }) => (
      <LyricRow
        line={item}
        translation={translations?.[item.id]}
        textLocale={textLocale}
        translationLocale={translationLocale}
        active={index === active}
        past={active >= 0 && index < active}
        synced={synced}
        seekable={
          synced &&
          !buffering &&
          duration > 0 &&
          item.time !== null &&
          lyricPlaybackTime(item.time, offsetMs) <= duration
        }
        onSeek={seekToLine}
        accentColor={accentColor}
        highlightColor={highlightColor}
        largeText={largeText}
      />
    ),
    [
      active,
      buffering,
      duration,
      offsetMs,
      seekToLine,
      synced,
      translations,
      textLocale,
      translationLocale,
      accentColor,
      highlightColor,
      largeText,
    ],
  );
  let listContentStyle: { paddingTop: number; paddingBottom: number };
  if (split) {
    listContentStyle = { paddingTop: largeText ? 28 : 22, paddingBottom: largeText ? 96 : 84 };
  } else {
    listContentStyle = styles.listContent;
  }
  return (
    <View style={styles.lines}>
      <LyricsEdgeFade edgeHeight={largeText ? 36 : 28}>
        <AnimatedLyricList
          ref={listRef}
          data={lines}
          extraData={extraData}
          keyExtractor={lyricKey}
          showsVerticalScrollIndicator={false}
          initialNumToRender={10}
          windowSize={7}
          contentContainerStyle={listContentStyle}
          CellRendererComponent={CellRenderer}
          onScroll={onScroll}
          scrollEventThrottle={16}
          onLayout={onLayout}
          onContentSizeChange={onContentSizeChange}
          onScrollBeginDrag={onScrollBeginDrag}
          onScrollToIndexFailed={onScrollToIndexFailed}
          renderItem={renderItem}
        />
      </LyricsEdgeFade>
      {synced && !following && (
        <Pressable accessibilityRole="button" onPress={resume} style={styles.follow}>
          <Ionicons name="locate-outline" color="white" size={16} />
          <Text style={styles.followText}>현재 가사로</Text>
        </Pressable>
      )}
      {!!error && <Text style={styles.error}>{error}</Text>}
    </View>
  );
});

export function LyricsPanel({
  song,
  source,
  onSourceChange,
  accentColor,
  highlightColor,
  largeText = false,
  split = false,
  verticalInset,
  maxWidth,
}: {
  song: Song;
  source: LyricsSource;
  onSourceChange: (source: LyricsSource) => void;
  accentColor?: string;
  highlightColor?: string;
  largeText?: boolean;
  split?: boolean;
  verticalInset?: number;
  maxWidth?: number;
}) {
  const duration = usePlaybackStore((state) => state.duration);
  const [searchOpen, setSearchOpen] = useState(false);
  const lyrics = useLyrics(song, source, duration);
  const needsSearch = ['manual', 'metadata', 'disabled', 'unavailable'].includes(
    lyrics.data?.reason ?? '',
  );
  const findAgain = needsSearch ? () => setSearchOpen(true) : lyrics.refresh;
  const changeSource = (value: LyricsSource) => {
    if (value !== source) {
      playHaptic('selection');
    }
    setSearchOpen(false);
    onSourceChange(value);
  };
  const data = lyrics.data;
  const timing = useLyricTiming(song, data?.kind === 'synced' ? data.provider : undefined);
  const translation = useLyricsTranslation(data, lyrics.identity);
  const sourceName = data ? providerLabels[data.provider] : '';
  const reasons = {
    manual: '검색 버튼에서 원하는 가사를 선택해 주세요.',
    unmatched: '곡 정보나 버전이 일치하는 가사가 없습니다.',
    metadata: '제목 또는 아티스트가 없습니다. 직접 검색해 주세요.',
    disabled: '이 곡에 사용할 수 있는 가사 소스가 없습니다.',
    unavailable: '선택한 가사를 확인할 수 없습니다. 직접 검색해 주세요.',
  };
  const missing = data?.reason ? reasons[data.reason] : '이 곡의 가사를 찾지 못했어요';
  const lyricsKey = `${song.id}:${source}:${data?.provider}:${data?.kind}`;
  let lyricsContent: React.ReactNode;
  if (
    lyrics.isPending ||
    (lyrics.isFetching && (!data || data.kind === 'missing' || data.kind === 'instrumental'))
  ) {
    lyricsContent = (
      <View style={styles.message}>
        <ActivityIndicator color="white" />
        <Text style={styles.messageText}>가사를 찾고 있어요</Text>
      </View>
    );
  } else if (lyrics.isError && (!data || data.kind === 'missing' || data.kind === 'instrumental')) {
    lyricsContent = (
      <View style={styles.message}>
        <Ionicons name="cloud-offline-outline" size={32} color="#FFFFFFAA" />
        <Text style={styles.messageText}>
          {lyrics.error instanceof Error ? lyrics.error.message : '가사를 불러오지 못했습니다.'}
        </Text>
        <Pressable
          accessibilityRole="button"
          disabled={lyrics.isFetching}
          onPress={findAgain}
          style={styles.retry}
        >
          <Text style={styles.retryText}>다시 시도</Text>
        </Pressable>
      </View>
    );
  } else if (data?.kind === 'missing' || data?.kind === 'instrumental') {
    lyricsContent = (
      <View style={styles.message}>
        <Ionicons name="musical-note-outline" size={34} color="#FFFFFF99" />
        <Text style={styles.messageText}>
          {data.kind === 'instrumental' ? '가사가 없는 연주곡입니다' : missing}
        </Text>
        <Text style={styles.hint}>
          {source === 'nas'
            ? 'NAS에 저장된 가사가 있는지 확인하거나 온라인 가사를 선택해 주세요.'
            : '곡 제목·아티스트·앨범 태그가 정확한지 확인해 주세요.'}
        </Text>
        <Pressable
          accessibilityRole="button"
          disabled={lyrics.isFetching}
          onPress={findAgain}
          style={styles.retry}
        >
          <Text style={styles.retryText}>
            {needsSearch ? '가사 검색 및 가져오기' : '다시 찾기'}
          </Text>
        </Pressable>
      </View>
    );
  } else if (data) {
    lyricsContent = (
      <LyricLines
        largeText={largeText}
        split={split}
        accentColor={accentColor}
        highlightColor={highlightColor}
        key={lyricsKey}
        lines={data.lines}
        synced={data.kind === 'synced'}
        offsetMs={timing.offsetMs}
        translations={translation.shown ? translation.lines : undefined}
        textLocale={
          translation.shown && !translation.autoDetect
            ? translation.preferences.options.source
            : japaneseMetadataLocale(song.title, song.artist, song.albumArtist, song.album)
        }
        translationLocale={translation.shown ? translation.preferences.options.target : undefined}
      />
    );
  } else {
    lyricsContent = null;
  }
  let lyricsDescription: string = '';
  if (data) {
    if (data.kind === 'synced') {
      lyricsDescription = data.lines.some((line) => line.words?.length)
        ? '단어 시간 포함 · 줄 단위 재생 표시'
        : '재생 시간에 맞춰 표시 · 가사를 눌러 이동';
    } else if (data.kind === 'plain') {
      lyricsDescription = '시간 정보가 없는 일반 가사';
    } else {
      lyricsDescription = '연주곡';
    }
  }
  let panelInsetStyle: { paddingTop: number; paddingBottom: number; maxWidth: number } | undefined;
  if (split) {
    panelInsetStyle = { paddingTop: 0, paddingBottom: 0, maxWidth: maxWidth ?? 680 };
  } else if (verticalInset !== undefined) {
    panelInsetStyle = {
      paddingTop: verticalInset,
      paddingBottom: verticalInset,
      maxWidth: maxWidth ?? 620,
    };
  }
  const controlsBottomSpacing = split ? 16 : 7;
  const headerContent = (
    <>
      <View style={[styles.header, split && styles.splitHeader]}>
        <Text numberOfLines={1} style={[styles.heading, largeText && styles.largeHeading]}>
          가사
        </Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="가사 다시 찾기"
          hitSlop={split ? 8 : undefined}
          disabled={lyrics.isFetching}
          onPress={findAgain}
          style={[styles.findAgain, split && styles.splitFindAgain]}
        >
          {lyrics.isFetching ? (
            <ActivityIndicator color="white" size="small" />
          ) : (
            <Ionicons name="refresh-outline" size={20} color="white" />
          )}
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="수동 가사 검색 및 가져오기"
          hitSlop={split ? 8 : 4}
          style={[styles.search, split && styles.splitFindAgain]}
          onPress={() => setSearchOpen(true)}
        >
          <Ionicons name="search-outline" size={20} color="#FFFFFFAA" />
        </Pressable>
        <LyricsSourceControl
          compact={split}
          source={source === 'nas' && !providerForSong(song).lyrics ? 'auto' : source}
          serverAvailable={!!providerForSong(song).lyrics}
          onChange={changeSource}
        />
      </View>
      {data?.kind === 'synced' ? (
        <LyricsTimingControls
          key={timing.key}
          timing={timing}
          translation={translation}
          bottomSpacing={controlsBottomSpacing}
        />
      ) : (
        translation.enabled &&
        data?.kind === 'plain' && (
          <LyricsTranslationControls
            translation={translation}
            bottomSpacing={controlsBottomSpacing}
          />
        )
      )}
    </>
  );
  const footerContent = (
    <>
      {lyrics.isRefetchError && data && (data.kind === 'plain' || data.kind === 'synced') && (
        <Text accessibilityRole="alert" style={styles.error}>
          {lyrics.error?.message}
        </Text>
      )}
      {data && data.kind !== 'missing' && (
        <Text
          numberOfLines={split ? 1 : undefined}
          style={[styles.credit, split && styles.splitCredit]}
        >
          {lyrics.offline && '저장된 가사 · '}
          {sourceName} · {lyricsDescription}
        </Text>
      )}
    </>
  );
  return (
    <View style={[styles.panel, panelInsetStyle]}>
      <View style={split ? styles.fixedHeader : undefined}>{headerContent}</View>
      {lyricsContent}
      {searchOpen && (
        <LyricsSearch
          key={lyrics.identity + ':' + lyrics.generation}
          song={song}
          duration={duration}
          onClose={() => setSearchOpen(false)}
          onSelected={() => changeSource('auto')}
        />
      )}
      {split ? <View style={styles.splitFooter}>{footerContent}</View> : footerContent}
    </View>
  );
}

const styles = StyleSheet.create({
  panel: {
    flex: 1,
    width: '100%',
    maxWidth: 620,
    alignSelf: 'center',
    paddingTop: 16,
    paddingBottom: 16,
  },
  fixedHeader: {
    flexShrink: 0,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
  },
  splitHeader: {
    minHeight: 28,
    marginBottom: 12,
  },
  search: {
    marginRight: 'auto',
    minWidth: 36,
    minHeight: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  findAgain: {
    marginLeft: 8,
    minWidth: 40,
    minHeight: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  splitFindAgain: {
    minWidth: 28,
    minHeight: 28,
  },
  heading: { color: 'white', fontSize: 20, fontWeight: '800', lineHeight: 26, flexShrink: 0 },
  largeHeading: { fontSize: 23, lineHeight: 28 },
  lines: { flex: 1, minHeight: 0 },
  listContent: { paddingTop: 18, paddingBottom: 120 },
  row: { paddingVertical: 13 },
  lyric: { color: 'white', fontSize: 30, fontWeight: '800', lineHeight: 40, letterSpacing: -0.5 },
  largeLyric: { fontSize: 34, lineHeight: 46 },
  translation: { color: '#FFE4EB', fontSize: 18, fontWeight: '500', lineHeight: 27, marginTop: 7 },
  largeTranslation: { fontSize: 19, lineHeight: 28 },
  message: { flex: 1, justifyContent: 'center', alignItems: 'center', gap: 15 },
  messageText: { color: '#FFFFFFD9', fontSize: 16, lineHeight: 24, textAlign: 'center' },
  hint: { color: '#FFFFFF88', fontSize: 12, lineHeight: 19, textAlign: 'center' },
  retry: {
    paddingHorizontal: 20,
    paddingVertical: 10,
    borderRadius: 20,
    backgroundColor: '#FFFFFF20',
  },
  retryText: { color: 'white', fontSize: 13, fontWeight: '700' },
  follow: {
    position: 'absolute',
    bottom: 8,
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#242030E8',
    paddingHorizontal: 15,
    paddingVertical: 10,
    borderRadius: 20,
  },
  followText: { color: 'white', fontSize: 12, fontWeight: '700' },
  splitFooter: {
    flexShrink: 0,
    minHeight: 16,
    marginTop: 14,
    justifyContent: 'flex-end',
  },
  credit: { color: '#FFFFFF88', fontSize: 11, marginTop: 7 },
  splitCredit: { fontSize: 12, lineHeight: 16, marginTop: 0, includeFontPadding: false },
  error: { color: '#FFE2E7', fontSize: 12, textAlign: 'center', marginTop: 5 },
});
