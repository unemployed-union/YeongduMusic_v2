import { useEffect, useRef, useState } from 'react';
import { Group, Slider } from '@expo/ui/swift-ui';
import { accessibilityLabel, disabled as unavailable } from '@expo/ui/swift-ui/modifiers';
import { usePlayerBackgroundPreferences } from '@/stores/player-background-preferences';
import {
  PLAYER_BACKGROUND_MODE_LABELS,
  PLAYER_BACKGROUND_MODES,
  type PlayerBackgroundMode,
} from './player-background-preferences';
import { SettingsFeedback, SettingsPicker, SettingsToggle } from './ios/controls';

function NativeSliderRow({
  label,
  value,
  disabled,
  onCommit,
}: {
  label: string;
  value: number;
  disabled: boolean;
  onCommit: (next: number) => Promise<void>;
}) {
  const [draft, setDraft] = useState<number | null>(null);
  const latest = useRef(value);
  return (
    <Slider
      value={draft ?? value}
      min={0}
      max={100}
      step={1}
      modifiers={[accessibilityLabel(label), unavailable(disabled)]}
      onValueChange={(next) => {
        latest.current = next;
        setDraft(next);
      }}
      onEditingChanged={(editing) => {
        if (editing) {
          latest.current = draft ?? value;
        } else if (!disabled) {
          void onCommit(Math.round(latest.current))
            .catch(() => {})
            .finally(() => setDraft(null));
        }
      }}
    />
  );
}

export function PlayerBackgroundSettings() {
  const state = usePlayerBackgroundPreferences();
  const load = state.load;
  useEffect(() => {
    void load();
  }, [load]);

  const blocked = !state.ready || state.loading || state.loadError || state.saving;
  const preferences = state.preferences;

  return (
    <Group>
      <SettingsPicker
        label="배경 모드"
        value={preferences.mode}
        options={PLAYER_BACKGROUND_MODES.map((mode) => ({
          label: PLAYER_BACKGROUND_MODE_LABELS[mode],
          value: mode,
        }))}
        disabled={blocked}
        onChange={(next) => {
          void state.setMode(next as PlayerBackgroundMode).catch(() => {});
        }}
      />
      {preferences.mode !== 'default' && (
        <>
          <NativeSliderRow
            label="배경 밝기"
            value={preferences.brightness}
            disabled={blocked}
            onCommit={(next) => state.setBrightness(next)}
          />
          <NativeSliderRow
            label="색상 강도"
            value={preferences.intensity}
            disabled={blocked}
            onCommit={(next) => state.setIntensity(next)}
          />
          <NativeSliderRow
            label="색상 확산"
            value={preferences.blurStrength}
            disabled={blocked}
            onCommit={(next) => state.setBlurStrength(next)}
          />
        </>
      )}
      {preferences.mode === 'dynamic' && (
        <SettingsToggle
          label="저전력 모드에서 움직임 중단"
          value={preferences.pauseOnLowPower}
          disabled={blocked}
          onChange={(enabled) => {
            void state.setPauseOnLowPower(enabled).catch(() => {});
          }}
        />
      )}
      <SettingsFeedback
        loading={state.loading}
        error={state.error}
        disabled={state.loading || state.saving}
        onRetry={
          state.loadError
            ? () => {
                void load(true);
              }
            : undefined
        }
      />
    </Group>
  );
}
