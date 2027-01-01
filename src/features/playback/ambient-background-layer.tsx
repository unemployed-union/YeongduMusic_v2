import { memo, useEffect, useMemo, useState } from 'react';
import { Image, Platform, StyleSheet, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';
import { tuneAmbientPalette, withAlpha, type AmbientPalette } from './artwork-colors';

const CLOUD_A_DURATION_MS = 28000;
const CLOUD_B_DURATION_MS = 39000;
const WASH_BREATHE_DURATION_MS = 33000;

export type AmbientBackgroundLayerProps = {
  ambient: AmbientPalette;
  artworkUri: string | null;
  brightness: number;
  intensity: number;
  blurStrength: number;
  split: boolean;
  width: number;
  height: number;
  animateMotion: boolean;
  motion?: number;
  blurOnly?: boolean;
  imageLimit?: number;
};

/**
 * Pure GPU / UI-thread organic multi-layer ambient background.
 * Uses oversized low-resolution blurred artwork clouds, multi-directional palette washes,
 * and adaptive luminance-aware readability scrims.
 */
export const AmbientBackgroundLayer = memo(function AmbientBackgroundLayer({
  ambient,
  artworkUri,
  brightness,
  intensity,
  blurStrength,
  split,
  width,
  height,
  animateMotion,
  motion = 50,
  blurOnly = false,
  imageLimit,
}: AmbientBackgroundLayerProps) {
  const [failedUri, setFailedUri] = useState<string | null>(null);
  const effectiveArtworkUri = artworkUri && failedUri !== artworkUri ? artworkUri : null;
  const hasArtwork = effectiveArtworkUri !== null;

  const tuned = useMemo(
    () => tuneAmbientPalette(ambient, { brightness, intensity, blurStrength }),
    [ambient, brightness, intensity, blurStrength],
  );

  // Use oversized square canvases centered over the viewport so drift & rotation never expose edges.
  const safeWidth = Math.max(1, width);
  const safeHeight = Math.max(1, height);
  const cloudSize = Math.ceil(Math.max(safeWidth, safeHeight) * (blurOnly ? 1.08 : 1.48));
  // Request a small decode target and enlarge the blurred result as a single layer.
  const imageSize = Math.min(cloudSize, imageLimit ?? cloudSize);
  const scale = cloudSize / imageSize;
  const imageStyle = {
    width: imageSize,
    height: imageSize,
    left: (cloudSize - imageSize) / 2,
    top: (cloudSize - imageSize) / 2,
    transform: [{ scale }],
  };
  const primaryBlur = Platform.OS === 'ios' ? tuned.primaryBlurIos : tuned.primaryBlurAndroid;
  const secondaryBlur = Platform.OS === 'ios' ? tuned.secondaryBlurIos : tuned.secondaryBlurAndroid;

  const driftA = useSharedValue(0);
  const driftB = useSharedValue(0);
  const breathe = useSharedValue(0);

  useEffect(() => {
    cancelAnimation(driftA);
    cancelAnimation(driftB);
    cancelAnimation(breathe);

    if (!animateMotion || motion === 0) {
      driftA.set(0);
      driftB.set(0);
      breathe.set(0);
      return;
    }

    const period = 1.5 - motion / 100;
    driftA.set(
      withRepeat(
        withTiming(1, { duration: CLOUD_A_DURATION_MS * period, easing: Easing.inOut(Easing.sin) }),
        -1,
        true,
      ),
    );
    driftB.set(
      withRepeat(
        withTiming(1, { duration: CLOUD_B_DURATION_MS * period, easing: Easing.inOut(Easing.sin) }),
        -1,
        true,
      ),
    );
    breathe.set(
      withRepeat(
        withTiming(1, {
          duration: WASH_BREATHE_DURATION_MS * period,
          easing: Easing.inOut(Easing.sin),
        }),
        -1,
        true,
      ),
    );

    return () => {
      cancelAnimation(driftA);
      cancelAnimation(driftB);
      cancelAnimation(breathe);
    };
  }, [animateMotion, breathe, driftA, driftB, motion]);

  const maxShiftX = Math.round(safeWidth * 0.05);
  const maxShiftY = Math.round(safeHeight * 0.045);

  const cloudAStyle = useAnimatedStyle(() => {
    const t = driftA.get();
    return {
      transform: [
        { translateX: (t - 0.5) * maxShiftX * 2 },
        { translateY: (0.5 - t) * maxShiftY * 1.6 },
        { rotate: `${-5 + t * 10}deg` },
        { scale: 1.05 + t * 0.08 },
      ],
    };
  });

  const cloudBOffsetX = split ? Math.round(safeWidth * 0.09) : 0;
  const cloudBOffsetY = split ? 0 : Math.round(safeHeight * 0.07);

  const cloudBStyle = useAnimatedStyle(() => {
    const t = driftB.get();
    return {
      transform: [
        { translateX: cloudBOffsetX + (0.5 - t) * maxShiftX * 2.1 },
        { translateY: cloudBOffsetY + (t - 0.5) * maxShiftY * 1.8 },
        { rotate: `${172 + t * 16}deg` },
        { scale: 1.08 + (1 - t) * 0.09 },
      ],
    };
  });

  const washGlowBaseOpacity = hasArtwork ? 0.34 : 0.72;
  const washGlowStyle = useAnimatedStyle(() => {
    const t = breathe.get();
    return {
      opacity: washGlowBaseOpacity + t * (hasArtwork ? 0.14 : 0.2),
    };
  });

  const cloudFrameStyle = useMemo(
    () => ({
      position: 'absolute' as const,
      width: cloudSize,
      height: cloudSize,
      left: (safeWidth - cloudSize) / 2,
      top: (safeHeight - cloudSize) / 2,
    }),
    [cloudSize, safeHeight, safeWidth],
  );

  const baseStart = split ? { x: 0.08, y: 0.0 } : { x: 0.15, y: 0.0 };
  const baseEnd = split ? { x: 0.92, y: 1.0 } : { x: 0.85, y: 1.0 };

  const primaryWashAlpha = hasArtwork ? 0.42 : 0.68;
  const secondaryWashAlpha = hasArtwork ? 0.36 : 0.6;
  const accentWashAlpha = hasArtwork ? 0.28 : 0.52;

  return (
    <View
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[styles.fill, styles.clip, { backgroundColor: tuned.baseDeep }]}
    >
      {/* Layer 0: Deep anchored base gradient */}
      <LinearGradient
        colors={[tuned.baseTop, tuned.baseMid, tuned.baseDeep]}
        locations={[0, 0.54, 1]}
        start={baseStart}
        end={baseEnd}
        style={styles.fill}
      />

      {/* Layer 1: Organic low-resolution blurred artwork color clouds */}
      {hasArtwork && effectiveArtworkUri && (
        <>
          <Animated.View style={[cloudFrameStyle, cloudAStyle]}>
            <Image
              source={{ uri: effectiveArtworkUri }}
              resizeMethod={imageLimit ? 'resize' : 'auto'}
              blurRadius={Math.ceil((blurOnly ? primaryBlur + 20 : primaryBlur) / scale)}
              resizeMode="cover"
              fadeDuration={0}
              onError={() => setFailedUri(effectiveArtworkUri)}
              style={[
                imageStyle,
                { opacity: blurOnly ? 0.48 + intensity * 0.004 : tuned.cloudPrimaryOpacity },
              ]}
            />
          </Animated.View>
          {!blurOnly && (
            <Animated.View style={[cloudFrameStyle, cloudBStyle]}>
              <Image
                source={{ uri: effectiveArtworkUri }}
                resizeMethod={imageLimit ? 'resize' : 'auto'}
                blurRadius={Math.ceil(secondaryBlur / scale)}
                resizeMode="cover"
                fadeDuration={0}
                onError={() => setFailedUri(effectiveArtworkUri)}
                style={[imageStyle, { opacity: tuned.cloudSecondaryOpacity }]}
              />
            </Animated.View>
          )}
        </>
      )}

      {(!blurOnly || !hasArtwork) && (
        <>
          {/* Layer 2: Multi-directional atmospheric palette washes */}
          <LinearGradient
            colors={[
              withAlpha(tuned.washPrimary, primaryWashAlpha),
              withAlpha(tuned.washPrimary, primaryWashAlpha * 0.35),
              withAlpha(tuned.washPrimary, 0),
            ]}
            locations={[0, 0.46, 0.92]}
            start={split ? { x: 0.0, y: 0.1 } : { x: 0.5, y: 0.0 }}
            end={split ? { x: 0.78, y: 0.92 } : { x: 0.5, y: 0.78 }}
            style={styles.fill}
          />
          <LinearGradient
            colors={[
              withAlpha(tuned.washSecondary, 0),
              withAlpha(tuned.washSecondary, secondaryWashAlpha * 0.42),
              withAlpha(tuned.washSecondary, secondaryWashAlpha),
            ]}
            locations={[0.08, 0.58, 1]}
            start={split ? { x: 0.18, y: 0.05 } : { x: 0.1, y: 0.25 }}
            end={split ? { x: 1.0, y: 0.95 } : { x: 0.9, y: 1.0 }}
            style={styles.fill}
          />
          <Animated.View style={[styles.fill, washGlowStyle]}>
            <LinearGradient
              colors={[
                withAlpha(tuned.washGlow, accentWashAlpha),
                withAlpha(tuned.washAccent, accentWashAlpha * 0.48),
                withAlpha(tuned.washAccent, 0),
              ]}
              locations={[0, 0.42, 0.88]}
              start={split ? { x: 0.32, y: 0.0 } : { x: 0.85, y: 0.12 }}
              end={split ? { x: 0.76, y: 1.0 } : { x: 0.15, y: 0.88 }}
              style={styles.fill}
            />
          </Animated.View>
        </>
      )}
      {/* Layer 3: Adaptive readability & positional contrast scrim */}
      <LinearGradient
        colors={[
          withAlpha(tuned.scrimColor, tuned.scrimTopAlpha),
          withAlpha(tuned.scrimColor, tuned.scrimMidAlpha),
          withAlpha(tuned.scrimColor, tuned.scrimBottomAlpha),
        ]}
        locations={[0, 0.45, 1]}
        start={{ x: 0.5, y: 0 }}
        end={{ x: 0.5, y: 1 }}
        style={styles.fill}
      />
      {split && (
        <LinearGradient
          colors={[
            withAlpha(tuned.scrimColor, 0),
            withAlpha(tuned.scrimColor, tuned.lyricsScrimAlpha * 0.38),
            withAlpha(tuned.scrimColor, tuned.lyricsScrimAlpha),
          ]}
          locations={[0.28, 0.56, 1]}
          start={{ x: 0, y: 0.5 }}
          end={{ x: 1, y: 0.5 }}
          style={styles.fill}
        />
      )}
    </View>
  );
});

const styles = StyleSheet.create({
  fill: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    bottom: 0,
  },
  clip: {
    overflow: 'hidden',
  },
});
