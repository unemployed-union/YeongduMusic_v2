import type { TranslationOptions } from '@/features/lyrics/translation-options';
import type { LyricsDocument } from '@/types/lyrics';
import { clearMyMemorySession, type TranslatedLyrics } from './translate-lyrics';
import {
  cachedTranslation,
  clearTranslations,
  saveTranslation,
  trackUsage,
  translationKey,
  validResult,
} from './translation-cache';
import type { Engine, ProviderId } from './translation-models';
import { TranslationError } from './translation-protocol';
import { translationProvider } from './translation-providers';

export type TranslationInput = {
  identity: string;
  document: LyricsDocument;
  options: TranslationOptions;
  engine: Engine;
};
type Progress = (done: number, total: number) => void;
type Job = {
  controller: AbortController;
  subscribers: Set<Progress>;
  result: Promise<TranslatedLyrics>;
  identity: string;
  provider: ProviderId;
};
const jobs = new Map<string, Job>();

function keyFor({ identity, document, options, engine }: TranslationInput) {
  return translationKey(identity, document, options, engine);
}

export async function restoreTranslation(input: TranslationInput, key = keyFor(input)) {
  const lines = await cachedTranslation(key, input.document).catch(() => undefined);
  if (lines) {
    void trackUsage(input.engine, true);
  }
  return lines;
}

export function deleteTranslations(filter: { identity?: string; provider?: ProviderId } = {}) {
  for (const job of jobs.values()) {
    if (
      (!filter.identity || filter.identity === job.identity) &&
      (!filter.provider || filter.provider === job.provider)
    ) {
      job.controller.abort();
    }
  }
  if (!filter.provider || filter.provider === 'mymemory') {
    clearMyMemorySession();
  }
  return clearTranslations(filter);
}

async function execute(
  input: TranslationInput,
  key: ReturnType<typeof keyFor>,
  signal: AbortSignal,
  progress: Progress,
  refresh: boolean,
  consent: () => Promise<boolean>,
) {
  const { document, engine, options } = input;
  if (!refresh) {
    const cached = await restoreTranslation(input, key);
    if (cached) {
      return cached;
    }
  }
  if (signal.aborted || !(await consent()) || signal.aborted) {
    throw new TranslationError('cancelled');
  }
  const lines = await translationProvider(engine).translate({
    document,
    options,
    signal,
    progress,
    refresh,
    onUsage: (usage) => {
      void trackUsage(engine, false, usage);
    },
  });
  if (signal.aborted) {
    throw new TranslationError('cancelled');
  }
  if (!validResult(lines, document)) {
    throw new TranslationError('mapping');
  }
  if (engine.provider === 'mymemory') {
    void trackUsage(engine, false);
  }
  await saveTranslation(key, document, lines).catch(() => {
    // A full disk must not discard a completed, potentially paid response.
  });
  return lines;
}

export function requestTranslation(
  input: TranslationInput,
  signal: AbortSignal,
  progress: Progress,
  refresh: boolean,
  consent: () => Promise<boolean>,
): Promise<TranslatedLyrics> {
  const { document, identity, engine } = input;
  if (signal.aborted) {
    return Promise.reject(new TranslationError('cancelled'));
  }
  if (
    !['plain', 'synced'].includes(document.kind) ||
    !document.lines.some((line) => line.text.trim()) ||
    document.lines.length > 5000 ||
    JSON.stringify(document).length > 400000
  ) {
    return Promise.reject(new TranslationError('size'));
  }
  const key = keyFor(input);
  const { id } = key;
  let job = jobs.get(id);
  if (!job || job.controller.signal.aborted) {
    const controller = new AbortController();
    const subscribers = new Set<Progress>();
    const report: Progress = (done, total) => {
      for (const listener of subscribers) {
        listener(done, total);
      }
    };
    const result = execute(input, key, controller.signal, report, refresh, consent).finally(() => {
      if (jobs.get(id)?.controller === controller) {
        jobs.delete(id);
      }
    });
    job = { controller, subscribers, result, identity, provider: engine.provider };
    jobs.set(id, job);
  }
  const { controller, subscribers, result } = job;
  const listener: Progress = (done, total) => progress(done, total);
  subscribers.add(listener);
  return new Promise<TranslatedLyrics>((resolve, reject) => {
    function detach() {
      signal.removeEventListener('abort', cancel);
      subscribers.delete(listener);
    }
    function cancel() {
      detach();
      if (!subscribers.size) {
        controller.abort();
      }
      reject(new TranslationError('cancelled'));
    }
    signal.addEventListener('abort', cancel, { once: true });
    result.then(resolve, reject).finally(detach);
  });
}
