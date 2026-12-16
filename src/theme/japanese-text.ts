import { graphemeSegments } from '@/components/character-wrap';

const kana = /[\p{Script=Hiragana}\p{Script=Katakana}]/u;
const hangul = /\p{Script=Hangul}/u;
const han = /\p{Script=Han}/u;
// CJK punctuation and kana marks can belong to Japanese, but aren't evidence by themselves.
const cjkPunctuation = /[\u3001-\u303F\u3099-\u309C\u30A0\u30FB\u30FC\uFF61-\uFF65\uFF70\uFF9E\uFF9F]/u;
const cjkSentenceEnd = /[。\uFF61]/u;
const emoji = /[\p{Emoji_Presentation}\uFE0F\u20E3]/u;
const textPresentation = /\uFE0E/u;

type Font = 'base' | 'japanese' | 'emoji';
export type TextRun = { text: string; font: Font };

const cache = new Map<string, readonly TextRun[]>();
const cacheLimit = 1024;
const maxCachedLength = 2048;

export function hasJapaneseContext(fields: readonly (string | undefined)[]): boolean {
  return (
    fields.some((field) => field != null && kana.test(field)) &&
    !fields.some((field) => field != null && hangul.test(field))
  );
}

export function getTextRuns(
  text: string,
  locale?: string,
  musicMetadata = false,
): readonly TextRun[] {
  const hasHan = han.test(text);
  if (!hasHan && !kana.test(text) && !cjkPunctuation.test(text) && !emoji.test(text)) {
    return [];
  }

  const japaneseLocale = /^ja(?:-|$)/i.test(locale ?? '');
  // Give untagged music names a consistent typeface without assigning them a language.
  const useZenForHan = japaneseLocale || (musicMetadata && !locale && hasHan);
  const context = musicMetadata ? 'music:' : 'ja:';
  const key = (useZenForHan ? context : ':') + text;
  const cached = cache.get(key);
  if (cached) {
    return cached;
  }

  const runs: TextRun[] = [];
  function append(value: string, font: Font) {
    if (!value) {
      return;
    }
    const preceding = runs[runs.length - 1];
    if (preceding?.font === font) {
      preceding.text += value;
    } else {
      runs.push({ text: value, font });
    }
  }

  // Song rows separate artist and album with this delimiter. Check Hangul per field.
  const metadataSeparator = ' · ';
  const fields = musicMetadata && useZenForHan ? text.split(metadataSeparator) : [text];
  for (const [index, field] of fields.entries()) {
    if (index > 0) {
      append(metadataSeparator, 'base');
    }
    const useZenForFieldHan = useZenForHan && !hangul.test(field);
    let cjk = '';
    let hasKana = false;
    function flushCjk() {
      append(cjk, hasKana || useZenForFieldHan ? 'japanese' : 'base');
      cjk = '';
      hasKana = false;
    }

    for (const cluster of graphemeSegments(field, true)) {
      const isEmoji = emoji.test(cluster) && !textPresentation.test(cluster);
      const isKana = kana.test(cluster);
      if (!isEmoji && (isKana || han.test(cluster) || cjkPunctuation.test(cluster))) {
        cjk += cluster;
        hasKana ||= isKana;
        if (cjkSentenceEnd.test(cluster)) {
          flushCjk();
        }
      } else {
        flushCjk();
        append(cluster, isEmoji ? 'emoji' : 'base');
      }
    }
    flushCjk();
  }

  // Leave plain text in the original React Native Text path.
  const result = runs.some((run) => run.font !== 'base') ? runs : [];
  if (text.length <= maxCachedLength) {
    if (cache.size >= cacheLimit) {
      const oldest = cache.keys().next();
      if (!oldest.done) {
        cache.delete(oldest.value);
      }
    }
    cache.set(key, result);
  }
  return result;
}
