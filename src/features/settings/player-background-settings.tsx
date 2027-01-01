import { useMemo, useState } from 'react';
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
import { useBackgroundSettings } from './use-background-settings';
import { useColors } from '@/theme/tokens';
import { BACKGROUND_LABELS, type BackgroundMode } from './player-background-preferences';
import { settingsMenuStyles } from './settings-menu-layout';

function BackgroundSliderRow({
  label,
  value,
  disabled,
  saving,
  minLabel,
  maxLabel,
  onDraft,
  onCommit,
}: {
  label: string;
  value: number;
  disabled: boolean;
  saving: boolean;
  minLabel: string;
  maxLabel: string;
  onDraft: (next: number) => void;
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
              onDraft(next);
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

export function PlayerBackgroundSettings({ album = false }: { album?: boolean }) {
  const colors = useColors();
  const { state, load, preferences, linked, modes, setMode, setPause, slider, preview } =
    useBackgroundSettings(album);
  const reducedMotion = useReducedMotion();
  const hideArtwork = useDisplayPreferences((store) => store.hideArtwork);
  const customColor = useAppearancePreferences((store) =>
    album ? null : store.preferences.playerBackground,
  );
  const storeColors = usePlayerBackgroundStore((store) => store.colors);
  const storeAmbient = usePlayerBackgroundStore((store) => store.ambient);
  const storeArtworkUri = usePlayerBackgroundStore((store) => store.artworkUri);
  const [previewWidth, setPreviewWidth] = useState(320);

  const disabled = !state.ready || state.loading || state.loadError;

  const previewAmbient = useMemo(() => {
    if (customColor) {
      return customAmbientPalette(customColor);
    }
    return storeAmbient;
  }, [customColor, storeAmbient]);

  const previewArtworkUri =
    !customColor && !hideArtwork && storeArtworkUri?.startsWith('file:') ? storeArtworkUri : null;
  const previewColors = customColor ? previewAmbient.gradient : storeColors;

  const handleModeSelect = (mode: BackgroundMode) => {
    if (disabled || state.saving || preferences.mode === mode) {
      return;
    }
    void setMode(mode).catch(() => {});
  };

  return (
    <View>
      <View style={styles.body}>
        {album && (
          <View style={settingsMenuStyles.row}>
            <Text style={[styles.title, styles.copy, { color: colors.text }]}>
              재생 화면 배경 설정과 동일하게 적용
            </Text>
            <AnimatedSwitch
              accessibilityLabel="재생 화면 배경 설정과 동일하게 적용"
              value={linked}
              disabled={disabled || state.saving}
              onValueChange={(value) => void state.updateAlbum({ linked: value }).catch(() => {})}
            />
          </View>
        )}
        <View
          onLayout={(event) => {
            const nextWidth = Math.round(event.nativeEvent.layout.width);
            if (nextWidth > 0 && Math.abs(nextWidth - previewWidth) > 2) {
              setPreviewWidth(nextWidth);
            }
          }}
          style={[styles.preview, { borderColor: colors.separator }]}
        >
          {preferences.mode === 'solid' && (
            <View style={[StyleSheet.absoluteFill, { backgroundColor: colors.background }]} />
          )}
          {preferences.mode !== 'solid' &&
            (preferences.mode === 'default' ? (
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
                brightness={preview.brightness}
                intensity={preview.intensity}
                blurStrength={preferences.blurStrength}
                split={previewWidth >= 420}
                width={previewWidth}
                height={112}
                animateMotion={false}
                blurOnly={preferences.mode === 'blur'}
              />
            ))}
          {album && preferences.mode !== 'solid' && (
            <LinearGradient
              colors={[colors.background + '00', colors.background + 'ED']}
              style={StyleSheet.absoluteFill}
            />
          )}
          <View style={styles.previewOverlay}>
            <Text style={[styles.previewTitle, album && { color: colors.text }]}>
              {album ? '앨범 화면 미리보기' : '재생 화면 미리보기'}
            </Text>
            <Text style={[styles.previewSub, album && { color: colors.text }]}>
              {album ? '01    수록곡 제목' : '가사 및 재생 컨트롤 대비 확인'}
            </Text>
          </View>
        </View>

        {!linked && (
          <View
            accessibilityRole="radiogroup"
            accessibilityLabel={album ? '앨범 화면 배경 모드' : '재생 화면 배경 모드'}
            style={styles.choices}
          >
            {modes.map((mode) => {
              const selected = preferences.mode === mode;
              return (
                <Pressable
                  key={mode}
                  accessibilityRole="radio"
                  accessibilityLabel={`${BACKGROUND_LABELS[mode]} 배경 모드`}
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
                    {BACKGROUND_LABELS[mode]}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        )}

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

      {!linked && preferences.mode !== 'default' && preferences.mode !== 'solid' && (
        <>
          <BackgroundSliderRow
            label="배경 밝기"
            {...slider('brightness')}
            disabled={disabled}
            saving={state.saving}
            minLabel="어둡게"
            maxLabel="밝게"
          />
          <BackgroundSliderRow
            label="색상 강도"
            {...slider('intensity')}
            disabled={disabled}
            saving={state.saving}
            minLabel="은은하게"
            maxLabel="풍부하게"
          />
          <BackgroundSliderRow
            label={preferences.mode === 'blur' ? '블러 강도' : '색상 확산'}
            {...slider('blurStrength')}
            disabled={disabled}
            saving={state.saving}
            minLabel="선명하게"
            maxLabel="부드럽게"
          />
        </>
      )}

      {!linked && preferences.mode === 'dynamic' && (
        <BackgroundSliderRow
          label="배경 움직임"
          {...slider('motion')}
          minLabel="정지"
          maxLabel="빠르게"
          disabled={disabled}
          saving={state.saving}
        />
      )}
      {!linked && preferences.mode === 'dynamic' && preferences.motion !== 0 && (
        <View
          style={[settingsMenuStyles.row, styles.toggleRow, { borderTopColor: colors.separator }]}
        >
          <View style={styles.copy}>
            <Text style={[styles.title, { color: colors.text }]}>저전력 모드에서 움직임 중단</Text>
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
              void setPause(enabled).catch(() => {});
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
  choices: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  choice: {
    flexGrow: 1,
    minHeight: 42,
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
