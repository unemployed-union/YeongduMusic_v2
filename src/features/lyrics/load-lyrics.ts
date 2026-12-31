import { providerForSong } from '@/services/music-providers/registry';
import { checkLyricsCancelled, LyricsRequestError } from '@/services/lyrics/lrclib';
import { lyricsAdapters, type LyricsAdapter } from '@/services/lyrics/discovery-providers';
import {
  cachedSource,
  lookupKey,
  pinnedSource,
  rememberPinned,
  saveSource,
  trackKey,
} from '@/services/lyrics/discovery-cache';
import {
  defaultDiscovery,
  type DiscoveryId,
  type DiscoveryOptions,
} from '@/services/lyrics/discovery-options';
import {
  empty,
  metadata,
  readSource,
  searchSource,
  withinDeadline,
  type SearchBudget,
  type SourceResult,
} from '@/services/lyrics/discover';
import type { LyricsDocument, LyricsSource } from '@/types/lyrics';
import type { Song } from '@/types/music';

type LyricsRequest = {
  song: Song;
  source: LyricsSource;
  duration: number;
  signal?: AbortSignal;
  searchOnline?: boolean;
  options?: DiscoveryOptions;
  onPlain?: (document: LyricsDocument) => void;
  report?: (id: DiscoveryId, status: string) => void;
};

function fatal(error: unknown) {
  return (
    error instanceof Error &&
    (('kind' in error && error.kind === 'cancelled') ||
      ('authenticationExpired' in error && error.authenticationExpired) ||
      (error instanceof LyricsRequestError &&
        (error.kind === 'rate-limit' || error.status === 401 || error.status === 403)))
  );
}

export async function loadLyrics(request: LyricsRequest): Promise<LyricsDocument> {
  const {
    song,
    source,
    duration,
    signal,
    searchOnline,
    options = defaultDiscovery,
    report,
  } = request;
  checkLyricsCancelled(signal);
  const music = providerForSong(song);
  const initial = music.getState();
  const track = trackKey(song, initial.scope);
  const query = metadata(song, duration);
  const manual = options.policy === 'manual';
  const quick = options.policy === 'quick';
  const enabled = (id: DiscoveryId) =>
    !options.disabled.includes(id) && lyricsAdapters[id].available(song);
  const plan = options.order.filter((id) => {
    if (id === 'custom' || !enabled(id)) {
      return false;
    }
    if (source === 'auto') {
      return true;
    }
    return source === 'nas' ? id === 'nas' : !!lyricsAdapters[id].search;
  });
  let fallback: LyricsDocument | undefined;
  let pendingPlain: LyricsDocument | undefined;
  function check(budget: SearchBudget) {
    checkLyricsCancelled(budget.signal);
    const state = music.getState();
    if (initial.scope !== state.scope || initial.generation !== state.generation) {
      throw new LyricsRequestError('cancelled', '음악 연결이 변경되어 가사 검색을 중단했습니다.');
    }
  }
  async function lookup(adapter: LyricsAdapter, budget: SearchBudget): Promise<LyricsDocument> {
    const key = lookupKey(
      track,
      query,
      options,
      adapter.id,
      adapter.authentication === 'music-session' ? initial.generation : undefined,
    );
    const stored = searchOnline ? undefined : await cachedSource(key);
    check(budget);
    if (stored?.document) {
      report?.(
        adapter.id,
        stored.document.kind === 'missing' ? '최근 검색 결과 없음' : '저장된 가사',
      );
      return stored.document;
    }
    let result: SourceResult;
    if (adapter.read) {
      result = { document: await readSource(adapter, song, query, budget) };
    } else {
      if (!query.title || !query.artist) {
        return empty(adapter, 'metadata');
      }
      const found = await searchSource(
        adapter,
        query,
        budget,
        quick ? 'quick' : 'synced',
        stored?.id,
        (document) => {
          if (!fallback) {
            pendingPlain = document;
            request.onPlain?.(document);
          }
        },
      );
      pendingPlain = undefined;
      if (found.partial) {
        report?.(adapter.id, '추가 검색 중단');
        return found.best?.document ?? empty(adapter, 'unavailable');
      }
      result = found.best ?? {
        document: empty(adapter, found.candidates.length ? 'unmatched' : undefined),
      };
    }
    check(budget);
    const { document, id, score } = result;
    report?.(adapter.id, document.kind === 'missing' ? '검색 결과 없음' : '조회 성공');
    if (document.provider !== 'demo') {
      await saveSource(key, adapter, document, id, score).catch(() =>
        report?.(adapter.id, '캐시 저장 실패'),
      );
    }
    return document;
  }
  try {
    return await withinDeadline(signal, 4, async (budget) => {
      let missing = empty(lyricsAdapters.lrclib, plan.length ? undefined : 'disabled');
      let failure: unknown;
      if (source === 'auto') {
        const pin = await pinnedSource(track).catch(() => {
          throw new Error(
            '직접 선택한 가사를 확인하지 못했습니다. 기기 저장 공간을 확인해 주세요.',
          );
        });
        check(budget);
        if (pin && enabled(pin.provider)) {
          const adapter = lyricsAdapters[pin.provider];
          if (pin.document && !(searchOnline && pin.id && adapter.byId)) {
            return pin.document;
          }
          if (pin.id && adapter.byId) {
            budget.take();
            const records = await adapter.byId(query, pin.id, budget.signal);
            check(budget);
            const selected = records.find((item) => item.id === pin.id);
            if (selected && selected.document.kind !== 'missing') {
              rememberPinned(track, pin, selected.document);
              return selected.document;
            }
          }
          return pin.document ?? empty(adapter, 'unavailable');
        }
        if (manual) {
          return empty(lyricsAdapters.custom, 'manual');
        }
      }
      for (const id of plan) {
        check(budget);
        if (!budget.remaining && lyricsAdapters[id].network) {
          continue;
        }
        try {
          const document = await lookup(lyricsAdapters[id], budget);
          check(budget);
          if (document.kind === 'missing') {
            if (document.reason || !missing.reason) {
              missing = document;
            }
            continue;
          }
          if (document.kind === 'instrumental') {
            return fallback ?? document;
          }
          if (quick || document.kind === 'synced' || document.provider === 'demo') {
            return document;
          }
          if (!fallback) {
            fallback = document;
            request.onPlain?.(document);
          }
        } catch (error) {
          check(budget);
          report?.(
            id,
            error instanceof LyricsRequestError ? error.message : '연결 또는 파일 확인 필요',
          );
          if (
            fatal(error) ||
            (error instanceof Error &&
              'kind' in error &&
              (error.kind === 'network' || error.kind === 'timeout'))
          ) {
            throw error;
          }
          failure = error;
        }
      }
      if (!fallback && failure) {
        throw failure;
      }
      return fallback ?? missing;
    });
  } catch (error) {
    checkLyricsCancelled(signal);
    fallback ??= pendingPlain;
    if (
      fallback &&
      !(error instanceof Error && 'authenticationExpired' in error) &&
      !(error instanceof LyricsRequestError && error.kind === 'cancelled')
    ) {
      return fallback;
    }
    throw error;
  }
}
