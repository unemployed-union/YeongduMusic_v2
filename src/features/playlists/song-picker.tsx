import { useDeferredValue, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  StyleSheet,
  View,
  useWindowDimensions,
} from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { ScrollEdgeFade } from '@/components/scroll-edge-fade';
import { TextInput } from '@/components/text-input';
import { Text } from '@/components/text';
import { Artwork } from '@/components/artwork';
import { useSongs } from '@/features/library/queries';
import { searchSongs } from '@/features/library/search-songs';
import type { FolderNode } from '@/features/hidden-music/folder-tree';
import { usePlaylistStore } from '@/stores/playlists';
import { useColors } from '@/theme/tokens';
import { foregroundColor } from '@/theme/appearance';
import { sheetLayout } from '@/theme/layout';
import type { PlaylistPreset } from '@/types/playlists';
import type { Song } from '@/types/music';
import { PlaylistSheet } from './dialogs';
import { pickerKey } from './folder-catalog';
import { FolderHeader, FolderRow, PickerSegments } from './picker-folders';
import { usePickerFolders } from './use-picker-folders';

type Target = { preset: PlaylistPreset; newName?: never } | { newName: string; preset?: never };
const empty: Song[] = [];
const reviewThreshold = 50;

export function PlaylistSongPicker({
  preset,
  newName,
  onClose,
}: Target & { onClose: () => void }) {
  const colors = useColors();
  const query = useSongs();
  const store = usePlaylistStore();
  const { width, height } = useWindowDimensions();
  const pickerHeight = sheetLayout(width ?? 390, height, true).pickerHeight;
  const [term, setTerm] = useState('');
  const effectiveTerm = useDeferredValue(term);
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const [error, setError] = useState<string | null>(null);
  const [review, setReview] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const saving = useRef(false);
  const existing = useMemo(() => new Set(preset?.songIds), [preset?.songIds]);
  const songs = query.data?.items ?? empty;
  // Both views commit in library order, independent of navigation or search order.
  const { eligible, missing } = useMemo(() => {
    const seen = new Set<string>();
    const eligible = songs.filter((song) => {
      if (!selected.has(pickerKey(song)) || seen.has(song.id)) {
        return false;
      }
      seen.add(song.id);
      return !existing.has(song.id);
    });
    return { eligible, missing: selected.size - seen.size };
  }, [songs, selected, existing]);
  const folders = usePickerFolders(songs, existing, selected, eligible, setSelected);
  const { catalog, folder, counts, progress } = folders;
  const browsing = folders.browsing && !review;
  const listKey = browsing ? folder?.path ?? 'root' : 'songs';
  const disabled = store.busy || progress !== null;
  const direct = folder && catalog ? catalog.direct.get(folder.path) ?? empty : empty;
  const directCounts = useMemo(() => {
    let total = 0;
    let checked = 0;
    for (const song of direct) {
      if (!existing.has(song.id)) {
        total++;
        if (selected.has(pickerKey(song))) {
          checked++;
        }
      }
    }
    return { total, checked };
  }, [direct, existing, selected]);
  const results = useMemo((): (Song | FolderNode)[] => {
    if (browsing && catalog) {
      return [...(folder?.children ?? catalog.tree), ...direct];
    }
    if (effectiveTerm.trim() && query.data) {
      return searchSongs(query.data, effectiveTerm).items;
    }
    return songs;
  }, [browsing, catalog, folder, direct, effectiveTerm, query.data, songs]);

  async function refresh() {
    if (refreshing || disabled || query.isFetching) {
      return;
    }
    setRefreshing(true);
    setError(null);
    try {
      await query.refetch();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '목록을 새로고침하지 못했습니다.');
    } finally {
      setRefreshing(false);
    }
  }

  const needsReview = !review && (eligible.length >= reviewThreshold || missing > 0);
  async function save() {
    if (!eligible.length || disabled || saving.current) {
      return;
    }
    if (needsReview) {
      setReview(true);
      return;
    }
    saving.current = true;
    setError(null);
    const ids = eligible.map((song) => song.id);
    try {
      if (preset) {
        await store.addSongs(preset.id, ids);
      } else {
        await store.createPreset(newName, ids);
      }
      onClose();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '추가하지 못했습니다.');
    } finally {
      saving.current = false;
    }
  }

  function toggleSong(song: Song) {
    const key = pickerKey(song);
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(key)) {
        next.delete(key);
      } else {
        next.add(key);
      }
      return next;
    });
  }

  function renderRow({ item }: { item: Song | FolderNode }) {
    if ('children' in item) {
      return (
        <FolderRow
          folder={item}
          count={counts.get(item.path) ?? 0}
          disabled={disabled}
          onOpen={folders.setPath}
          onToggle={folders.toggle}
        />
      );
    }
    const saved = existing.has(item.id);
    const checked = saved || selected.has(pickerKey(item));
    const location = review ? catalog?.locations.get(pickerKey(item))?.[0] : undefined;
    return (
      <Pressable
        accessibilityRole="checkbox"
        accessibilityLabel={`${item.title}, ${item.artist}${saved ? ', 이미 저장됨' : ''}`}
        accessibilityState={{ checked, disabled: saved || disabled }}
        disabled={saved || disabled}
        onPress={() => toggleSong(item)}
        style={[styles.row, { borderBottomColor: colors.separator }]}
      >
        <Artwork item={item} size={42} radius={6} />
        <View style={styles.fill}>
          <Text numberOfLines={1} style={{ color: colors.text, fontWeight: '600' }}>
            {item.title}
          </Text>
          <Text numberOfLines={1} style={{ color: colors.muted, fontSize: 12 }}>
            {saved ? '이미 저장됨' : item.artist}
          </Text>
          {location && (
            <Text numberOfLines={1} ellipsizeMode="head" style={{ color: colors.muted, fontSize: 12 }}>
              {location}
            </Text>
          )}
        </View>
        <Ionicons
          name={checked ? 'checkbox' : 'square-outline'}
          size={25}
          color={saved ? colors.muted : colors.tint}
        />
      </Pressable>
    );
  }

  let action = preset ? `${eligible.length}곡 추가` : `${eligible.length}곡으로 만들기`;
  if (store.busy) {
    action = '저장 중…';
  } else if (needsReview) {
    action = `선택한 ${eligible.length}곡 확인`;
  }
  const body = (
    <View style={[styles.body, { height: pickerHeight }]}>
      {review ? (
        <Pressable
          accessibilityRole="button"
          disabled={disabled}
          onPress={() => setReview(false)}
          style={styles.back}
        >
          <Ionicons name="chevron-back" size={20} color={colors.tint} />
          <Text style={{ color: colors.tint }}>선택으로 돌아가기</Text>
        </Pressable>
      ) : folders.supported && (
        <PickerSegments view={browsing ? 'folders' : 'songs'} onChange={folders.changeView} />
      )}
      {!browsing && !review && (
        <TextInput
          accessibilityLabel="추가할 곡 검색"
          placeholder="곡, 아티스트, 앨범 검색"
          placeholderTextColor={colors.muted}
          value={term}
          onChangeText={setTerm}
          style={[styles.input, { color: colors.text, borderColor: colors.separator }]}
        />
      )}
      {query.isPending && !query.data ? (
        <View style={styles.fill}>
          <ActivityIndicator color={colors.tint} />
        </View>
      ) : (
        <ScrollEdgeFade
          key={review ? 'review' : listKey}
          backgroundColor={colors.surface}
          fadeHeight={12}
        >
          <FlatList<Song | FolderNode>
            contentContainerStyle={styles.list}
            style={styles.fill}
            keyboardShouldPersistTaps="handled"
            data={review ? eligible : results}
            windowSize={7}
            initialNumToRender={12}
            maxToRenderPerBatch={10}
            refreshing={refreshing}
            onRefresh={refresh}
            keyExtractor={(item) => 'children' in item ? 'folder:' + item.path : pickerKey(item)}
            ListHeaderComponent={browsing ? (
              <FolderHeader
                folder={folder}
                count={folder ? counts.get(folder.path) ?? 0 : 0}
                directCount={directCounts.total}
                directSelected={directCounts.checked}
                disabled={disabled}
                onOpen={folders.setPath}
                onToggle={folders.toggle}
              />
            ) : undefined}
            ListEmptyComponent={!query.isError ? (
              <Text style={[styles.empty, { color: colors.muted }]}>
                {browsing ? '폴더에 음악이 없습니다.' : '추가할 곡이 없습니다.'}
              </Text>
            ) : undefined}
            renderItem={renderRow}
          />
        </ScrollEdgeFade>
      )}
      {query.data?.stale && (
        <Text style={{ color: colors.muted }}>오프라인 저장 목록입니다.</Text>
      )}
      {missing > 0 && (
        <Pressable accessibilityRole="button" disabled={refreshing || disabled} onPress={refresh}>
          <Text style={{ color: colors.tint }}>
            목록에 없는 선택곡 {missing}곡은 저장에서 제외됩니다. 다시 불러오기
          </Text>
        </Pressable>
      )}
      {query.isError && (
        <Pressable accessibilityRole="button" disabled={refreshing} onPress={refresh}>
          <Text numberOfLines={2} style={{ color: colors.tint }}>
            {query.error.message} · 다시 시도
          </Text>
        </Pressable>
      )}
      {error && (
        <Text accessibilityRole="alert" numberOfLines={2} style={{ color: colors.tint }}>
          {error}
        </Text>
      )}
      {progress ? (
        <Pressable accessibilityRole="button" onPress={folders.cancel} style={styles.back}>
          <Text numberOfLines={1} style={{ flex: 1, color: colors.text }}>{progress}</Text>
          <Text style={{ color: colors.tint }}>취소</Text>
        </Pressable>
      ) : (
        <Pressable
          accessibilityRole="button"
          disabled={disabled || !eligible.length}
          onPress={() => void save()}
          style={[
            styles.save,
            { backgroundColor: colors.tint, opacity: disabled || !eligible.length ? 0.5 : 1 },
          ]}
        >
          <Text style={{ color: foregroundColor(colors.tint), fontWeight: '700' }}>{action}</Text>
        </Pressable>
      )}
    </View>
  );
  if (!preset) {
    return body;
  }
  return (
    <PlaylistSheet wide title="곡 선택 추가" onClose={store.busy ? () => {} : onClose}>
      {body}
    </PlaylistSheet>
  );
}
const styles = StyleSheet.create({
  body: { paddingHorizontal: 22, paddingVertical: 8, gap: 8, flexShrink: 1 },
  fill: { flex: 1 },
  list: { paddingVertical: 12 },
  back: { flexDirection: 'row', gap: 6, alignItems: 'center', minHeight: 44 },
  input: { minHeight: 48, borderWidth: 1, borderRadius: 12, paddingHorizontal: 14, fontSize: 15 },
  row: {
    minHeight: 64,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    paddingVertical: 8,
  },
  empty: { paddingVertical: 30, textAlign: 'center' },
  save: { minHeight: 48, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
});
