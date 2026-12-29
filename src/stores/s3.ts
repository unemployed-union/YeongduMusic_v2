import { createSerialQueue } from '@/services/async/serial-queue';
import { deleteSecureValue, writeSecureValueWithRollback } from '@/services/preferences/secure-slot';
import { clearLibraryCache } from '@/services/music-providers/cache';
import { create } from 'zustand';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';
import {
  loadS3Songs,
  prepareS3Connection,
  publicS3Connection,
  signedS3Url,
  S3RequestError,
  type S3Input,
  type S3Connection,
  type S3PublicConnection,
} from '@/services/s3/api';
import type { Song } from '@/types/music';
import { reuseLibraryItems } from '@/services/music-providers/library-policy';

const KEY = 'yeongdu-s3-connection-v1';
type State = {
  ready: boolean;
  busy: boolean;
  loading: boolean;
  connection: S3PublicConnection | null;
  songs: Song[];
  stale: boolean;
  validatedAt: number;
  error: string | null;
  scanned: number;
  generation: number;
  bootstrap: () => Promise<void>;
  connect: (input: S3Input) => Promise<void>;
  disconnect: () => Promise<void>;
  refresh: (signal?: AbortSignal) => Promise<void>;
  cancelLibrary: () => void;
  cancel: () => void;
  source: (song: Song) => Promise<{ uri: string }>;
  fileRequest: (
    song: Song,
    method: 'HEAD' | 'PUT',
    headers?: Record<string, string>,
  ) => Promise<{ uri: string }>;
  recordWrittenSong: (song: Song) => void;
};
export const useS3Store = create<State>((set, get) => {
  let credentials: S3Connection | null = null;
  let request: AbortController | null = null;
  let fullRequest: Promise<void> | null = null;
  const { run: exclusive } = createSerialQueue();
  const current = (generation: number) => get().generation === generation;
  const supported = () => {
    if (Platform.OS === 'web') {
      throw new S3RequestError('S3 연결은 Android·iOS 앱에서 사용할 수 있습니다.');
    }
  };
  function begin() {
    fullRequest = null;
    request?.abort();
    request = new AbortController();
    credentials = null;
    const generation = get().generation + 1;
    set({
      generation,
      ready: true,
      busy: true,
      loading: false,
      scanned: 0,
      connection: null,
      songs: [],
      validatedAt: 0,
      error: null,
    });
    return { generation, signal: request.signal };
  }
  const message = (error: unknown) =>
    error instanceof S3RequestError
      ? error.message
      : 'S3 연결 정보를 저장하거나 읽지 못했습니다. 다시 시도해 주세요.';
  return {
    ready: false,
    busy: false,
    loading: false,
    connection: null,
    songs: [],
    stale: false,
    validatedAt: 0,
    error: null,
    scanned: 0,
    generation: 0,
    bootstrap: async () => {
      if (get().ready || get().busy) {
        return;
      }
      const generation = get().generation;
      set({ busy: true });
      try {
        if (Platform.OS === 'web') {
          return;
        }
        const saved = await exclusive(() => SecureStore.getItemAsync(KEY));
        if (!current(generation) || !saved) {
          return;
        }
        const input = JSON.parse(saved) as S3Input;
        const connection = await prepareS3Connection(input);
        if (!current(generation)) {
          return;
        }
        credentials = connection;
        set({ connection: publicS3Connection(connection) });
      } catch (error) {
        if (current(generation)) {
          set({ error: message(error) });
        }
      } finally {
        if (current(generation)) {
          set({ ready: true, busy: false });
        }
      }
      // The selected Provider loads music after connection restoration.
    },
    connect: async (input) => {
      const { generation, signal } = begin();
      try {
        supported();
        const connection = await prepareS3Connection(input);
        if (!current(generation)) {
          return;
        }
        const songs = await loadS3Songs(connection, signal, (scanned) => {
          if (current(generation)) {
            set({ scanned });
          }
        });
        await exclusive(async () => {
          await writeSecureValueWithRollback(KEY, JSON.stringify(connection), () =>
            current(generation),
          );
        });
        if (!current(generation)) {
          return;
        }
        credentials = connection;
        set({
          connection: publicS3Connection(connection),
          songs,
          validatedAt: Date.now(),
          stale: false,
        });
      } catch (error) {
        if (current(generation)) {
          set({ error: message(error) });
        }
      } finally {
        if (current(generation)) {
          set({ busy: false });
        }
      }
    },
    disconnect: async () => {
      const { generation } = begin();
      try {
        supported();
        await exclusive(async () => {
          await deleteSecureValue(KEY, () => current(generation));
        });
        void clearLibraryCache('s3:').catch(() => {});
      } catch {
        if (current(generation)) {
          set({
            error: 'S3 인증 정보를 기기에서 삭제하지 못했습니다. 연결 해제를 다시 시도해 주세요.',
          });
        }
      } finally {
        if (current(generation)) {
          set({ busy: false });
        }
      }
    },
    cancel: () => {
      request?.abort();
      request = null;
      fullRequest = null;
      set({
        generation: get().generation + 1,
        ready: true,
        busy: false,
        loading: false,
        error: 'S3 요청을 취소했습니다.',
      });
    },
    cancelLibrary: () => {
      if (get().loading) {
        request?.abort();
        request = null;
        fullRequest = null;
        set({ loading: false });
      }
    },
    refresh: (signal) => {
      if (fullRequest) {
        return fullRequest;
      }
      const work = (async () => {
        if (!credentials || get().busy) {
          return;
        }
        const connection = credentials;
        const generation = get().generation;
        request?.abort();
        const task = new AbortController();
        request = task;
        const abortFromCaller = () => task.abort();
        signal?.addEventListener('abort', abortFromCaller, { once: true });
        if (signal?.aborted) {
          abortFromCaller();
        }
        set({ loading: true, scanned: 0, error: null });
        try {
          const songs = await loadS3Songs(connection, task.signal, (scanned) => {
            if (current(generation) && request === task) {
              set({ scanned });
            }
          });
          if (signal?.aborted) {
            throw new S3RequestError('S3 요청이 취소되었습니다.');
          }
          if (current(generation) && request === task && !task.signal.aborted) {
            set({
              songs: reuseLibraryItems(get().songs, songs),
              validatedAt: Date.now(),
              stale: false,
            });
          }
        } catch (error) {
          if (signal?.aborted) {
            throw new S3RequestError('S3 요청이 취소되었습니다.');
          }
          if (current(generation) && request === task && !task.signal.aborted) {
            set({ error: message(error) });
            throw error;
          }
        } finally {
          signal?.removeEventListener('abort', abortFromCaller);
          if (current(generation) && request === task) {
            request = null;
            set({ loading: false });
          }
        }
      })();
      fullRequest = work;
      void work
        .finally(() => {
          if (fullRequest === work) {
            fullRequest = null;
          }
        })
        .catch(() => {});
      return work;
    },
    recordWrittenSong: (song) => {
      if (song.source !== 's3' || get().connection?.id !== song.s3.connectionId) {
        return;
      }
      request?.abort();
      request = null;
      fullRequest = null;
      set((state) => ({
        songs: state.songs.map((item) => (item.id === song.id ? song : item)),
        loading: false,
      }));
    },
    fileRequest: async (song, method, headers) => {
      const connection = credentials;
      const generation = get().generation;
      if (song.source !== 's3' || !connection || connection.id !== song.s3.connectionId) {
        throw new S3RequestError('이 음악의 S3 연결을 설정에서 다시 연결해 주세요.');
      }
      const uri = await signedS3Url(connection, song.s3.key, {}, 900, { method, headers });
      if (!current(generation) || credentials !== connection) {
        throw new S3RequestError('S3 연결이 변경되었습니다. 곡을 다시 선택해 주세요.');
      }
      return { uri };
    },
    source: async (song) => {
      const connection = credentials;
      const generation = get().generation;
      if (song.source !== 's3' || !connection || connection.id !== song.s3.connectionId) {
        throw new S3RequestError('이 음악의 S3 연결을 설정에서 다시 연결해 주세요.');
      }
      const uri = await signedS3Url(connection, song.s3.key);
      if (!current(generation) || credentials !== connection) {
        throw new S3RequestError('S3 연결이 변경되었습니다. 곡을 다시 선택해 주세요.');
      }
      return { uri };
    },
  };
});
export const s3Source = (song: Song) => useS3Store.getState().source(song);
