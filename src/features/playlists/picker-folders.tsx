import { Pressable, StyleSheet, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { Text } from '@/components/text';
import { LibrarySegments } from '@/features/library/library-segments';
import { parentFolderPath } from '@/features/hidden-music/folder-navigation';
import type { FolderNode } from '@/features/hidden-music/folder-tree';
import { useColors } from '@/theme/tokens';
import { checkState } from './folder-catalog';

export type PickerView = 'songs' | 'folders';
const views: PickerView[] = ['songs', 'folders'];
const labels = { songs: '전체 곡', folders: '폴더' };

export function PickerSegments({
  view,
  onChange,
}: {
  view: PickerView;
  onChange: (view: PickerView) => void;
}) {
  const colors = useColors();
  return (
    <LibrarySegments
      contentInset={0}
      label="곡 선택 방식"
      labels={labels}
      tabs={views}
      selected={view}
      onSelect={onChange}
      fallback={
        <View style={[styles.tabs, { backgroundColor: colors.rowSelected }]}>
          {views.map((item) => (
            <Pressable
              key={item}
              accessibilityRole="tab"
              accessibilityState={{ selected: view === item }}
              onPress={() => onChange(item)}
              style={[styles.tab, view === item && { backgroundColor: colors.surface }]}
            >
              <Text style={{ color: view === item ? colors.tint : colors.text, fontWeight: '700' }}>
                {labels[item]}
              </Text>
            </Pressable>
          ))}
        </View>
      }
    />
  );
}

type FolderActions = {
  disabled: boolean;
  onOpen: (path: string) => void;
  onToggle: (folder: FolderNode, recursive: boolean, remove: boolean) => void;
};

export function FolderRow({
  folder,
  count,
  disabled,
  onOpen,
  onToggle,
}: FolderActions & { folder: FolderNode; count: number }) {
  const colors = useColors();
  const checked = checkState(count, folder.count);
  const unavailable = disabled || folder.count === 0;
  let icon: keyof typeof Ionicons.glyphMap = 'square-outline';
  if (checked === 'mixed') {
    icon = 'remove-circle';
  } else if (checked) {
    icon = 'checkbox';
  }
  return (
    <View style={[styles.row, { borderBottomColor: colors.separator }]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={folder.name + ' 폴더 열기'}
        disabled={disabled}
        onPress={() => onOpen(folder.path)}
        style={styles.open}
      >
        <Ionicons name="folder-outline" size={26} color={colors.tint} />
        <View style={{ flex: 1 }}>
          <Text numberOfLines={1} style={{ color: colors.text, fontWeight: '600' }}>
            {folder.name}
          </Text>
          <Text style={{ color: colors.muted, fontSize: 12 }}>
            {folder.count ? `하위 포함 · ${count}/${folder.count}곡 선택` : '모두 저장됨'}
          </Text>
        </View>
        <Ionicons name="chevron-forward" size={18} color={colors.muted} />
      </Pressable>
      <Pressable
        accessibilityRole="checkbox"
        accessibilityLabel={`${folder.name} 하위 폴더 포함 ${folder.count}곡 중 ${count}곡 선택`}
        accessibilityState={{ checked, disabled: unavailable }}
        disabled={unavailable}
        onPress={() => onToggle(folder, true, checked === true)}
        style={styles.check}
      >
        <Ionicons
          name={icon}
          color={unavailable ? colors.muted : colors.tint}
          size={25}
        />
      </Pressable>
    </View>
  );
}

export function FolderHeader({
  folder,
  count,
  directCount,
  directSelected,
  disabled,
  onOpen,
  onToggle,
}: FolderActions & {
  folder?: FolderNode;
  count: number;
  directCount: number;
  directSelected: number;
}) {
  const colors = useColors();
  if (!folder) {
    return (
      <Text style={{ color: colors.muted }}>
        경로가 있는 곡만 표시합니다. 체크하면 하위 폴더도 포함됩니다.
      </Text>
    );
  }
  return (
    <View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={folder.path + ', 상위 폴더로 이동'}
        disabled={disabled}
        onPress={() => onOpen(parentFolderPath(folder.path))}
        style={styles.up}
      >
        <Ionicons name="arrow-up" size={21} color={colors.tint} />
        <Text numberOfLines={1} ellipsizeMode="head" style={{ flex: 1, color: colors.text }}>
          {folder.path}
        </Text>
      </Pressable>
      <View style={styles.actions}>
        {[false, true].map((recursive) => {
          const total = recursive ? folder.count : directCount;
          const selected = recursive ? count : directSelected;
          const checked = checkState(selected, total);
          const label = recursive ? '하위 포함' : '이 폴더만';
          return (
            <Pressable
              key={label}
              accessibilityRole="checkbox"
              accessibilityState={{ checked, disabled: disabled || !total }}
              disabled={disabled || !total}
              onPress={() => onToggle(folder, recursive, checked === true)}
              style={[styles.tab, { backgroundColor: colors.rowSelected }]}
            >
              <Text style={{ color: total ? colors.tint : colors.muted, fontWeight: '600' }}>
                {label} {checked === true ? '해제' : '선택'}
              </Text>
              <Text style={{ color: colors.muted, fontSize: 12 }}>{selected}/{total}곡</Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  tabs: { flexDirection: 'row', padding: 3, borderRadius: 13 },
  tab: { flex: 1, alignItems: 'center', justifyContent: 'center', minHeight: 44, borderRadius: 10 },
  actions: { flexDirection: 'row', gap: 8, marginBottom: 8 },
  up: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 44 },
  row: { flexDirection: 'row', alignItems: 'center', borderBottomWidth: StyleSheet.hairlineWidth },
  open: { flex: 1, flexDirection: 'row', gap: 10, alignItems: 'center', minHeight: 64 },
  check: { width: 48, minHeight: 56, alignItems: 'flex-end', justifyContent: 'center' },
});
