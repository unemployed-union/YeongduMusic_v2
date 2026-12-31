import { useEffect, useMemo, useRef, useState } from 'react';
import { useLyricsTranslationStore } from '@/stores/lyrics-translation';
import {
  requestTranslation,
  restoreTranslation,
  deleteTranslations,
} from '@/services/lyrics/translation-service';
import { providerNames, qualities, type Engine } from '@/services/lyrics/translation-models';
import { consentToTranslation, confirmAction } from './translation-consent';
import type { TranslatedLyrics } from '@/services/lyrics/translate-lyrics';
import type { LyricsDocument } from '@/types/lyrics';

type Result = {
  key: string;
  lines?: TranslatedLyrics;
  quality?: Engine['quality'];
  shown: boolean;
  loading: boolean;
  progress: string | null;
  error: string | null;
};
const empty = (key: string): Result => ({
  key,
  shown: false,
  loading: false,
  progress: null,
  error: null,
});
export function useLyricsTranslation(document: LyricsDocument | undefined, identity: string) {
  const preferences = useLyricsTranslationStore();
  const load = preferences.load;
  useEffect(() => {
    void load();
  }, [load]);
  const enabled = preferences.ready && !preferences.loadError && preferences.enabled;
  const { engine, options } = preferences;
  const input = useMemo(() => {
    if (!enabled || !document || !['plain', 'synced'].includes(document.kind)) {
      return undefined;
    }
    return { document, identity, options, engine };
  }, [enabled, document, identity, options, engine]);
  const key = useMemo(
    () => JSON.stringify([input, preferences.cacheRevision]),
    [input, preferences.cacheRevision],
  );
  const controller = useRef<AbortController | null>(null);
  const mounted = useRef(true);
  const [result, setResult] = useState<Result>(() => empty(key));
  // Reset track/language state during render so another document is never shown,
  // including a quick A → B → A change before a cancelled request settles.
  if (result.key !== key) {
    setResult(empty(key));
  }
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      controller.current?.abort();
    };
  }, []);
  const revision = useRef(0);
  useEffect(() => {
    const version = ++revision.current;
    if (input && !controller.current) {
      void restoreTranslation(input).then((lines) => {
        if (lines && mounted.current && revision.current === version) {
          setResult({ ...empty(key), lines, shown: true });
        }
      });
    }
  }, [input, key]);
  useEffect(() => {
    return () => {
      controller.current?.abort();
      controller.current = null;
    };
  }, [key]);

  async function start(mode: 'normal' | 'refresh' | 'high' = 'normal') {
    const live = useLyricsTranslationStore.getState();
    if (
      !input ||
      controller.current ||
      !live.enabled ||
      live.loadError ||
      live.saving ||
      live.engine !== engine ||
      live.options !== options
    ) {
      return;
    }
    const requestEngine: Engine = mode === 'high' ? { ...engine, quality: 'high' } : engine;
    const current = new AbortController();
    revision.current++;
    controller.current = current;
    const allowed = () => {
      const state = useLyricsTranslationStore.getState();
      return (
        mounted.current &&
        controller.current === current &&
        !current.signal.aborted &&
        state.enabled &&
        !state.loadError &&
        state.engine === engine &&
        state.options === options
      );
    };
    setResult({ ...result, loading: true, progress: null, error: null });
    try {
      const lines = await requestTranslation(
        { ...input, engine: requestEngine },
        current.signal,
        (done, total) => {
          if (allowed()) {
            setResult((value) => ({ ...value, progress: `${done}/${total} 구절 번역 중` }));
          } else {
            current.abort();
          }
        },
        mode !== 'normal',
        () =>
          consentToTranslation(
            requestEngine,
            mode !== 'normal',
            input.document.provider === 'lrclib',
          ),
      );
      if (allowed()) {
        setResult({ ...empty(key), shown: true, lines, quality: requestEngine.quality });
      }
    } catch (cause) {
      if (allowed()) {
        const cancelled = cause instanceof Error && 'code' in cause && cause.code === 'cancelled';
        let error = null;
        if (!cancelled) {
          error = cause instanceof Error ? cause.message : '가사를 번역하지 못했습니다.';
        }
        setResult({ ...result, loading: false, progress: null, error });
      }
    } finally {
      if (controller.current === current) {
        controller.current = null;
      }
    }
  }
  function cancel() {
    controller.current?.abort();
    controller.current = null;
    setResult((value) => ({ ...value, loading: false, progress: null }));
  }
  async function clear() {
    const version = revision.current;
    if (
      !(await confirmAction(
        '이 곡의 번역 삭제',
        '현재 가사 출처에 저장된 모든 언어와 서비스의 번역을 삭제합니다.',
        '삭제',
        true,
      )) ||
      version !== revision.current
    ) {
      return;
    }
    const clearing = ++revision.current;
    cancel();
    try {
      await deleteTranslations({ identity });
      if (clearing === revision.current) {
        preferences.invalidateCache();
        setResult(empty(key));
      }
    } catch {
      if (clearing === revision.current) {
        setResult({ ...result, error: '저장된 번역을 삭제하지 못했습니다.' });
      }
    }
  }
  const current = result.key === key ? result : empty(key);
  const setShown = (shown: boolean) =>
    setResult((value) => (value.key === key ? { ...value, shown } : value));
  return {
    preferences,
    enabled,
    clear,
    service: providerNames[engine.provider],
    quality: engine.provider === 'mymemory' ? null : qualities[current.quality ?? engine.quality],
    autoDetect: engine.provider !== 'mymemory' && engine.detect,
    start,
    cancel,
    shown: enabled && current.shown && !!current.lines,
    setShown,
    loading: enabled && current.loading,
    progress: current.progress,
    error: current.error,
    lines: current.lines,
  };
}
