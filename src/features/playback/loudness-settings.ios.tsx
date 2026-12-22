import { Button, Group } from '@expo/ui/swift-ui';
import {
  SettingsFeedback,
  SettingsNote,
  SettingsPicker,
  SettingsToggle,
} from '@/features/settings/ios/controls';
import { modes, targets, useLoudnessSettings } from './use-loudness-settings';

export function LoudnessSettings() {
  const {
    preferences,
    disabled,
    notes,
    status,
    update,
    selectTarget,
    clear,
    native,
    loading,
    error,
    load,
  } = useLoudnessSettings();
  return (
    <Group>
      <SettingsToggle
        label="음량 정규화 사용"
        value={preferences.enabled}
        disabled={disabled}
        onChange={(enabled) => update({ enabled })}
      />
      {preferences.enabled && (
        <Group>
          <SettingsPicker
            label="정규화 기준"
            value={preferences.mode}
            options={modes}
            disabled={disabled}
            onChange={(mode) => update({ mode })}
          />
          <SettingsPicker
            label="목표 음량"
            value={String(preferences.target)}
            options={targets}
            disabled={disabled}
            onChange={selectTarget}
          />
          {native && (
            <SettingsToggle
              label="Wi-Fi에서만 원격 음량 정보 확인"
              value={preferences.wifiOnly}
              disabled={disabled}
              onChange={(wifiOnly) => update({ wifiOnly })}
            />
          )}
          <SettingsNote>{notes}</SettingsNote>
          {!!status && <SettingsNote>{'현재 곡 · ' + status}</SettingsNote>}
        </Group>
      )}
      <Button label="음량 분석 데이터 삭제" role="destructive" onPress={clear} />
      <SettingsFeedback loading={loading} error={error} onRetry={() => void load(true)} />
    </Group>
  );
}
