import { useCallback, useEffect, useRef } from 'react';
import { Alert, Keyboard, Platform, Pressable, StyleSheet, useWindowDimensions } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useColors } from '@/theme/tokens';
import { workspaceLayout } from '@/theme/layout';
import { useHiddenFeatureAccess } from '@/stores/hidden-feature-access';
import { quickHide } from '@/features/hidden-music/quick-hide';
import { isIosSystemSettingsAvailable } from '@/features/settings/ios-system-settings';
import { getInitialTabletSettingsHref } from '@/features/settings/settings-navigation-state';
import { Text } from '@/components/text';
import { useLiquidGlass } from '@/theme/liquid-glass';

export const SETTINGS_TAP_GAP_MS = 400;

export function useSettingsAction(onOpen?: () => void) {
  const load = useHiddenFeatureAccess((state) => state.load);
  const { width, height, fontScale } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const tablet =
    Platform.OS !== 'ios' &&
    workspaceLayout(width - (insets.left ?? 0) - (insets.right ?? 0), height, fontScale).expanded;
  const sequence = useRef({
    taps: 0,
    timer: null as ReturnType<typeof setTimeout> | null,
    hiding: false,
  });
  useEffect(() => {
    void load();
  }, [load]);
  const reset = useCallback(() => {
    if (sequence.current.timer !== null) {
      clearTimeout(sequence.current.timer);
    }
    sequence.current.timer = null;
    sequence.current.taps = 0;
  }, []);
  useFocusEffect(useCallback(() => reset, [reset]));
  const openSettings = () => {
    if (onOpen) {
      onOpen();
      return;
    }
    if (tablet) {
      const access = useHiddenFeatureAccess.getState();
      router.push(
        getInitialTabletSettingsHref({
          hiddenEnabled: access.ready && access.enabled,
          iosSystemSettings: isIosSystemSettingsAvailable,
        }),
      );
      return;
    }
    router.push('/settings');
  };
  function onPress() {
    if (sequence.current.hiding) {
      return;
    }
    Keyboard.dismiss();
    const access = useHiddenFeatureAccess.getState();
    if (!access.ready || !access.enabled || !access.quickHideEnabled) {
      reset();
      openSettings();
      return;
    }
    if (sequence.current.timer !== null) {
      clearTimeout(sequence.current.timer);
    }
    sequence.current.taps++;
    if (sequence.current.taps >= 5) {
      reset();
      sequence.current.hiding = true;
      void quickHide()
        .catch((error: unknown) => {
          Alert.alert(
            '설정',
            error instanceof Error
              ? error.message
              : '숨김 설정을 적용하지 못했습니다. 다시 시도해 주세요.',
          );
        })
        .finally(() => {
          sequence.current.hiding = false;
        });
    } else {
      sequence.current.timer = setTimeout(() => {
        reset();
        openSettings();
      }, SETTINGS_TAP_GAP_MS);
    }
  }
  return onPress;
}

export function SettingsButton({
  label = false,
  onOpen,
}: { label?: boolean; onOpen?: () => void } = {}) {
  const colors = useColors();
  const glass = useLiquidGlass();
  const onPress = useSettingsAction(onOpen);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="설정 열기"
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        glass.supported &&
          !label && {
            borderRadius: 22,
            marginRight: 0,
            backgroundColor: Platform.OS === 'ios' ? 'transparent' : colors.surface,
          },
        label && {
          width: '100%',
          height: undefined,
          minHeight: 48,
          marginRight: 0,
          flexDirection: 'row',
          gap: 12,
          paddingHorizontal: 12,
          justifyContent: 'flex-start',
        },
        { opacity: pressed && (!glass.enabled || Platform.OS === 'ios') ? 0.55 : 1 },
        pressed && glass.enabled && Platform.OS !== 'ios' && { transform: [{ scale: 0.95 }] },
      ]}
    >
      <Ionicons
        name="settings-outline"
        size={glass.supported && !label ? 22 : 25}
        color={colors.tint}
      />
      {label && <Text style={{ color: colors.text, fontSize: 15, fontWeight: '700' }}>설정</Text>}
    </Pressable>
  );
}
// Align the visible 25px icon with the header inset, retaining a 44px target.
const styles = StyleSheet.create({
  button: {
    width: 44,
    height: 44,
    marginRight: -(44 - 25) / 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
