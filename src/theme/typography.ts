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

const japaneseLetterSpacingOffset = -0.3;

// Use Android's shared baseline and keep the caller's paragraph metrics.
export const androidJapaneseParagraphStyle: Pick<
  TextStyle,
  'lineHeight' | 'includeFontPadding' | 'textAlignVertical'
> = {};

const regular = 'ZenKakuGothicNew-Regular';
const medium = 'ZenKakuGothicNew-Medium';
const bold = 'ZenKakuGothicNew-Bold';
const black = 'ZenKakuGothicNew-Black';

export function androidJapaneseTextStyle(
  style: TextStyle | null | undefined,
  title: boolean,
): TextStyle {
  const weight = style?.fontWeight;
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
  return {
    fontFamily,
    fontWeight: 'normal',
    fontStyle: 'normal',
    letterSpacing: (style?.letterSpacing ?? 0) + japaneseLetterSpacingOffset,
  };
}

