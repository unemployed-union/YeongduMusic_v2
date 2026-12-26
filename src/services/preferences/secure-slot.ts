import * as SecureStore from 'expo-secure-store';
import { createSerialQueue } from '@/services/async/serial-queue';

const keyQueues = new Map<string, ReturnType<typeof createSerialQueue>>();

function keyQueue(key: string) {
  let queue = keyQueues.get(key);
  if (!queue) {
    queue = createSerialQueue();
    keyQueues.set(key, queue);
  }
  return queue;
}

/**
 * Persist a SecureStore entry while protecting against stale concurrent writes.
 * Writes and deletes for the same key run on a shared serial queue, and if
 * ownership changes mid-write, the exact prior value is restored instead of
 * blindly deleting credentials that a newer generation may rely on.
 */
export async function writeSecureValueWithRollback(
  key: string,
  value: string,
  isCurrent: () => boolean,
  options?: SecureStore.SecureStoreOptions,
): Promise<void> {
  await keyQueue(key).run(async () => {
    if (!isCurrent()) {
      return;
    }

    const previous = await SecureStore.getItemAsync(key);
    if (!isCurrent()) {
      return;
    }

    await SecureStore.setItemAsync(key, value, options);
    if (isCurrent()) {
      return;
    }

    if (previous === null) {
      await SecureStore.deleteItemAsync(key);
    } else {
      await SecureStore.setItemAsync(key, previous, options);
    }
  });
}

/** Delete a SecureStore entry on the same per-key serial queue as rollback writes. */
export async function deleteSecureValue(
  key: string,
  isCurrent: () => boolean = () => true,
): Promise<void> {
  await keyQueue(key).run(async () => {
    if (!isCurrent()) {
      return;
    }
    await SecureStore.deleteItemAsync(key);
  });
}
