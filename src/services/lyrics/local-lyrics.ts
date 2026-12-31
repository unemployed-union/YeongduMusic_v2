import { File, FileMode, Paths } from 'expo-file-system';
import * as DocumentPicker from 'expo-document-picker';
import { Platform } from 'react-native';
import { localSource } from '@/services/local-music/files';
import type { Song } from '@/types/music';
import type { LyricsProvider } from '@/types/lyrics';
import { checkLyricsCancelled } from './lrclib';
import { decodeLyricText, embeddedLyrics } from './embedded';
import { parseLyrics } from './parse-lyrics';

const maxBytes = 256 * 1024;

export function providedLyrics(text: string, provider: LyricsProvider = 'custom') {
  if (
    text.length > maxBytes ||
    new TextEncoder().encode(text).length > maxBytes ||
    /[\0\ufffd]/.test(text)
  ) {
    throw new Error('256KB 이하의 UTF-8 또는 UTF-16 가사를 선택해 주세요.');
  }
  const document = parseLyrics(text, provider);
  if (document.kind === 'missing') {
    throw new Error('표시할 가사가 없습니다.');
  }
  return document;
}

export async function pickLyrics() {
  const result = await DocumentPicker.getDocumentAsync({
    type: '*/*',
    multiple: false,
    copyToCacheDirectory: true,
    base64: false,
  });
  if (result.canceled) {
    return;
  }
  const asset = result.assets[0];
  const file = Platform.OS === 'web' ? null : new File(asset.uri);
  try {
    if (!/\.(lrc|txt)$/i.test(asset.name) || (file?.size ?? asset.size ?? 0) > maxBytes) {
      throw new Error('256KB 이하의 .lrc 또는 .txt 파일을 선택해 주세요.');
    }
    const bytes = file ? await file.bytes() : new Uint8Array(await asset.file!.arrayBuffer());
    return providedLyrics(decodeLyricText(bytes));
  } finally {
    if (file && asset.uri.startsWith(Paths.cache.uri.replace(/\/?$/, '/'))) {
      try {
        file.delete();
      } catch {
        // Picker cache cleanup is independent of the source.
      }
    }
  }
}

export async function readLocalLyrics(
  song: Song,
  provider: 'sidecar' | 'embedded',
  signal: AbortSignal,
) {
  if (song.source !== 'local' || Platform.OS === 'web') {
    return;
  }
  const { uri } = await localSource(song);
  checkLyricsCancelled(signal);
  if (provider === 'sidecar') {
    // Only the verified app-owned copy, never a guessed original directory.
    const stem = uri.replace(/\.[a-z0-9]+$/i, '');
    for (const extension of ['.lrc', '.LRC', '.txt', '.TXT']) {
      const sidecar = new File(stem + extension);
      if (sidecar.exists && sidecar.size <= maxBytes) {
        const bytes = await sidecar.bytes();
        checkLyricsCancelled(signal);
        return providedLyrics(decodeLyricText(bytes), 'sidecar');
      }
    }
    return;
  }
  if (!/\.(mp3|flac|ogg|opus)$/i.test(uri)) {
    return;
  }
  const handle = new File(uri).open(FileMode.ReadOnly);
  try {
    const header = await handle.readBytes(Math.min(handle.size ?? 0, 1024 * 1024));
    checkLyricsCancelled(signal);
    return embeddedLyrics(header);
  } finally {
    handle.close();
  }
}
