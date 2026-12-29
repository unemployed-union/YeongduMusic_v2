import type { ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Text } from '@/components/text';
import { useColors } from '@/theme/tokens';
import { useLiquidGlass } from '@/theme/liquid-glass';
import { GlassBackdrop } from '@/components/glass-backdrop';

/** Render inside the content pane, alongside rather than above the sidebar. */
export function ContentTitleBar({
  title,
  action,
  maxWidth,
  onBack,
  backLabel = '뒤로 가기',
}: {
  title: string;
  action?: ReactNode;
  maxWidth?: number;
  onBack?: () => void;
  backLabel?: string;
}) {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const glass = useLiquidGlass();
  return (
    <View
      style={[styles.header, { paddingTop: insets.top + 12, backgroundColor: colors.background }]}
    >
      <View style={[styles.row, { maxWidth }]}>
        {onBack && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={backLabel}
            onPress={onBack}
            style={({ pressed }) => [
              styles.back,
              glass.supported && {
                width: 44,
                borderRadius: 22,
                backgroundColor: glass.enabled ? 'transparent' : colors.surface,
              },
              { opacity: pressed ? 0.55 : 1 },
            ]}
          >
            {glass.enabled && <GlassBackdrop style={{ borderRadius: 22 }} />}
            <Ionicons name="chevron-back" size={24} color={colors.tint} />
          </Pressable>
        )}
        <Text
          accessibilityRole="header"
          numberOfLines={1}
          style={[
            styles.title,
            { color: colors.text },
            glass.supported && {
              fontSize: 26,
              lineHeight: 34,
              fontWeight: '700',
              letterSpacing: -0.6,
            },
          ]}
        >
          {title}
        </Text>
        {action}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  header: { flexShrink: 0, paddingBottom: 18 },
  row: {
    width: '100%',
    alignSelf: 'center',
    paddingHorizontal: 22,
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  back: {
    minWidth: 40,
    minHeight: 44,
    marginLeft: -10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: { flex: 1, fontSize: 22, lineHeight: 29, fontWeight: '800' },
});
