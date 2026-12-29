import { Pressable, StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Text } from './text';
import { useColors } from '@/theme/tokens';
import { playHaptic } from '@/services/haptics';
import { useLiquidGlass } from '@/theme/liquid-glass';
import { GlassBackdrop } from './glass-backdrop';

export function resolveAppBrandName(locale?: string): string {
  let activeLocale = locale;
  if (activeLocale === undefined) {
    try {
      activeLocale = Intl.DateTimeFormat().resolvedOptions().locale;
    } catch {
      activeLocale = '';
    }
  }

  const normalized = (activeLocale ?? '').trim().toLowerCase();
  if (normalized === '' || normalized.startsWith('ko')) {
    return '영두뮤직';
  }

  return 'YeongduMusic';
}

export function SidebarHeader({ showBack = false }: { showBack?: boolean } = {}) {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const glass = useLiquidGlass();

  if (!showBack) {
    return (
      <View style={[styles.brandHeader, { paddingTop: insets.top + 12 }]}>
        <View style={styles.brandRow}>
          <Text
            accessibilityRole="header"
            numberOfLines={1}
            style={[styles.brand, { color: colors.text }]}
          >
            {resolveAppBrandName()}
          </Text>
        </View>
      </View>
    );
  }

  return (
    <View style={[styles.header, { paddingTop: insets.top + 12 }]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="뒤로 가기"
        onPress={() => {
          playHaptic('menu');
          if (router.canGoBack()) {
            router.back();
          } else {
            router.navigate('/(tabs)/(library)');
          }
        }}
        style={[
          styles.back,
          glass.supported && {
            width: 44,
            borderRadius: 22,
            backgroundColor: glass.enabled ? 'transparent' : colors.background,
          },
        ]}
      >
        {glass.enabled && <GlassBackdrop style={{ borderRadius: 22 }} />}
        <Ionicons name="chevron-back" size={25} color={colors.tint} />
      </Pressable>
    </View>
  );
}
const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    paddingHorizontal: 8,
    paddingBottom: 18,
  },
  brandHeader: {
    paddingHorizontal: 26,
    paddingBottom: 18,
  },
  brandRow: {
    minHeight: 44,
    justifyContent: 'center',
  },
  brand: {
    fontSize: 20,
    lineHeight: 28,
    fontWeight: '800',
    letterSpacing: -0.4,
  },
  back: { width: 40, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
});
