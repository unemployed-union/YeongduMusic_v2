import { Platform, type TextStyle } from 'react-native';
import { hasJapaneseContext } from './japanese-text';

export const androidFontFamily = Platform.OS === 'android' ? 'Pretendard Variable' : undefined;

export const androidTextStyle = androidFontFamily ? { fontFamily: androidFontFamily } : undefined;

export function japaneseMetadataLocale(...fields: (string | undefined)[]): 'ja' | undefined {
  if (androidFontFamily && hasJapaneseContext(fields)) {
    return 'ja';
  }
}

export const androidEmojiStyle = {
  fontFamily: 'sans-serif',
  fontWeight: 'normal',
  fontStyle: 'normal',
} satisfies TextStyle;

// Keep the caller's metrics and use Android's shared baseline for inline runs.
// These overrides can be tuned after comparing the same content on Android and iOS.
const japaneseGlyphMetrics: Pick<TextStyle, 'fontSize' | 'letterSpacing'> = {};
export const androidJapaneseParagraphStyle: Pick<
  TextStyle,
  'lineHeight' | 'includeFontPadding' | 'textAlignVertical'
> = {};

const regular = 'ZenKakuGothicNew-Regular';
const medium = 'ZenKakuGothicNew-Medium';
const bold = 'ZenKakuGothicNew-Bold';
const black = 'ZenKakuGothicNew-Black';

export function androidJapaneseTextStyle(
  weight: TextStyle['fontWeight'],
  title: boolean,
): TextStyle {
  const numericWeight = weight === 'bold' ? 700 : Number(weight === 'normal' ? 400 : weight ?? 400);
  let fontFamily = regular;
  if (numericWeight >= 800) {
    fontFamily = black;
  } else if (numericWeight >= 700 || (numericWeight >= 600 && !title)) {
    fontFamily = bold;
  } else if (numericWeight >= 500 || (title && numericWeight >= 400)) {
    fontFamily = medium;
  }
  // expo-font bundles each face as an asset. "normal" selects that exact file, even on API 24–27.
  return { ...japaneseGlyphMetrics, fontFamily, fontWeight: 'normal', fontStyle: 'normal' };
}

