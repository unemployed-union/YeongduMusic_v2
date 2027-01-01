import { create } from 'zustand';
import { AppState } from 'react-native';
import { useDisplayPreferences } from './display-preferences';
import {
  cachedBackground,
  clearArtworkBackgrounds,
  readBackground,
} from '@/services/artwork/palette';
import type { Song } from '@/types/music';
import {
  createAmbientPalette,
  DEFAULT_AMBIENT_PALETTE,
  DEFAULT_PLAYER_COLORS,
  type AmbientPalette,
  type GradientColors,
} from '@/features/playback/artwork-colors';

export type ResolvedBackground = {
  colors: GradientColors;
  ambient: AmbientPalette;
  artworkUri: string | null;
};

type BackgroundState = {
  colors: GradientColors;
  ambient: AmbientPalette;
  artworkUri: string | null;
  artworkKey: string | null;
  selectArtwork: (song: Song, options?: { immediate?: boolean }) => void;
  reset: () => void;
};

const DEFAULT_RESOLVED: ResolvedBackground = {
  colors: DEFAULT_PLAYER_COLORS,
  ambient: DEFAULT_AMBIENT_PALETTE,
  artworkUri: null,
};

let selectedSong: Song | null = null;
let selection = 0;
let delay: ReturnType<typeof setTimeout> | undefined;

export const usePlayerBackgroundStore = create<BackgroundState>((set, get) => ({
  colors: DEFAULT_PLAYER_COLORS,
  ambient: DEFAULT_AMBIENT_PALETTE,
  artworkUri: null,
  artworkKey: null,
  selectArtwork: (song, { immediate = false } = {}) => {
    selectedSong = song;
    if (AppState.currentState === 'background' || AppState.currentState === 'inactive') {
      return;
    }
    if (useDisplayPreferences.getState().hideArtwork) {
      return;
    }
    const uri = song.artworkUrl;
    const fallbackAmbient = song.palette
      ? createAmbientPalette(song.palette[0], song.palette[1])
      : DEFAULT_AMBIENT_PALETTE;
    const fallback: ResolvedBackground = {
      colors: fallbackAmbient.gradient,
      ambient: fallbackAmbient,
      artworkUri: null,
    };
    const key = uri ?? JSON.stringify([song.id, song.palette ?? null]);
    if (get().artworkKey === key && (!immediate || delay === undefined)) {
      return;
    }
    const selected = ++selection;
    clearTimeout(delay);
    delay = undefined;
    const cached = uri ? cachedBackground(uri) : fallback;
    // Do not flash a default color or swap artworkUri ahead of its palette.
    if (cached) {
      set({
        artworkKey: key,
        colors: cached.ambient.gradient,
        ambient: cached.ambient,
        artworkUri: cached.artworkUri,
      });
      return;
    }
    set({ artworkKey: key });
    if (!uri) {
      return;
    }
    const prepare = () => {
      delay = undefined;
      void readBackground(uri).then(
        (result) => {
          const resolved = result ?? fallback;
          if (selection === selected && get().artworkKey === key) {
            set({
              colors: resolved.ambient.gradient,
              ambient: resolved.ambient,
              artworkUri: resolved.artworkUri,
            });
          }
        },
        () => {
          if (selection === selected && get().artworkKey === key) {
            set({
              colors: fallback.colors,
              ambient: fallback.ambient,
              artworkUri: null,
            });
          }
        },
      );
    };
    // Opening the player should not wait for the rapid-track-change debounce.
    if (immediate) {
      prepare();
    } else {
      delay = setTimeout(prepare, 120);
    }
  },
  reset: () => {
    selectedSong = null;
    selection++;
    clearTimeout(delay);
    delay = undefined;
    clearArtworkBackgrounds();
    set({
      artworkKey: null,
      colors: DEFAULT_RESOLVED.colors,
      ambient: DEFAULT_RESOLVED.ambient,
      artworkUri: DEFAULT_RESOLVED.artworkUri,
    });
  },
}));

AppState.addEventListener('change', (state) => {
  if (state !== 'active') {
    selection++;
    clearTimeout(delay);
    delay = undefined;
  } else if (selectedSong) {
    // A canceled extraction may already have assigned its key; retry only the current track.
    usePlayerBackgroundStore.setState({ artworkKey: null });
    usePlayerBackgroundStore.getState().selectArtwork(selectedSong);
  }
});

useDisplayPreferences.subscribe((state, previous) => {
  if (state.hideArtwork === previous.hideArtwork) {
    return;
  }
  const song = selectedSong;
  usePlayerBackgroundStore.getState().reset();
  if (song) {
    usePlayerBackgroundStore.getState().selectArtwork(song);
  }
});
