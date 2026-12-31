import { parseEngine, type Engine } from '@/services/lyrics/translation-models';
import { parseTranslationOptions, type TranslationOptions } from './translation-options';

export type TranslationPreferences = {
  options: TranslationOptions;
  enabled: boolean;
  engine: Engine;
};

export function parseTranslationPreferences(value: unknown): TranslationPreferences {
  const data = value as TranslationPreferences;
  if (typeof data?.enabled !== 'boolean') {
    throw new Error('가사 번역 설정을 확인해 주세요.');
  }
  return {
    options: parseTranslationOptions(data.options),
    enabled: data.enabled,
    engine: parseEngine(data.engine),
  };
}
