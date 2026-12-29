import { File } from 'expo-file-system';
import * as SQLite from 'expo-sqlite';
import { createSerialQueue } from '@/services/async/serial-queue';
import type { Song } from '@/types/music';
import { validLoudness, type Loudness } from './gain';

const entries = new Map<string, Loudness>();
const writes = createSerialQueue();
let db: Promise<SQLite.SQLiteDatabase> | undefined;
let epoch = 0;

function open() {
  db ??= SQLite.openDatabaseAsync('loudness.db')
    .then(async (database) => {
      await database.execAsync(
        'CREATE TABLE IF NOT EXISTS measurements (id TEXT PRIMARY KEY NOT NULL, data TEXT NOT NULL)',
      );
      return database;
    })
    .catch((error) => {
      db = undefined;
      throw error;
    });
  return db;
}

export function cacheKey(song: Song, uri: string): string | undefined {
  if (song.source === 'local') {
    const file = new File(uri);
    const modified = file.modificationTime;
    if (modified && file.size > 0) {
      return JSON.stringify([
        song.source,
        song.id,
        song.local?.fileName,
        undefined,
        modified,
        file.size,
      ]);
    }
  } else if (song.source === 'mybox' && song.mybox.modifiedTime) {
    return JSON.stringify([
      'mybox',
      song.mybox.connectionId,
      song.id,
      song.mybox.modifiedTime,
      song.mybox.size,
    ]);
  } else if (song.source === 'drive' && song.drive.modifiedTime) {
    return JSON.stringify([
      'drive',
      song.drive.accountId,
      song.drive.fileId,
      song.drive.modifiedTime,
      song.drive.size,
    ]);
  } else if (song.source === 's3' && song.s3.modifiedTime) {
    return JSON.stringify([
      's3',
      song.s3.connectionId,
      song.id,
      song.s3.modifiedTime,
      song.s3.size,
    ]);
  }
  // No trustworthy file revision. Never cache an authenticated URL or use title/artist.
}

export function cached(key?: string) {
  return key ? entries.get(key) : undefined;
}

export async function warmCache() {
  const revision = epoch;
  const rows = await (
    await open()
  ).getAllAsync<{ id: string; data: string }>(
    'SELECT id, data FROM (SELECT rowid, id, data FROM measurements ORDER BY rowid DESC LIMIT 1000) ORDER BY rowid',
  );
  if (revision !== epoch) {
    return;
  }
  for (const row of rows) {
    try {
      const data: unknown = JSON.parse(row.data);
      if (validLoudness(data) && !entries.has(row.id)) {
        entries.set(row.id, data);
      }
    } catch {
      // Ignore malformed entries independently.
    }
  }
}

export async function remember(key: string, info: Loudness) {
  const revision = epoch;
  await writes.run(async () => {
    const database = await open();
    if (revision !== epoch || !validLoudness(info)) {
      return;
    }
    entries.delete(key);
    entries.set(key, info);
    if (entries.size > 1000) {
      const oldest = entries.keys().next().value;
      if (oldest !== undefined) {
        entries.delete(oldest);
      }
    }
    await database.runAsync(
      'INSERT OR REPLACE INTO measurements VALUES (?, ?)',
      key,
      JSON.stringify(info),
    );
    await database.execAsync(
      'DELETE FROM measurements WHERE rowid <= (SELECT rowid FROM measurements ORDER BY rowid DESC LIMIT 1 OFFSET 1000)',
    );
  });
}

export async function clearCache() {
  epoch++;
  entries.clear();
  await writes.run(async () => {
    await (await open()).execAsync('DELETE FROM measurements');
  });
}
