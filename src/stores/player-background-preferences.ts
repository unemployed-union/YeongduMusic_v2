import { create } from 'zustand';
import {
  DEFAULT_PLAYER_BACKGROUND_PREFERENCES,
  DEFAULT_ALBUM_BACKGROUND,
  type AlbumBackgroundPreferences,
  parsePlayerBackgroundPreferences,
  type PlayerBackgroundMode,
  type PlayerBackgroundPreferences,
} from '@/features/settings/player-background-preferences';
import {
  createPreferencePersistence,
  type PreferenceStatus,
} from '@/services/preferences/persistence';

type State = PreferenceStatus & {
  preferences: PlayerBackgroundPreferences;
  load: (force?: boolean) => Promise<void>;
  updateAlbum: (change: Partial<AlbumBackgroundPreferences>) => Promise<void>;
  setMotion: (motion: number) => Promise<void>;
  setMode: (mode: PlayerBackgroundMode) => Promise<void>;
  setBrightness: (brightness: number) => Promise<void>;
  setIntensity: (intensity: number) => Promise<void>;
  setBlurStrength: (blurStrength: number) => Promise<void>;
  setPauseOnLowPower: (pauseOnLowPower: boolean) => Promise<void>;
  restore: (preferences: PlayerBackgroundPreferences) => Promise<void>;
};

export const usePlayerBackgroundPreferences = create<State>((set, get) => {
  const persistence = createPreferencePersistence<PlayerBackgroundPreferences>({
    key: 'yeongdumusic-player-background-v1',
    defaultValue: { ...DEFAULT_PLAYER_BACKGROUND_PREFERENCES },
    parse: parsePlayerBackgroundPreferences,
    getStatus: get,
    getValue: () => get().preferences,
    setStatus: (status) => set(status),
    setValue: (preferences, status) => set({ preferences, ...status }),
    messages: {
      load: '재생 화면 배경 설정을 불러오지 못했습니다. 다시 불러와 주세요.',
      save: '재생 화면 배경 설정을 저장하지 못했습니다. 다시 시도해 주세요.',
      blocked: '재생 화면 배경 설정을 먼저 다시 불러와 주세요.',
    },
  });

  function clampPercent(value: number): number {
    return Math.min(100, Math.max(0, Math.round(value)));
  }

  return {
    preferences: { ...DEFAULT_PLAYER_BACKGROUND_PREFERENCES },
    ...persistence.initial,
    load: persistence.load,
    updateAlbum: (change) =>
      persistence.save((current) => ({
        ...current,
        album: { ...(current.album ?? DEFAULT_ALBUM_BACKGROUND), ...change },
      })),
    setMotion: (motion) =>
      persistence.save((current) => ({ ...current, motion: clampPercent(motion) })),
    setMode: (mode) =>
      persistence.save((current) => ({
        ...current,
        mode,
      })),
    setBrightness: (brightness) =>
      persistence.save((current) => ({
        ...current,
        brightness: clampPercent(brightness),
      })),
    setIntensity: (intensity) =>
      persistence.save((current) => ({
        ...current,
        intensity: clampPercent(intensity),
      })),
    setBlurStrength: (blurStrength) =>
      persistence.save((current) => ({
        ...current,
        blurStrength: clampPercent(blurStrength),
      })),
    setPauseOnLowPower: (pauseOnLowPower) =>
      persistence.save((current) => ({
        ...current,
        pauseOnLowPower,
      })),
    restore: (value) => {
      const preferences = parsePlayerBackgroundPreferences(value);
      return persistence.save((current) => {
        if (current.album && !preferences.album) {
          return { ...preferences, album: current.album };
        }
        return preferences;
      });
    },
  };
});
