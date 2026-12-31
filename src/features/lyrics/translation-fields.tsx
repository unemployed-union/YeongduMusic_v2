import { Pressable, View } from 'react-native';
import { Text } from '@/components/text';
import { TextInput } from '@/components/text-input';
import { AnimatedSwitch } from '@/components/animated-switch';
import { useColors } from '@/theme/tokens';
import { playHaptic } from '@/services/haptics';

export function Note({ children }: { children: string }) {
  const colors = useColors();
  return (
    <Text
      style={{
        color: colors.muted,
        fontSize: 13,
        lineHeight: 20,
        marginHorizontal: 15,
        marginVertical: 8,
      }}
    >
      {children}
    </Text>
  );
}

export function Action({
  label,
  onPress,
  disabled,
  destructive,
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  destructive?: boolean;
}) {
  const colors = useColors();
  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled}
      onPress={onPress}
      style={{
        minHeight: 48,
        paddingHorizontal: 15,
        justifyContent: 'center',
        opacity: disabled ? 0.45 : 1,
      }}
    >
      <Text style={{ color: colors.tint, fontSize: 16, fontWeight: destructive ? '600' : '500' }}>
        {label}
      </Text>
    </Pressable>
  );
}

export function Choice<T extends string>({
  label,
  value,
  options,
  disabled,
  onChange,
}: {
  label: string;
  value: T;
  options: { value: T; label: string }[];
  disabled: boolean;
  onChange: (value: T) => void;
}) {
  const colors = useColors();
  return (
    <View style={{ padding: 15, gap: 8 }} accessibilityRole="radiogroup">
      <Text style={{ color: colors.text, fontSize: 16, fontWeight: '600' }}>{label}</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 7 }}>
        {options.map((item) => {
          const checked = item.value === value;
          return (
            <Pressable
              key={item.value}
              accessibilityRole="radio"
              accessibilityState={{ checked, disabled }}
              disabled={disabled}
              hitSlop={3}
              onPress={() => {
                if (!checked) {
                  playHaptic('selection');
                  onChange(item.value);
                }
              }}
              style={{
                minHeight: 38,
                paddingHorizontal: 13,
                borderRadius: 19,
                justifyContent: 'center',
                backgroundColor: checked ? colors.tint : colors.separator,
                opacity: disabled ? 0.5 : 1,
              }}
            >
              <Text
                style={{ color: checked ? 'white' : colors.text, fontWeight: '600', fontSize: 13 }}
              >
                {item.label}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

export function Toggle({
  label,
  value,
  onChange,
  disabled,
}: {
  label: string;
  value: boolean;
  onChange: (value: boolean) => void;
  disabled: boolean;
}) {
  const colors = useColors();
  return (
    <View style={{ padding: 15, flexDirection: 'row', alignItems: 'center', gap: 12 }}>
      <Text style={{ flex: 1, color: colors.text, fontSize: 16 }}>{label}</Text>
      <AnimatedSwitch
        accessibilityLabel={label}
        value={value}
        disabled={disabled}
        onValueChange={onChange}
      />
    </View>
  );
}

export function KeyField({
  label,
  value,
  onChange,
  secure,
  disabled,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  secure: boolean;
  disabled: boolean;
}) {
  const colors = useColors();
  return (
    <TextInput
      accessibilityLabel={label}
      placeholder={label}
      value={value}
      onChangeText={onChange}
      secureTextEntry={secure}
      autoCorrect={false}
      autoCapitalize="none"
      autoComplete="off"
      importantForAutofill="no"
      editable={!disabled}
      maxLength={512}
      placeholderTextColor={colors.muted}
      style={{
        margin: 15,
        borderWidth: 1,
        borderRadius: 10,
        borderColor: colors.separator,
        color: colors.text,
        padding: 12,
        minHeight: 48,
      }}
    />
  );
}
