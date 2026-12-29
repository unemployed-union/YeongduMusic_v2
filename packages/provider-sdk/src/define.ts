import { ProviderError, type MusicProviderDefinition } from './types';

const PROVIDER_ID_PATTERN = /^[a-z0-9][a-z0-9._-]{2,63}$/;

export function defineMusicProvider(
  definition: MusicProviderDefinition,
): Readonly<MusicProviderDefinition> {
  if (!definition || typeof definition !== 'object') {
    throw new ProviderError('INVALID_MANIFEST', 'Provider 정의 객체가 필요합니다.');
  }
  if (typeof definition.id !== 'string' || !PROVIDER_ID_PATTERN.test(definition.id)) {
    throw new ProviderError('INVALID_MANIFEST', `Provider id 형식이 올바르지 않습니다: ${String(definition.id)}`);
  }
  if (typeof definition.name !== 'string' || !definition.name.trim()) {
    throw new ProviderError('INVALID_MANIFEST', 'Provider name이 비어 있습니다.');
  }
  if (typeof definition.version !== 'string' || !/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(definition.version)) {
    throw new ProviderError('INVALID_MANIFEST', 'Provider version은 SemVer 형식이어야 합니다.');
  }
  if (!definition.capabilities || typeof definition.capabilities !== 'object') {
    throw new ProviderError('INVALID_MANIFEST', 'Provider capabilities 객체가 필요합니다.');
  }

  return Object.freeze({
    ...definition,
    capabilities: Object.freeze({ ...definition.capabilities }),
  });
}
