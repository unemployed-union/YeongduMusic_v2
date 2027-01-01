import { useEffect, useState } from 'react';
import { usePlayerBackgroundPreferences } from '@/stores/player-background-preferences';
import {
  albumBackground,
  ALBUM_BACKGROUND_MODES,
  PLAYER_BACKGROUND_MODES,
  isPlayerBackgroundMode,
  type BackgroundMode,
  type BackgroundOptions,
} from './player-background-preferences';

export function useBackgroundSettings(album: boolean) {
  const state = usePlayerBackgroundPreferences();
  const { load, updateAlbum } = state;
  useEffect(() => {
    void load();
  }, [load]);
  const linked = album && !!state.preferences.album?.linked;
  const preferences = album ? albumBackground(state.preferences) : state.preferences;
  const [draft, setDraft] = useState<Partial<BackgroundOptions>>({});
  const preview = { ...preferences, ...draft };
  const modes: readonly BackgroundMode[] = album ? ALBUM_BACKGROUND_MODES : PLAYER_BACKGROUND_MODES;
  function setMode(mode: BackgroundMode) {
    if (album) {
      return updateAlbum({ mode });
    }
    if (isPlayerBackgroundMode(mode)) {
      return state.setMode(mode);
    }
    return Promise.resolve();
  }
  function slider(key: 'brightness' | 'intensity' | 'blurStrength' | 'motion') {
    const save = {
      motion: state.setMotion,
      brightness: state.setBrightness,
      intensity: state.setIntensity,
      blurStrength: state.setBlurStrength,
    }[key];
    return {
      value: preferences[key] ?? 50,
      onDraft: (value: number) => setDraft({ [key]: Math.round(value) }),
      onCommit: (next: number) =>
        (album ? updateAlbum({ [key]: next }) : save(next)).finally(() => setDraft({})),
    };
  }
  function setPause(enabled: boolean) {
    return album ? updateAlbum({ pauseOnLowPower: enabled }) : state.setPauseOnLowPower(enabled);
  }
  return { state, load, linked, preferences, preview, modes, setMode, setPause, slider };
}
