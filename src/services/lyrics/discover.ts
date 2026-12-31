import type { LyricsCandidate, LyricsDocument, LyricsQuery } from '@/types/lyrics';
import type { Song } from '@/types/music';
import type { LyricsAdapter } from './discovery-providers';
import { checkLyricsCancelled, LyricsRequestError } from './lrclib';
import { matchCandidate, rankCandidates, variants } from './matching';

export class SearchBudget {
  constructor(
    public remaining: number,
    readonly signal: AbortSignal,
  ) {}
  take() {
    checkLyricsCancelled(this.signal);
    if (this.remaining <= 0) {
      throw new LyricsRequestError('budget', '가사 검색 요청 한도에 도달했습니다.');
    }
    this.remaining--;
  }
}

export async function withinDeadline<T>(
  signal: AbortSignal | undefined,
  limit: number,
  run: (budget: SearchBudget) => Promise<T>,
  milliseconds = 22000,
): Promise<T> {
  checkLyricsCancelled(signal);
  const controller = new AbortController();
  const cancel = () => controller.abort();
  signal?.addEventListener('abort', cancel, { once: true });
  const timer = setTimeout(cancel, milliseconds);
  const stopped = new Promise<never>((_, reject) => {
    controller.signal.addEventListener(
      'abort',
      () => {
        reject(
          signal?.aborted
            ? new LyricsRequestError('cancelled', '가사 검색이 취소되었습니다.')
            : new LyricsRequestError('timeout', '가사 검색 시간이 초과되었습니다.'),
        );
      },
      { once: true },
    );
  });
  try {
    return await Promise.race([run(new SearchBudget(limit, controller.signal)), stopped]);
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', cancel);
  }
}

export function trusted(candidates: LyricsCandidate[]) {
  const best = candidates.find((item) => item.confidence === 'high');
  if (!best) {
    return;
  }
  const ambiguous = candidates.some(
    (item) =>
      item !== best &&
      item.confidence === 'high' &&
      item.score === best.score &&
      (item.album !== best.album || item.duration !== best.duration) &&
      item.document.kind === best.document.kind,
  );
  if (!ambiguous) {
    return best;
  }
}

export type SourceResult = { document: LyricsDocument; id?: number; score?: number };
export function empty(adapter: LyricsAdapter, reason?: LyricsDocument['reason']): LyricsDocument {
  return { provider: adapter.id, kind: 'missing', lines: [], ...(reason ? { reason } : {}) };
}

export function metadata(song: Song, duration: number): LyricsQuery {
  return {
    title: song.title.trim(),
    artist: /^(알 수 없는 아티스트|unknown artist)$/i.test(song.artist.trim())
      ? ''
      : song.artist.trim(),
    album: song.albumSource === 'fallback' ? '' : song.album.trim(),
    duration: Number.isFinite(duration) && duration > 0 ? Math.round(duration) : 0,
  };
}

function normalizePair(query: LyricsQuery) {
  return JSON.stringify([query.title.toLowerCase(), query.artist.toLowerCase()]);
}

export async function searchSource(
  adapter: LyricsAdapter,
  query: LyricsQuery,
  budget: SearchBudget,
  mode: 'quick' | 'synced' | 'manual',
  knownId?: number,
  onPlain?: (document: LyricsDocument) => void,
) {
  const candidates = new Map<string, LyricsCandidate>();
  const manual = mode === 'manual';
  let plain: LyricsCandidate | undefined;
  const requests: (() => Promise<LyricsCandidate[]>)[] = [];
  if (!manual && knownId && adapter.byId) {
    requests.push(() => adapter.byId!(query, knownId, budget.signal));
  } else if (!manual && adapter.exact && query.album && query.duration) {
    requests.push(() => adapter.exact!(query, budget.signal));
  }
  if (adapter.search) {
    const searches = variants(query);
    if (manual) {
      const original = searches.findIndex((item) => normalizePair(item) === normalizePair(query));
      if (original > 0) {
        searches.unshift(...searches.splice(original, 1));
      }
    }
    if (manual && query.album.trim()) {
      searches.unshift(query);
    }
    for (const variant of searches) {
      requests.push(() => adapter.search!(variant, budget.signal));
    }
  }
  for (const request of requests.slice(0, manual ? 5 : 3)) {
    if (!budget.remaining) {
      return { candidates: rankCandidates([...candidates.values()]), best: plain, partial: true };
    }
    budget.take();
    let records: LyricsCandidate[];
    try {
      records = await request();
    } catch (error) {
      checkLyricsCancelled(budget.signal);
      if (!plain && (!manual || !candidates.size)) {
        throw error;
      }
      return { candidates: rankCandidates([...candidates.values()]), best: plain, partial: true };
    }
    checkLyricsCancelled(budget.signal);
    for (const record of records) {
      const { title, artist, album, duration, document, id } = record;
      const key = id ? String(id) : JSON.stringify([title, artist, album, duration, document.kind]);
      // Always score against the actual track, never a relaxed search term.
      candidates.set(key, matchCandidate(query, { title, artist, album, duration }, document, id));
    }
    const ranked = rankCandidates([...candidates.values()]);
    const best = trusted(ranked);
    // A later result may reveal an equally strong, different recording.
    if (!best && plain) {
      return { candidates: ranked, best: undefined, partial: false };
    }
    if (
      manual &&
      ranked.some((item) => item.confidence !== 'low' && item.document.kind !== 'missing')
    ) {
      break;
    }
    if (best) {
      if (mode === 'quick' || best.document.kind !== 'plain') {
        return { candidates: ranked, best, partial: false };
      }
      if (!plain) {
        onPlain?.(best.document);
      }
      plain = best;
      if (candidates.size > 1 || knownId) {
        break;
      }
    }
  }
  return { candidates: rankCandidates([...candidates.values()]), best: plain, partial: false };
}

export async function readSource(
  adapter: LyricsAdapter,
  song: Song,
  query: LyricsQuery,
  budget: SearchBudget,
): Promise<LyricsDocument> {
  if (adapter.network) {
    budget.take();
  }
  const document = await adapter.read?.(song, budget.signal);
  checkLyricsCancelled(budget.signal);
  if (!document) {
    return empty(adapter);
  }
  if (
    document.kind === 'synced' &&
    query.duration &&
    (document.lines.at(-1)?.time ?? 0) > query.duration + 5
  ) {
    return empty(adapter, 'unmatched');
  }
  return document;
}
