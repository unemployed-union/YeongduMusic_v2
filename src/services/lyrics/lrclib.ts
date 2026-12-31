import { Platform } from 'react-native';
import { parseLyrics } from './parse-lyrics';
import { matchCandidate, rankCandidates } from './matching';
import type { LyricsCandidate, LyricsQuery, LyricsDocument } from '@/types/lyrics';
export type Lookup = 'exact' | 'search' | number;

type FailureKind =
  | 'budget'
  | 'cancelled'
  | 'timeout'
  | 'network'
  | 'http'
  | 'response'
  | 'rate-limit';
export class LyricsRequestError extends Error {
  constructor(
    readonly kind: FailureKind,
    message: string,
    readonly status?: number,
  ) {
    super(message);
    this.name = kind === 'cancelled' ? 'AbortError' : 'LyricsRequestError';
  }
}
export function checkLyricsCancelled(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw new LyricsRequestError('cancelled', '가사 요청이 취소되었습니다.');
  }
}

const CLIENT_IDENTITY = 'YeongduMusic/1.0.0 (https://github.com/unemployed-union/YeongduMusic-V2)';

let requests: Promise<unknown> = Promise.resolve();
let nextRequestAt = 0;
let cooldown: LyricsRequestError | undefined;

export function retryDelay(retryAfter?: string | null) {
  if (!retryAfter?.trim()) {
    return 30000;
  }
  const seconds = Number(retryAfter);
  const delay = Number.isFinite(seconds) ? seconds * 1000 : Date.parse(retryAfter) - Date.now();
  return Number.isFinite(delay) ? Math.max(1000, delay) : 30000;
}

function wait(milliseconds: number, signal?: AbortSignal): Promise<void> {
  checkLyricsCancelled(signal);
  return new Promise((resolve, reject) => {
    const onAbort = () => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      reject(new LyricsRequestError('cancelled', '가사 요청이 취소되었습니다.'));
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, milliseconds);
    signal?.addEventListener('abort', onAbort);
  });
}

async function requestLyrics(
  song: LyricsQuery,
  lookup: Lookup,
  signal?: AbortSignal,
): Promise<LyricsCandidate[]> {
  checkLyricsCancelled(signal);
  const search = lookup === 'search';
  const parameters = new URLSearchParams({ track_name: song.title });
  if (song.artist.trim()) {
    parameters.set('artist_name', song.artist);
  }
  if (song.album.trim()) {
    parameters.set('album_name', song.album);
  }
  const duration = Math.round(song.duration);
  if (!search && Number.isFinite(duration) && duration > 0) {
    parameters.set('duration', String(duration));
  }
  let path = (search ? 'search?' : 'get?') + parameters;
  if (typeof lookup === 'number') {
    if (!Number.isSafeInteger(lookup) || lookup < 1) {
      throw new LyricsRequestError('response', '잘못된 가사 ID입니다.');
    }
    path = 'get/' + lookup;
  }
  const controller = new AbortController();
  const deadline = Date.now() + 15000;
  let stopped: LyricsRequestError | null = null;
  let rejectStopped!: (error: LyricsRequestError) => void;
  const interruption = new Promise<never>((_, reject) => {
    rejectStopped = reject;
  });
  const stop = (kind: 'cancelled' | 'timeout') => {
    if (stopped) {
      return;
    }
    stopped = new LyricsRequestError(
      kind,
      kind === 'timeout'
        ? '온라인 가사 요청 시간이 초과되었습니다. 다시 시도해 주세요.'
        : '가사 요청이 취소되었습니다.',
    );
    rejectStopped(stopped);
    controller.abort();
  };
  const onAbort = () => stop('cancelled');
  const timer = setTimeout(() => stop('timeout'), 15000);
  signal?.addEventListener('abort', onAbort);
  const check = () => {
    if (!stopped && signal?.aborted) {
      stop('cancelled');
    }
    if (!stopped && Date.now() >= deadline) {
      stop('timeout');
    }
    if (stopped) {
      throw stopped;
    }
  };
  async function fetchLyrics(): Promise<LyricsCandidate[]> {
    check();
    let response: Response;
    try {
      response = await fetch(`https://lrclib.net/api/${path}`, {
        signal: controller.signal,
        // Native defaults such as okhttp receive HTTP 520 despite Lrclib-Client.
        // Browsers control User-Agent, so keep the supported alternative there.
        headers: {
          Accept: 'application/json',
          'Lrclib-Client': CLIENT_IDENTITY,
          ...(Platform.OS === 'web' ? {} : { 'User-Agent': CLIENT_IDENTITY }),
        },
      });
    } catch {
      check();
      throw new LyricsRequestError(
        'network',
        '온라인 가사에 연결할 수 없습니다. 네트워크를 확인해 주세요.',
      );
    }
    check();
    if (response.status === 404) {
      return [];
    }
    if (response.status === 429 || response.status === 503) {
      nextRequestAt = Math.max(
        nextRequestAt,
        Date.now() + retryDelay(response.headers.get('retry-after')),
      );
      cooldown = new LyricsRequestError(
        response.status === 429 ? 'rate-limit' : 'http',
        response.status === 429
          ? 'LRCLIB 요청 한도에 도달했습니다. 잠시 후 다시 시도해 주세요.'
          : 'LRCLIB 서버가 일시적으로 응답할 수 없습니다.',
        response.status,
      );
      throw cooldown;
    }
    if (!response.ok) {
      throw new LyricsRequestError(
        'http',
        `온라인 가사 서버 오류 (HTTP ${response.status}).`,
        response.status,
      );
    }
    let body: string;
    try {
      body = await response.text();
    } catch {
      check();
      throw new LyricsRequestError('network', '온라인 가사 응답을 받지 못했습니다.');
    }
    check();
    if (body.length > 1000000) {
      throw new LyricsRequestError('response', '가사 응답이 너무 큽니다.');
    }
    let raw: unknown;
    try {
      raw = JSON.parse(body);
    } catch {
      check();
      throw new LyricsRequestError('response', '온라인 가사 응답을 읽을 수 없습니다.');
    }
    check();
    if (search ? !Array.isArray(raw) : !raw || typeof raw !== 'object' || Array.isArray(raw)) {
      throw new LyricsRequestError('response', '온라인 가사 형식이 올바르지 않습니다.');
    }
    const records: unknown[] = search ? (raw as unknown[]) : [raw];
    if (records.length > 100) {
      throw new LyricsRequestError('response', '가사 검색 결과가 너무 많습니다.');
    }
    const candidates: LyricsCandidate[] = [];
    for (const value of records) {
      if (!value || typeof value !== 'object' || Array.isArray(value)) {
        throw new LyricsRequestError('response', '온라인 가사 형식이 올바르지 않습니다.');
      }
      const record = value as Record<string, unknown>;
      if (
        typeof record.trackName !== 'string' ||
        record.trackName.length > 1024 ||
        (typeof record.albumName === 'string' && record.albumName.length > 1024) ||
        typeof record.artistName !== 'string' ||
        record.artistName.length > 1024 ||
        typeof record.instrumental !== 'boolean' ||
        !(record.syncedLyrics === null || typeof record.syncedLyrics === 'string') ||
        !(record.plainLyrics === null || typeof record.plainLyrics === 'string')
      ) {
        throw new LyricsRequestError('response', '온라인 가사 형식이 올바르지 않습니다.');
      }
      const length =
        typeof record.duration === 'number' &&
        Number.isFinite(record.duration) &&
        record.duration > 0
          ? record.duration
          : 0;
      const id =
        typeof record.id === 'number' && Number.isSafeInteger(record.id) && record.id > 0
          ? record.id
          : undefined;
      if (typeof lookup === 'number' && id !== lookup) {
        throw new LyricsRequestError('response', '가사 ID가 요청과 다릅니다.');
      }
      const synced = parseLyrics(
        typeof record.syncedLyrics === 'string' ? record.syncedLyrics : '',
        'lrclib',
      );
      let document: LyricsDocument;
      if (record.instrumental) {
        document = { provider: 'lrclib', kind: 'instrumental', lines: [] };
      } else if (
        synced.kind === 'synced' &&
        (!length || (synced.lines.at(-1)?.time ?? 0) <= length + 3) &&
        (!song.duration || (synced.lines.at(-1)?.time ?? 0) <= song.duration + 3)
      ) {
        document = synced;
      } else {
        document = parseLyrics(
          typeof record.plainLyrics === 'string' ? record.plainLyrics : '',
          'lrclib',
        );
      }

      candidates.push(
        matchCandidate(
          song,
          {
            title: record.trackName,
            artist: record.artistName,
            album: typeof record.albumName === 'string' ? record.albumName : '',
            duration: length,
          },
          document,
          id,
        ),
      );
    }
    check();
    return rankCandidates(candidates);
  }
  try {
    return await Promise.race([interruption, fetchLyrics()]);
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onAbort);
  }
}

// Sequential, on-demand requests only; respect the provider's Retry-After.
export function lookupLrc(
  song: LyricsQuery,
  lookup: Lookup,
  signal?: AbortSignal,
): Promise<LyricsCandidate[]> {
  const result = requests.then(async () => {
    checkLyricsCancelled(signal);
    const delay = nextRequestAt - Date.now();
    if (delay > 500 && cooldown) {
      throw cooldown;
    }
    if (delay > 0) {
      await wait(delay, signal);
    }
    checkLyricsCancelled(signal);
    cooldown = undefined;
    try {
      return await requestLyrics(song, lookup, signal);
    } finally {
      nextRequestAt = Math.max(nextRequestAt, Date.now() + 250);
    }
  });
  requests = result.catch(() => {});
  return result;
}
