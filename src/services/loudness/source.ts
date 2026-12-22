import { requireOptionalNativeModule } from 'expo';
import { File, FileMode } from 'expo-file-system';
import { fetch } from 'expo/fetch';
import type { PlaybackSource, Song } from '@/types/music';
import { embeddedLoudness, localTags } from './tags';

export const analyzer = requireOptionalNativeModule<{
  wifi(): boolean;
  measure(uri: string, id: number): Promise<unknown>;
  cancel(id: number): void;
}>('YeongduLoudness');

export function isDeviceFile(song: Song, uri: string) {
  return (song.source === 'local' || song.source === 'mybox') && uri.startsWith('file://');
}

export async function deviceTags(uri: string, signal: AbortSignal) {
  const handle = new File(uri).open(FileMode.ReadOnly);
  try {
    return await localTags(handle.size ?? 0, (offset, count) => {
      if (signal.aborted) {
        throw new Error('Cancelled');
      }
      handle.offset = offset;
      return handle.readBytes(count);
    });
  } finally {
    handle.close();
  }
}

// A single bounded header request after playback starts. Never analyze a remote stream as PCM.
export async function remoteTags(source: PlaybackSource, wifiOnly: boolean, signal: AbortSignal) {
  if (
    !source.uri ||
    !/^https?:\/\//i.test(source.uri) ||
    source.seekMode === 'reload' ||
    new URL(source.uri).searchParams.get('method') === 'transcode' ||
    (wifiOnly && !analyzer?.wifi())
  ) {
    return;
  }
  const limit = 65536;
  const request = new AbortController();
  const cancel = () => request.abort();
  const timer = setTimeout(cancel, 6000);
  signal.addEventListener('abort', cancel, { once: true });
  try {
    const response = await fetch(source.uri, {
      headers: { ...source.headers, Range: 'bytes=0-65535' },
      signal: request.signal,
      redirect: 'error',
    });
    const range = /^bytes 0-(\d+)\/(\d+)$/.exec(response.headers.get('content-range') ?? '');
    if (response.status !== 206 || !response.body || !range) {
      return;
    }
    const length = Number(range[1]) + 1;
    if (length !== Math.min(limit, Number(range[2]))) {
      return;
    }
    const bytes = new Uint8Array(length);
    const reader = response.body.getReader();
    try {
      let offset = 0;
      while (offset < length && !signal.aborted) {
        const { done, value } = await reader.read();
        if (done || !value.length || offset + value.length > length) {
          return;
        }
        bytes.set(value, offset);
        offset += value.length;
      }
      return embeddedLoudness(bytes);
    } finally {
      await reader.cancel().catch(() => {});
      reader.releaseLock();
    }
  } finally {
    cancel();
    clearTimeout(timer);
    signal.removeEventListener('abort', cancel);
  }
}
