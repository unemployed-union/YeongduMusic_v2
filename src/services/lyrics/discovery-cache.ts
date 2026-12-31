import { Sha256 } from '@aws-crypto/sha256-js';
import { Platform } from 'react-native';
import * as SQLite from 'expo-sqlite';
import { createSerialQueue } from '@/services/async/serial-queue';
import type { LyricsDocument, LyricsQuery } from '@/types/lyrics';
import type { Song } from '@/types/music';
import type { LyricsAdapter } from './discovery-providers';
import type { DiscoveryId, DiscoveryOptions } from './discovery-options';
import { searchVersion } from './matching';

const writes = createSerialQueue();
const day = 86400000;
let database: Promise<SQLite.SQLiteDatabase> | undefined;
let epoch = 0;
type Entry = {
  provider: DiscoveryId;
  document?: LyricsDocument;
  id?: number;
  score?: number;
  expires: number;
};
const recent = new Map<string, Entry>();

function hash(value: unknown) {
  const digest = new Sha256();
  digest.update(JSON.stringify(value));
  return Array.from(digest.digestSync(), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

export function trackKey(song: Song, scope: string) {
  return hash([song.source ?? 'nas', scope, song.id, song.ref]);
}

export function lookupKey(
  track: string,
  query: LyricsQuery,
  options: DiscoveryOptions,
  id: DiscoveryId,
  generation?: number,
) {
  return hash([
    searchVersion,
    track,
    query.title,
    query.artist,
    query.album,
    query.duration,
    options.policy,
    id,
    generation,
  ]);
}

function open() {
  database ??= SQLite.openDatabaseAsync('lyrics-discovery.db')
    .then(async (db) => {
      await db.execAsync(`CREATE TABLE IF NOT EXISTS discovery (
      key TEXT PRIMARY KEY NOT NULL, type TEXT NOT NULL, value TEXT NOT NULL, saved INTEGER NOT NULL
    )`);
      return db;
    })
    .catch((error) => {
      database = undefined;
      throw error;
    });
  return database;
}

function remember(key: string, entry: Entry) {
  recent.delete(key);
  recent.set(key, entry);
  if (recent.size > 100) {
    recent.delete(recent.keys().next().value!);
  }
}

async function read(key: string) {
  await writes.settled();
  const memory = recent.get(key);
  if (memory && memory.expires > Date.now()) {
    return memory;
  }
  if (Platform.OS === 'web') {
    return;
  }
  const db = await open();
  const row = await db.getFirstAsync<{ value: string }>(
    'SELECT value FROM discovery WHERE key=?',
    key,
  );
  if (row) {
    const entry: Entry = JSON.parse(row.value);
    if (entry.expires > Date.now()) {
      remember(key, entry);
      return entry;
    }
  }
}

export function cachedSource(key: string) {
  return read(key).catch(() => undefined);
}

export function pinnedSource(track: string) {
  return read('pin-' + track);
}

// Resolving a saved ID must never overwrite a newer selection or recreate a deleted pin.
export function rememberPinned(track: string, previous: Entry, document: LyricsDocument) {
  const key = 'pin-' + track;
  const current = recent.get(key);
  if (current && current.id === previous.id && current.provider === previous.provider) {
    remember(key, { ...previous, document });
  }
}

export function saveSource(
  key: string,
  adapter: LyricsAdapter,
  document: LyricsDocument,
  id?: number,
  score?: number,
  pin = false,
) {
  const revision = epoch;
  return writes.run(async () => {
    if (revision !== epoch && !pin) {
      return;
    }
    const missing = document.kind === 'missing';
    const outcome = missing ? 'miss' : 'hit';
    const type = pin ? 'pin' : outcome;
    const expires = pin ? Number.MAX_SAFE_INTEGER : Date.now() + (missing ? day : 7 * day);
    const entry = { provider: adapter.id, document, id, score, expires };
    const storeText = adapter.cache === 'device' || missing || document.kind === 'instrumental';
    const storageKey = pin ? 'pin-' + key : key;
    if (Platform.OS !== 'web') {
      const db = await open();
      const payload = storeText ? entry : { ...entry, document: undefined };
      await db.runAsync(
        'INSERT OR REPLACE INTO discovery VALUES (?, ?, ?, ?)',
        storageKey,
        type,
        JSON.stringify(payload),
        Date.now(),
      );
      if (!pin) {
        await db.execAsync(
          "DELETE FROM discovery WHERE rowid IN (SELECT rowid FROM discovery WHERE type != 'pin' ORDER BY rowid DESC LIMIT -1 OFFSET 1000)",
        );
      }
    }
    remember(storageKey, entry);
  });
}

export function unpinSource(track: string) {
  return writes.run(async () => {
    const key = 'pin-' + track;
    if (Platform.OS !== 'web') {
      await (await open()).runAsync('DELETE FROM discovery WHERE key=?', key);
    }
    recent.delete(key);
  });
}

export function clearDiscovery(missesOnly: boolean, provider?: DiscoveryId) {
  epoch++;
  return writes.run(async () => {
    if (Platform.OS !== 'web') {
      const db = await open();
      if (provider) {
        await db.runAsync(
          "DELETE FROM discovery WHERE type='miss' AND json_extract(value,'$.provider')=?",
          provider,
        );
      } else {
        await db.execAsync(
          missesOnly
            ? "DELETE FROM discovery WHERE type='miss'"
            : "DELETE FROM discovery WHERE type!='pin'",
        );
      }
    }
    for (const [key, entry] of recent) {
      if (
        (!provider || entry.provider === provider) &&
        !key.startsWith('pin-') &&
        (!missesOnly || entry.document?.kind === 'missing')
      ) {
        recent.delete(key);
      }
    }
  });
}
