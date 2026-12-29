import { Pressable, StyleSheet, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { Text } from '@/components/text';
import { useColors } from '@/theme/tokens';
import { useLocalMusicStore } from '@/stores/local-music';
import {
  fallbackMusicSourceIcon,
  fallbackMusicSourceLabel,
} from '@/services/music-source';
import { playHaptic } from '@/services/haptics';
import { MENU_LABELS } from '@/features/settings/menu-layout';
import type { LibraryTab } from './library-page';
import { TabletSidebar } from '@/components/tablet-sidebar';
import { useMusicSources } from './use-music-sources';
import { useLiquidGlass } from '@/theme/liquid-glass';

const icons = {
  albums: { default: 'albums-outline', selected: 'albums' },
  songs: { default: 'musical-notes-outline', selected: 'musical-notes' },
  artists: { default: 'person-outline', selected: 'person' },
  favorites: { default: 'heart-outline', selected: 'heart' },
} as const;

export function LibrarySidebar({
  tabs,
  selected,
  width,
  onSelect,
}: {
  tabs: readonly LibraryTab[];
  selected: LibraryTab;
  width: number;
  onSelect: (tab: LibraryTab) => void;
}) {
  const colors = useColors();
  const glass = useLiquidGlass();
  const sources = useMusicSources();
  const source = useLocalMusicStore((state) => state.source);
  const setSource = useLocalMusicStore((state) => state.setSource);
  return (
    <TabletSidebar active="library" width={width} showSettings={false}>
      <Text accessibilityRole="header" style={[styles.heading, { color: colors.muted }]}>
        둘러보기
      </Text>
      {tabs.map((tab) => {
        const isSelected = selected === tab;
        const iconName = isSelected ? icons[tab].selected : icons[tab].default;

        return (
          <Pressable
            key={tab}
            accessibilityRole="tab"
            accessibilityState={{ selected: isSelected }}
            onPress={() => {
              if (tab !== selected) {
                playHaptic('selection');
                onSelect(tab);
              }
            }}
            style={({ pressed }) => {
              let tabBackgroundColor: string;
              if (isSelected) {
                tabBackgroundColor = colors.tint + '18';
              } else if (pressed) {
                tabBackgroundColor = colors.rowPressed;
              } else {
                tabBackgroundColor = 'transparent';
              }
              return [
                styles.item,
                glass.supported && { borderRadius: 24 },
                {
                  backgroundColor: tabBackgroundColor,
                },
              ];
            }}
          >
            <Ionicons
              name={iconName}
              size={22}
              color={isSelected ? colors.tint : colors.muted}
            />
            <Text style={[styles.label, { color: isSelected ? colors.tint : colors.text }]}>
              {MENU_LABELS[tab]}
            </Text>
          </Pressable>
        );
      })}
      <View style={[styles.divider, { backgroundColor: colors.separator }]} />
      <Text accessibilityRole="header" style={[styles.heading, { color: colors.muted }]}>
        음악 소스
      </Text>
      {selected === 'favorites' ? (
        <Text style={[styles.hint, { color: colors.muted }]}>
          모든 음악 소스의 좋아요한 곡을 표시합니다.
        </Text>
      ) : (
        sources.map((value) => {
          const isSelected = source === value;

          return (
            <Pressable
              key={value}
              accessibilityRole="button"
              accessibilityState={{ selected: isSelected }}
              onPress={() => {
                if (source !== value) {
                  playHaptic('selection');
                  setSource(value);
                }
              }}
              style={({ pressed }) => {
                let sourceBackgroundColor: string;
                if (isSelected) {
                  sourceBackgroundColor = colors.rowSelected;
                } else if (pressed) {
                  sourceBackgroundColor = colors.rowPressed;
                } else {
                  sourceBackgroundColor = 'transparent';
                }
                return [
                  styles.item,
                  glass.supported && { borderRadius: 24 },
                  {
                    backgroundColor: sourceBackgroundColor,
                  },
                ];
              }}
            >
              <Ionicons
                name={fallbackMusicSourceIcon(value) as keyof typeof Ionicons.glyphMap}
                size={19}
                color={isSelected ? colors.tint : colors.muted}
              />
              <Text
                style={[styles.sourceLabel, { color: isSelected ? colors.tint : colors.text }]}
              >
                {fallbackMusicSourceLabel(value)}
              </Text>
            </Pressable>
          );
        })
      )}
    </TabletSidebar>
  );
}
const styles = StyleSheet.create({
  sidebar: { flexGrow: 0, flexShrink: 0, borderRightWidth: StyleSheet.hairlineWidth },
  content: { paddingHorizontal: 14, paddingTop: 18, paddingBottom: 180 },
  heading: { fontSize: 12, fontWeight: '700', marginBottom: 12, paddingHorizontal: 12 },
  item: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 12,
    paddingVertical: 12,
    borderRadius: 12,
    marginBottom: 5,
  },
  label: { flex: 1, fontSize: 16, fontWeight: '700' },
  sourceLabel: { flex: 1, fontSize: 14, fontWeight: '600' },
  divider: { height: StyleSheet.hairlineWidth, marginVertical: 22, marginHorizontal: 12 },
  hint: { fontSize: 13, lineHeight: 21, paddingHorizontal: 12 },
});
