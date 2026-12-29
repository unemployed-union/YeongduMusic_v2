import { TabScrollEdgeFade } from '@/components/tab-scroll-edge-fade';
import { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
  useWindowDimensions,
} from 'react-native';
import { Text } from '@/components/text';
import { router, useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Ionicons from '@expo/vector-icons/Ionicons';
import { Artwork } from '@/components/artwork';
import { AsyncState } from '@/components/async-state';
import { useSongs } from '@/features/library/queries';
import { PlaylistNameDialog } from '@/features/playlists/dialogs';
import { PlaylistSongPicker } from '@/features/playlists/song-picker';
import { playlistSongs, visiblePlaylists } from '@/features/playlists/rules';
import { playAndOpenPlayer } from '@/features/playback/play-and-open-player';
import { usePlaylistStore } from '@/stores/playlists';
import { useHiddenMusicStore } from '@/stores/hidden-music';
import { useColors } from '@/theme/tokens';
import { foregroundColor } from '@/theme/appearance';
import { LAYOUT_MAX_WIDTH, detailSplitLayout, workspaceLayout } from '@/theme/layout';

export default function PlaylistScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const colors = useColors();
  const primaryTextColor = foregroundColor(colors.tint);
  const insets = useSafeAreaInsets();
  const window = useWindowDimensions();
  const safeLeft = insets.left ?? 0;
  const safeRight = insets.right ?? 0;
  const safeBottom = insets.bottom ?? 0;
  const safeHeight = window.height ?? 800;
  const safeFontScale = window.fontScale ?? 1;
  const usableWidth = window.width - safeLeft - safeRight;
  const contentWidth = workspaceLayout(usableWidth, safeHeight, safeFontScale).contentWidth;
  const detail = detailSplitLayout(contentWidth, safeHeight, safeFontScale);
  const store = usePlaylistStore();
  const query = useSongs();
  const privacy = useHiddenMusicStore();
  const scope = privacy.scope;
  const preset = visiblePlaylists(store.profile.presets, privacy.profile.hiddenPlaylistIds).find(
    (item) => item.id === id,
  );
  const songs = useMemo(
    () => (preset ? playlistSongs(preset, query.data?.items ?? []) : []),
    [preset, query.data],
  );
  const [rename, setRename] = useState(false);
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function run(operation: () => Promise<unknown>) {
    setError(null);
    try {
      await operation();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '변경하지 못했습니다.');
    }
  }
  if (!privacy.ready || !store.ready || store.scope !== scope) {
    return (
      <View style={styles.center}>
        {store.error ? (
          <Pressable onPress={() => void store.load(scope)}>
            <Text style={{ color: colors.tint }}>{store.error} · 다시 불러오기</Text>
          </Pressable>
        ) : (
          <ActivityIndicator color={colors.tint} />
        )}
      </View>
    );
  }
  if (!preset) {
    return (
      <View style={styles.center}>
        <Text style={{ color: colors.muted }}>플레이리스트를 찾을 수 없습니다.</Text>
        <Pressable style={styles.action} onPress={() => router.replace('/playlists')}>
          <Text style={{ color: colors.tint }}>목록으로 돌아가기</Text>
        </Pressable>
      </View>
    );
  }
  const summaryContent = (
    <View>
      <View
        style={[
          styles.cover,
          detail.split && styles.splitCover,
          { backgroundColor: detail.split ? colors.background : colors.surface },
        ]}
      >
        <Ionicons name="musical-notes" size={48} color={colors.tint} />
      </View>
      <Text
        musicMetadata
        style={[styles.title, detail.split && styles.splitTitle, { color: colors.text }]}
      >
        {preset.name}
      </Text>
      <Text
        style={[
          styles.note,
          detail.split && styles.splitCenteredText,
          { color: colors.muted },
        ]}
      >
        재생 가능한 {songs.length}곡
      </Text>
      {songs.length < preset.songIds.length && (
        <Text
          style={[
            styles.note,
            detail.split && styles.splitCenteredText,
            { color: colors.muted },
          ]}
        >
          숨긴 곡이나 보관함에 없는 곡은 표시하지 않습니다.
        </Text>
      )}
      {query.data?.stale && (
        <Text
          style={[
            styles.note,
            detail.split && styles.splitCenteredText,
            { color: colors.muted },
          ]}
        >
          오프라인 저장 목록입니다.
        </Text>
      )}
      {query.isRefetchError && (
        <Pressable onPress={() => void query.refetch()}>
          <Text
            style={[
              styles.note,
              detail.split && styles.splitCenteredText,
              { color: colors.tint },
            ]}
          >
            {query.error.message} · 다시 시도
          </Text>
        </Pressable>
      )}
      <View style={[styles.actions, detail.split && styles.splitActions]}>
        <Pressable
          accessibilityRole="button"
          disabled={!songs.length}
          onPress={() => void run(() => playAndOpenPlayer(songs))}
          style={[
            styles.primary,
            detail.split && styles.splitPrimary,
            { backgroundColor: colors.tint, opacity: songs.length ? 1 : 0.5 },
          ]}
        >
          <Ionicons name="play" size={20} color={primaryTextColor} />
          <Text style={[styles.primaryText, { color: primaryTextColor }]}>전체 재생</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          disabled={store.busy}
          onPress={() => setAdding(true)}
          style={[
            styles.primary,
            detail.split && styles.splitPrimary,
            {
              backgroundColor: detail.split ? colors.background : colors.surface,
              borderWidth: 1,
              borderColor: colors.separator,
            },
          ]}
        >
          <Ionicons name="add" size={22} color={colors.tint} />
          <Text style={{ color: colors.tint, fontWeight: '700' }}>곡 추가</Text>
        </Pressable>
      </View>
      <View style={[styles.actions, detail.split && styles.splitSecondaryActions]}>
        <Pressable
          disabled={store.busy}
          style={styles.action}
          onPress={() => setRename(true)}
        >
          <Text style={{ color: colors.tint }}>이름 변경</Text>
        </Pressable>
        <Pressable
          disabled={store.busy}
          style={styles.action}
          onPress={() => setEditing(!editing)}
        >
          <Text style={{ color: colors.tint }}>{editing ? '편집 완료' : '곡 편집'}</Text>
        </Pressable>
        <Pressable
          disabled={store.busy}
          style={styles.action}
          onPress={() =>
            Alert.alert('플레이리스트 삭제', `${preset.name} 목록을 삭제할까요?`, [
              { text: '취소', style: 'cancel' },
              {
                text: '삭제',
                style: 'destructive',
                onPress: () =>
                  void run(async () => {
                    await store.removePreset(preset.id);
                    router.replace('/playlists');
                  }),
              },
            ])
          }
        >
          <Text style={{ color: colors.muted }}>삭제</Text>
        </Pressable>
      </View>
      {error && (
        <Text
          accessibilityRole="alert"
          style={[
            styles.note,
            detail.split && styles.splitCenteredText,
            { color: colors.tint },
          ]}
        >
          {error}
        </Text>
      )}
    </View>
  );
  const renderTrack = ({ item, index }: { item: (typeof songs)[number]; index: number }) => (
    <View style={[styles.row, { borderBottomColor: colors.separator }]}>
      <Pressable
        accessibilityRole="button"
        onPress={() => void run(() => playAndOpenPlayer(songs, index))}
        style={styles.song}
      >
        <Artwork item={item} size={44} radius={7} />
        <View style={styles.fill}>
          <Text
            musicMetadata
            numberOfLines={1}
            style={{ color: colors.text, fontWeight: '600', fontSize: 16 }}
          >
            {item.title}
          </Text>
          <Text
            musicMetadata
            numberOfLines={1}
            style={{ color: colors.muted, fontSize: 12, marginTop: 3 }}
          >
            {item.artist}
          </Text>
        </View>
      </Pressable>
      {editing && (
        <View style={styles.editActions}>
          {([-1, 1] as const).map((direction) => (
            <Pressable
              key={direction}
              accessibilityLabel={
                item.title + (direction === -1 ? ' 위로 이동' : ' 아래로 이동')
              }
              disabled={
                store.busy ||
                (direction === -1 ? index === 0 : index === songs.length - 1)
              }
              style={styles.icon}
              onPress={() =>
                void run(() =>
                  store.moveSong(
                    preset.id,
                    item.id,
                    direction,
                    songs.map((song) => song.id),
                  ),
                )
              }
            >
              <Ionicons
                name={direction === -1 ? 'chevron-up' : 'chevron-down'}
                size={21}
                color={colors.muted}
              />
            </Pressable>
          ))}
          <Pressable
            accessibilityLabel={item.title + ' 목록에서 제거'}
            disabled={store.busy}
            style={styles.icon}
            onPress={() => void run(() => store.removeSong(preset.id, item.id))}
          >
            <Ionicons name="remove-circle-outline" size={23} color={colors.tint} />
          </Pressable>
        </View>
      )}
    </View>
  );
  const emptyList = (
    <Text style={[styles.empty, { color: colors.muted }]}>
      재생할 곡이 없습니다.{'\n'}곡 추가 버튼으로 목록을 채워 보세요.
    </Text>
  );
  return (
    <View style={styles.fill}>
      <AsyncState
        loading={query.isPending}
        error={query.isError && !query.data ? query.error.message : null}
        retry={() => void query.refetch()}
      >
        {detail.split ? (
          <View
            style={[
              styles.splitContainer,
              { maxWidth: detail.maxWidth, gap: detail.gap },
            ]}
          >
            <View
              style={[
                styles.splitSummaryCard,
                {
                  width: detail.paneWidth,
                  marginBottom: Math.max(24, safeBottom + 96),
                  backgroundColor: colors.surface,
                  borderColor: colors.separator,
                },
              ]}
            >
              <ScrollView
                showsVerticalScrollIndicator={false}
                bounces={false}
                contentContainerStyle={styles.splitSummaryContent}
              >
                {summaryContent}
              </ScrollView>
            </View>
            <View style={styles.splitTracks}>
              <TabScrollEdgeFade>
                <FlatList
                  key={`${preset.id}-split`}
                  data={songs}
                  windowSize={7}
                  initialNumToRender={10}
                  maxToRenderPerBatch={8}
                  keyExtractor={(song) => song.id}
                  contentContainerStyle={[
                    styles.splitList,
                    { paddingBottom: 180 + safeBottom },
                  ]}
                  ListEmptyComponent={emptyList}
                  renderItem={renderTrack}
                />
              </TabScrollEdgeFade>
            </View>
          </View>
        ) : (
          <TabScrollEdgeFade>
            <FlatList
              data={songs}
              windowSize={7}
              initialNumToRender={10}
              maxToRenderPerBatch={8}
              keyExtractor={(song) => song.id}
              contentContainerStyle={[
                styles.list,
                contentWidth >= 600 && styles.readingList,
              ]}
              ListHeaderComponent={summaryContent}
              ListEmptyComponent={emptyList}
              renderItem={renderTrack}
            />
          </TabScrollEdgeFade>
        )}
      </AsyncState>
      {rename && (
        <PlaylistNameDialog
          title="이름 변경"
          initialName={preset.name}
          onClose={() => setRename(false)}
          onSave={(name) => store.renamePreset(preset.id, name)}
        />
      )}
      {adding && <PlaylistSongPicker preset={preset} onClose={() => setAdding(false)} />}
    </View>
  );
}
const styles = StyleSheet.create({
  fill: { flex: 1 },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: 22 },
  list: { flexGrow: 1, padding: 22, paddingTop: 28, paddingBottom: 180 },
  readingList: { width: '100%', maxWidth: LAYOUT_MAX_WIDTH.reading, alignSelf: 'center' },
  splitContainer: {
    flex: 1,
    width: '100%',
    alignSelf: 'center',
    flexDirection: 'row',
    paddingHorizontal: 22,
    paddingTop: 12,
  },
  splitSummaryCard: {
    borderRadius: 24,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
    alignSelf: 'flex-start',
    maxHeight: '92%',
  },
  splitSummaryContent: { padding: 24 },
  splitCover: { alignSelf: 'center', marginBottom: 16 },
  splitTitle: { fontSize: 23, textAlign: 'center' },
  splitCenteredText: { textAlign: 'center' },
  splitActions: { flexDirection: 'column', gap: 10 },
  splitPrimary: { justifyContent: 'center' },
  splitSecondaryActions: { justifyContent: 'center' },
  splitTracks: { flex: 1, minWidth: 0 },
  splitList: { flexGrow: 1, paddingHorizontal: 8 },
  cover: {
    width: 96,
    height: 96,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 18,
  },
  title: { fontSize: 27, fontWeight: '800' },
  note: { fontSize: 13, lineHeight: 20, marginTop: 8 },
  actions: { flexDirection: 'row', gap: 12, marginTop: 16, flexWrap: 'wrap' },
  primary: {
    minHeight: 46,
    paddingHorizontal: 18,
    borderRadius: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  primaryText: { color: 'white', fontWeight: '700' },
  action: { paddingVertical: 10, paddingHorizontal: 2 },
  row: {
    minHeight: 66,
    flexDirection: 'row',
    alignItems: 'center',
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  song: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 8 },
  editActions: { flexDirection: 'row' },
  icon: { paddingHorizontal: 5, paddingVertical: 12 },
  empty: { textAlign: 'center', lineHeight: 24, paddingVertical: 40 },
});
