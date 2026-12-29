import { ProviderError } from '@yeongdumusic/provider-sdk';

export type ArchiveEntry = {
  path: string;
  data: Uint8Array;
  compressionMethod: number;
  compressedSize: number;
  uncompressedSize: number;
  externalAttributes: number;
  isSymlink: boolean;
  isDirectory: boolean;
  crc32: number;
};

export type ArchiveParseLimits = {
  maxEntries: number;
  maxEntryBytes: number;
  maxTotalBytes: number;
  maxCompressionRatio: number;
};

const DEFAULT_LIMITS: ArchiveParseLimits = {
  maxEntries: 32,
  maxEntryBytes: 1024 * 1024,
  maxTotalBytes: 4 * 1024 * 1024,
  maxCompressionRatio: 20,
};

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let j = 0; j < 8; j++) {
      if ((c & 1) !== 0) {
        c = 0xedb88320 ^ (c >>> 1);
      } else {
        c = c >>> 1;
      }
    }
    table[i] = c >>> 0;
  }
  return table;
})();

export function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc = CRC_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function readUint16LE(bytes: Uint8Array, offset: number): number {
  return bytes[offset] | (bytes[offset + 1] << 8);
}

function readUint32LE(bytes: Uint8Array, offset: number): number {
  return (
    (bytes[offset] |
      (bytes[offset + 1] << 8) |
      (bytes[offset + 2] << 16) |
      (bytes[offset + 3] << 24)) >>>
    0
  );
}

function writeUint16LE(view: DataView, offset: number, value: number): void {
  view.setUint16(offset, value & 0xffff, true);
}

function writeUint32LE(view: DataView, offset: number, value: number): void {
  view.setUint32(offset, value >>> 0, true);
}

const UTF8_DECODER = typeof TextDecoder !== 'undefined' ? new TextDecoder('utf-8') : null;
const UTF8_ENCODER = typeof TextEncoder !== 'undefined' ? new TextEncoder() : null;

export function decodeUtf8(bytes: Uint8Array): string {
  if (UTF8_DECODER) {
    return UTF8_DECODER.decode(bytes);
  }
  let result = '';
  for (let i = 0; i < bytes.length; i++) {
    result += String.fromCharCode(bytes[i]);
  }
  return result;
}

export function encodeUtf8(value: string): Uint8Array {
  if (UTF8_ENCODER) {
    return UTF8_ENCODER.encode(value);
  }
  const out = new Uint8Array(value.length);
  for (let i = 0; i < value.length; i++) {
    out[i] = value.charCodeAt(i) & 0xff;
  }
  return out;
}

type HuffmanTable = {
  maxBits: number;
  counts: Int32Array;
  symbols: Int32Array;
};

function buildHuffmanTable(lengths: Int32Array, numSymbols: number): HuffmanTable {
  let maxBits = 0;
  for (let i = 0; i < numSymbols; i++) {
    if (lengths[i] > maxBits) {
      maxBits = lengths[i];
    }
  }
  const counts = new Int32Array(maxBits + 1);
  for (let i = 0; i < numSymbols; i++) {
    counts[lengths[i]]++;
  }
  counts[0] = 0;

  const offsets = new Int32Array(maxBits + 1);
  for (let bits = 1; bits < maxBits; bits++) {
    offsets[bits + 1] = offsets[bits] + counts[bits];
  }

  const symbols = new Int32Array(numSymbols);
  for (let sym = 0; sym < numSymbols; sym++) {
    const len = lengths[sym];
    if (len !== 0) {
      symbols[offsets[len]++] = sym;
    }
  }
  return { maxBits, counts, symbols };
}

const LENGTH_BASE = [
  3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131,
  163, 195, 227, 258,
];
const LENGTH_EXTRA = [
  0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0,
];
const DIST_BASE = [
  1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049,
  3073, 4097, 6145, 8193, 12289, 16385, 24577,
];
const DIST_EXTRA = [
  0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13,
  13,
];
const CODE_LENGTH_ORDER = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];

const FIXED_LIT_TABLE = (() => {
  const lengths = new Int32Array(288);
  for (let i = 0; i <= 143; i++) {
    lengths[i] = 8;
  }
  for (let i = 144; i <= 255; i++) {
    lengths[i] = 9;
  }
  for (let i = 256; i <= 279; i++) {
    lengths[i] = 7;
  }
  for (let i = 280; i <= 287; i++) {
    lengths[i] = 8;
  }
  return buildHuffmanTable(lengths, 288);
})();

const FIXED_DIST_TABLE = (() => {
  const lengths = new Int32Array(32);
  for (let i = 0; i < 32; i++) {
    lengths[i] = 5;
  }
  return buildHuffmanTable(lengths, 32);
})();

/** Pure TypeScript RFC 1951 raw DEFLATE inflater with hard output byte cap. */
export function inflateRaw(input: Uint8Array, maxOutputBytes: number): Uint8Array {
  let bytePos = 0;
  let bitBuf = 0;
  let bitCount = 0;

  function readBits(count: number): number {
    while (bitCount < count) {
      if (bytePos >= input.length) {
        throw new ProviderError('INVALID_MANIFEST', '압축 데이터가 손상되었습니다.');
      }
      bitBuf |= input[bytePos++] << bitCount;
      bitCount += 8;
    }
    const value = bitBuf & ((1 << count) - 1);
    bitBuf >>>= count;
    bitCount -= count;
    return value;
  }

  function decodeSymbol(table: HuffmanTable): number {
    let code = 0;
    let first = 0;
    let index = 0;
    for (let len = 1; len <= table.maxBits; len++) {
      code |= readBits(1);
      const count = table.counts[len];
      if (code - count < first) {
        return table.symbols[index + (code - first)];
      }
      index += count;
      first += count;
      first <<= 1;
      code <<= 1;
    }
    throw new ProviderError('INVALID_MANIFEST', '손상된 Huffman 코드입니다.');
  }

  const output: number[] = [];
  let isFinal = 0;

  while (isFinal === 0) {
    isFinal = readBits(1);
    const blockType = readBits(2);

    if (blockType === 0) {
      bitBuf = 0;
      bitCount = 0;
      if (bytePos + 4 > input.length) {
        throw new ProviderError('INVALID_MANIFEST', '압축 블록 헤더가 손상되었습니다.');
      }
      const len = readUint16LE(input, bytePos);
      const nlen = readUint16LE(input, bytePos + 2);
      bytePos += 4;
      if ((len ^ 0xffff) !== nlen) {
        throw new ProviderError('INVALID_MANIFEST', '비압축 블록 길이가 일치하지 않습니다.');
      }
      if (bytePos + len > input.length) {
        throw new ProviderError('INVALID_MANIFEST', '압축 데이터가 예상보다 짧습니다.');
      }
      if (output.length + len > maxOutputBytes) {
        throw new ProviderError('RESOURCE_LIMIT', '압축 해제 크기가 허용 한도를 초과했습니다.');
      }
      for (let i = 0; i < len; i++) {
        output.push(input[bytePos++]);
      }
    } else if (blockType === 1 || blockType === 2) {
      let litTable = FIXED_LIT_TABLE;
      let distTable = FIXED_DIST_TABLE;

      if (blockType === 2) {
        const hlit = readBits(5) + 257;
        const hdist = readBits(5) + 1;
        const hclen = readBits(4) + 4;
        const clLengths = new Int32Array(19);
        for (let i = 0; i < hclen; i++) {
          clLengths[CODE_LENGTH_ORDER[i]] = readBits(3);
        }
        const clTable = buildHuffmanTable(clLengths, 19);
        const total = hlit + hdist;
        const lengths = new Int32Array(total);
        let idx = 0;
        while (idx < total) {
          const sym = decodeSymbol(clTable);
          if (sym < 16) {
            lengths[idx++] = sym;
          } else if (sym === 16) {
            if (idx === 0) {
              throw new ProviderError('INVALID_MANIFEST', '잘못된 반복 길이 코드입니다.');
            }
            const repeat = readBits(2) + 3;
            const prev = lengths[idx - 1];
            for (let r = 0; r < repeat && idx < total; r++) {
              lengths[idx++] = prev;
            }
          } else if (sym === 17) {
            const repeat = readBits(3) + 3;
            for (let r = 0; r < repeat && idx < total; r++) {
              lengths[idx++] = 0;
            }
          } else if (sym === 18) {
            const repeat = readBits(7) + 11;
            for (let r = 0; r < repeat && idx < total; r++) {
              lengths[idx++] = 0;
            }
          }
        }
        litTable = buildHuffmanTable(lengths.subarray(0, hlit), hlit);
        distTable = buildHuffmanTable(lengths.subarray(hlit, total), hdist);
      }

      while (true) {
        const sym = decodeSymbol(litTable);
        if (sym < 256) {
          if (output.length + 1 > maxOutputBytes) {
            throw new ProviderError('RESOURCE_LIMIT', '압축 해제 크기가 허용 한도를 초과했습니다.');
          }
          output.push(sym);
        } else if (sym === 256) {
          break;
        } else {
          const lenIdx = sym - 257;
          if (lenIdx < 0 || lenIdx >= LENGTH_BASE.length) {
            throw new ProviderError('INVALID_MANIFEST', '잘못된 DEFLATE 길이 코드입니다.');
          }
          const length = LENGTH_BASE[lenIdx] + readBits(LENGTH_EXTRA[lenIdx]);
          const distSym = decodeSymbol(distTable);
          if (distSym < 0 || distSym >= DIST_BASE.length) {
            throw new ProviderError('INVALID_MANIFEST', '잘못된 DEFLATE 거리 코드입니다.');
          }
          const distance = DIST_BASE[distSym] + readBits(DIST_EXTRA[distSym]);
          if (distance > output.length) {
            throw new ProviderError('INVALID_MANIFEST', '잘못된 DEFLATE 역참조입니다.');
          }
          if (output.length + length > maxOutputBytes) {
            throw new ProviderError('RESOURCE_LIMIT', '압축 해제 크기가 허용 한도를 초과했습니다.');
          }
          for (let i = 0; i < length; i++) {
            output.push(output[output.length - distance]);
          }
        }
      }
    } else {
      throw new ProviderError('INVALID_MANIFEST', '지원하지 않는 DEFLATE 블록 형식입니다.');
    }
  }

  return Uint8Array.from(output);
}

export function parseZipArchive(
  bytes: Uint8Array,
  limits: ArchiveParseLimits = DEFAULT_LIMITS,
): ArchiveEntry[] {
  if (!(bytes instanceof Uint8Array) || bytes.length < 22) {
    throw new ProviderError('INVALID_MANIFEST', '유효한 .ydmodule(ZIP) 아카이브가 아닙니다.');
  }

  let eocdOffset = -1;
  const searchStart = Math.max(0, bytes.length - 65557);
  for (let i = bytes.length - 22; i >= searchStart; i--) {
    if (readUint32LE(bytes, i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset < 0) {
    throw new ProviderError('INVALID_MANIFEST', 'ZIP 중앙 디렉터리를 찾을 수 없습니다.');
  }

  const totalEntries = readUint16LE(bytes, eocdOffset + 10);
  const centralDirSize = readUint32LE(bytes, eocdOffset + 12);
  const centralDirOffset = readUint32LE(bytes, eocdOffset + 16);

  if (totalEntries > limits.maxEntries) {
    throw new ProviderError(
      'RESOURCE_LIMIT',
      `모듈 패키지 파일 개수(${totalEntries})가 한도(${limits.maxEntries})를 초과했습니다.`,
    );
  }
  if (centralDirOffset + centralDirSize > bytes.length) {
    throw new ProviderError('INVALID_MANIFEST', 'ZIP 중앙 디렉터리 범위가 손상되었습니다.');
  }

  const entries: ArchiveEntry[] = [];
  let cursor = centralDirOffset;
  let totalUncompressed = 0;

  for (let i = 0; i < totalEntries; i++) {
    if (cursor + 46 > bytes.length || readUint32LE(bytes, cursor) !== 0x02014b50) {
      throw new ProviderError('INVALID_MANIFEST', 'ZIP 중앙 디렉터리 항목이 손상되었습니다.');
    }
    const compressionMethod = readUint16LE(bytes, cursor + 10);
    const expectedCrc = readUint32LE(bytes, cursor + 16);
    const compressedSize = readUint32LE(bytes, cursor + 20);
    const uncompressedSize = readUint32LE(bytes, cursor + 24);
    const nameLen = readUint16LE(bytes, cursor + 28);
    const extraLen = readUint16LE(bytes, cursor + 30);
    const commentLen = readUint16LE(bytes, cursor + 32);
    const externalAttributes = readUint32LE(bytes, cursor + 38);
    const localHeaderOffset = readUint32LE(bytes, cursor + 42);

    if (cursor + 46 + nameLen + extraLen + commentLen > bytes.length) {
      throw new ProviderError('INVALID_MANIFEST', 'ZIP 항목 메타데이터가 손상되었습니다.');
    }

    const nameBytes = bytes.subarray(cursor + 46, cursor + 46 + nameLen);
    const entryPath = decodeUtf8(nameBytes);
    cursor += 46 + nameLen + extraLen + commentLen;

    const unixMode = (externalAttributes >>> 16) & 0o170000;
    const isSymlink = unixMode === 0o120000;
    const isDirectory = entryPath.endsWith('/');

    if (isSymlink) {
      entries.push({
        path: entryPath,
        data: new Uint8Array(0),
        compressionMethod,
        compressedSize,
        uncompressedSize,
        externalAttributes,
        isSymlink: true,
        isDirectory,
        crc32: expectedCrc,
      });
      continue;
    }

    if (isDirectory) {
      continue;
    }

    if (uncompressedSize > limits.maxEntryBytes) {
      throw new ProviderError(
        'RESOURCE_LIMIT',
        `파일 '${entryPath}' 크기가 허용 한도(${limits.maxEntryBytes} bytes)를 초과했습니다.`,
      );
    }
    if (compressedSize > 0 && uncompressedSize / compressedSize > limits.maxCompressionRatio) {
      throw new ProviderError(
        'RESOURCE_LIMIT',
        `파일 '${entryPath}'의 압축 비율이 너무 높아 압축 폭탄으로 차단되었습니다.`,
      );
    }
    totalUncompressed += uncompressedSize;
    if (totalUncompressed > limits.maxTotalBytes) {
      throw new ProviderError(
        'RESOURCE_LIMIT',
        `모듈 전체 압축 해제 크기가 한도(${limits.maxTotalBytes} bytes)를 초과했습니다.`,
      );
    }

    if (
      localHeaderOffset + 30 > bytes.length ||
      readUint32LE(bytes, localHeaderOffset) !== 0x04034b50
    ) {
      throw new ProviderError('INVALID_MANIFEST', `로컬 헤더가 손상되었습니다: ${entryPath}`);
    }
    const localNameLen = readUint16LE(bytes, localHeaderOffset + 26);
    const localExtraLen = readUint16LE(bytes, localHeaderOffset + 28);
    const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
    const dataEnd = dataStart + compressedSize;
    if (dataEnd > bytes.length) {
      throw new ProviderError('INVALID_MANIFEST', `항목 데이터가 손상되었습니다: ${entryPath}`);
    }

    const compressedData = bytes.subarray(dataStart, dataEnd);
    let data: Uint8Array;
    if (compressionMethod === 0) {
      if (compressedData.length > limits.maxEntryBytes) {
        throw new ProviderError('RESOURCE_LIMIT', `파일 '${entryPath}' 크기가 한도를 초과했습니다.`);
      }
      data = compressedData.slice();
    } else if (compressionMethod === 8) {
      const cap = Math.min(
        limits.maxEntryBytes,
        Math.max(1024, compressedSize * limits.maxCompressionRatio),
      );
      data = inflateRaw(compressedData, cap);
    } else {
      throw new ProviderError(
        'INVALID_MANIFEST',
        `지원하지 않는 ZIP 압축 방식(${compressionMethod})입니다: ${entryPath}`,
      );
    }

    if (data.length !== uncompressedSize) {
      throw new ProviderError('INVALID_MANIFEST', `파일 '${entryPath}' 크기가 헤더와 일치하지 않습니다.`);
    }
    const actualCrc = crc32(data);
    if (actualCrc !== expectedCrc) {
      throw new ProviderError('INVALID_MANIFEST', `파일 '${entryPath}' CRC-32 체크섬이 일치하지 않습니다.`);
    }

    entries.push({
      path: entryPath,
      data,
      compressionMethod,
      compressedSize,
      uncompressedSize,
      externalAttributes,
      isSymlink: false,
      isDirectory: false,
      crc32: actualCrc,
    });
  }

  return entries;
}

/** Create a standard STORE (method 0) ZIP archive (.ydmodule). */
export function createZipArchive(
  files: { path: string; data: Uint8Array; isSymlink?: boolean }[],
): Uint8Array {
  const localChunks: Uint8Array[] = [];
  const centralChunks: Uint8Array[] = [];
  let offset = 0;

  for (const file of files) {
    const nameBytes = encodeUtf8(file.path);
    const data = file.data;
    const checksum = crc32(data);
    const externalAttributes = file.isSymlink ? (0o120777 << 16) >>> 0 : (0o100644 << 16) >>> 0;

    const local = new Uint8Array(30 + nameBytes.length);
    const localView = new DataView(local.buffer);
    writeUint32LE(localView, 0, 0x04034b50);
    writeUint16LE(localView, 4, 20);
    writeUint16LE(localView, 6, 0x0800);
    writeUint16LE(localView, 8, 0);
    writeUint16LE(localView, 10, 0);
    writeUint16LE(localView, 12, 0);
    writeUint32LE(localView, 14, checksum);
    writeUint32LE(localView, 18, data.length);
    writeUint32LE(localView, 22, data.length);
    writeUint16LE(localView, 26, nameBytes.length);
    writeUint16LE(localView, 28, 0);
    local.set(nameBytes, 30);

    const central = new Uint8Array(46 + nameBytes.length);
    const centralView = new DataView(central.buffer);
    writeUint32LE(centralView, 0, 0x02014b50);
    writeUint16LE(centralView, 4, (3 << 8) | 20);
    writeUint16LE(centralView, 6, 20);
    writeUint16LE(centralView, 8, 0x0800);
    writeUint16LE(centralView, 10, 0);
    writeUint16LE(centralView, 12, 0);
    writeUint16LE(centralView, 14, 0);
    writeUint32LE(centralView, 16, checksum);
    writeUint32LE(centralView, 20, data.length);
    writeUint32LE(centralView, 24, data.length);
    writeUint16LE(centralView, 28, nameBytes.length);
    writeUint16LE(centralView, 30, 0);
    writeUint16LE(centralView, 32, 0);
    writeUint16LE(centralView, 34, 0);
    writeUint16LE(centralView, 36, 0);
    writeUint32LE(centralView, 38, externalAttributes);
    writeUint32LE(centralView, 42, offset);
    central.set(nameBytes, 46);

    localChunks.push(local, data);
    centralChunks.push(central);
    offset += local.length + data.length;
  }

  const centralDirOffset = offset;
  let centralDirSize = 0;
  for (const chunk of centralChunks) {
    centralDirSize += chunk.length;
  }

  const eocd = new Uint8Array(22);
  const eocdView = new DataView(eocd.buffer);
  writeUint32LE(eocdView, 0, 0x06054b50);
  writeUint16LE(eocdView, 4, 0);
  writeUint16LE(eocdView, 6, 0);
  writeUint16LE(eocdView, 8, files.length);
  writeUint16LE(eocdView, 10, files.length);
  writeUint32LE(eocdView, 12, centralDirSize);
  writeUint32LE(eocdView, 16, centralDirOffset);
  writeUint16LE(eocdView, 20, 0);

  const totalLength = centralDirOffset + centralDirSize + eocd.length;
  const result = new Uint8Array(totalLength);
  let pos = 0;
  for (const chunk of localChunks) {
    result.set(chunk, pos);
    pos += chunk.length;
  }
  for (const chunk of centralChunks) {
    result.set(chunk, pos);
    pos += chunk.length;
  }
  result.set(eocd, pos);
  return result;
}

export function parseSingleFileJsonModule(rawText: string): {
  manifest: unknown;
  provider: unknown;
} {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    throw new ProviderError('INVALID_MANIFEST', 'JSON 모듈 파일의 문법이 올바르지 않습니다.');
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new ProviderError('INVALID_MANIFEST', 'JSON 모듈은 manifest와 provider를 포함한 객체여야 합니다.');
  }
  const record = parsed as Record<string, unknown>;
  if (!record.manifest || typeof record.manifest !== 'object') {
    throw new ProviderError('INVALID_MANIFEST', 'JSON 모듈에 manifest 객체가 없습니다.');
  }
  if (!record.provider || typeof record.provider !== 'object') {
    throw new ProviderError('INVALID_MANIFEST', 'JSON 모듈에 provider 객체가 없습니다.');
  }
  return { manifest: record.manifest, provider: record.provider };
}
