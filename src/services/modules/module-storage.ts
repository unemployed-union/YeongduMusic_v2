import { Sha256 } from '@aws-crypto/sha256-js';
import { ProviderError, type ModuleStorage } from '@yeongdumusic/provider-sdk';
import { readPreference, writePreference } from '@/services/preferences/storage';
import { deleteSecureValue, writeSecureValueWithRollback } from '@/services/preferences/secure-slot';

const MAX_KEYS_PER_INSTANCE = 100;
const MAX_TOTAL_BYTES_PER_INSTANCE = 256 * 1024;
const KEY_PATTERN = /^[a-zA-Z0-9._-]{1,128}$/;

function sanitizeNamespacePart(part: string): string {
  const cleaned = part.trim();
  if (!cleaned || cleaned.includes('..') || cleaned.includes(':')) {
    throw new ProviderError('PERMISSION_DENIED', '유효하지 않은 모듈 저장소 식별자입니다.');
  }
  return cleaned;
}

function assertStorageKey(key: string): string {
  if (typeof key !== 'string' || !KEY_PATTERN.test(key) || key.includes('..')) {
    throw new ProviderError('STORAGE_LIMIT', `유효하지 않은 저장소 키입니다: ${String(key)}`);
  }
  return key;
}

export function moduleStoragePrefix(moduleId: string, instanceId: string): string {
  return `ydmod:kv:${sanitizeNamespacePart(moduleId)}:${sanitizeNamespacePart(instanceId)}:`;
}

function indexKey(prefix: string): string {
  return `${prefix}__keys__`;
}

function secretKeyName(moduleId: string, instanceId: string, settingKey: string): string {
  const hash = new Sha256();
  hash.update(`${moduleId}\u0000${instanceId}\u0000${settingKey}`);
  const digest = hash.digestSync();
  let hex = '';
  for (let i = 0; i < 16; i++) {
    hex += digest[i].toString(16).padStart(2, '0');
  }
  return `ydmod_sec_${hex}`;
}

export function createIsolatedModuleStorage(
  moduleId: string,
  instanceId: string,
  allowed: boolean,
): ModuleStorage & { clear(): Promise<void> } {
  const prefix = moduleStoragePrefix(moduleId, instanceId);

  function requirePermission(): void {
    if (!allowed) {
      throw new ProviderError('PERMISSION_DENIED', '이 모듈은 전용 저장소 권한이 없습니다.');
    }
  }

  async function readIndex(): Promise<string[]> {
    const raw = await readPreference(indexKey(prefix));
    if (!raw) {
      return [];
    }
    try {
      const parsed: unknown = JSON.parse(raw);
      return Array.isArray(parsed)
        ? parsed.filter((item): item is string => typeof item === 'string')
        : [];
    } catch {
      return [];
    }
  }

  async function writeIndex(keys: string[]): Promise<void> {
    await writePreference(indexKey(prefix), JSON.stringify(keys));
  }

  return {
    async get(key: string): Promise<string | null> {
      requirePermission();
      const safeKey = assertStorageKey(key);
      return readPreference(`${prefix}${safeKey}`);
    },
    async set(key: string, value: string): Promise<void> {
      requirePermission();
      const safeKey = assertStorageKey(key);
      if (typeof value !== 'string') {
        throw new ProviderError('STORAGE_LIMIT', '저장소 값은 문자열이어야 합니다.');
      }
      const existingKeys = await readIndex();
      const isNewKey = !existingKeys.includes(safeKey);
      if (isNewKey && existingKeys.length >= MAX_KEYS_PER_INSTANCE) {
        throw new ProviderError(
          'STORAGE_LIMIT',
          `모듈 저장소 키 개수 한도(${MAX_KEYS_PER_INSTANCE})를 초과했습니다.`,
        );
      }

      let totalBytes = value.length;
      for (const existing of existingKeys) {
        if (existing === safeKey) {
          continue;
        }
        const entry = await readPreference(`${prefix}${existing}`);
        if (entry) {
          totalBytes += entry.length;
        }
      }
      if (totalBytes > MAX_TOTAL_BYTES_PER_INSTANCE) {
        throw new ProviderError(
          'STORAGE_LIMIT',
          `모듈 저장소 용량 한도(${MAX_TOTAL_BYTES_PER_INSTANCE} bytes)를 초과했습니다.`,
        );
      }

      await writePreference(`${prefix}${safeKey}`, value);
      if (isNewKey) {
        await writeIndex([...existingKeys, safeKey]);
      }
    },
    async remove(key: string): Promise<void> {
      requirePermission();
      const safeKey = assertStorageKey(key);
      await writePreference(`${prefix}${safeKey}`, '');
      const existingKeys = await readIndex();
      const filtered = existingKeys.filter((item) => item !== safeKey);
      await writeIndex(filtered);
    },
    async keys(): Promise<string[]> {
      requirePermission();
      return readIndex();
    },
    async clear(): Promise<void> {
      const existingKeys = await readIndex();
      for (const key of existingKeys) {
        await writePreference(`${prefix}${key}`, '');
      }
      await writeIndex([]);
    },
  };
}

export async function readModuleSecret(
  moduleId: string,
  instanceId: string,
  settingKey: string,
): Promise<string | null> {
  const SecureStore = await import('expo-secure-store');
  return SecureStore.getItemAsync(secretKeyName(moduleId, instanceId, settingKey));
}

export async function writeModuleSecret(
  moduleId: string,
  instanceId: string,
  settingKey: string,
  value: string,
  isCurrent: () => boolean = () => true,
): Promise<void> {
  await writeSecureValueWithRollback(
    secretKeyName(moduleId, instanceId, settingKey),
    value,
    isCurrent,
  );
}

export async function deleteModuleSecret(
  moduleId: string,
  instanceId: string,
  settingKey: string,
  isCurrent: () => boolean = () => true,
): Promise<void> {
  await deleteSecureValue(secretKeyName(moduleId, instanceId, settingKey), isCurrent);
}
