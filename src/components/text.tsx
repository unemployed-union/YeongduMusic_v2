import { Children, forwardRef, isValidElement, useMemo, type ReactNode } from 'react';
import {
  Platform,
  StyleSheet,
  Text as NativeText,
  type TextInstance,
  type TextProps,
  type TextStyle,
} from 'react-native';
import {
  androidEmojiStyle,
  androidJapaneseParagraphStyle,
  androidJapaneseTextStyle,
  androidTextStyle,
} from '@/theme/typography';
import { getTextRuns, type TextRun } from '@/theme/japanese-text';
import { characterWrap } from './character-wrap';

export type AppTextProps = TextProps & {
  variant?: TextProps['dynamicTypeRamp'];
  textLocale?: string;
  musicTitle?: boolean;
  musicMetadata?: boolean;
};

const textRoles: Record<string, TextStyle> = {
  largeTitle: { fontSize: 34, fontWeight: '700' },
  title1: { fontSize: 28, fontWeight: '700' },
  title2: { fontSize: 22, fontWeight: '600' },
  title3: { fontSize: 20, fontWeight: '600' },
  headline: { fontSize: 17, fontWeight: '600' },
  body: { fontSize: 17 },
  callout: { fontSize: 16 },
  subheadline: { fontSize: 15 },
  footnote: { fontSize: 13 },
  caption1: { fontSize: 12 },
  caption2: { fontSize: 11 },
};

const webWrap = { wordBreak: 'normal', overflowWrap: 'break-word' } as TextStyle;

function plainText(children: ReactNode): string {
  if (typeof children === 'string' || typeof children === 'number') {
    return String(children).replace(/\u200B/g, '');
  }
  if (Array.isArray(children)) {
    return children.map(plainText).join('');
  }
  if (isValidElement<{ children?: ReactNode }>(children)) {
    return plainText(children.props.children);
  }
  return '';
}

function androidTextSections(children: ReactNode, locale: string | undefined, musicMetadata: boolean) {
  const sections: ({ runs: readonly TextRun[] } | { node: ReactNode })[] = [];
  let text = '';
  function flush() {
    if (text) {
      const runs = getTextRuns(text, locale, musicMetadata);
      sections.push(runs.length ? { runs } : { node: text });
      text = '';
    }
  }
  Children.forEach(children, (child) => {
    if (typeof child === 'string' || typeof child === 'number') {
      text += child;
    } else if (child != null) {
      flush();
      sections.push({ node: child });
    }
  });
  flush();
  return sections;
}

/** Word wrapping with character breaks for Hangul, native refs and original spoken labels. */
export const Text = forwardRef<TextInstance, AppTextProps>(function Text(
  {
    children, style, accessibilityLabel, numberOfLines, variant, dynamicTypeRamp,
    textLocale, musicTitle = false, musicMetadata = false, ...props
  },
  ref,
) {
  const content = useMemo(
    () =>
      numberOfLines === 1
        ? children
        : Children.map(children, (child) =>
            typeof child === 'string' || typeof child === 'number'
              ? characterWrap(String(child), Boolean(androidTextStyle))
              : child,
          ),
    [children, numberOfLines],
  );
  const label = useMemo(
    () => accessibilityLabel ?? (plainText(children) || undefined),
    [accessibilityLabel, children],
  );
  const sections = useMemo(
    () => androidTextStyle ? androidTextSections(content, textLocale, musicTitle || musicMetadata) : [],
    [content, textLocale, musicTitle, musicMetadata],
  );
  let renderedContent = content;
  let resolvedStyle = style;
  if (Platform.OS === 'web') {
    resolvedStyle = [style, webWrap];
  } else if (Platform.OS === 'ios' && variant) {
    resolvedStyle = [textRoles[variant], style];
  } else if (androidTextStyle) {
    resolvedStyle = [androidTextStyle, style];
    if (sections.some((section) => 'runs' in section)) {
      const callerStyle = StyleSheet.flatten(style);
      if (!callerStyle?.fontFamily) {
        const japaneseStyle = androidJapaneseTextStyle(callerStyle, musicTitle);
        const hasJapanese = sections.some(
          (section) => 'runs' in section && section.runs.some((run) => run.font === 'japanese'),
        );
        if (hasJapanese) {
          resolvedStyle = [resolvedStyle, androidJapaneseParagraphStyle];
        }
        const first = sections[0];
        if (sections.length === 1 && 'runs' in first && first.runs.length === 1) {
          const run = first.runs[0];
          resolvedStyle = [resolvedStyle, run.font === 'japanese' ? japaneseStyle : androidEmojiStyle];
          renderedContent = run.text;
        } else {
          renderedContent = sections.flatMap((section, sectionIndex) => {
            if ('node' in section) {
              return section.node;
            }
            return section.runs.map((run, runIndex) => {
              if (run.font === 'base') {
                return run.text;
              }
              return (
                <NativeText
                  key={sectionIndex + ':' + runIndex}
                  style={run.font === 'japanese' ? japaneseStyle : androidEmojiStyle}
                >
                  {run.text}
                </NativeText>
              );
            });
          });
        }
      }
    }
  }
  return (
    <NativeText
      {...props}
      ref={ref}
      numberOfLines={numberOfLines}
      dynamicTypeRamp={Platform.OS === 'ios' ? (dynamicTypeRamp ?? variant) : dynamicTypeRamp}
      accessibilityLabel={label}
      textBreakStrategy="highQuality"
      lineBreakStrategyIOS="standard"
      android_hyphenationFrequency="none"
      style={resolvedStyle}
    >
      {renderedContent}
    </NativeText>
  );
});
