import { Pressable, StyleSheet, View } from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import { Text } from '@/components/text';
import { TextInput } from '@/components/text-input';
import { AnimatedSwitch } from '@/components/animated-switch';
import { useColors } from '@/theme/tokens';
import type { SettingFieldSchema } from '@yeongdumusic/provider-sdk';

type Props = {
  schema: readonly SettingFieldSchema[];
  values: Record<string, string | number | boolean>;
  secrets: Record<string, string>;
  existingSecretKeys?: ReadonlySet<string>;
  errors?: Record<string, string>;
  disabled?: boolean;
  onChangeValue(key: string, value: string | number | boolean): void;
  onChangeSecret(key: string, value: string): void;
  onRequestOAuth?(field: SettingFieldSchema): void;
};

export function DynamicSettingsForm({
  schema,
  values,
  secrets,
  existingSecretKeys,
  errors = {},
  disabled = false,
  onChangeValue,
  onChangeSecret,
  onRequestOAuth,
}: Props) {
  const colors = useColors();

  async function pickFile(field: SettingFieldSchema) {
    try {
      const result = await DocumentPicker.getDocumentAsync({
        copyToCacheDirectory: true,
        multiple: false,
      });
      if (!result.canceled && result.assets[0]) {
        onChangeValue(field.key, result.assets[0].uri);
      }
    } catch {
      // User dismissed or picker failed.
    }
  }

  return (
    <View style={styles.form}>
      {schema.map((field) => {
        const isSecret = field.secret || field.type === 'password';
        const errorText = errors[field.key];
        const label = field.required ? `${field.label} *` : field.label;

        if (field.type === 'boolean') {
          const checked = Boolean(values[field.key] ?? field.default ?? false);
          return (
            <View key={field.key} style={styles.switchRow}>
              <View style={styles.switchCopy}>
                <Text style={[styles.label, { color: colors.text }]}>{label}</Text>
                {field.description ? (
                  <Text style={[styles.description, { color: colors.muted }]}>
                    {field.description}
                  </Text>
                ) : null}
              </View>
              <AnimatedSwitch
                accessibilityLabel={field.label}
                value={checked}
                disabled={disabled}
                onValueChange={(next) => onChangeValue(field.key, next)}
              />
            </View>
          );
        }

        if (field.type === 'select' && field.options) {
          const current = String(values[field.key] ?? field.default ?? '');
          return (
            <View key={field.key} style={styles.field}>
              <Text style={[styles.label, { color: colors.text }]}>{label}</Text>
              {field.description ? (
                <Text style={[styles.description, { color: colors.muted }]}>
                  {field.description}
                </Text>
              ) : null}
              <View style={styles.optionsRow}>
                {field.options.map((option) => {
                  const selected = current === option.value;
                  return (
                    <Pressable
                      key={option.value}
                      accessibilityRole="button"
                      accessibilityState={{ selected }}
                      disabled={disabled}
                      onPress={() => onChangeValue(field.key, option.value)}
                      style={[
                        styles.optionChip,
                        {
                          borderColor: selected ? colors.tint : colors.separator,
                          backgroundColor: selected ? colors.tint + '18' : colors.surface,
                        },
                      ]}
                    >
                      <Text
                        style={{
                          color: selected ? colors.tint : colors.text,
                          fontSize: 13,
                          fontWeight: selected ? '700' : '500',
                        }}
                      >
                        {option.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
              {errorText ? <Text style={[styles.error, { color: colors.tint }]}>{errorText}</Text> : null}
            </View>
          );
        }

        if (field.type === 'oauth') {
          const connected = existingSecretKeys?.has(field.key) || Boolean(secrets[field.key]);
          return (
            <View key={field.key} style={styles.field}>
              <Text style={[styles.label, { color: colors.text }]}>{label}</Text>
              {field.description ? (
                <Text style={[styles.description, { color: colors.muted }]}>
                  {field.description}
                </Text>
              ) : null}
              <Pressable
                accessibilityRole="button"
                disabled={disabled}
                onPress={() => onRequestOAuth?.(field)}
                style={[
                  styles.actionButton,
                  { borderColor: colors.separator, backgroundColor: colors.surface },
                ]}
              >
                <Text style={{ color: colors.tint, fontWeight: '600' }}>
                  {connected ? '계정 다시 연결' : 'OAuth 계정 연결'}
                </Text>
              </Pressable>
              {errorText ? <Text style={[styles.error, { color: colors.tint }]}>{errorText}</Text> : null}
            </View>
          );
        }

        if (field.type === 'file') {
          const currentUri = String(values[field.key] ?? '');
          return (
            <View key={field.key} style={styles.field}>
              <Text style={[styles.label, { color: colors.text }]}>{label}</Text>
              {field.description ? (
                <Text style={[styles.description, { color: colors.muted }]}>
                  {field.description}
                </Text>
              ) : null}
              <Pressable
                accessibilityRole="button"
                disabled={disabled}
                onPress={() => void pickFile(field)}
                style={[
                  styles.actionButton,
                  { borderColor: colors.separator, backgroundColor: colors.surface },
                ]}
              >
                <Text numberOfLines={1} style={{ color: colors.tint, fontWeight: '600' }}>
                  {currentUri ? '선택된 파일 변경' : '파일 선택'}
                </Text>
              </Pressable>
              {errorText ? <Text style={[styles.error, { color: colors.tint }]}>{errorText}</Text> : null}
            </View>
          );
        }

        const displayValue = isSecret
          ? secrets[field.key] ?? ''
          : String(values[field.key] ?? field.default ?? '');
        const hasStoredSecret = isSecret && Boolean(existingSecretKeys?.has(field.key));

        let keyboardType: 'default' | 'url' | 'numeric' = 'default';
        if (field.type === 'url') {
          keyboardType = 'url';
        } else if (field.type === 'number') {
          keyboardType = 'numeric';
        }

        return (
          <View key={field.key} style={styles.field}>
            <Text style={[styles.label, { color: colors.text }]}>{label}</Text>
            {field.description ? (
              <Text style={[styles.description, { color: colors.muted }]}>
                {field.description}
              </Text>
            ) : null}
            <TextInput
              accessibilityLabel={field.label}
              value={displayValue}
              editable={!disabled}
              secureTextEntry={isSecret}
              keyboardType={keyboardType}
              autoCapitalize="none"
              autoCorrect={false}
              placeholder={
                hasStoredSecret
                  ? '저장됨 · 변경 시에만 새로 입력'
                  : field.placeholder ?? ''
              }
              placeholderTextColor={colors.muted}
              onChangeText={(text) => {
                if (isSecret) {
                  onChangeSecret(field.key, text);
                } else if (field.type === 'number') {
                  const trimmed = text.trim();
                  const numeric = Number(trimmed);
                  onChangeValue(field.key, trimmed && Number.isFinite(numeric) ? numeric : text);
                } else {
                  onChangeValue(field.key, text);
                }
              }}
              style={[
                styles.input,
                {
                  color: colors.text,
                  backgroundColor: colors.surface,
                  borderColor: errorText ? colors.tint : colors.separator,
                },
              ]}
            />
            {errorText ? <Text style={[styles.error, { color: colors.tint }]}>{errorText}</Text> : null}
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  form: { gap: 14 },
  field: { gap: 6 },
  label: { fontSize: 14, fontWeight: '600' },
  description: { fontSize: 12, lineHeight: 18 },
  input: {
    minHeight: 46,
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 14,
    fontSize: 15,
  },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    paddingVertical: 4,
  },
  switchCopy: { flex: 1, gap: 4 },
  optionsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  optionChip: {
    borderWidth: 1,
    borderRadius: 18,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  actionButton: {
    minHeight: 44,
    borderWidth: 1,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 14,
  },
  error: { fontSize: 12 },
});
