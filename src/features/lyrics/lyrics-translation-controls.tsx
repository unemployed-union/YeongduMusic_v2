import { router } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Text } from '@/components/text';
import { TranslationLanguageControls } from './translation-settings';
import { translationLanguageName } from './translation-options';
import type { useLyricsTranslation } from './use-lyrics-translation';

export function LyricsTranslationControls({
  translation,
  trailingAction,
  trailingContent,
  bottomSpacing = 7,
}: {
  translation: ReturnType<typeof useLyricsTranslation>;
  trailingAction?: ReactNode;
  trailingContent?: ReactNode;
  bottomSpacing?: number;
}) {
  const [expanded, setExpanded] = useState(false);
  const { preferences } = translation;
  const disabled =
    !preferences.ready || preferences.loading || preferences.saving || preferences.loadError;
  let translationAccessibilityLabel: string;
  if (translation.loading) {
    translationAccessibilityLabel = '가사 번역 취소';
  } else if (translation.lines) {
    if (translation.shown) {
      translationAccessibilityLabel = '번역 숨기기';
    } else {
      translationAccessibilityLabel = '번역 표시';
    }
  } else {
    translationAccessibilityLabel = '가사 번역';
  }
  let translationButtonLabel: string;
  if (translation.loading) {
    translationButtonLabel = '번역 취소';
  } else if (translation.lines) {
    if (translation.shown) {
      translationButtonLabel = '원문만 보기';
    } else {
      translationButtonLabel = '번역 표시';
    }
  } else if (translation.error) {
    translationButtonLabel = '번역 다시 시도';
  } else {
    translationButtonLabel = '번역';
  }
  return (
    <View style={[styles.body, { marginBottom: bottomSpacing }]}>
      <View style={styles.actions}>
        <Pressable
          accessibilityRole="button"
          hitSlop={{ top: 4, bottom: 4 }}
          accessibilityLabel={translationAccessibilityLabel}
          disabled={disabled && !translation.loading && !translation.lines}
          onPress={() => {
            if (translation.loading) {
              translation.cancel();
            } else if (translation.lines) {
              translation.setShown(!translation.shown);
            } else {
              void translation.start();
            }
          }}
          style={styles.button}
        >
          {translation.loading && <ActivityIndicator color="white" size="small" />}
          <Text style={styles.buttonText}>{translationButtonLabel}</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          hitSlop={{ top: 4, bottom: 4 }}
          accessibilityLabel="가사 번역 언어 선택"
          accessibilityState={{ expanded }}
          onPress={() => setExpanded((value) => !value)}
          style={styles.button}
        >
          <Text style={styles.buttonText}>
            {translation.autoDetect
              ? '자동 감지'
              : translationLanguageName(preferences.options.source)}
            {'  →  '}
            {translationLanguageName(preferences.options.target)}
          </Text>
        </Pressable>
        {trailingAction && <View style={styles.trailingAction}>{trailingAction}</View>}
      </View>
      {expanded && (
        <>
          <TranslationLanguageControls
            dark
            autoDetect={translation.autoDetect}
            options={preferences.options}
            disabled={disabled}
            onChange={(options) => void preferences.save(options).catch(() => {})}
          />
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.menu}
          >
            <Pressable
              accessibilityRole="button"
              style={styles.button}
              hitSlop={4}
              onPress={() => router.push('/settings/translation')}
            >
              <Text style={styles.buttonText}>서비스 및 품질 설정</Text>
            </Pressable>
            {!translation.loading && !disabled && (
              <>
                {translation.lines && (
                  <Pressable
                    accessibilityRole="button"
                    style={styles.button}
                    hitSlop={4}
                    onPress={() => void translation.start('refresh')}
                  >
                    <Text style={styles.buttonText}>다시 번역</Text>
                  </Pressable>
                )}
                {translation.quality && (
                  <Pressable
                    accessibilityRole="button"
                    style={styles.button}
                    hitSlop={4}
                    onPress={() => void translation.start('high')}
                  >
                    <Text style={styles.buttonText}>
                      {translation.lines ? '고품질로 다시 번역' : '고품질로 번역'}
                    </Text>
                  </Pressable>
                )}
                <Pressable
                  accessibilityRole="button"
                  style={styles.button}
                  hitSlop={4}
                  onPress={() => void translation.clear()}
                >
                  <Text style={styles.buttonText}>이 곡 번역 삭제</Text>
                </Pressable>
              </>
            )}
          </ScrollView>
        </>
      )}
      {!translation.lines && !translation.loading && (
        <Text style={styles.notice}>
          {translation.service}
          {translation.quality && ' · ' + translation.quality} · 번역 시 가사 전송
        </Text>
      )}
      {translation.loading && (
        <Text accessibilityLiveRegion="polite" style={styles.notice}>
          {translation.service} · {translation.progress || '가사를 번역하고 있어요'}
        </Text>
      )}
      {(translation.error || preferences.error) && (
        <Text accessibilityRole="alert" style={styles.error}>
          {translation.error || preferences.error}
        </Text>
      )}
      {preferences.loadError && (
        <Pressable
          accessibilityRole="button"
          hitSlop={{ top: 4, bottom: 4 }}
          disabled={preferences.loading}
          onPress={() => void preferences.load(true)}
          style={styles.button}
        >
          <Text style={styles.buttonText}>번역 설정 다시 불러오기</Text>
        </Pressable>
      )}
      {!!translation.lines && !translation.loading && (
        <Text style={styles.notice}>
          {translation.service} 번역{translation.quality && ' · ' + translation.quality}
        </Text>
      )}
      {trailingContent}
    </View>
  );
}
const styles = StyleSheet.create({
  body: { gap: 5, marginBottom: 7 },
  menu: { gap: 7, paddingVertical: 4 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 7 },
  trailingAction: { marginLeft: 'auto' },
  button: {
    minHeight: 36,
    borderRadius: 18,
    paddingHorizontal: 12,
    paddingVertical: 8,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: '#FFFFFF18',
  },
  buttonText: { color: 'white', fontSize: 12, fontWeight: '600' },
  notice: { color: '#FFFFFF99', fontSize: 11, lineHeight: 16 },
  error: { color: '#FFE2E7', fontSize: 12, lineHeight: 18 },
});
