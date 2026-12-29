import type { ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Text } from './text';
import { SidebarHeader } from './sidebar-header';
import { SettingsButton } from './settings-button';
import { useColors } from '@/theme/tokens';
import { useMenuPreferences } from '@/stores/menu-preferences';
import {
  BOTTOM_MENU_HREFS,
  MENU_LABELS,
  visibleMenuIds,
  type BottomMenuId,
} from '@/features/settings/menu-layout';
import { playHaptic } from '@/services/haptics';
import { useLiquidGlass } from '@/theme/liquid-glass';

const icons = {
  library: { default: 'library-outline', selected: 'library' },
  playlists: { default: 'musical-notes-outline', selected: 'musical-notes' },
  search: { default: 'search-outline', selected: 'search' },
} as const;
export function SidebarAppNavigation({
  active,
  showSettings = true,
}: {
  active: BottomMenuId | 'settings';
  showSettings?: boolean;
}) {
  const colors = useColors();
  const menu = useMenuPreferences((state) => state.layout.bottom);
  const glass = useLiquidGlass();
  return (
    <View style={styles.navigation}>
      {visibleMenuIds(menu).map((id) => {
        const selected = active === id;
        const iconName = selected ? icons[id].selected : icons[id].default;

        return (
          <Pressable
            key={id}
            accessibilityRole="tab"
            accessibilityState={{ selected }}
            onPress={() => {
              playHaptic('selection');
              router.navigate(BOTTOM_MENU_HREFS[id]);
            }}
            style={({ pressed }) => {
              let itemBackgroundColor: string;
              if (selected) {
                itemBackgroundColor = colors.tint + '18';
              } else if (pressed) {
                itemBackgroundColor = colors.rowPressed;
              } else {
                itemBackgroundColor = 'transparent';
              }
              return [
                styles.item,
                glass.supported && { borderRadius: 24 },
                {
                  backgroundColor: itemBackgroundColor,
                },
              ];
            }}
          >
            <Ionicons name={iconName} size={22} color={selected ? colors.tint : colors.muted} />
            <Text style={[styles.label, { color: selected ? colors.tint : colors.text }]}>
              {MENU_LABELS[id]}
            </Text>
          </Pressable>
        );
      })}
      {showSettings && <SettingsButton label />}
      <View style={[styles.divider, { backgroundColor: colors.separator }]} />
    </View>
  );
}
export function TabletSidebar({
  active,
  width,
  children,
  showSettings = true,
  canGoBack = false,
}: {
  active: BottomMenuId;
  width: number;
  children?: ReactNode;
  showSettings?: boolean;
  canGoBack?: boolean;
}) {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  return (
    <View
      style={[
        styles.sidebar,
        {
          width,
          paddingLeft: insets.left ?? 0,
          backgroundColor: colors.surface,
          borderRightColor: colors.separator,
        },
      ]}
    >
      <SidebarHeader showBack={canGoBack} />
      <ScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        <SidebarAppNavigation active={active} showSettings={showSettings} />
        {children}
      </ScrollView>
    </View>
  );
}
const styles = StyleSheet.create({
  sidebar: { flexGrow: 0, flexShrink: 0, borderRightWidth: StyleSheet.hairlineWidth },
  content: { paddingHorizontal: 14, paddingBottom: 110 },
  navigation: { gap: 4 },
  item: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 12,
    paddingVertical: 12,
    borderRadius: 12,
  },
  label: { flex: 1, fontSize: 15, fontWeight: '700' },
  divider: { height: StyleSheet.hairlineWidth, marginHorizontal: 12, marginVertical: 18 },
});
