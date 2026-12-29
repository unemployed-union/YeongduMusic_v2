import { fromTags } from './gain';

type Tags = Map<string, string>;

function ascii(bytes: Uint8Array, offset: number, count: number) {
  return String.fromCharCode(...bytes.subarray(offset, offset + count));
}

function u32(bytes: Uint8Array, offset: number, little = false) {
  return new DataView(bytes.buffer, bytes.byteOffset, bytes.length).getUint32(offset, little);
}

function syncSafe(bytes: Uint8Array, offset: number) {
  let size = 0;
  for (let i = offset; i < offset + 4; i++) {
    if (bytes[i] >= 128) {
      throw new Error('Invalid ID3 size');
    }
    size = size * 128 + bytes[i];
  }
  return size;
}

function add(tags: Tags, key: string, value: string) {
  const name = key.trim().toUpperCase().replace(/ /g, '_');
  if (/^(REPLAYGAIN_|R128_|(ALBUM_|TRACK_)?(INTEGRATED_LOUDNESS|TRUE_PEAK))/.test(name)) {
    tags.set(name, value.replace(/\0+$/, '').trim());
  }
}

function id3(bytes: Uint8Array, tags: Tags) {
  const version = bytes[3];
  if ((version !== 3 && version !== 4) || bytes[5] & 0xc0) {
    return;
  }
  const end = Math.min(bytes.length, 10 + syncSafe(bytes, 6));
  let pos = 10;
  while (pos + 10 <= end && bytes[pos]) {
    const size = version === 4 ? syncSafe(bytes, pos + 4) : u32(bytes, pos + 4);
    const start = pos + 10;
    if (size <= 0 || start + size > end) {
      return;
    }
    if (ascii(bytes, pos, 4) === 'TXXX' && size <= 512 && !bytes[pos + 9]) {
      const encoding = bytes[start];
      // Numeric fields and their names use the ASCII subset of Latin-1 and UTF-8.
      const data = bytes.subarray(start + 1, start + size);
      let text = '';
      if (encoding === 0 || encoding === 3) {
        text = ascii(data, 0, data.length);
      } else if (encoding === 1 || encoding === 2) {
        const little = encoding === 1 && data[0] === 255;
        const view = new DataView(data.buffer, data.byteOffset, data.length);
        for (let i = 0; i + 1 < data.length; i += 2) {
          const code = view.getUint16(i, little);
          if (code !== 0xfeff) {
            text += String.fromCharCode(code);
          }
        }
      }
      const [name, value] = text.split('\0');
      if (value) {
        add(tags, name, value);
      }
    }
    pos = start + size;
  }
}

function comments(bytes: Uint8Array, tags: Tags) {
  let pos = 4 + u32(bytes, 0, true);
  const count = u32(bytes, pos, true);
  pos += 4;
  for (let i = 0; i < Math.min(count, 2048) && pos + 4 <= bytes.length; i++) {
    const size = u32(bytes, pos, true);
    pos += 4;
    if (pos + size > bytes.length) {
      return;
    }
    if (size <= 256) {
      const [name, value] = ascii(bytes, pos, size).split('=');
      if (value) {
        add(tags, name, value);
      }
    }
    pos += size;
  }
}

function ogg(bytes: Uint8Array, tags: Tags) {
  const packet = new Uint8Array(bytes.length);
  let length = 0;
  let pos = 0;
  const serial = u32(bytes, 14);
  while (
    pos + 27 <= bytes.length &&
    ascii(bytes, pos, 4) === 'OggS' &&
    u32(bytes, pos + 14) === serial
  ) {
    const segments = bytes[pos + 26];
    const table = pos + 27;
    pos = table + segments;
    for (let i = 0; i < segments; i++) {
      const size = bytes[table + i];
      if (pos + size > bytes.length) {
        return;
      }
      packet.set(bytes.subarray(pos, pos + size), length);
      length += size;
      pos += size;
      if (size < 255) {
        if (ascii(packet, 0, 8) === 'OpusTags') {
          return comments(packet.subarray(8, length), tags);
        }
        if (packet[0] === 3 && ascii(packet, 1, 6) === 'vorbis') {
          return comments(packet.subarray(7, length), tags);
        }
        length = 0;
      }
    }
  }
}

// Only traverse the metadata subtree. Never search audio or artwork for tag-like text.
function mp4(bytes: Uint8Array, tags: Tags, pos = 0, end = bytes.length, depth = 0) {
  const path = ['moov', 'udta', 'meta', 'ilst', '----'];
  let name = '';
  let value = '';
  while (pos + 8 <= end) {
    const size = u32(bytes, pos);
    if (size < 8) {
      break;
    }
    const type = ascii(bytes, pos + 4, 4);
    if (type === path[depth]) {
      mp4(bytes, tags, pos + (type === 'meta' ? 12 : 8), Math.min(end, pos + size), depth + 1);
    } else if (depth === path.length && size <= 256 && pos + size <= end) {
      if (type === 'name' && size > 12) {
        name = ascii(bytes, pos + 12, size - 12);
      } else if (type === 'data' && size > 16) {
        value = ascii(bytes, pos + 16, size - 16);
      }
    }
    pos += size;
  }
  if (name && value) {
    add(tags, name, value);
  }
}

export function embeddedLoudness(bytes: Uint8Array) {
  const tags: Tags = new Map();
  try {
    const magic = ascii(bytes, 0, 4);
    if (magic === 'fLaC') {
      let pos = 4;
      while (pos + 4 <= bytes.length) {
        const size = u32(bytes, pos) & 0xffffff;
        if ((bytes[pos] & 127) === 4) {
          comments(bytes.subarray(pos + 4, pos + 4 + size), tags);
          break;
        }
        if (bytes[pos] & 128) {
          break;
        }
        pos += 4 + size;
      }
    } else if (magic === 'OggS') {
      ogg(bytes, tags);
    } else if (magic.startsWith('ID3')) {
      id3(bytes, tags);
    } else if (['ftyp', 'moov'].includes(ascii(bytes, 4, 4))) {
      mp4(bytes, tags);
    }
    return fromTags(tags);
  } catch {
    return undefined;
  }
}

// Skip large media atoms using local seeks, including files with a trailing moov.
export async function localTags(
  size: number,
  read: (offset: number, count: number) => Promise<Uint8Array>,
) {
  const limit = 256 * 1024;
  const head = await read(0, Math.min(size, limit));
  const info = embeddedLoudness(head);
  if (info || ascii(head, 4, 4) !== 'ftyp') {
    return info;
  }
  let offset = 0;
  for (let i = 0; i < 32 && offset + 8 <= size; i++) {
    const header = await read(offset, 8);
    const length = u32(header, 0);
    if (length < 8 || offset + length > size) {
      break;
    }
    if (ascii(header, 4, 4) === 'moov') {
      return embeddedLoudness(await read(offset, Math.min(limit, length)));
    }
    offset += length;
  }
}
