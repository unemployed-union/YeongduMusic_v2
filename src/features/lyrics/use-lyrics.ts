import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { offlineLyrics } from '@/services/lyrics/translation-cache';
import { providerForSong } from '@/services/music-providers/registry';
import { checkLyricsCancelled, LyricsRequestError } from '@/services/lyrics/lrclib';
import { useLyricsSources } from '@/stores/lyrics-sources';
import { useProviderStates } from '@/features/library/use-source-libraries';
import { loadLyrics } from './load-lyrics';
import { usePlaybackVisibility } from '@/features/playback/use-playback-visibility';
import type { LyricsDocument, LyricsSource } from '@/types/lyrics';
import type { Song } from '@/types/music';

function settleTrack(signal: AbortSignal) {
  checkLyricsCancelled(signal);
  return new Promise<void>((resolve, reject) => {
    const stop = () => {
      clearTimeout(timer);
      reject(new LyricsRequestError('cancelled', '가사 검색이 취소되었습니다.'));
    };
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', stop);
      resolve();
    }, 200);
    signal.addEventListener('abort', stop, { once: true });
  });
}

export function useLyrics(song: Song, source: LyricsSource, duration: number) {
  const visible = usePlaybackVisibility();
  useProviderStates();
  const settings = useLyricsSources();
  const { load, options, revision, report } = settings;
  useEffect(() => {
    void load();
  }, [load]);
  const provider = providerForSong(song);
  const state = provider.getState();
  const trackDuration = Math.round(duration || song.duration || 0);
  const selectedSource = source === 'nas' && !provider.lyrics ? 'auto' : source;
  const identity = JSON.stringify([
    provider.id,
    state.scope,
    song.id,
    song.ref,
    song.title,
    song.artist,
    song.album,
    song.duration,
    selectedSource,
  ]);
  const queryKey = ['lyrics', identity, state.generation, trackDuration, options, revision];
  const signature = JSON.stringify(queryKey);
  const force = useRef<string | null>(null);
  const [preview, setPreview] = useState<{ signature: string; document: LyricsDocument }>();
  const live = useQuery({
    queryKey,
    queryFn: ({ signal }) => {
      const current = provider.getState();
      if (
        signal.aborted ||
        current.scope !== state.scope ||
        current.generation !== state.generation
      ) {
        throw new Error('가사 요청이 취소되었습니다.');
      }
      const searchOnline = force.current === signature;
      setPreview(undefined);
      force.current = null;
      const start = async () => {
        if (!searchOnline) {
          await settleTrack(signal);
        }
        checkLyricsCancelled(signal);
        return loadLyrics({
          song,
          source: selectedSource,
          signal,
          duration: trackDuration,
          options,
          report,
          searchOnline,
          onPlain: (document) => {
            if (!signal.aborted) {
              setPreview((previous) => {
                if (previous?.signature === signature && previous.document === document) {
                  return previous;
                }
                return { signature, document };
              });
            }
          },
        });
      };
      return start();
    },
    enabled: visible && settings.ready && !settings.loadError,
    networkMode: 'always',
    staleTime: 60 * 60 * 1000,
    gcTime: 60 * 60 * 1000,
    retry: false,
    refetchOnWindowFocus: false,
  });
  const fallback =
    !live.data &&
    live.isError &&
    options.policy !== 'manual' &&
    live.error instanceof LyricsRequestError &&
    live.error.status !== 401 &&
    live.error.status !== 403 &&
    ['network', 'timeout', 'http'].includes(live.error.kind);
  const stored = useQuery({
    queryKey: ['offline-lyrics', identity, revision],
    queryFn: async () => (await offlineLyrics(identity)) ?? null,
    enabled: visible && fallback,
    networkMode: 'always',
    gcTime: 0,
    retry: false,
  });
  function refresh() {
    if (settings.loadError) {
      void load(true);
    } else if (!live.isFetching && settings.ready) {
      force.current = signature;
      void live.refetch({ cancelRefetch: false });
    }
  }
  const saved = stored.data;
  const offline = !!(
    fallback &&
    saved &&
    saved.provider !== 'demo' &&
    saved.provider !== 'custom' &&
    !options.disabled.includes(saved.provider)
  );
  let data = live.data;
  if (offline && saved) {
    data = saved;
  } else if (
    (!data || data.kind === 'missing') &&
    live.isFetching &&
    preview?.signature === signature
  ) {
    data = preview.document;
  }
  return {
    ...live,
    identity,
    generation: state.generation,
    data,
    offline,
    refresh,
    isPending: !data && live.isPending && !settings.loadError,
    isError: live.isError || settings.loadError,
    error: settings.loadError
      ? new Error(settings.error ?? '가사 소스 설정을 확인해 주세요.')
      : live.error,
  };
}
