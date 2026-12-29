import { useS3Store } from '@/stores/s3';
import { useMyboxStore } from '@/stores/mybox';
import { Platform } from 'react-native';
import { privacyScope, hiddenMatcher } from '@/features/hidden-music/rules';
import { useAuthStore } from '@/stores/auth';
import { useGoogleDriveStore } from '@/stores/google-drive';
import { useHiddenMusicStore } from '@/stores/hidden-music';
import { usePlaybackStore, type RepeatMode } from '@/stores/playback';
import type { Song } from '@/types/music';
import { musicProviders, providerForSong } from '@/services/music-providers/registry';
import { isPlaybackRate } from './playback-rate';
import { applySongArtwork } from '@/features/artwork/rules';

const KEY = 'yeongdumusic-playback-v1';
const MAX_AGE_MS = 24 * 60 * 60 * 1000;
let persistenceStop: (() => void) | null = null;
let writeTail: Promise<void> = Promise.resolve();

type Snapshot = {
  version: 1;
  queue: Song[];
  index: number;
  position: number;
  playing: boolean;
  shuffle: boolean;
  albumQueue?: boolean;
  repeat: RepeatMode;
  playbackRate?: number;
  preservePitch?: boolean;
  nasScope: string | null;
  driveAccountId: string | null;
  s3ConnectionId?: string | null;
  myboxConnectionId?: string | null;
  providerScopes?: Record<string, string>;
  savedAt: number;
};

export type RestoredPlayback = Pick<
  Snapshot,
  'queue' | 'index' | 'position' | 'playing' | 'shuffle' | 'repeat'
> & { playbackRate: number; preservePitch: boolean; albumQueue?: boolean };

async function read(): Promise<string | null> {
  if (Platform.OS === 'web') {
    return typeof localStorage === 'undefined' ? null : localStorage.getItem(KEY);
  }
  return (await import('expo-sqlite/kv-store')).default.getItem(KEY);
}

async function write(value: string | null): Promise<void> {
  if (Platform.OS === 'web') {
    if (typeof localStorage !== 'undefined') {
      if (value === null) {
        localStorage.removeItem(KEY);
      } else {
        localStorage.setItem(KEY, value);
      }
    }
    return;
  }
  const storage = (await import('expo-sqlite/kv-store')).default;
  if (value === null) {
    await storage.removeItem(KEY);
  } else {
    await storage.setItem(KEY, value);
  }
}

function isValidBaseSong(song: Partial<Song>): boolean {
  return (
    typeof song.id === 'string' &&
    song.id.length > 0 &&
    typeof song.title === 'string' &&
    typeof song.artist === 'string' &&
    typeof song.album === 'string' &&
    typeof song.duration === 'number' &&
    Number.isFinite(song.duration) &&
    song.duration >= 0
  );
}

function isValidJellyfinSong(song: Partial<Song>): boolean {
  return (
    song.source === 'jellyfin' &&
    !!song.ref &&
    song.ref.providerId === 'jellyfin' &&
    typeof song.ref.accountScope === 'string' &&
    typeof song.ref.remoteId === 'string'
  );
}

function isValidLocalSong(song: Partial<Song>): boolean {
  return song.source === 'local' && !!song.local && typeof song.local.fileName === 'string';
}

function isValidDriveSong(song: Partial<Song>): boolean {
  return (
    song.source === 'drive' &&
    !!song.drive &&
    typeof song.drive.fileId === 'string' &&
    typeof song.drive.accountId === 'string'
  );
}

function isValidS3Song(song: Partial<Song>): boolean {
  return (
    song.source === 's3' &&
    !!song.s3 &&
    typeof song.s3.key === 'string' &&
    typeof song.s3.connectionId === 'string' &&
    Number.isSafeInteger(song.s3.size) &&
    song.s3.size > 0
  );
}

function isValidMyboxSong(song: Partial<Song>): boolean {
  return (
    song.source === 'mybox' &&
    !!song.mybox &&
    typeof song.mybox.fileId === 'string' &&
    typeof song.mybox.fileName === 'string' &&
    typeof song.mybox.connectionId === 'string' &&
    typeof song.path === 'string' &&
    Number.isSafeInteger(song.mybox.size) &&
    song.mybox.size > 0
  );
}

function validSong(value: unknown): value is Song {
  if (!value || typeof value !== 'object') {
    return false;
  }
  const song = value as Partial<Song>;
  if (!isValidBaseSong(song)) {
    return false;
  }
  if (song.source === undefined || song.source === 'nas') {
    return true;
  }
  return (
    isValidLocalSong(song) ||
    isValidDriveSong(song) ||
    isValidS3Song(song) ||
    isValidMyboxSong(song) ||
    isValidJellyfinSong(song)
  );
}

function parse(raw: string | null): Snapshot | null {
  if (!raw) {
    return null;
  }
  try {
    const value = JSON.parse(raw) as Partial<Snapshot>;
    if (
      value.version !== 1 ||
      !Array.isArray(value.queue) ||
      !value.queue.length ||
      value.queue.length > 10000 ||
      !value.queue.every(validSong) ||
      !Number.isInteger(value.index) ||
      value.index! < 0 ||
      value.index! >= value.queue.length ||
      typeof value.position !== 'number' ||
      !Number.isFinite(value.position) ||
      value.position < 0 ||
      typeof value.playing !== 'boolean' ||
      typeof value.shuffle !== 'boolean' ||
      !['off', 'all', 'one'].includes(value.repeat ?? '') ||
      !(value.nasScope === null || typeof value.nasScope === 'string') ||
      !(value.driveAccountId === null || typeof value.driveAccountId === 'string') ||
      !(
        value.s3ConnectionId === undefined ||
        value.s3ConnectionId === null ||
        typeof value.s3ConnectionId === 'string'
      ) ||
      !(
        value.myboxConnectionId === undefined ||
        value.myboxConnectionId === null ||
        typeof value.myboxConnectionId === 'string'
      ) ||
      typeof value.savedAt !== 'number' ||
      Date.now() - value.savedAt > MAX_AGE_MS ||
      value.savedAt > Date.now() + 60_000
    ) {
      return null;
    }
    return value as Snapshot;
  } catch {
    return null;
  }
}

export async function readRestoredPlayback(): Promise<RestoredPlayback | null> {
  const saved = parse(await read());
  if (!saved) {
    return null;
  }
  const auth = useAuthStore.getState();
  const privacy = useHiddenMusicStore.getState();
  const scope = privacyScope(auth.mode, auth.session);
  const hidden = hiddenMatcher(privacy.profile.presets);
  const selectedId = saved.queue[saved.index].id;
  const queue: Song[] = [];
  let index = -1;
  for (let i = 0; i < saved.queue.length; i++) {
    const { artworkOriginal: _original, ...song } = applySongArtwork(saved.queue[i], undefined, '');
    let restored: Song | null = null;
    const provider = providerForSong(song);
    const legacyScopes: Record<string, string | null | undefined> = {
      nas: saved.nasScope,
      local: 'device',
      drive: saved.driveAccountId ?? 'documents',
      s3: saved.s3ConnectionId,
      mybox: saved.myboxConnectionId,
    };
    const savedScope = saved.providerScopes?.[provider.id] ?? legacyScopes[provider.id];
    const documentSong = song.source === 'drive' && !!song.drive.documentUri;
    const sameAccount = documentSong || savedScope === provider.getState().scope;
    const visible =
      provider.id !== 'nas' || (privacy.ready && privacy.scope === scope && !hidden(song));
    if (sameAccount && visible) {
      restored = provider.restore(song);
    }
    if (!restored) {
      continue;
    }
    if (i === saved.index && restored.id === selectedId) {
      index = queue.length;
      // Library metadata can still have an unknown/stale length after restart.
      // Keep the measured length so the restored slider has its full range.
      if (song.duration > 0) {
        restored = { ...restored, duration: song.duration };
      }
    }
    queue.push(restored);
  }
  if (index < 0) {
    return null;
  }
  // A new playback runtime always starts the last selected song from the beginning,
  // including older records that still contain a nonzero resume position.
  return {
    queue,
    index,
    position: 0,
    playing: saved.playing,
    shuffle: saved.shuffle,
    ...(saved.albumQueue === true ? { albumQueue: true } : {}),
    repeat: saved.repeat,
    playbackRate: isPlaybackRate(saved.playbackRate) ? saved.playbackRate : 1,
    preservePitch: typeof saved.preservePitch === 'boolean' ? saved.preservePitch : true,
  };
}

function snapshot(): string | null {
  const state = usePlaybackStore.getState();
  if (state.index < 0 || !state.queue[state.index]) {
    return null;
  }
  const auth = useAuthStore.getState();
  const current: Snapshot = {
    version: 1,
    // Cover URLs can contain a NAS session ID. Rebuild them from the current session on restore.
    queue: state.queue.map((item, index) => {
      const {
        artworkUrl: _artworkUrl,
        artworkOriginal: _original,
        ...song
      } = applySongArtwork(item, undefined, '');
      const preservedArtwork = item.artworkUrl?.startsWith('jellyfin-artwork:')
        ? { artworkUrl: item.artworkUrl }
        : {};
      const baseSong = { ...song, ...preservedArtwork };
      if (index === state.index && Number.isFinite(state.duration) && state.duration > 0) {
        return { ...baseSong, duration: state.duration } as Song;
      }
      return baseSong as Song;
    }),
    index: state.index,
    position: 0,
    playing: state.playing,
    shuffle: state.shuffle,
    albumQueue: state.albumQueue,
    repeat: state.repeat,
    playbackRate: state.playbackRate,
    preservePitch: state.preservePitch,
    nasScope: privacyScope(auth.mode, auth.session),
    driveAccountId: useGoogleDriveStore.getState().account?.id ?? null,
    s3ConnectionId: useS3Store.getState().connection?.id ?? null,
    myboxConnectionId: useMyboxStore.getState().connection?.id ?? null,
    providerScopes: Object.fromEntries(
      musicProviders.map((provider) => [provider.id, provider.getState().scope]),
    ),
    savedAt: Date.now(),
  };
  return JSON.stringify(current);
}

/** Start after recovery, then keep one recorder for the entire JS playback runtime. */
export function startPlaybackPersistence(): () => void {
  if (persistenceStop) {
    return persistenceStop;
  }
  let pending = false;
  const flush = () => {
    if (!pending) {
      return;
    }
    pending = false;
    const value = snapshot();
    writeTail = writeTail.then(() => write(value)).catch(() => {});
  };
  const persist = () => {
    if (pending) {
      return;
    }
    pending = true;
    // Several synchronous queue/status updates represent one final transport state.
    void Promise.resolve().then(flush);
  };
  const unsubscribe = usePlaybackStore.subscribe((state, previous) => {
    const changed =
      state.queue !== previous.queue ||
      state.index !== previous.index ||
      state.playing !== previous.playing ||
      state.shuffle !== previous.shuffle ||
      state.albumQueue !== previous.albumQueue ||
      state.repeat !== previous.repeat ||
      state.playbackRate !== previous.playbackRate ||
      state.preservePitch !== previous.preservePitch ||
      (state.duration > 0 && Math.abs(state.duration - previous.duration) > 0.5);
    // Save track/queue/preferences and measured duration, never elapsed progress.
    if (changed) {
      persist();
    }
  });
  if (usePlaybackStore.getState().queue.length) {
    persist();
  }
  const stop = () => {
    if (persistenceStop !== stop) {
      return;
    }
    flush();
    unsubscribe();
    persistenceStop = null;
  };
  persistenceStop = stop;
  return stop;
}
