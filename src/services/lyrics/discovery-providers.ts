import type { LyricsCandidate, LyricsQuery, LyricsDocument } from '@/types/lyrics';
import type { Song } from '@/types/music';
import { providerForSong } from '@/services/music-providers/registry';
import { readLocalLyrics } from './local-lyrics';
import { lookupLrc, LyricsRequestError, retryDelay } from './lrclib';
import type { DiscoveryId } from './discovery-options';

export type LyricsAdapter = {
  id: DiscoveryId;
  authentication: 'none' | 'music-session';
  cache: 'device' | 'session';
  formats: string;
  network: boolean;
  available: (song: Song) => boolean;
  read?: (song: Song, signal: AbortSignal) => Promise<LyricsDocument | undefined>;
  exact?: (query: LyricsQuery, signal: AbortSignal) => Promise<LyricsCandidate[]>;
  search?: (query: LyricsQuery, signal: AbortSignal) => Promise<LyricsCandidate[]>;
  byId?: (query: LyricsQuery, id: number, signal: AbortSignal) => Promise<LyricsCandidate[]>;
};

const local = {
  authentication: 'none',
  cache: 'device',
  network: false,
  available: (song: Song) => song.source === 'local',
} as const;

let nasPause: { scope: string; generation: number; until: number; error: Error } | undefined;

async function readNas(song: Song, signal: AbortSignal) {
  const provider = providerForSong(song);
  const { scope, generation } = provider.getState();
  if (
    nasPause &&
    nasPause.scope === scope &&
    nasPause.generation === generation &&
    nasPause.until > Date.now()
  ) {
    throw nasPause.error;
  }
  try {
    return await provider.lyrics?.read(song, signal);
  } catch (cause) {
    if (!(cause instanceof Error && 'httpStatus' in cause)) {
      throw cause;
    }
    const status = cause.httpStatus;
    if (status === 401 || status === 403) {
      const error = new LyricsRequestError(
        'http',
        'NAS 인증과 가사 접근 권한을 확인해 주세요.',
        status,
      );
      nasPause = { scope, generation, until: Infinity, error };
      throw error;
    }
    if (status === 429 || status === 503) {
      const retry =
        'retryAfter' in cause && typeof cause.retryAfter === 'string'
          ? cause.retryAfter
          : undefined;
      const error = new LyricsRequestError(
        status === 429 ? 'rate-limit' : 'http',
        'NAS 가사 서비스를 잠시 후 다시 이용해 주세요.',
        status,
      );
      nasPause = { scope, generation, until: Date.now() + retryDelay(retry), error };
      throw error;
    }
    throw cause;
  }
}

export const lyricsAdapters: Record<DiscoveryId, LyricsAdapter> = {
  custom: {
    ...local,
    id: 'custom',
    available: () => true,
    formats: '일반 · 싱크 · 붙여넣기 · LRC · TXT',
  },
  sidecar: {
    ...local,
    id: 'sidecar',
    formats: '일반 · 싱크 · 앱 보관 폴더에서 같은 이름의 LRC 및 TXT',
    read: (song, signal) => readLocalLyrics(song, 'sidecar', signal),
  },
  embedded: {
    ...local,
    id: 'embedded',
    formats: '일반 · 싱크 · MP3 · FLAC · Ogg · Opus 가사 태그',
    read: (song, signal) => readLocalLyrics(song, 'embedded', signal),
  },
  nas: {
    id: 'nas',
    authentication: 'music-session',
    cache: 'device',
    network: true,
    formats: '일반 · 싱크 · Audio Station 연결 필요',
    available: (song) => !!providerForSong(song).lyrics,
    read: readNas,
  },
  lrclib: {
    id: 'lrclib',
    authentication: 'none',
    cache: 'session',
    network: true,
    formats: '일반 · 싱크 · 무료 공개 API · 곡 정보 전송',
    available: () => true,
    exact: (query, signal) => lookupLrc(query, 'exact', signal),
    search: (query, signal) => lookupLrc(query, 'search', signal),
    byId: (query, id, signal) => lookupLrc(query, id, signal),
  },
};
