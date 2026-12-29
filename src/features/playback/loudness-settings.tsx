import Ionicons from '@expo/vector-icons/Ionicons';
import { Pressable, StyleSheet, View } from 'react-native';
import { AnimatedSwitch } from '@/components/animated-switch';
import { Text } from '@/components/text';
import { useColors } from '@/theme/tokens';
import { modes, targets, useLoudnessSettings } from './use-loudness-settings';

export function LoudnessSettings() {
  const colors = useColors();
  const { preferences, disabled, status, update, notes, clear, selectTarget, native, error, load } =
    useLoudnessSettings();
  const label = [styles.label, { color: disabled ? colors.muted : colors.text }];
  const hint = [styles.hint, { color: colors.muted }];

  function toggle(title: string, value: boolean, onChange: (next: boolean) => void) {
    return (
      <View style={styles.row}>
        <Text style={[label, styles.fill]}>{title}</Text>
        <AnimatedSwitch
          accessibilityLabel={title}
          value={value}
          disabled={disabled}
          onValueChange={onChange}
          trackColor={{ false: colors.separator, true: colors.tint }}
        />
      </View>
    );
  }

  function options<T extends string>(
    title: string,
    choices: readonly { label: string; value: T }[],
    selected: string,
    select: (value: T) => void,
  ) {
    return (
      <View accessibilityRole="radiogroup" accessibilityLabel={title}>
        <Text style={hint}>{title}</Text>
        {choices.map((choice) => (
          <Pressable
            key={choice.value}
            accessibilityRole="radio"
            accessibilityState={{ checked: selected === choice.value, disabled }}
            disabled={disabled}
            style={styles.row}
            onPress={() => select(choice.value)}
          >
            <Text style={[label, styles.fill]}>{choice.label}</Text>
            <Ionicons
              name={selected === choice.value ? 'radio-button-on' : 'radio-button-off'}
              size={22}
              color={selected === choice.value ? colors.tint : colors.muted}
            />
          </Pressable>
        ))}
      </View>
    );
  }

  return (
    <View style={styles.panel}>
      {toggle('음량 정규화 사용', preferences.enabled, (enabled) => update({ enabled }))}
      <Text style={hint}>곡마다 다른 체감 음량을 일정하게 조절합니다.</Text>
      {preferences.enabled && (
        <>
          {options('정규화 기준', modes, preferences.mode, (mode) => update({ mode }))}
          {options('목표 음량', targets, String(preferences.target), selectTarget)}
          {native &&
            toggle('Wi-Fi에서만 원격 음량 정보 확인', preferences.wifiOnly, (wifiOnly) =>
              update({ wifiOnly }),
            )}
          <Text style={hint}>{notes}</Text>
          {!!status && <Text style={hint}>현재 곡 · {status}</Text>}
        </>
      )}
      <Pressable accessibilityRole="button" style={styles.row} onPress={clear}>
        <Text style={[styles.label, { color: colors.tint }]}>음량 분석 데이터 삭제</Text>
      </Pressable>
      {error && (
        <Pressable accessibilityRole="button" style={styles.row} onPress={() => void load(true)}>
          <Text style={hint}>{error} 다시 불러오기</Text>
        </Pressable>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  panel: { padding: 16, gap: 8 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 46 },
  fill: { flex: 1 },
  label: { fontSize: 16, fontWeight: '600' },
  hint: { fontSize: 13, lineHeight: 20 },
});
