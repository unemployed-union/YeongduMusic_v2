import { ActivityIndicator, Platform, Pressable, StyleSheet, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { Text } from '@/components/text';
import { PlaybackGlyph } from '@/components/playback-glyph';
import { GlassBackdrop } from '@/components/glass-backdrop';
import { next, previous, togglePlayback } from '@/services/playback/controller';
import { playHaptic } from '@/services/haptics';
import type { RepeatMode } from '@/stores/playback';

const ROW_PADDING = 4;
const MODE_SIZE = 24;
const SKIP_SIZE = 30;
const PLAY_SIZE = 68;
const TOUCH_SIZE = 48;
const MAX_CONTROLS_WIDTH = 380;

interface Props {
  width: number;
  playing: boolean;
  buffering: boolean;
  shuffle: boolean;
  repeat: RepeatMode;
  colors: { accent: string; onAccent: string };
  glass: { enabled: boolean };
  onToggleShuffle(): void;
  onCycleRepeat(): void;
  split?: boolean;
  tabletScale?: boolean;
  maxWidth?: number;
}
export function PlayerTransportControls({
  width,
  playing,
  buffering,
  shuffle,
  repeat,
  colors,
  glass,
  onToggleShuffle,
  onCycleRepeat,
  split = false,
  tabletScale = false,
  maxWidth,
}: Props) {
  const ios = Platform.OS === 'ios';
  const android = Platform.OS === 'android';
  const modeSize = tabletScale ? 26 : MODE_SIZE;
  const skipSize = tabletScale ? 34 : SKIP_SIZE;
  let playSize = PLAY_SIZE;
  if (ios && split) {
    playSize = tabletScale ? 52 : 48;
  } else if (tabletScale) {
    playSize = 76;
  }
  const playRadius = playSize / 2;
  const playIconSize = tabletScale ? 36 : 32;
  const playIconBox = tabletScale ? 40 : 36;
  const iosGlyphSize = tabletScale ? 44 : 40;
  const resolvedMaxWidth = maxWidth ?? MAX_CONTROLS_WIDTH;

  // Share each gap without overlapping targets. The parent clips the outer edges.
  const effectiveWidth = Math.min(width, resolvedMaxWidth);
  const occupied = 2 * ROW_PADDING + 2 * modeSize + 2 * skipSize + playSize;
  const gap = Math.max(0, Math.floor((effectiveWidth - occupied) / 4));
  const skipPadding = (TOUCH_SIZE - skipSize) / 2;
  const modePadding = (TOUCH_SIZE - modeSize) / 2;
  const skipInset = Math.min(skipPadding, Math.floor(gap / 2));
  const edgeInset = Math.min(TOUCH_SIZE - modeSize - ROW_PADDING, gap - skipInset);
  const edgeHitSlop = { top: modePadding, bottom: modePadding, left: edgeInset, right: edgeInset };
  const skipHitSlop = { top: skipPadding, bottom: skipPadding, left: skipInset, right: skipInset };

  const repeatLabel = { off: '끔', one: '한 곡', all: '전체' }[repeat];
  let playbackIndicator: React.ReactNode;
  if (buffering) {
    playbackIndicator = (
      <ActivityIndicator color={ios || glass.enabled ? 'white' : colors.onAccent} />
    );
  } else if (ios) {
    playbackIndicator = <PlaybackGlyph playing={playing} color="white" size={iosGlyphSize} />;
  } else {
    playbackIndicator = (
      <Ionicons
        name={playing ? 'pause' : 'play'}
        size={playIconSize}
        color={glass.enabled ? 'white' : colors.onAccent}
        style={[
          styles.playIcon,
          { width: playIconBox, height: playIconBox, lineHeight: playIconBox },
          !playing && styles.playIconTriangle,
        ]}
      />
    );
  }
  return (
    <View
      style={[
        styles.controls,
        { maxWidth: resolvedMaxWidth, marginTop: tabletScale ? 26 : 30 },
      ]}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="셔플"
        accessibilityState={{ selected: shuffle }}
        hitSlop={android ? edgeHitSlop : undefined}
        style={ios && styles.secondaryControl}
        onPress={() => {
          playHaptic('selection');
          onToggleShuffle();
        }}
      >
        <Ionicons name="shuffle" size={modeSize} color={shuffle ? colors.accent : '#FFFFFF88'} />
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="이전 곡"
        hitSlop={android ? skipHitSlop : undefined}
        style={ios && styles.secondaryControl}
        onPress={() => {
          playHaptic('playback');
          void previous().catch(() => {});
        }}
      >
        <Ionicons name="play-skip-back" size={skipSize} color="white" />
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={playing ? '일시정지' : '재생'}
        accessibilityState={{ busy: buffering }}
        onPress={() => {
          playHaptic('playback');
          togglePlayback();
        }}
        style={[
          styles.playControl,
          {
            width: playSize,
            height: playSize,
            borderRadius: playRadius,
            backgroundColor: ios || glass.enabled ? 'transparent' : colors.accent,
          },
        ]}
      >
        {!ios && glass.enabled && (
          <GlassBackdrop
            dark
            interactive
            tintColor={colors.accent + '38'}
            style={{ borderRadius: playRadius }}
          />
        )}
        {playbackIndicator}
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="다음 곡"
        hitSlop={android ? skipHitSlop : undefined}
        style={ios && styles.secondaryControl}
        onPress={() => {
          playHaptic('playback');
          void next().catch(() => {});
        }}
      >
        <Ionicons name="play-skip-forward" size={skipSize} color="white" />
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`반복 ${repeatLabel}`}
        accessibilityState={{ selected: repeat !== 'off' }}
        hitSlop={android ? edgeHitSlop : undefined}
        style={ios && styles.secondaryControl}
        onPress={() => {
          playHaptic('selection');
          onCycleRepeat();
        }}
      >
        <Ionicons
          name={repeat === 'one' ? 'repeat-outline' : 'repeat'}
          size={modeSize}
          color={repeat === 'off' ? '#FFFFFF88' : colors.accent}
        />
        {repeat === 'one' && <Text style={[styles.repeatOne, { color: colors.accent }]}>1</Text>}
      </Pressable>
    </View>
  );
}
export const styles = StyleSheet.create({
  secondaryControl: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  controls: {
    width: '100%',
    maxWidth: MAX_CONTROLS_WIDTH,
    alignSelf: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 30,
    paddingHorizontal: ROW_PADDING,
  },
  playControl: {
    width: PLAY_SIZE,
    height: PLAY_SIZE,
    borderRadius: 34,
    flexShrink: 0,
    backgroundColor: 'white',
    justifyContent: 'center',
    alignItems: 'center',
  },
  playIcon: {
    width: 36,
    height: 36,
    lineHeight: 36,
    textAlign: 'center',
    textAlignVertical: 'center',
    includeFontPadding: false,
  },
  playIconTriangle: { transform: [{ translateX: 2 }] },
  repeatOne: {
    position: 'absolute',
    right: -3,
    bottom: -7,
    color: 'white',
    fontSize: 11,
    fontWeight: '900',
  },
});
