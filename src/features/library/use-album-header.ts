import { useCallback, useEffect, useState } from 'react';
import { Platform, type FlatList, type ScrollViewProps } from 'react-native';
import {
  useAnimatedReaction,
  useAnimatedRef,
  useAnimatedStyle,
  useScrollOffset,
  useSharedValue,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import type { AlbumTrackRow } from './album-disc-layout';

const nativeStretch = Platform.OS === 'ios';

/** Fade shortly before the song surface reaches the bottom of the floating header. */
export function albumHeaderProgress(offset: number, heroHeight: number, headerHeight: number) {
  'worklet';
  const start = Math.max(0, heroHeight - headerHeight - 56);
  return Math.max(0, Math.min(1, (offset - start) / 56));
}

export function useAlbumHeader(albumId: string, heroHeight: number, headerHeight: number) {
  const listRef = useAnimatedRef<FlatList<AlbumTrackRow>>();
  const offset = useSharedValue(0);
  // Observe the native view so the list's JS callback remains available to the scroll edge fade.
  useScrollOffset(nativeStretch ? listRef : null, offset);
  const [overSongs, setOverSongs] = useState(false);
  useEffect(() => {
    offset.set(0);
  }, [albumId, offset]);
  const headerProgress = () => {
    'worklet';
    return albumHeaderProgress(offset.get(), heroHeight, headerHeight);
  };
  useAnimatedReaction(
    () => headerProgress() >= 0.5,
    (next, previous) => {
      if (next !== previous) {
        scheduleOnRN(setOverSongs, next);
      }
    },
  );
  const onScroll = useCallback<NonNullable<ScrollViewProps['onScroll']>>(
    ({ nativeEvent: { contentOffset, contentInset } }) => {
      offset.set(Math.max(0, contentOffset.y + (contentInset?.top ?? 0)));
    },
    [offset],
  );
  const gradientStyle = useAnimatedStyle(() => ({ opacity: headerProgress() }));
  const backdropStyle = useAnimatedStyle(() => {
    if (!nativeStretch) {
      return {};
    }
    // The list rests at y = 0 with automatic insets disabled. Keep covering the
    // exposed area if the native refresh control temporarily holds it below zero.
    const pull = Math.max(0, -offset.get());
    return { transform: [{ scaleY: 1 + pull / Math.max(heroHeight, 1) }] };
  });
  return {
    listRef: nativeStretch ? listRef : undefined,
    onScroll: nativeStretch ? undefined : onScroll,
    gradientStyle,
    backdropStyle,
    overSongs,
  };
}
