import * as SQLite from 'expo-sqlite';
import { libraryCacheWrites, openLibraryCache } from '@/services/music-providers/cache';
import type { Song } from '@/types/music';

let schemaReady: Promise<SQLite.SQLiteDatabase> | null = null;
export async function openLocalDatabase() {
  if (!schemaReady) {
    schemaReady = openLibraryCache()
      .then(async (db) => {
        await db.execAsync(
          'CREATE TABLE IF NOT EXISTS local_tracks (id TEXT PRIMARY KEY NOT NULL, value TEXT NOT NULL)',
        );
        return db;
      })
      .catch((error: unknown) => {
        schemaReady = null;
        throw error;
      });
  }

  return schemaReady;
}
export async function saveLocalSong(song: Song) {
  const db = await openLocalDatabase();
  const serializedSong = JSON.stringify(song);

  await libraryCacheWrites.run(() =>
    db.runAsync(
      'INSERT OR REPLACE INTO local_tracks (id, value) VALUES (?, ?)',
      song.id,
      serializedSong,
    ),
  );
}
