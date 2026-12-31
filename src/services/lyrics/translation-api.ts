import { fetch } from 'expo/fetch';
import * as SecureStore from 'expo-secure-store';
import { cloudRequest } from '@/services/cloud-music/request';
import {
  deleteSecureValue,
  writeSecureValueWithRollback,
} from '@/services/preferences/secure-slot';
import { modelInfo, type AiProvider, type ModelChoice } from './translation-models';
import { parseJson, record, TranslationError } from './translation-protocol';

const endpoints = {
  openai: 'https://api.openai.com/v1',
  gemini: 'https://generativelanguage.googleapis.com/v1beta',
};
const active = { openai: new Set<AbortController>(), gemini: new Set<AbortController>() };
const revisions = { openai: 0, gemini: 0 };
const slot = (provider: AiProvider) => 'yeongdumusic.translation.' + provider;

export async function changeKey(provider: AiProvider, key: string | null) {
  if (key !== null && !/^[\x21-\x7e]{10,512}$/.test(key)) {
    throw new Error('공백 없이 올바른 API 키를 입력해 주세요.');
  }
  const revision = ++revisions[provider];
  for (const request of active[provider]) {
    request.abort();
  }
  const current = () => revision === revisions[provider];
  try {
    if (key === null) {
      await deleteSecureValue(slot(provider), current);
    } else {
      await writeSecureValueWithRollback(slot(provider), key, current, {
        keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
      });
    }
  } catch {
    throw new TranslationError('secure');
  }
}

function apiFailure(status: number, raw: string) {
  let message = '';
  try {
    const error = record(record(JSON.parse(raw)).error);
    message = [error.code, error.param, error.message].join(' ').toLowerCase();
  } catch {
    // Never propagate a provider body, URL or request header to the caller.
  }
  if (status === 401 || /api.key.not.valid|invalid.api.key/.test(message)) {
    return new TranslationError('auth');
  }
  if (
    status === 402 ||
    /insufficient.quota|billing|payment|per.day|exceeded your current quota/.test(message)
  ) {
    return new TranslationError('quota');
  }
  if (status === 403) {
    return new TranslationError('auth');
  }
  if (status === 429) {
    return new TranslationError('rate');
  }
  if (status >= 500) {
    return new TranslationError('server');
  }
  if (/reasoning|thinking/.test(message)) {
    return new TranslationError('effort');
  }
  if (status === 404 || message.includes('model')) {
    return new TranslationError('model');
  }
  return new TranslationError('invalid');
}

function pause(ms: number, signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    function stop() {
      clearTimeout(timer);
      reject(new TranslationError('cancelled'));
    }
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', stop);
      resolve();
    }, ms);
    signal.addEventListener('abort', stop, { once: true });
  });
}

function retryDelay(value: string | null, attempt: number) {
  const base = 800 * 2 ** attempt;
  if (!value) {
    return base;
  }
  const delay = /^\d+$/.test(value) ? Number(value) * 1000 : Date.parse(value) - Date.now();
  return Number.isFinite(delay) ? Math.max(base, delay) : base;
}

// This is the only reader of either credential. No URL, headers or keys come from modules.
export async function requestModel(
  provider: AiProvider,
  choice: ModelChoice,
  signal: AbortSignal,
  body?: object,
): Promise<unknown> {
  modelInfo(provider, choice);
  const revision = revisions[provider];
  const root = endpoints[provider];
  const modelUrl = root + '/models/' + choice.model;
  let url = modelUrl;
  if (body) {
    url = provider === 'openai' ? root + '/responses' : modelUrl + ':generateContent';
  }
  const job = new AbortController();
  const cancel = () => job.abort();
  if (signal.aborted) {
    throw new TranslationError('cancelled');
  }
  signal.addEventListener('abort', cancel, { once: true });
  active[provider].add(job);
  try {
    return await cloudRequest(
      '번역 API',
      async (requestSignal) => {
        const key = await SecureStore.getItemAsync(slot(provider)).catch(() => {
          throw new TranslationError('secure');
        });
        if (!key) {
          throw new TranslationError('key');
        }
        const headers: Record<string, string> = { 'Content-Type': 'application/json' };
        if (provider === 'openai') {
          headers.Authorization = 'Bearer ' + key;
        } else {
          headers['x-goog-api-key'] = key;
        }
        for (let attempt = 0; ; attempt++) {
          if (requestSignal.aborted || revision !== revisions[provider]) {
            throw new TranslationError('cancelled');
          }
          const response = await fetch(url, {
            method: body ? 'POST' : 'GET',
            body: body ? JSON.stringify(body) : undefined,
            headers,
            redirect: 'error',
            credentials: 'omit',
            signal: requestSignal,
          }).catch(async (error: unknown) => {
            // Never replay a POST with ambiguous delivery.
            if (error instanceof Error && /redirect/i.test(error.message)) {
              throw new TranslationError('redirect');
            }
            if (body || attempt >= 2 || requestSignal.aborted) {
              throw error;
            }
            await pause(retryDelay(null, attempt), requestSignal);
            return null;
          });
          if (!response) {
            continue;
          }
          if (
            response.redirected ||
            (response.url && response.url !== url) ||
            (response.status >= 300 && response.status < 400)
          ) {
            throw new TranslationError('redirect');
          }
          const raw = await response.text();
          if (raw.length > 2_000_000) {
            throw new TranslationError('size');
          }
          if (response.ok) {
            return parseJson(raw);
          }
          const error = apiFailure(response.status, raw);
          const delay = retryDelay(response.headers.get('retry-after'), attempt);
          const retryable = error.code === 'rate' || (!body && error.code === 'server');
          if (!retryable || attempt >= 2 || delay > 8000 || requestSignal.aborted) {
            throw error;
          }
          await pause(delay, requestSignal);
        }
      },
      job.signal,
      undefined,
      body ? 90000 : 15000,
    );
  } finally {
    active[provider].delete(job);
    signal.removeEventListener('abort', cancel);
  }
}
