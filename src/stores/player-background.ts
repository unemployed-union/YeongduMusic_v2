import { create } from 'zustand';
import { AppState } from 'react-native';
import { useDisplayPreferences } from './display-preferences';
import { requireOptionalNativeModule } from 'expo';
import type { ImageColorsResult } from 'react-native-image-colors';
import { resolveArtworkUri } from '@/services/artwork/source';
import type { Song } from '@/types/music';
import {
  ambientFromImageColors,
  createAmbientPalette,
  DEFAULT_AMBIENT_PALETTE,
  DEFAULT_PLAYER_COLORS,
  EXTRACTION_FALLBACK,
  type AmbientPalette,
  type GradientColors,
} from '@/features/playback/artwork-colors';

type ImageColorsModule = {
  getColors: (
    uri: string,
    config: { fallback: string; quality: 'low'; pixelSpacing: number },
  ) => Promise<ImageColorsResult>;
};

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

// Memory only, shared across player mounts. URLs may contain a NAS session token.
const cache = new Map<string, ResolvedBackground>();
const pending = new Map<string, Promise<ResolvedBackground>>();
let selectedSong: Song | null = null;
let selection = 0;
let epoch = 0;
let delay: ReturnType<typeof setTimeout> | undefined;

function extractBackground(
  uri: string,
  fallback: ResolvedBackground,
): Promise<ResolvedBackground> {
  const existing = pending.get(uri);
  if (existing) {
    return existing;
  }
  const requestEpoch = epoch;
  const request = new Promise<ResolvedBackground>((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error('Artwork color extraction timed out')), 8000);
    void Promise.resolve()
      .then(async () => {
        const module = requireOptionalNativeModule<ImageColorsModule>('ImageColors');
        if (!module) {
          return fallback;
        }
        const resolvedUri = await resolveArtworkUri(uri);
        const result = await module.getColors(resolvedUri, {
          fallback: EXTRACTION_FALLBACK,
          quality: 'low',
          pixelSpacing: 10,
        });
        const ambient = ambientFromImageColors(result);
        return {
          colors: ambient.gradient,
          ambient,
          artworkUri: resolvedUri,
        };
      })
      .then(resolve, reject)
      .finally(() => clearTimeout(timeout));
  });
  pending.set(uri, request);
  // Download completion belongs to the playback session, even if the screen is closed.
  void request
    .then(
      (resolved) => {
        if (epoch !== requestEpoch) {
          return;
        }
        if (cache.size >= 24) {
          const oldest = cache.keys().next().value;
          if (oldest) {
            cache.delete(oldest);
          }
        }
        cache.set(uri, resolved);
      },
      () => {},
    )
    .finally(() => {
      if (pending.get(uri) === request) {
        pending.delete(uri);
      }
    });
  return request;
}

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
    const cached = uri ? cache.get(uri) : fallback;
    // Do not flash a default color or swap artworkUri ahead of its palette.
    if (cached) {
      set({
        artworkKey: key,
        colors: cached.colors,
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
      void extractBackground(uri, fallback).then(
        (resolved) => {
          if (selection === selected && get().artworkKey === key) {
            set({
              colors: resolved.colors,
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
    epoch++;
    clearTimeout(delay);
    delay = undefined;
    cache.clear();
    pending.clear();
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
