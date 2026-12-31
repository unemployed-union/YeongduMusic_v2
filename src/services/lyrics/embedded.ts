import type { LyricsDocument, LyricLine } from '@/types/lyrics';
import { parseLyrics } from './parse-lyrics';

const limit = 256 * 1024;
function ascii(data: Uint8Array, start: number, length: number) {
  return String.fromCharCode(...data.subarray(start, start + length));
}
function size(data: Uint8Array, index: number, little = false) {
  return new DataView(data.buffer, data.byteOffset, data.length).getUint32(index, little);
}
function syncSafe(data: Uint8Array, start: number) {
  let value = 0;
  for (const byte of data.subarray(start, start + 4)) {
    if (byte >= 128) {
      return 0;
    }
    value = value * 128 + byte;
  }
  return value;
}

export function decodeLyricText(bytes: Uint8Array, encoding = 3) {
  if (encoding === 3 && bytes[0] === 255 && bytes[1] === 254) {
    encoding = 1;
  }
  if (encoding === 3 && bytes[0] === 254 && bytes[1] === 255) {
    encoding = 2;
  }
  if (encoding === 3) {
    return new TextDecoder().decode(bytes);
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
  const width = encoding === 0 ? 1 : 2;
  const little = encoding === 1 && bytes[0] === 255;
  let text = '';
  for (let i = 0; i + width <= bytes.length; i += width) {
    const code = width === 1 ? bytes[i] : view.getUint16(i, little);
    if (code !== 0xfeff) {
      text += String.fromCharCode(code);
    }
  }
  return text;
}

function id3Lyrics(frame: Uint8Array, synced: boolean): LyricsDocument | undefined {
  const encoding = frame[0];
  if (encoding > 3 || (synced && (frame[4] !== 2 || frame[5] !== 1))) {
    return;
  }
  const width = encoding === 1 || encoding === 2 ? 2 : 1;
  let pos = synced ? 6 : 4;
  const next = () => {
    const start = pos;
    while (pos < frame.length && (frame[pos] || (width === 2 && frame[pos + 1]))) {
      pos += width;
    }
    const text = decodeLyricText(frame.subarray(start, pos), encoding);
    pos += width;
    return text;
  };
  next(); // Descriptor
  if (!synced) {
    return parseLyrics(
      decodeLyricText(frame.subarray(pos), encoding).replace(/\0+$/, ''),
      'embedded',
    );
  }
  const lines: LyricLine[] = [];
  let lastTime = 0;
  while (pos < frame.length) {
    const text = next();
    if (pos + 4 > frame.length) {
      return;
    }
    const time = size(frame, pos) / 1000;
    pos += 4;
    const previous = lines.at(-1);
    if (time < lastTime) {
      return;
    }
    lastTime = time;
    const word = { text: text.replace(/^[\r\n]+/, ''), time };
    if (!previous || /^[\r\n]/.test(text) || previous.text.endsWith('\n')) {
      lines.push({ time, id: 'sylt-' + lines.length, text: word.text, words: [word] });
    } else {
      previous.text += word.text;
      previous.words?.push(word);
    }
  }
  if (lines.some((line) => line.text.trim())) {
    return { provider: 'embedded', kind: 'synced', lines };
  }
}

function id3(data: Uint8Array) {
  const version = data[3];
  if ((version !== 3 && version !== 4) || data[5] & 0xc0) {
    return;
  }
  const end = Math.min(data.length, 10 + syncSafe(data, 6));
  let plain: LyricsDocument | undefined;
  for (let i = 10; i + 10 <= end && data[i]; ) {
    const name = ascii(data, i, 4);
    const length = version === 4 ? syncSafe(data, i + 4) : size(data, i + 4);
    const start = i + 10;
    if (!length || start + length > end) {
      break;
    }
    if (['USLT', 'SYLT'].includes(name) && !data[i + 9] && length <= limit) {
      const result = id3Lyrics(data.subarray(start, start + length), name === 'SYLT');
      if (result?.kind === 'synced') {
        return result;
      }
      if (result?.kind === 'plain') {
        plain = result;
      }
    }
    i = start + length;
  }
  return plain;
}

function comments(data: Uint8Array) {
  let pos = 4 + size(data, 0, true);
  const count = size(data, pos, true);
  pos += 4;
  let plain: LyricsDocument | undefined;
  for (let i = 0; i < Math.min(count, 4096) && pos + 4 <= data.length; i++) {
    const length = size(data, pos, true);
    pos += 4;
    if (pos + length > data.length) {
      break;
    }
    if (
      length <= limit &&
      /^(?:UNSYNCEDLYRICS|LYRICS|SYNCEDLYRICS|UNSYNCED LYRICS)=/i.test(
        ascii(data, pos, Math.min(20, length)),
      )
    ) {
      const field = decodeLyricText(data.subarray(pos, pos + length));
      const result = parseLyrics(field.slice(field.indexOf('=') + 1), 'embedded');
      if (result.kind === 'synced') {
        return result;
      }
      if (result.kind === 'plain') {
        plain = result;
      }
    }
    pos += length;
  }
  return plain;
}

function ogg(data: Uint8Array) {
  const packet = new Uint8Array(data.length);
  let used = 0;
  for (let pos = 0; pos + 27 <= data.length && ascii(data, pos, 4) === 'OggS'; ) {
    if (size(data, pos + 14) !== size(data, 14)) {
      return;
    }
    const segments = data[pos + 26];
    const table = pos + 27;
    pos = table + segments;
    for (let i = 0; i < segments; i++) {
      const n = data[table + i];
      if (pos + n > data.length) {
        return;
      }
      packet.set(data.subarray(pos, pos + n), used);
      used += n;
      pos += n;
      if (n < 255) {
        if (ascii(packet, 0, 8) === 'OpusTags') {
          return comments(packet.subarray(8, used));
        }
        if (packet[0] === 3 && ascii(packet, 1, 6) === 'vorbis') {
          return comments(packet.subarray(7, used));
        }
        used = 0;
      }
    }
  }
}

export function embeddedLyrics(data: Uint8Array) {
  try {
    const magic = ascii(data, 0, 4);
    if (magic.startsWith('ID3')) {
      return id3(data);
    }
    if (magic === 'OggS') {
      return ogg(data);
    }
    if (magic === 'fLaC') {
      for (let pos = 4; pos + 4 <= data.length; ) {
        const length = size(data, pos) & 0xffffff;
        if ((data[pos] & 127) === 4) {
          return comments(data.subarray(pos + 4, pos + 4 + length));
        }
        if (data[pos] & 128) {
          break;
        }
        pos += length + 4;
      }
    }
  } catch {
    // Malformed or truncated metadata is not a valid source.
    return;
  }
}
