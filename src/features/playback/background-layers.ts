import type { AmbientPalette, GradientColors } from './artwork-colors';

export type BackgroundLayerData = {
  colors: GradientColors;
  ambient?: AmbientPalette;
  artworkUri?: string | null;
};

export type BackgroundLayer = BackgroundLayerData & {
  id: number;
  animate: boolean;
};

export type BackgroundAction =
  | {
      type: 'target';
      colors: GradientColors;
      ambient?: AmbientPalette;
      artworkUri?: string | null;
    }
  | { type: 'complete'; id: number }
  | {
      type: 'restore';
      colors: GradientColors;
      ambient?: AmbientPalette;
      artworkUri?: string | null;
    };

export function sameGradient(a: GradientColors, b: GradientColors): boolean {
  return a.every((color, index) => color === b[index]);
}

function sameAmbient(a?: AmbientPalette, b?: AmbientPalette): boolean {
  if (a === b) {
    return true;
  }
  if (!a || !b) {
    return false;
  }
  if (a.isAchromatic !== b.isAchromatic) {
    return false;
  }
  return a.ambient.every((color, index) => color === b.ambient[index]);
}

export function sameBackgroundLayer(a: BackgroundLayerData, b: BackgroundLayerData): boolean {
  if (!sameGradient(a.colors, b.colors)) {
    return false;
  }
  if ((a.artworkUri ?? null) !== (b.artworkUri ?? null)) {
    return false;
  }
  return sameAmbient(a.ambient, b.ambient);
}

export function initialBackgroundLayers(
  colors: GradientColors,
  ambient?: AmbientPalette,
  artworkUri?: string | null,
): BackgroundLayer[] {
  return [{ id: 0, colors, ambient, artworkUri: artworkUri ?? null, animate: false }];
}

export function backgroundLayers(
  layers: BackgroundLayer[],
  action: BackgroundAction,
): BackgroundLayer[] {
  const latest = layers[layers.length - 1];
  if (action.type === 'restore') {
    // A fresh opaque native layer also invalidates any pre-lock completion callback.
    return [
      {
        id: latest.id + 1,
        colors: action.colors,
        ambient: action.ambient,
        artworkUri: action.artworkUri ?? null,
        animate: false,
      },
    ];
  }
  if (action.type === 'complete') {
    // An old animation must never remove the newer layer. Prune only beneath an opaque top.
    return latest.id === action.id && latest.animate ? [{ ...latest, animate: false }] : layers;
  }
  if (sameBackgroundLayer(latest, action)) {
    return layers;
  }
  // Existing layers/opacity stay untouched: the new layer starts transparent on mount.
  return [
    ...layers,
    {
      id: latest.id + 1,
      colors: action.colors,
      ambient: action.ambient,
      artworkUri: action.artworkUri ?? null,
      animate: true,
    },
  ];
}
