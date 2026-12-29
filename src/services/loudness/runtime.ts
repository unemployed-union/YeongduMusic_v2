import { AppState, Platform } from 'react-native';
import { useLoudness } from '@/stores/loudness';
import { usePlaybackStore } from '@/stores/playback';
import type { PlaybackSource, Song } from '@/types/music';
import type { AudioEngine } from '@/services/playback/audio-engine';
import { gainFor, validLoudness, type Loudness } from './gain';
import { cached, cacheKey, clearCache, remember, warmCache } from './cache';
import { analyzer, deviceTags, isDeviceFile, remoteTags } from './source';

const notes = {
  analyzing: '기기에서 분석 중',
  unavailable: '분석할 수 없음',
  ready: '분석 완료 · 다음 재생부터 적용',
  error: '정보 확인 실패',
  cleared: '분석 데이터 삭제됨',
};

type Item = {
  song: Song;
  source: PlaybackSource;
  player: AudioEngine;
  started: boolean;
  inspected: boolean;
  key?: string;
  info?: Loudness;
  phase?: keyof typeof notes;
};

let current: Item | undefined;
let sequence = 0;
let job: AbortController | undefined;
let warming: Promise<void> | undefined;

function cancel() {
  job?.abort();
  job = undefined;
}

function close() {
  cancel();
  current = undefined;
  if (useLoudness.getState().status) {
    useLoudness.setState({ status: '' });
  }
}

function prepare(item: Item) {
  const { song, source } = item;
  item.info = validLoudness(song.loudness) ? song.loudness : undefined;
  item.phase = undefined;
  item.inspected = false;
  item.key = undefined;
  if (source.uri && item.info?.track === undefined) {
    try {
      item.key = cacheKey(song, source.uri);
      const stored = cached(item.key);
      if (stored) {
        item.info = { ...stored, ...item.info };
      }
    } catch {
      // File inspection is optional, including on unsupported platforms.
    }
  }
}

function volume(item: Item) {
  const { albumQueue, shuffle } = usePlaybackStore.getState();
  const { preferences } = useLoudness.getState();
  const result = gainFor(preferences, item.info, albumQueue && !shuffle);
  const status = item.phase ? result.label + ' · ' + notes[item.phase] : result.label;
  if (useLoudness.getState().status !== status) {
    useLoudness.setState({ status });
  }
  return result.volume;
}

function refresh() {
  if (current?.started) {
    current.player.setVolume(volume(current));
  }
}

function open(song: Song, source: PlaybackSource, player: AudioEngine) {
  close();
  current = { song, source, player, started: false, inspected: false };
  if (!useLoudness.getState().preferences.enabled) {
    return 1;
  }
  prepare(current);
  return volume(current);
}

async function inspect(item: Item, uri: string, signal: AbortSignal) {
  const { song, source, key } = item;
  const active = () => !signal.aborted && current === item;
  await warming;
  if (!active()) {
    return;
  }
  const stored = cached(key);
  if (stored) {
    item.info = { ...stored, ...item.info };
    item.inspected = true;
    refresh();
    return;
  }
  const device = isDeviceFile(song, uri);
  const tags = device
    ? await deviceTags(uri, signal)
    : await remoteTags(source, useLoudness.getState().preferences.wifiOnly, signal);
  if (!active()) {
    return;
  }
  if (device && cacheKey(song, uri) !== key) {
    item.phase = 'unavailable';
    item.inspected = true;
    refresh();
    return;
  }
  if (tags) {
    item.info = { ...tags, ...item.info };
    refresh();
    if (key && (tags.track !== undefined || !device)) {
      await remember(key, tags);
    }
    if (tags.track !== undefined) {
      if (active()) {
        item.inspected = true;
      }
      return;
    }
  }
  if (!device || !analyzer || !key) {
    item.inspected = true;
    return;
  }
  const id = ++sequence;
  const stop = () => analyzer?.cancel(id);
  signal.addEventListener('abort', stop, { once: true });
  try {
    item.phase = 'analyzing';
    refresh();
    const result = await analyzer.measure(uri, id);
    if (!active()) {
      return;
    }
    if (!validLoudness(result) || cacheKey(song, uri) !== key) {
      item.phase = 'unavailable';
    } else {
      await remember(key, { ...result, ...item.info });
      if (!active()) {
        return;
      }
      // Never change gain partway through a song as a consequence of decoding.
      item.phase = 'ready';
    }
    item.inspected = true;
    refresh();
  } finally {
    signal.removeEventListener('abort', stop);
  }
}

function start() {
  const item = current;
  if (!item) {
    return;
  }
  if (!item.started) {
    item.started = true;
    if (useLoudness.getState().preferences.enabled || item.info) {
      refresh();
    }
  }
  const needsInfo =
    useLoudness.getState().preferences.enabled &&
    !job &&
    !item.phase &&
    !item.inspected &&
    item.info?.track === undefined;
  if (!needsInfo || !item.source.uri || Platform.OS === 'web') {
    return;
  }
  if (AppState.currentState !== 'active') {
    return;
  }
  const request = new AbortController();
  job = request;
  void inspect(item, item.source.uri, request.signal)
    .catch(() => {
      if (!request.signal.aborted && current === item) {
        item.phase = 'error';
        refresh();
      }
    })
    .finally(() => {
      if (job === request) {
        job = undefined;
      }
    });
}

useLoudness.subscribe(({ preferences }, previous) => {
  if (preferences === previous.preferences) {
    return;
  }
  if (preferences.enabled && !previous.preferences.enabled && Platform.OS !== 'web') {
    warming = warmCache().catch(() => {});
  }
  if (
    preferences.enabled !== previous.preferences.enabled ||
    preferences.wifiOnly !== previous.preferences.wifiOnly
  ) {
    cancel();
    if (current) {
      current.phase = undefined;
      if (preferences.enabled) {
        prepare(current);
        if (current.started) {
          start();
        }
      }
    }
  }
  refresh();
});

AppState.addEventListener('change', (state) => {
  if (!useLoudness.getState().preferences.enabled) {
    return;
  }
  if (state !== 'active') {
    cancel();
    if (current?.phase === 'analyzing') {
      current.phase = undefined;
      refresh();
    }
  } else if (current?.started) {
    start();
  }
});

async function clear() {
  cancel();
  if (current) {
    current.phase = 'cleared';
    current.info = validLoudness(current.song.loudness) ? current.song.loudness : undefined;
    refresh();
  }
  await clearCache();
}

export const normalization = { open, start, close, refresh, clear };
void useLoudness.getState().load();
