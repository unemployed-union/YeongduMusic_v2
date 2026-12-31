import { useEffect } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Text } from '@/components/text';
import { AnimatedSwitch } from '@/components/animated-switch';
import { useColors } from '@/theme/tokens';
import { useLyricsTranslationStore } from '@/stores/lyrics-translation';
import {
  TRANSLATION_LANGUAGES,
  withTranslationLanguage,
  type TranslationOptions,
} from './translation-options';
import { playHaptic } from '@/services/haptics';

export function TranslationLanguageControls({
  options,
  disabled,
  busy = false,
  onChange,
  autoDetect = false,
  dark = false,
}: {
  options: TranslationOptions;
  disabled: boolean;
  busy?: boolean;
  onChange: (options: TranslationOptions) => void;
  autoDetect?: boolean;
  dark?: boolean;
}) {
  const colors = useColors();
  const fields = autoDetect ? (['target'] as const) : (['source', 'target'] as const);
  return (
    <View style={styles.choices}>
      {fields.map((field) => (
        <View key={field} style={styles.group}>
          <Text style={[styles.label, { color: dark ? '#FFFFFFBB' : colors.muted }]}>
            {field === 'source' ? '원문 언어' : '번역 언어'}
          </Text>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.languages}
          >
            {TRANSLATION_LANGUAGES.map((language) => {
              const selected = options[field] === language.code;
              const blocked =
                disabled || (!autoDetect && field === 'target' && options.source === language.code);
              let selectedBorderColor: string;
              if (selected) {
                if (dark) {
                  selectedBorderColor = '#FFFFFF30';
                } else {
                  selectedBorderColor = colors.tint;
                }
              } else if (dark) {
                selectedBorderColor = '#FFFFFF12';
              } else {
                selectedBorderColor = colors.separator;
              }
              return (
                <Pressable
                  key={language.code}
                  accessibilityRole="button"
                  hitSlop={{ top: 4, bottom: 4 }}
                  accessibilityLabel={`${field === 'source' ? '원문' : '번역'} 언어 ${language.label}`}
                  accessibilityState={{ selected, disabled: blocked || busy }}
                  disabled={blocked || busy}
                  onPress={() => {
                    if (blocked || busy) {
                      return;
                    }
                    if (!selected) {
                      playHaptic('selection');
                    }
                    onChange(withTranslationLanguage(options, field, language.code, autoDetect));
                  }}
                  style={[
                    styles.language,
                    {
                      backgroundColor: selectedBorderColor,
                      opacity: blocked ? 0.4 : 1,
                    },
                  ]}
                >
                  <Text
                    style={{
                      color: selected || dark ? 'white' : colors.text,
                      fontSize: 12,
                      fontWeight: '600',
                    }}
                  >
                    {language.label}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>
        </View>
      ))}
    </View>
  );
}
export function LyricsTranslationSettings() {
  const colors = useColors();
  const preferences = useLyricsTranslationStore();
  const load = preferences.load;
  useEffect(() => {
    void load();
  }, [load]);
  const disabled = !preferences.ready || preferences.loading || preferences.loadError;
  return (
    <View style={styles.settings}>
      <View style={styles.toggle}>
        <View style={{ flex: 1, gap: 6 }}>
          <Text style={{ color: colors.text, fontSize: 16, fontWeight: '600' }}>
            가사 번역 사용
          </Text>
          <Text style={[styles.note, { color: colors.muted }]}>
            끄면 가사 화면의 번역 메뉴와 번역 표시를 숨기고 진행 중인 번역을 중단합니다.
          </Text>
        </View>
        <AnimatedSwitch
          accessibilityLabel="가사 번역 사용"
          value={preferences.enabled}
          disabled={disabled}
          busy={preferences.saving}
          onValueChange={(value) => void preferences.setEnabled(value).catch(() => {})}
        />
      </View>
      {preferences.enabled && (
        <TranslationLanguageControls
          autoDetect={preferences.engine.provider !== 'mymemory' && preferences.engine.detect}
          options={preferences.options}
          disabled={disabled}
          busy={preferences.saving}
          onChange={(options) => void preferences.save(options).catch(() => {})}
        />
      )}
      <Text style={[styles.note, { color: colors.muted }]}>
        선택한 서비스에 가사와 언어를 보냅니다. MyMemory는 하루 5,000자까지 무료입니다. AI 번역은
        개인 API 계정에 비용이 발생할 수 있습니다.
      </Text>
      {preferences.loading && <ActivityIndicator color={colors.tint} />}
      {preferences.error && (
        <Text accessibilityRole="alert" style={{ color: colors.tint }}>
          {preferences.error}
        </Text>
      )}
      {preferences.loadError && (
        <Pressable
          accessibilityRole="button"
          disabled={preferences.loading}
          onPress={() => void load(true)}
          style={styles.retry}
        >
          <Text style={{ color: colors.tint }}>설정 다시 불러오기</Text>
        </Pressable>
      )}
    </View>
  );
}
const styles = StyleSheet.create({
  settings: { padding: 15, gap: 14 },
  choices: { gap: 8 },
  group: { gap: 5 },
  label: { fontSize: 12, fontWeight: '600' },
  toggle: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  languages: { gap: 6 },
  language: {
    minHeight: 36,
    paddingHorizontal: 13,
    paddingVertical: 8,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  note: { fontSize: 12, lineHeight: 19 },
  retry: { minHeight: 44, justifyContent: 'center' },
});

export type TranslationLanguageControlsProps = Parameters<typeof TranslationLanguageControls>[0];
