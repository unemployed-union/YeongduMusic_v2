import { useCallback, useEffect, useMemo, useReducer, useState } from 'react';
import { StyleSheet, useWindowDimensions, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { useAppearancePreferences } from '@/stores/appearance-preferences';
import { usePlayerBackgroundStore } from '@/stores/player-background';
import { usePlayerBackgroundPreferences } from '@/stores/player-background-preferences';
import { useLowPowerMode } from '@/services/playback/use-low-power-mode';
import {
  customAmbientPalette,
  DEFAULT_AMBIENT_PALETTE,
  type AmbientPalette,
  type GradientColors,
} from './artwork-colors';
import { AmbientBackgroundLayer } from './ambient-background-layer';
import {
  backgroundLayers,
  initialBackgroundLayers,
  sameBackgroundLayer,
  type BackgroundLayer,
} from './background-layers';
import type { PlayerBackgroundPreferences } from '@/features/settings/player-background-preferences';

function BackgroundCrossfadeLayer({
  layer,
  onComplete,
  mode,
  preferences,
  split,
  width,
  height,
  animateMotion,
}: {
  layer: BackgroundLayer;
  onComplete: (id: number) => void;
  mode: PlayerBackgroundPreferences['mode'];
  preferences: PlayerBackgroundPreferences;
  split: boolean;
  width: number;
  height: number;
  animateMotion: boolean;
}) {
  const { id, colors, ambient, artworkUri, animate } = layer;
  const opacity = useSharedValue(animate ? 0 : 1);
  useEffect(() => {
    if (!animate) {
      cancelAnimation(opacity);
      opacity.set(1);
      return;
    }
    opacity.set(
      withTiming(1, { duration: 900, easing: Easing.inOut(Easing.cubic) }, (finished) => {
        if (finished) {
          scheduleOnRN(onComplete, id);
        }
      }),
    );
    return () => cancelAnimation(opacity);
  }, [animate, id, onComplete, opacity]);
  const fadeStyle = useAnimatedStyle(() => ({ opacity: animate ? opacity.get() : 1 }));

  if (mode === 'default') {
    return (
      <Animated.View style={[StyleSheet.absoluteFill, fadeStyle]}>
        <LinearGradient
          colors={colors}
          locations={[0, 0.5, 1]}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={StyleSheet.absoluteFill}
        />
      </Animated.View>
    );
  }

  return (
    <Animated.View style={[StyleSheet.absoluteFill, fadeStyle]}>
      <AmbientBackgroundLayer
        ambient={ambient ?? DEFAULT_AMBIENT_PALETTE}
        artworkUri={artworkUri ?? null}
        motion={preferences.motion}
        brightness={preferences.brightness}
        intensity={preferences.intensity}
        blurStrength={preferences.blurStrength}
        split={split}
        width={width}
        height={height}
        animateMotion={animateMotion && !animate}
      />
    </Animated.View>
  );
}

export function PlayerBackground({
  colors,
  active = true,
  split,
  width,
  height,
  ambient: ambientOverride,
  artworkUri: artworkUriOverride,
  preferences: preferencesOverride,
  lowPowerMode: lowPowerOverride,
}: {
  colors: GradientColors;
  active?: boolean;
  split?: boolean;
  width?: number;
  height?: number;
  ambient?: AmbientPalette;
  artworkUri?: string | null;
  preferences?: PlayerBackgroundPreferences;
  lowPowerMode?: boolean;
}) {
  const window = useWindowDimensions();
  const effectiveWidth = width ?? window.width;
  const effectiveHeight = height ?? window.height;
  const effectiveSplit = split ?? effectiveWidth > effectiveHeight;

  const storeAmbient = usePlayerBackgroundStore((state) => state.ambient);
  const storeArtworkUri = usePlayerBackgroundStore((state) => state.artworkUri);
  const customBackgroundColor = useAppearancePreferences(
    (state) => state.preferences.playerBackground,
  );
  const storePreferences = usePlayerBackgroundPreferences((state) => state.preferences);
  const preferences = preferencesOverride ?? storePreferences;
  const reducedMotion = useReducedMotion();
  const detectedLowPower = useLowPowerMode(
    lowPowerOverride === undefined &&
      active &&
      preferences.mode === 'dynamic' &&
      preferences.pauseOnLowPower,
  );
  const lowPower = lowPowerOverride ?? detectedLowPower;

  const resolvedAmbient = useMemo(() => {
    if (ambientOverride) {
      return ambientOverride;
    }
    if (customBackgroundColor) {
      return customAmbientPalette(customBackgroundColor);
    }
    return storeAmbient;
  }, [ambientOverride, customBackgroundColor, storeAmbient]);

  const resolvedArtworkUri = useMemo(() => {
    if (artworkUriOverride !== undefined) {
      return artworkUriOverride;
    }
    if (customBackgroundColor) {
      return null;
    }
    return storeArtworkUri;
  }, [artworkUriOverride, customBackgroundColor, storeArtworkUri]);

  const animateMotion =
    active &&
    preferences.mode === 'dynamic' &&
    !reducedMotion &&
    !(preferences.pauseOnLowPower && lowPower);

  const [layers, dispatch] = useReducer(
    backgroundLayers,
    { colors, ambient: resolvedAmbient, artworkUri: resolvedArtworkUri },
    (init) => initialBackgroundLayers(init.colors, init.ambient, init.artworkUri),
  );
  const [previousActive, setPreviousActive] = useState(active);
  const target = {
    colors,
    ambient: resolvedAmbient,
    artworkUri: resolvedArtworkUri,
  };
  if (previousActive !== active) {
    setPreviousActive(active);
    // Recover only the background after a suspended native view/animation; playback stays mounted.
    dispatch({ type: 'restore', ...target });
  } else if (!sameBackgroundLayer(layers[layers.length - 1], target)) {
    // Adjust before commit; never reset a visible native layer's opacity from an effect.
    dispatch({ type: active ? 'target' : 'restore', ...target });
  }
  const onComplete = useCallback((id: number) => dispatch({ type: 'complete', id }), []);

  return (
    <View
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[StyleSheet.absoluteFill, { backgroundColor: layers[0].colors[0] }]}
    >
      {layers.map((layer) => (
        <BackgroundCrossfadeLayer
          key={layer.id}
          layer={layer}
          onComplete={onComplete}
          mode={preferences.mode}
          preferences={preferences}
          split={effectiveSplit}
          width={effectiveWidth}
          height={effectiveHeight}
          animateMotion={animateMotion}
        />
      ))}
    </View>
  );
}
