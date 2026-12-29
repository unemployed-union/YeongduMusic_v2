import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Text } from '@/components/text';
import { GlassBackdrop } from '@/components/glass-backdrop';
import { useColors } from '@/theme/tokens';
import { useLiquidGlass } from '@/theme/liquid-glass';
import { playHaptic } from '@/services/haptics';
import {
  SETTINGS_GROUPS,
  visibleSettingsCategories,
  type SettingsCategoryItem,
} from './settings-navigation';
import { useSettingsMenuIconStyle } from './settings-menu-layout';

export function SettingsSidebar({
  width,
  selectedPath,
  hiddenEnabled,
  iosSystemSettings,
  onSelectCategory,
  onExitSettings,
}: {
  width: number;
  selectedPath?: string;
  routeName?: string;
  hiddenEnabled: boolean;
  iosSystemSettings: boolean;
  onSelectCategory: (path: string) => void;
  onExitSettings: () => void;
}) {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const glass = useLiquidGlass();
  const iconStyle = useSettingsMenuIconStyle(colors.tint, null);
  const categories = visibleSettingsCategories({ hiddenEnabled, iosSystemSettings });
  const visibleGroups = SETTINGS_GROUPS.map((group) => ({
    group,
    items: categories.filter((item) => item.group === group.id),
  })).filter((entry) => entry.items.length > 0);

  const renderCategory = (item: SettingsCategoryItem) => {
    const isSelected = selectedPath === item.path;
    return (
      <Pressable
        key={item.path}
        accessibilityRole="button"
        accessibilityState={{ selected: isSelected }}
        onPress={() => onSelectCategory(item.path)}
        style={({ pressed }) => {
          let backgroundColor: string;
          if (isSelected) {
            backgroundColor = colors.tint + '18';
          } else if (pressed) {
            backgroundColor = colors.rowPressed;
          } else {
            backgroundColor = 'transparent';
          }
          return [
            styles.item,
            glass.supported && { borderRadius: 24 },
            { backgroundColor },
          ];
        }}
      >
        <View style={iconStyle}>
          <Ionicons
            name={item.icon}
            size={20}
            color={isSelected ? colors.tint : colors.muted}
          />
        </View>
        <Text
          numberOfLines={2}
          style={[
            styles.label,
            { color: isSelected ? colors.tint : colors.text },
          ]}
        >
          {item.title}
        </Text>
      </Pressable>
    );
  };

  return (
    <View
      style={[
        styles.sidebar,
        {
          width,
          backgroundColor: colors.surface,
          borderRightColor: colors.separator,
        },
      ]}
    >
      <View style={[styles.header, { paddingTop: insets.top + 12 }]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="설정 닫기"
          onPress={() => {
            playHaptic('menu');
            onExitSettings();
          }}
          style={({ pressed }) => [
            styles.back,
            glass.supported && {
              borderRadius: 22,
              backgroundColor: glass.enabled ? 'transparent' : colors.background,
            },
            { opacity: pressed ? 0.55 : 1 },
          ]}
        >
          {glass.enabled && <GlassBackdrop style={{ borderRadius: 22 }} />}
          <Ionicons name="chevron-back" size={25} color={colors.tint} />
        </Pressable>
        <Text accessibilityRole="header" numberOfLines={1} style={[styles.title, { color: colors.text }]}>
          설정
        </Text>
      </View>
      <ScrollView
        contentContainerStyle={{
          paddingHorizontal: 14,
          paddingBottom: insets.bottom + 24,
        }}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        {visibleGroups.map(({ group, items }, index) => (
          <View key={group.id} style={index === 0 ? styles.firstGroup : styles.group}>
            <Text
              accessibilityRole="header"
              style={[styles.groupHeading, { color: colors.muted }]}
            >
              {group.title}
            </Text>
            {items.map(renderCategory)}
          </View>
        ))}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  sidebar: {
    flexGrow: 0,
    flexShrink: 0,
    borderRightWidth: StyleSheet.hairlineWidth,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingLeft: 12,
    paddingRight: 16,
    paddingBottom: 18,
  },
  back: {
    width: 44,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    flex: 1,
    fontSize: 20,
    lineHeight: 28,
    fontWeight: '800',
    letterSpacing: -0.4,
  },
  firstGroup: {
    marginTop: 4,
  },
  group: {
    marginTop: 18,
  },
  groupHeading: {
    fontSize: 12,
    fontWeight: '700',
    marginBottom: 8,
    paddingHorizontal: 12,
  },
  item: {
    minHeight: 46,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginBottom: 4,
    borderRadius: 12,
  },
  label: {
    flex: 1,
    fontSize: 14,
    fontWeight: '600',
    lineHeight: 20,
  },
});
