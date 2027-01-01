import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';
import Slider from '@react-native-community/slider';
import { LinearGradient } from 'expo-linear-gradient';
import { useReducedMotion } from 'react-native-reanimated';
import { AnimatedSwitch } from '@/components/animated-switch';
import { Text } from '@/components/text';
import { AmbientBackgroundLayer } from '@/features/playback/ambient-background-layer';
import { customAmbientPalette } from '@/features/playback/artwork-colors';
import { useAppearancePreferences } from '@/stores/appearance-preferences';
import { useDisplayPreferences } from '@/stores/display-preferences';
import { usePlayerBackgroundStore } from '@/stores/player-background';
import { usePlayerBackgroundPreferences } from '@/stores/player-background-preferences';
import { useColors } from '@/theme/tokens';
import {
  PLAYER_BACKGROUND_MODE_LABELS,
  PLAYER_BACKGROUND_MODES,
  type PlayerBackgroundMode,
} from './player-background-preferences';
import { settingsMenuStyles } from './settings-menu-layout';

function BackgroundSliderRow({
  label,
  value,
  disabled,
  saving,
  minLabel,
  maxLabel,
  onCommit,
}: {
  label: string;
  value: number;
  disabled: boolean;
  saving: boolean;
  minLabel: string;
  maxLabel: string;
  onCommit: (next: number) => Promise<void>;
}) {
  const colors = useColors();
  const [draft, setDraft] = useState<number | null>(null);
  const current = draft ?? value;

  return (
    <View style={[styles.sliderSection, { borderTopColor: colors.separator }]}>
      <View style={styles.sliderHeader}>
        <Text style={[styles.title, { color: colors.text }]}>{label}</Text>
        <Text style={[styles.value, { color: colors.text }]}>{current}</Text>
      </View>
      <View pointerEvents={saving ? 'none' : 'auto'}>
        <Slider
          accessibilityLabel={label}
          accessibilityValue={{ min: 0, max: 100, now: current }}
          accessibilityState={{ disabled: disabled || saving }}
          minimumValue={0}
          maximumValue={100}
          step={1}
          value={current}
          disabled={disabled}
          minimumTrackTintColor={colors.tint}
          maximumTrackTintColor={colors.separator}
          thumbTintColor={colors.tint}
          style={styles.slider}
          onValueChange={(next) => {
            if (!disabled && !saving) {
              setDraft(Math.round(next));
            }
          }}
          onSlidingComplete={(next) => {
            if (disabled || saving) {
              setDraft(null);
              return;
            }
            void onCommit(Math.round(next))
              .catch(() => {})
              .finally(() => setDraft(null));
          }}
        />
      </View>
      <View style={styles.sliderLabels}>
        <Text style={[styles.hint, { color: colors.muted }]}>{minLabel}</Text>
        <Text style={[styles.hint, { color: colors.muted }]}>{maxLabel}</Text>
      </View>
    </View>
  );
}

export function PlayerBackgroundSettings() {
  const colors = useColors();
  const state = usePlayerBackgroundPreferences();
  const load = state.load;
  const reducedMotion = useReducedMotion();
  const hideArtwork = useDisplayPreferences((store) => store.hideArtwork);
  const customColor = useAppearancePreferences((store) => store.preferences.playerBackground);
  const storeColors = usePlayerBackgroundStore((store) => store.colors);
  const storeAmbient = usePlayerBackgroundStore((store) => store.ambient);
  const storeArtworkUri = usePlayerBackgroundStore((store) => store.artworkUri);
  const [previewWidth, setPreviewWidth] = useState(320);

  useEffect(() => {
    void load();
  }, [load]);

  const disabled = !state.ready || state.loading || state.loadError;
  const preferences = state.preferences;

  const previewAmbient = useMemo(() => {
    if (customColor) {
      return customAmbientPalette(customColor);
    }
    return storeAmbient;
  }, [customColor, storeAmbient]);

  const previewArtworkUri = customColor || hideArtwork ? null : storeArtworkUri;
  const previewColors = customColor ? previewAmbient.gradient : storeColors;

  const handleModeSelect = (mode: PlayerBackgroundMode) => {
    if (disabled || state.saving || preferences.mode === mode) {
      return;
    }
    void state.setMode(mode).catch(() => {});
  };

  return (
    <View>
      <View style={styles.body}>
        <View
          onLayout={(event) => {
            const nextWidth = Math.round(event.nativeEvent.layout.width);
            if (nextWidth > 0 && Math.abs(nextWidth - previewWidth) > 2) {
              setPreviewWidth(nextWidth);
            }
          }}
          style={[styles.preview, { borderColor: colors.separator }]}
        >
          {preferences.mode === 'default' ? (
            <LinearGradient
              colors={previewColors}
              locations={[0, 0.5, 1]}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              style={StyleSheet.absoluteFill}
            />
          ) : (
            <AmbientBackgroundLayer
              ambient={previewAmbient}
              artworkUri={previewArtworkUri}
              brightness={preferences.brightness}
              intensity={preferences.intensity}
              blurStrength={preferences.blurStrength}
              split={previewWidth >= 420}
              width={previewWidth}
              height={112}
              animateMotion={preferences.mode === 'dynamic' && !reducedMotion}
            />
          )}
          <View style={styles.previewOverlay}>
            <Text style={styles.previewTitle}>재생 화면 미리보기</Text>
            <Text style={styles.previewSub}>가사 및 재생 컨트롤 대비 확인</Text>
          </View>
        </View>

        <View
          accessibilityRole="radiogroup"
          accessibilityLabel="재생 화면 배경 모드"
          style={styles.choices}
        >
          {PLAYER_BACKGROUND_MODES.map((mode) => {
            const selected = preferences.mode === mode;
            return (
              <Pressable
                key={mode}
                accessibilityRole="radio"
                accessibilityLabel={`${PLAYER_BACKGROUND_MODE_LABELS[mode]} 배경 모드`}
                accessibilityState={{ checked: selected, disabled }}
                disabled={disabled}
                onPress={() => handleModeSelect(mode)}
                style={[
                  styles.choice,
                  {
                    backgroundColor: selected ? colors.tint : colors.background,
                    borderColor: selected ? colors.tint : colors.separator,
                    opacity: disabled ? 0.5 : 1,
                  },
                ]}
              >
                <Text
                  style={{
                    color: selected ? 'white' : colors.text,
                    fontWeight: '700',
                  }}
                >
                  {PLAYER_BACKGROUND_MODE_LABELS[mode]}
                </Text>
              </Pressable>
            );
          })}
        </View>

        {customColor && (
          <Text style={[styles.hint, { color: colors.muted }]}>
            색상 설정에서 지정한 재생 화면 배경색이 적용 중입니다.
          </Text>
        )}
        {hideArtwork && !customColor && (
          <Text style={[styles.hint, { color: colors.muted }]}>
            앨범아트 숨기기가 켜져 있어 기본 팔레트 기반 배경만 표시합니다.
          </Text>
        )}
        {preferences.mode === 'dynamic' && reducedMotion && (
          <Text style={[styles.hint, { color: colors.muted }]}>
            시스템 동작 줄이기 설정이 켜져 있어 정적 앰비언트로 표시합니다.
          </Text>
        )}
      </View>

      {preferences.mode !== 'default' && (
        <>
          <BackgroundSliderRow
            label="배경 밝기"
            value={preferences.brightness}
            disabled={disabled}
            saving={state.saving}
            minLabel="어둡게"
            maxLabel="밝게"
            onCommit={(next) => state.setBrightness(next)}
          />
          <BackgroundSliderRow
            label="색상 강도"
            value={preferences.intensity}
            disabled={disabled}
            saving={state.saving}
            minLabel="은은하게"
            maxLabel="풍부하게"
            onCommit={(next) => state.setIntensity(next)}
          />
          <BackgroundSliderRow
            label="색상 확산"
            value={preferences.blurStrength}
            disabled={disabled}
            saving={state.saving}
            minLabel="선명하게"
            maxLabel="부드럽게"
            onCommit={(next) => state.setBlurStrength(next)}
          />
        </>
      )}

      {preferences.mode === 'dynamic' && (
        <View
          style={[
            settingsMenuStyles.row,
            styles.toggleRow,
            { borderTopColor: colors.separator },
          ]}
        >
          <View style={styles.copy}>
            <Text style={[styles.title, { color: colors.text }]}>
              저전력 모드에서 움직임 중단
            </Text>
            <Text style={[styles.hint, { color: colors.muted }]}>
              기기 저전력 모드가 감지되면 정적 앰비언트 배경으로 전환합니다.
            </Text>
          </View>
          <AnimatedSwitch
            accessibilityLabel="저전력 모드에서 배경 움직임 중단"
            value={preferences.pauseOnLowPower}
            disabled={disabled}
            busy={state.saving}
            onValueChange={(enabled) => {
              void state.setPauseOnLowPower(enabled).catch(() => {});
            }}
            trackColor={{ false: colors.separator, true: colors.tint }}
          />
        </View>
      )}

      {state.loading && <ActivityIndicator color={colors.tint} style={styles.feedback} />}
      {state.error && (
        <View style={styles.feedback}>
          <Text accessibilityRole="alert" style={{ color: colors.tint }}>
            {state.error}
          </Text>
          {state.loadError && (
            <Pressable
              accessibilityRole="button"
              disabled={state.loading || state.saving}
              onPress={() => void load(true)}
              style={styles.retry}
            >
              <Text style={{ color: colors.tint }}>배경 설정 다시 불러오기</Text>
            </Pressable>
          )}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  body: { padding: 15, gap: 12 },
  preview: {
    height: 112,
    borderRadius: 12,
    borderWidth: 1,
    overflow: 'hidden',
    justifyContent: 'flex-end',
  },
  previewOverlay: {
    padding: 14,
    gap: 4,
  },
  previewTitle: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '700',
  },
  previewSub: {
    color: 'rgba(255,255,255,0.72)',
    fontSize: 12,
  },
  choices: { flexDirection: 'row', gap: 8 },
  choice: {
    flex: 1,
    minHeight: 38,
    borderRadius: 19,
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  copy: { flex: 1 },
  title: { fontSize: 15, fontWeight: '600' },
  hint: { fontSize: 12, lineHeight: 18 },
  sliderSection: {
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 14,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  sliderHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  sliderLabels: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  value: { fontSize: 14, fontWeight: '600', fontVariant: ['tabular-nums'] },
  slider: { height: 42, width: '100%' },
  toggleRow: {
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  feedback: { padding: 15 },
  retry: { minHeight: 44, justifyContent: 'center' },
});
