import type { Page, PageRequest, Song } from '@/types/music';
import { useAuthStore } from '@/stores/auth';
import { musicProvider } from '@/services/music-providers/registry';
import { librarySnapshotKey, readLegacyNasLibrary, readLibrarySnapshot, writeLibrarySnapshot } from '@/services/music-providers/library-snapshots';
import { LIBRARY_REVALIDATE_MS, reuseLibraryItems } from '@/services/music-providers/library-policy';
import { recordLibraryRequest } from '@/services/music-providers/library-statistics';
import { libraryIdentity } from './repository';
import { loadSongLibrary } from './load-song-library';
import { trackLibraryLoad } from './load-progress';

type Context = {
  identity: string;
  page?: Page<Song>;
  validatedAt: number;
  pageSize: number;
  hydrate?: Promise<void>;
  running?: Promise<Page<Song>>;
};
let context: Context | undefined;

export function nasLibraryContext() {
  const auth = useAuthStore.getState();
  const identity = libraryIdentity(auth.mode, auth.session);
  if (context?.identity !== identity) {
    context = { identity, validatedAt: 0, pageSize: 500 };
  }
  return context;
}

function snapshotKey() {
  const { mode, session } = useAuthStore.getState();
  if (mode !== 'nas' || !session?.account) {
    return null;
  }
  return librarySnapshotKey('nas', musicProvider('nas').getState().scope, 'all');
}

export async function hydrateNasLibrary(): Promise<void> {
  const current = nasLibraryContext();
  current.hydrate ??= (async () => {
    const { session } = useAuthStore.getState();
    const key = snapshotKey();
    if (!key) {
      return;
    }
    let snapshot = await readLibrarySnapshot(key).catch(() => null);
    if (!snapshot && session) {
      const prefix = 'nas:' + JSON.stringify([session.baseUrl, session.account, 'all', 'provider-v1']);
      snapshot = await readLegacyNasLibrary(prefix).catch(() => null);
    }
    if (snapshot && nasLibraryContext() === current && snapshot.items.every((song) => !song.source || song.source === 'nas')) {
      const provider = musicProvider('nas');
      const items = snapshot.items.map((song) => provider.restore(song)).filter((song): song is Song => !!song);
      if (items.length === snapshot.items.length) {
        const stale = Date.now() - snapshot.validatedAt >= LIBRARY_REVALIDATE_MS;
        current.page = { items, total: items.length, stale };
        current.validatedAt = snapshot.validatedAt;
      }
    }
  })();
  return current.hydrate;
}

async function requestPage(current: Context, request: PageRequest, reason: string): Promise<Page<Song>> {
  if (request.signal?.aborted || current !== nasLibraryContext()) {
    throw new Error('음악 목록 요청이 취소되었습니다.');
  }
  const began = Date.now();
  let success = false;
  try {
    const result = await musicProvider('nas').songs(request);
    success = !result.stale;
    return result;
  } finally {
    recordLibraryRequest({ provider: 'nas', reason, kind: 'Song.list', duration: Date.now() - began, success });
  }
}

async function scanPage(current: Context, request: PageRequest, reason: string): Promise<Page<Song>> {
  try {
    return await requestPage(current, { ...request, limit: current.pageSize }, reason);
  } catch (error) {
    // Retry a rejected page size once. Never retry network, timeout or auth errors here.
    const failure = error as { code?: number; httpStatus?: number } | null;
    const rejected = failure?.code === 101 || failure?.httpStatus === 400 || failure?.httpStatus === 413;
    if (!rejected || current.pageSize <= 100) {
      throw error;
    }
    current.pageSize = 100;
    return requestPage(current, { ...request, limit: current.pageSize }, reason);
  }
}

export async function refreshNasLibrary(signal: AbortSignal, reason = 'initial'): Promise<Page<Song>> {
  const current = nasLibraryContext();
  if (current.running) {
    return current.running;
  }
  const key = snapshotKey();
  const start = Date.now();
  const work = (async () => {
    await useAuthStore.getState().ensureApis();
    if (signal.aborted || current !== nasLibraryContext()) {
      throw new Error('음악 목록 요청이 취소되었습니다.');
    }
    const page = await trackLibraryLoad(current.identity, (report) =>
      loadSongLibrary({ songs: (request) => scanPage(current, request, reason) }, signal, report),
    );
    if (signal.aborted || current !== nasLibraryContext()) {
      throw new Error('음악 목록 요청이 취소되었습니다.');
    }
    if (page.stale) {
      throw new Error('서버 목록 갱신 실패 · 마지막으로 저장된 음악을 사용합니다.');
    }
    const items = reuseLibraryItems(current.page?.items ?? [], page.items);
    const validatedAt = Date.now();
    if (key) {
      await writeLibrarySnapshot(key, { version: 1, items, validatedAt }, () => !signal.aborted && current === nasLibraryContext());
    }
    if (signal.aborted || current !== nasLibraryContext()) {
      throw new Error('음악 목록 요청이 취소되었습니다.');
    }
    if (!current.page || current.page.stale || current.page.items !== items) {
      current.page = { ...page, items };
    }
    current.validatedAt = validatedAt;
    return current.page;
  })();
  current.running = work;
  void work.then(
    () => recordLibraryRequest({ provider: 'nas', reason, kind: 'full', duration: Date.now() - start, success: true }),
    () => recordLibraryRequest({ provider: 'nas', reason, kind: 'full', duration: Date.now() - start, success: false }),
  ).finally(() => { current.running = undefined; });
  return work;
}

export async function readNasLibrary(signal: AbortSignal): Promise<Page<Song>> {
  const current = nasLibraryContext();
  await hydrateNasLibrary();
  if (signal.aborted || current !== nasLibraryContext()) {
    throw new Error('음악 목록 요청이 취소되었습니다.');
  }
  return current.page ?? refreshNasLibrary(signal);
}
