import { Platform } from 'react-native';
import { requireOptionalNativeModule } from 'expo';
import type { ImageColorsResult } from 'react-native-image-colors';
import { cloudRequest } from '@/services/cloud-music/request';
import { resolveArtworkUri } from '@/services/artwork/source';
import {
  EXTRACTION_FALLBACK,
  gradientFromImageColors,
  ambientFromImageColors,
  type AmbientPalette,
  type GradientColors,
} from '@/features/playback/artwork-colors';

type ImageColorsModule = {
  getColors: (
    uri: string,
    config: { fallback: string; quality: 'low'; pixelSpacing: number },
  ) => Promise<ImageColorsResult>;
};
// Memory only: remote artwork URLs can contain account/session credentials.
type Background = { colors: GradientColors; ambient: AmbientPalette; artworkUri: string };
const cache = new Map<string, Background | null>();
const pending = new Map<string, Promise<Background | null>>();
export function clearArtworkBackgrounds() {
  cache.clear();
  pending.clear();
}
export function cachedBackground(uri: string) {
  return cache.get(uri);
}
export function cachedArtworkColors(uri: string): GradientColors | null | undefined {
  const result = cache.get(uri);
  return result ? result.colors : result;
}
function extractColors(uri: string) {
  return cloudRequest(
    '앨범아트 색상',
    async (requestSignal) => {
      const module =
        Platform.OS === 'web'
          ? await import('react-native-image-colors')
          : requireOptionalNativeModule<ImageColorsModule>('ImageColors');
      if (!module || requestSignal.aborted) {
        return null;
      }
      const artworkUri = await resolveArtworkUri(uri);
      const result = await module.getColors(artworkUri, {
        fallback: EXTRACTION_FALLBACK,
        quality: 'low',
        pixelSpacing: 10,
      });
      return {
        colors: gradientFromImageColors(result),
        ambient: ambientFromImageColors(result),
        artworkUri,
      };
    },
    undefined,
    undefined,
    8000,
  );
}
export function readBackground(uri: string) {
  const cached = cache.get(uri);
  if (cached !== undefined) {
    return Promise.resolve(cached);
  }
  let work = pending.get(uri);
  if (!work) {
    work = extractColors(uri);
    pending.set(uri, work);
    // A canceled screen stops waiting; a shared extraction can still warm the cache.
    void work
      .then(
        (colors) => {
          if (pending.get(uri) !== work) {
            return;
          }
          if (cache.size >= 24) {
            cache.delete(cache.keys().next().value!);
          }
          cache.set(uri, colors);
        },
        () => {},
      )
      .finally(() => {
        if (pending.get(uri) === work) {
          pending.delete(uri);
        }
      });
  }
  return work;
}
export function readArtworkColors(
  uri: string,
  signal: AbortSignal,
): Promise<GradientColors | null> {
  return cloudRequest(
    '앨범아트 색상',
    async () => (await readBackground(uri))?.colors ?? null,
    signal,
    undefined,
    8000,
  );
}
