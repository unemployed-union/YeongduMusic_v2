import { Sha256 } from '@aws-crypto/sha256-js';
import * as SQLite from 'expo-sqlite';
import { Platform } from 'react-native';
import { createSerialQueue } from '@/services/async/serial-queue';
import type { TranslationOptions } from '@/features/lyrics/translation-options';
import type { LyricsDocument } from '@/types/lyrics';
import type { TranslatedLyrics } from './translate-lyrics';
import {
  estimateUsd,
  resolveModel,
  type Engine,
  type ProviderId,
  type Usage,
} from './translation-models';
import { promptVersion, schemaVersion } from './translation-protocol';

const queue = createSerialQueue();
let database: Promise<SQLite.SQLiteDatabase> | undefined;
let generation = 0;

function open() {
  database ??= SQLite.openDatabaseAsync('lyrics-translations.db')
    .then(async (db) => {
      await db.execAsync(`
        CREATE TABLE IF NOT EXISTS translations (
          id TEXT PRIMARY KEY NOT NULL, track TEXT NOT NULL, hash TEXT NOT NULL,
          provider TEXT NOT NULL, document TEXT NOT NULL, result TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS by_track ON translations(track);
        CREATE TABLE IF NOT EXISTS usage (
          provider TEXT PRIMARY KEY NOT NULL, requests INTEGER, hits INTEGER,
          input INTEGER, output INTEGER, reasoning INTEGER, usd REAL
        );
      `);
      return db;
    })
    .catch((error) => {
      database = undefined;
      throw error;
    });
  return database;
}

function digest(value: unknown) {
  const hash = new Sha256();
  hash.update(JSON.stringify(value));
  return Array.from(hash.digestSync(), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

export function translationKey(
  identity: string,
  document: LyricsDocument,
  options: TranslationOptions,
  engine: Engine,
) {
  const track = digest(identity);
  const hash = digest(document);
  const { provider } = engine;
  const { model, effort } = resolveModel(engine);
  const ai = provider !== 'mymemory';
  const id = digest([
    track,
    hash,
    ai && engine.detect ? 'auto' : options.source,
    options.target,
    provider,
    model,
    effort,
    ai && engine.quality,
    ai && promptVersion,
    schemaVersion,
  ]);
  return { id, track, hash, provider, generation };
}

type Key = ReturnType<typeof translationKey>;

export function validResult(lines: TranslatedLyrics, document: LyricsDocument) {
  return (
    lines &&
    typeof lines === 'object' &&
    Object.keys(lines).length === document.lines.length &&
    document.lines.every(
      ({ id, text }) =>
        typeof lines[id] === 'string' && Boolean(lines[id].trim()) === Boolean(text.trim()),
    )
  );
}

export async function offlineLyrics(identity: string): Promise<LyricsDocument | undefined> {
  if (Platform.OS === 'web') {
    return;
  }
  await queue.settled();
  const row = await (
    await open()
  ).getFirstAsync<{ document: string; hash: string }>(
    'SELECT document, hash FROM translations WHERE track = ? ORDER BY rowid DESC LIMIT 1',
    digest(identity),
  );
  if (row) {
    const document: LyricsDocument = JSON.parse(row.document);
    if (digest(document) === row.hash) {
      return document;
    }
  }
}

export async function cachedTranslation(key: Key, document: LyricsDocument) {
  if (Platform.OS === 'web') {
    return;
  }
  await queue.settled();
  const row = await (
    await open()
  ).getFirstAsync<{ result: string }>('SELECT result FROM translations WHERE id = ?', key.id);
  if (row && generation === key.generation) {
    const result: TranslatedLyrics = JSON.parse(row.result);
    if (validResult(result, document)) {
      return result;
    }
  }
}

export function saveTranslation(key: Key, document: LyricsDocument, lines: TranslatedLyrics) {
  return queue.run(async () => {
    if (generation !== key.generation || Platform.OS === 'web' || !validResult(lines, document)) {
      return;
    }
    const db = await open();
    await db.runAsync(
      'INSERT OR REPLACE INTO translations VALUES (?, ?, ?, ?, ?, ?)',
      key.id,
      key.track,
      key.hash,
      key.provider,
      JSON.stringify(document),
      JSON.stringify(lines),
    );
    await db.execAsync(
      'DELETE FROM translations WHERE rowid <= (SELECT rowid FROM translations ORDER BY rowid DESC LIMIT 1 OFFSET 500)',
    );
  });
}

export function clearTranslations(filter: { identity?: string; provider?: ProviderId } = {}) {
  generation++;
  return queue.run(async () => {
    if (Platform.OS === 'web') {
      return;
    }
    const db = await open();
    if (filter.identity) {
      await db.runAsync('DELETE FROM translations WHERE track = ?', digest(filter.identity));
    } else if (filter.provider) {
      await db.runAsync('DELETE FROM translations WHERE provider = ?', filter.provider);
    } else {
      await db.execAsync('DELETE FROM translations');
    }
  });
}

export function trackUsage(engine: Engine, hit: boolean, usage?: Usage) {
  const { provider } = engine;
  const usd =
    usage && provider !== 'mymemory' ? estimateUsd(provider, resolveModel(engine), usage) : 0;
  return queue
    .run(async () => {
      if (Platform.OS === 'web') {
        return;
      }
      await (
        await open()
      ).runAsync(
        `
      INSERT INTO usage VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(provider) DO UPDATE SET requests=requests+excluded.requests,
      hits=hits+excluded.hits, input=input+excluded.input, output=output+excluded.output,
      reasoning=reasoning+excluded.reasoning, usd=usd+excluded.usd`,
        provider,
        hit ? 0 : 1,
        hit ? 1 : 0,
        usage?.input ?? 0,
        usage?.output ?? 0,
        usage?.reasoning ?? 0,
        usd,
      );
    })
    .catch(() => {
      // Accounting availability must not decide whether a valid translation is displayed.
    });
}

type Totals = Usage & { requests: number; hits: number; usd: number };
export async function translationStats(provider: ProviderId) {
  await queue.settled();
  const db = await open();
  const usage = await db.getFirstAsync<Totals>('SELECT * FROM usage WHERE provider = ?', provider);
  const cache = await db.getFirstAsync<{ count: number; bytes: number }>(
    `SELECT count(*) AS count,
       sum(length(CAST(document AS BLOB)) + length(CAST(result AS BLOB))) AS bytes
       FROM translations WHERE provider = ?`,
    provider,
  );
  return { usage, count: cache?.count ?? 0, bytes: cache?.bytes ?? 0 };
}
