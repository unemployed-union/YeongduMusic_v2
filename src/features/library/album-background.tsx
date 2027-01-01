import { useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useReducedMotion } from 'react-native-reanimated';
import { AmbientBackgroundLayer } from '@/features/playback/ambient-background-layer';
import {
  createAmbientPalette,
  DEFAULT_AMBIENT_PALETTE,
  withAlpha,
} from '@/features/playback/artwork-colors';
import { usePlaybackVisibility } from '@/features/playback/use-playback-visibility';
import { useLowPowerMode } from '@/services/playback/use-low-power-mode';
import { cachedBackground } from '@/services/artwork/palette';
import { usePlayerBackgroundPreferences } from '@/stores/player-background-preferences';
import {
  albumBackground,
  type BackgroundOptions,
} from '@/features/settings/player-background-preferences';

export function useAlbumBackgroundOptions() {
  return usePlayerBackgroundPreferences((state) => albumBackground(state.preferences));
}

export function useAlbumBackground(
  uri: string | undefined,
  palette: readonly [string, string] | undefined,
) {
  const primary = palette?.[0];
  const secondary = palette?.[1];
  // Only receive the URI once extraction completes. Retain the visible album
  // even if subsequent playback evicts its entry from the shared cache.
  const cached = useMemo(() => (uri ? cachedBackground(uri) : null), [uri]);
  const ambient = useMemo(() => {
    if (cached && cached.ambient !== DEFAULT_AMBIENT_PALETTE) {
      return cached.ambient;
    }
    if (primary && secondary) {
      return createAmbientPalette(primary, secondary);
    }
    return null;
  }, [cached, primary, secondary]);
  return { ambient, artworkUri: cached?.artworkUri ?? null };
}

type Props = {
  options: BackgroundOptions;
  ambient: NonNullable<ReturnType<typeof useAlbumBackground>['ambient']>;
  artworkUri: string | null;
  split: boolean;
  theme: string;
  paneWidth: number;
  maxWidth: number;
  covered: boolean;
};

export function AlbumBackground({
  options,
  ambient,
  artworkUri,
  split,
  theme,
  paneWidth,
  maxWidth,
  covered,
}: Props) {
  const [{ width, height }, setSize] = useState({ width: 0, height: 0 });
  const visible = usePlaybackVisibility();
  const reduced = useReducedMotion();
  const moving =
    visible && !covered && !reduced && options.motion !== 0 && options.mode === 'dynamic';
  const lowPower = useLowPowerMode(moving && options.pauseOnLowPower);
  const edge = Math.max(0, width - maxWidth) / 2 + paneWidth + 22;
  const boundary = Math.min(0.85, edge / Math.max(width, 1));
  return (
    <View
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[StyleSheet.absoluteFill, { overflow: 'hidden' }]}
      onLayout={({ nativeEvent: { layout } }) => {
        const w = Math.round(layout.width);
        const h = Math.round(layout.height);
        if (w !== width || h !== height) {
          setSize({ width: w, height: h });
        }
      }}
    >
      {width > 0 && height > 0 && (
        <>
          <AmbientBackgroundLayer
            imageLimit={384}
            ambient={ambient}
            artworkUri={artworkUri}
            motion={options.motion}
            brightness={options.brightness}
            intensity={options.intensity}
            blurStrength={options.blurStrength}
            split={split || width > height}
            width={width}
            height={height}
            animateMotion={moving && !lowPower}
            blurOnly={options.mode === 'blur'}
          />
          {split && (
            <LinearGradient
              style={StyleSheet.absoluteFill}
              colors={[
                withAlpha(theme, 0),
                withAlpha(theme, 0.05),
                withAlpha(theme, 0.86),
                withAlpha(theme, 0.95),
              ]}
              locations={[0, Math.max(0.01, boundary - 0.06), boundary + 0.03, 1]}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 0 }}
            />
          )}
        </>
      )}
    </View>
  );
}
