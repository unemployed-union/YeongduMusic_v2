import { useRef, useState } from 'react';
import { usePlayerBackgroundStore } from '@/stores/player-background';
import { tuneAmbientPalette } from '@/features/playback/artwork-colors';
import { useColors } from '@/theme/tokens';
import { Group, Slider, RoundedRectangle, Text } from '@expo/ui/swift-ui';
import {
  frame,
  foregroundStyle,
  accessibilityLabel,
  disabled as unavailable,
} from '@expo/ui/swift-ui/modifiers';
import { useBackgroundSettings } from './use-background-settings';
import { BACKGROUND_LABELS, type BackgroundMode } from './player-background-preferences';
import { SettingsFeedback, SettingsPicker, SettingsToggle } from './ios/controls';

function NativeSliderRow({
  label,
  value,
  disabled,
  onDraft,
  onCommit,
}: {
  label: string;
  value: number;
  disabled: boolean;
  onDraft: (next: number) => void;
  onCommit: (next: number) => Promise<void>;
}) {
  const [draft, setDraft] = useState<number | null>(null);
  const latest = useRef(value);
  return (
    <Group>
      <Text>{label + ' · ' + Math.round(draft ?? value)}</Text>
      <Slider
        value={draft ?? value}
        min={0}
        max={100}
        step={1}
        modifiers={[accessibilityLabel(label), unavailable(disabled)]}
        onValueChange={(next) => {
          latest.current = next;
          onDraft(next);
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
    </Group>
  );
}

export function PlayerBackgroundSettings({ album = false }: { album?: boolean }) {
  const { state, load, preferences, linked, modes, setMode, setPause, slider, preview } =
    useBackgroundSettings(album);

  const colors = useColors();
  const ambient = usePlayerBackgroundStore((s) => s.ambient);
  const tuned = tuneAmbientPalette(ambient, preview);
  let swatches = [tuned.washPrimary, tuned.washSecondary, tuned.baseDeep];
  if (preview.mode === 'default') {
    swatches = [...ambient.gradient];
  } else if (preview.mode === 'solid') {
    swatches = [colors.background, colors.background];
  }
  if (album && preview.mode !== 'solid') {
    swatches.push(colors.background);
  }
  const blocked = !state.ready || state.loading || state.loadError || state.saving;

  return (
    <Group>
      {album && (
        <SettingsToggle
          label="재생 화면 배경 설정과 동일하게 적용"
          value={linked}
          disabled={blocked}
          onChange={(value) => void state.updateAlbum({ linked: value }).catch(() => {})}
        />
      )}
      <RoundedRectangle
        cornerRadius={12}
        modifiers={[
          frame({ height: 90 }),
          foregroundStyle({
            type: 'linearGradient',
            colors: swatches,
            startPoint: { x: 0, y: 0 },
            endPoint: { x: 0.7, y: 1 },
          }),
          accessibilityLabel('배경 색상 미리보기'),
        ]}
      />
      {!linked && (
        <SettingsPicker
          label="배경 모드"
          value={preferences.mode}
          options={modes.map((mode) => ({
            label: BACKGROUND_LABELS[mode],
            value: mode,
          }))}
          disabled={blocked}
          onChange={(next) => {
            void setMode(next as BackgroundMode).catch(() => {});
          }}
        />
      )}
      {!linked && preferences.mode !== 'default' && preferences.mode !== 'solid' && (
        <>
          <NativeSliderRow label="배경 밝기" {...slider('brightness')} disabled={blocked} />
          <NativeSliderRow label="색상 강도" {...slider('intensity')} disabled={blocked} />
          <NativeSliderRow
            label={preferences.mode === 'blur' ? '블러 강도' : '색상 확산'}
            {...slider('blurStrength')}
            disabled={blocked}
          />
        </>
      )}
      {!linked && preferences.mode === 'dynamic' && (
        <NativeSliderRow label="배경 움직임" {...slider('motion')} disabled={blocked} />
      )}
      {!linked && preferences.mode === 'dynamic' && preferences.motion !== 0 && (
        <SettingsToggle
          label="저전력 모드에서 움직임 중단"
          value={preferences.pauseOnLowPower}
          disabled={blocked}
          onChange={(enabled) => {
            void setPause(enabled).catch(() => {});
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
