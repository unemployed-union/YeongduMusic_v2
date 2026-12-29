import { TabScrollEdgeFade } from '@/components/tab-scroll-edge-fade';
import { useState } from 'react';
import { FlatList, Platform, Pressable, StyleSheet, View, useWindowDimensions } from 'react-native';
import { Text } from '@/components/text';
import { router } from 'expo-router';
import Ionicons from '@expo/vector-icons/Ionicons';
import { ScreenHeader } from '@/components/screen-header';
import { ListLoading } from '@/components/list-loading';
import { SettingsButton } from '@/components/settings-button';
import { NativeSettingsToolbar } from '@/components/native-settings-toolbar';
import { PlaylistNameDialog } from '@/features/playlists/dialogs';
import { PlaylistSongPicker } from '@/features/playlists/song-picker';
import { ServerPlaylists } from '@/features/playlists/server-playlists';
import { visiblePlaylists } from '@/features/playlists/rules';
import { usePlaylistStore } from '@/stores/playlists';
import { useHiddenMusicStore } from '@/stores/hidden-music';
import { useColors } from '@/theme/tokens';
import { foregroundColor } from '@/theme/appearance';
import { useLiquidGlass } from '@/theme/liquid-glass';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useHeaderHeight } from 'expo-router/react-navigation';
import {
  IOS_TAB_CONTENT_INSET,
  LAYOUT_MAX_WIDTH,
  playlistGrid,
  workspaceLayout,
} from '@/theme/layout';

const description =
  '기분과 상황에 맞는 목록을 여러 개 저장해 보세요. 이 기기에 저장되며 NAS 없이도 사용할 수 있습니다. NAS 연결 중에는 해당 계정의 목록을 사용합니다.';

export default function PlaylistsScreen() {
  const glass = useLiquidGlass();
  const insets = useSafeAreaInsets();
  const headerHeight = useHeaderHeight();
  const { width, height, fontScale } = useWindowDimensions();
  const safeLeft = insets.left ?? 0;
  const safeRight = insets.right ?? 0;
  const safeHeight = height ?? 800;
  const safeFontScale = fontScale ?? 1;
  const usableWidth = width - safeLeft - safeRight;
  const workspace = workspaceLayout(usableWidth, safeHeight, safeFontScale);
  const nativeHeader = Platform.OS === 'ios' && !workspace.expanded;
  const contentInset = nativeHeader ? IOS_TAB_CONTENT_INSET : 22;
  const grid = playlistGrid(workspace.contentWidth, contentInset);
  const wideHeader = grid.columns > 1;
  const capped = grid.columns > 1 || workspace.sizeClass !== 'compact';
  const colors = useColors();
  const playlistPresets = usePlaylistStore((state) => state.profile.presets);
  const playlistReady = usePlaylistStore((state) => state.ready);
  const playlistScope = usePlaylistStore((state) => state.scope);
  const playlistBusy = usePlaylistStore((state) => state.busy);
  const playlistError = usePlaylistStore((state) => state.error);
  const loadPlaylists = usePlaylistStore((state) => state.load);
  const createPreset = usePlaylistStore((state) => state.createPreset);
  const privacyReady = useHiddenMusicStore((state) => state.ready);
  const scope = useHiddenMusicStore((state) => state.scope);
  const hiddenPlaylistIds = useHiddenMusicStore((state) => state.profile.hiddenPlaylistIds);
  const [creating, setCreating] = useState(false);
  const loading = !privacyReady || !playlistReady || playlistScope !== scope;
  const loadingContent = playlistError ? (
    <View style={styles.center}>
      <Text style={{ color: colors.text }}>{playlistError}</Text>
      <Pressable style={styles.button} onPress={() => void loadPlaylists(scope)}>
        <Text style={{ color: colors.tint }}>다시 불러오기</Text>
      </Pressable>
    </View>
  ) : (
    <ListLoading />
  );
  const primaryTextColor = foregroundColor(colors.tint);
  return (
    <View
      style={[
        styles.fill,
        { backgroundColor: colors.background },
        nativeHeader && { paddingTop: headerHeight },
        glass.supported && { paddingLeft: insets.left, paddingRight: insets.right },
      ]}
    >
      {nativeHeader ? (
        <NativeSettingsToolbar />
      ) : (
        <ScreenHeader title="플레이리스트" action={<SettingsButton />} />
      )}
      {loading ? (
        loadingContent
      ) : (
        <>
          <TabScrollEdgeFade topEnabled={!nativeHeader}>
            <FlatList
              key={grid.columns}
              numColumns={grid.columns}
              columnWrapperStyle={grid.columns > 1 ? { gap: grid.gap } : undefined}
              data={visiblePlaylists(playlistPresets, hiddenPlaylistIds)}
              keyExtractor={(item) => item.id}
              contentContainerStyle={[
                styles.list,
                nativeHeader && styles.nativeList,
                capped && styles.wideList,
              ]}
              ListFooterComponent={<ServerPlaylists />}
              ListHeaderComponent={
                <View style={wideHeader ? styles.wideHeader : undefined}>
                  <Pressable
                    accessibilityRole="button"
                    disabled={playlistBusy}
                    onPress={() => setCreating(true)}
                    style={[
                      styles.create,
                      wideHeader && styles.wideCreate,
                      { backgroundColor: colors.tint },
                      glass.supported && { borderRadius: 26, minHeight: 52 },
                    ]}
                  >
                    <Ionicons name="add" size={22} color={primaryTextColor} />
                    <Text style={[styles.createText, { color: primaryTextColor }]}>
                      플레이리스트 만들기
                    </Text>
                  </Pressable>
                  <Text
                    accessibilityLabel={description}
                    style={[
                      styles.note,
                      wideHeader && styles.wideNote,
                      { color: colors.muted },
                    ]}
                  >
                    {description}
                  </Text>
                </View>
              }
              ListEmptyComponent={
                <View style={styles.emptyContainer}>
                  <Text style={[styles.empty, { color: colors.muted }]}>
                    표시할 플레이리스트가 없습니다.{'\n'}새 목록을 만들거나 곡의 메뉴에서 추가해
                    보세요.
                  </Text>
                </View>
              }
              renderItem={({ item }) => (
                <Pressable
                  accessibilityRole="button"
                  onPress={() =>
                    router.push({ pathname: '/playlists/[id]', params: { id: item.id } })
                  }
                  style={[
                    styles.card,
                    grid.columns > 1 && { width: grid.itemWidth },
                    { backgroundColor: colors.surface, borderColor: colors.separator },
                    glass.supported && { borderRadius: 24, borderWidth: 0, padding: 16 },
                  ]}
                >
                  <View
                    style={[
                      styles.cover,
                      { backgroundColor: colors.background },
                      glass.supported && { borderRadius: 16, backgroundColor: colors.tint + '14' },
                    ]}
                  >
                    <Ionicons name="musical-notes" size={28} color={colors.tint} />
                  </View>
                  <Text musicMetadata numberOfLines={2} style={[styles.name, { color: colors.text }]}>
                    {item.name}
                  </Text>
                  <Ionicons name="chevron-forward" size={20} color={colors.muted} />
                </Pressable>
              )}
            />
          </TabScrollEdgeFade>
          {creating && (
            <PlaylistNameDialog
              title="플레이리스트 만들기"
              onClose={() => setCreating(false)}
              onSave={(name) => createPreset(name)}
              renderSongPicker={(name) => (
                <PlaylistSongPicker newName={name} onClose={() => setCreating(false)} />
              )}
            />
          )}
        </>
      )}
    </View>
  );
}
const styles = StyleSheet.create({
  fill: { flex: 1 },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: 22 },
  button: { padding: 16 },
  list: { flexGrow: 1, padding: 22, paddingTop: 0, paddingBottom: 180 },
  nativeList: { paddingHorizontal: IOS_TAB_CONTENT_INSET, paddingTop: 4 },
  wideList: { width: '100%', maxWidth: LAYOUT_MAX_WIDTH.playlists, alignSelf: 'center' },
  wideHeader: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: 20,
    marginBottom: 18,
  },
  wideNote: { flex: 1, marginBottom: 0 },
  wideCreate: {
    alignSelf: 'flex-start',
    paddingHorizontal: 22,
    minWidth: 196,
    marginBottom: 0,
  },
  note: { fontSize: 13, lineHeight: 20, marginBottom: 12 },
  create: {
    minHeight: 48,
    borderRadius: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    marginBottom: 18,
  },
  createText: { color: 'white', fontWeight: '700' },
  card: {
    minHeight: 84,
    padding: 14,
    gap: 14,
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: 14,
    marginBottom: 12,
  },
  cover: {
    width: 52,
    height: 52,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  name: { flex: 1, fontSize: 17, fontWeight: '700' },
  emptyContainer: {
    flexGrow: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingVertical: 24,
  },
  empty: { textAlign: 'center', lineHeight: 24 },
});
