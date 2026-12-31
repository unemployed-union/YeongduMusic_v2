import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Keyboard, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import { Text } from '@/components/text';
import { TextInput } from '@/components/text-input';
import { PlaylistSheet } from '@/features/playlists/dialogs';
import { useColors } from '@/theme/tokens';
import { useLyricsSources } from '@/stores/lyrics-sources';
import { providerForSong } from '@/services/music-providers/registry';
import { pinnedSource, saveSource, trackKey, unpinSource } from '@/services/lyrics/discovery-cache';
import { matchCandidate, rankCandidates } from '@/services/lyrics/matching';
import { metadata, readSource, searchSource, withinDeadline } from '@/services/lyrics/discover';
import { lyricsAdapters } from '@/services/lyrics/discovery-providers';
import { providerLabels, type DiscoveryId } from '@/services/lyrics/discovery-options';
import { pickLyrics, providedLyrics } from '@/services/lyrics/local-lyrics';
import { confirmAction } from './translation-consent';
import type { LyricsCandidate, LyricsDocument } from '@/types/lyrics';
import type { Song } from '@/types/music';

function lengthLabel(seconds: number) {
  if (!seconds) {
    return '길이 미상';
  }
  const rounded = Math.round(seconds);
  return Math.floor(rounded / 60) + ':' + String(rounded % 60).padStart(2, '0');
}

function kindLabel(document: LyricsDocument) {
  if (document.kind === 'instrumental') {
    return '반주곡';
  }
  if (document.kind === 'plain') {
    return '일반';
  }
  return document.lines.some((line) => line.words?.length) ? '단어 싱크' : '줄 싱크';
}

function SearchButton({
  label,
  action,
  selected = false,
  saving,
}: {
  label: string;
  action: () => void;
  selected?: boolean;
  saving: boolean;
}) {
  const colors = useColors();
  return (
    <Pressable
      accessibilityRole="button"
      disabled={saving}
      accessibilityState={{ selected }}
      onPress={action}
      style={[styles.button, { backgroundColor: selected ? colors.tint : colors.background }]}
    >
      <Text style={{ color: selected ? 'white' : colors.text, fontWeight: '600' }}>{label}</Text>
    </Pressable>
  );
}

export function LyricsSearch({
  song,
  duration,
  onClose,
  onSelected,
}: {
  song: Song;
  duration: number;
  onClose: () => void;
  onSelected: () => void;
}) {
  const colors = useColors();
  const settings = useLyricsSources();
  const music = providerForSong(song);
  const { scope, generation } = music.getState();
  const track = trackKey(song, scope);
  const original = metadata(song, duration || song.duration);
  const tags = song.metadataOriginal
    ? metadata({ ...song, ...song.metadataOriginal }, original.duration)
    : undefined;
  const sources =
    !settings.ready || settings.loadError
      ? []
      : settings.options.order.filter(
          (id) => !settings.options.disabled.includes(id) && lyricsAdapters[id].available(song),
        );
  const [selectedSource, setSource] = useState<DiscoveryId>('lrclib');
  const source = sources.includes(selectedSource) ? selectedSource : sources[0];
  const adapter = lyricsAdapters[source];
  const [query, setQuery] = useState(original);
  const [text, setText] = useState('');
  const [results, setResults] = useState<LyricsCandidate[]>([]);
  const [preview, setPreview] = useState<LyricsCandidate>();
  const [busy, setBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const [pinned, setPinned] = useState(false);
  const [message, setMessage] = useState('');
  const mounted = useRef(false);
  const controller = useRef<AbortController | null>(null);
  useEffect(() => {
    mounted.current = true;
    let active = true;
    void pinnedSource(track)
      .then((pin) => {
        if (active && pin) {
          setPinned(true);
        }
      })
      .catch(() => setMessage('기존 선택을 읽지 못했습니다.'));
    return () => {
      active = false;
      mounted.current = false;
      controller.current?.abort();
    };
  }, [track, generation]);

  function reset() {
    controller.current?.abort();
    controller.current = null;
    setResults([]);
    setPreview(undefined);
    setMessage('');
    setBusy(false);
  }
  function current() {
    const state = music.getState();
    return mounted.current && state.scope === scope && state.generation === generation;
  }
  async function search(file = false) {
    Keyboard.dismiss();
    reset();
    const job = new AbortController();
    controller.current = job;
    setBusy(true);
    try {
      let candidates: LyricsCandidate[] = [];
      if (adapter.search) {
        if (!query.title.trim()) {
          throw new Error('검색할 곡 제목을 입력해 주세요.');
        }
        const found = await withinDeadline(job.signal, 5, (budget) =>
          searchSource(
            adapter,
            {
              ...query,
              title: query.title.trim(),
              artist: query.artist.trim(),
              album: query.album.trim(),
            },
            budget,
            'manual',
          ),
        );
        candidates = rankCandidates(
          found.candidates
            .filter((item) => item.document.kind !== 'missing')
            .map((item) => matchCandidate(original, item, item.document, item.id)),
        );
        if (found.partial && !job.signal.aborted && current()) {
          setMessage('추가 검색이 중단되어 받은 결과만 표시합니다.');
        }
      } else {
        let document: LyricsDocument | undefined;
        if (source === 'custom') {
          document = file ? await pickLyrics() : providedLyrics(text);
        } else {
          document = await withinDeadline(job.signal, 1, (budget) =>
            readSource(adapter, song, original, budget),
          );
        }
        if (!document) {
          return;
        }
        if (document.kind !== 'missing') {
          candidates = [{ ...original, document, score: 100, confidence: 'high' }];
        }
      }
      if (!job.signal.aborted && current()) {
        setResults(candidates);
        if (candidates.length === 1) {
          setPreview(candidates[0]);
        }
        if (!candidates.length) {
          setMessage('검색 결과가 없습니다. 제목이나 아티스트를 확인해 주세요.');
        }
        settings.report(source, candidates.length ? '조회 성공' : '검색 결과 없음');
      }
    } catch (error) {
      if (!job.signal.aborted && current()) {
        const notice =
          error instanceof Error && !file
            ? error.message
            : '가사 파일을 읽지 못했습니다. 256KB 이하의 LRC 또는 TXT 파일을 선택해 주세요.';
        setMessage(notice);
        settings.report(source, '조회 실패');
      }
    } finally {
      if (controller.current === job) {
        controller.current = null;
        setBusy(false);
      }
    }
  }

  async function choose(item?: LyricsCandidate) {
    if (saving || !current()) {
      return;
    }
    if (
      !item &&
      !(await confirmAction(
        '직접 선택 해제',
        '이 곡의 직접 등록 가사 또는 선택 기록을 지웁니다.',
        '해제',
        true,
      ))
    ) {
      return;
    }
    if (
      item &&
      item.confidence !== 'high' &&
      !(await confirmAction(
        '다른 녹음일 수 있습니다',
        '제목, 아티스트와 재생 시간을 확인했나요?',
        '이 가사 선택',
      ))
    ) {
      return;
    }
    if (
      item &&
      pinned &&
      !(await confirmAction(
        '선택한 가사 교체',
        '기존에 직접 등록한 가사 또는 선택 기록을 새 가사로 교체합니다.',
        '교체',
        true,
      ))
    ) {
      return;
    }
    if (!current()) {
      return;
    }
    setSaving(true);
    try {
      if (item) {
        if (
          !sources.includes(source) ||
          item.document.provider !== source ||
          (adapter.cache === 'session' && !item.id)
        ) {
          setMessage('가사 출처 또는 ID를 확인할 수 없어 저장하지 못했습니다.');
          return;
        }
        await saveSource(track, adapter, item.document, item.id, item.score, true);
      } else {
        await unpinSource(track);
      }
      if (current()) {
        settings.refresh();
        onSelected();
      }
    } catch {
      setMessage('가사 선택을 저장하지 못했습니다. 저장 공간을 확인해 주세요.');
    } finally {
      setSaving(false);
    }
  }

  const input = [styles.input, { color: colors.text, borderColor: colors.separator }];
  const display = preview ? [preview] : results;
  return (
    <PlaylistSheet
      wide
      glassSurface
      title="가사 검색 및 가져오기"
      onClose={() => {
        if (!saving) {
          onClose();
        }
      }}
    >
      <ScrollView
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        contentContainerStyle={styles.body}
      >
        <Text style={{ color: colors.muted }}>
          {song.title} · {lengthLabel(original.duration)}
        </Text>
        <View style={styles.row}>
          {!sources.length && (
            <Text style={{ color: colors.muted }}>
              활성화된 가사 소스가 없습니다. 가사 소스 설정을 확인해 주세요.
            </Text>
          )}
          {sources.map((id) => (
            <SearchButton
              key={id}
              label={providerLabels[id]}
              saving={saving}
              selected={source === id}
              action={() => {
                reset();
                setSource(id);
              }}
            />
          ))}
        </View>
        {adapter?.search && (
          <>
            {(['title', 'artist', 'album'] as const).map((field, index) => {
              const label = ['곡 제목', '아티스트', '앨범 · 비우면 제외'][index];
              return (
                <TextInput
                  key={field}
                  value={query[field]}
                  placeholder={label}
                  placeholderTextColor={colors.muted}
                  accessibilityLabel={label}
                  style={input}
                  maxLength={220}
                  autoCorrect={false}
                  onChangeText={(value) => {
                    reset();
                    setQuery({ ...query, [field]: value });
                  }}
                />
              );
            })}
            <Text style={{ color: colors.muted }}>
              검색을 누르면 입력한 곡 정보를 {providerLabels[source]}에 전송합니다. 결과가 없으면
              앨범 조건을 완화합니다.
            </Text>
          </>
        )}
        {source === 'custom' && (
          <TextInput
            value={text}
            onChangeText={(value) => {
              reset();
              setText(value);
            }}
            multiline
            maxLength={262144}
            style={[input, { minHeight: 112, textAlignVertical: 'top' }]}
            accessibilityLabel="가사 붙여넣기"
            placeholder="일반 가사 또는 LRC 붙여넣기"
            placeholderTextColor={colors.muted}
          />
        )}
        <View style={styles.row}>
          {busy && <ActivityIndicator color={colors.tint} />}
          {busy && <SearchButton label="취소" saving={saving} action={reset} />}
          {!busy && source === 'custom' && (
            <SearchButton
              label="LRC · TXT 파일 선택"
              saving={saving}
              action={() => void search(true)}
              selected
            />
          )}
          {!busy && adapter && (
            <SearchButton
              label={source === 'custom' ? '붙여넣기 미리보기' : '검색'}
              action={() => void search()}
              selected={source !== 'custom'}
              saving={saving}
            />
          )}
          {adapter?.search && tags && (
            <SearchButton
              label="수정 전 태그 사용"
              action={() => {
                reset();
                setQuery(tags);
              }}
              saving={saving}
            />
          )}
          {adapter?.search && (
            <SearchButton
              label="검색 조건 초기화"
              action={() => {
                reset();
                setQuery(original);
              }}
              saving={saving}
            />
          )}
        </View>
        {!!message && (
          <Text accessibilityRole="alert" style={{ color: colors.tint }}>
            {message}
          </Text>
        )}
        {display.map((item, i) => (
          <Pressable
            key={i}
            accessibilityRole="button"
            onPress={() => setPreview(item)}
            style={[styles.result, { backgroundColor: colors.background }]}
          >
            <Text style={[styles.title, { color: colors.text }]}>
              {item.title} · {item.artist}
            </Text>
            <Text style={{ color: colors.muted }}>
              {item.album} · {kindLabel(item.document)} · {lengthLabel(item.duration)} ·{' '}
              {providerLabels[source]}
            </Text>
            {item.confidence !== 'high' && (
              <Text style={{ color: colors.tint }}>곡 정보 확인 필요</Text>
            )}
          </Pressable>
        ))}
        {preview && (
          <>
            <Text style={{ color: colors.text, lineHeight: 23 }}>
              {preview.document.lines
                .slice(0, 12)
                .map((line) => line.text)
                .join('\n')
                .slice(0, 1300)}
            </Text>
            <View style={styles.row}>
              <SearchButton
                label="이 곡에 적용"
                saving={saving}
                selected
                action={() => void choose(preview)}
              />
              <SearchButton
                label="결과 목록"
                saving={saving}
                action={() => setPreview(undefined)}
              />
            </View>
          </>
        )}
        {pinned && (
          <SearchButton label="직접 선택 해제" saving={saving} action={() => void choose()} />
        )}
        <SearchButton
          label="가사 소스 설정"
          saving={saving}
          action={() => {
            onClose();
            router.push('/settings/lyrics');
          }}
        />
      </ScrollView>
    </PlaylistSheet>
  );
}

const styles = StyleSheet.create({
  body: { gap: 12, paddingBottom: 16 },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  button: { minHeight: 44, borderRadius: 16, paddingHorizontal: 14, justifyContent: 'center' },
  input: { borderRadius: 12, borderWidth: 1, padding: 12, minHeight: 46 },
  title: { fontSize: 16, fontWeight: '600' },
  result: { padding: 14, borderRadius: 14, gap: 6 },
});
