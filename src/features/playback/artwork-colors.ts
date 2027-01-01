import type { ImageColorsResult } from 'react-native-image-colors';

export type GradientColors = readonly [string, string, string];
/** Ordered tonal roles: [baseDeep, primary, secondary, accent, glow]. */
export type AmbientColors = readonly [string, string, string, string, string];

export type AmbientPalette = {
  gradient: GradientColors;
  ambient: AmbientColors;
  sourceLuminance: number;
  maxSaturation: number;
  isAchromatic: boolean;
};

export type AmbientTuneOptions = {
  brightness: number;
  intensity: number;
  blurStrength: number;
};

export type TunedAmbientColors = {
  baseTop: string;
  baseMid: string;
  baseDeep: string;
  washPrimary: string;
  washSecondary: string;
  washAccent: string;
  washGlow: string;
  cloudPrimaryOpacity: number;
  cloudSecondaryOpacity: number;
  primaryBlurAndroid: number;
  secondaryBlurAndroid: number;
  primaryBlurIos: number;
  secondaryBlurIos: number;
  scrimColor: string;
  scrimTopAlpha: number;
  scrimMidAlpha: number;
  scrimBottomAlpha: number;
  lyricsScrimAlpha: number;
};

export const DEFAULT_PLAYER_COLORS: GradientColors = ['#663E66', '#283353', '#13141D'];
export const DEFAULT_AMBIENT_COLORS: AmbientColors = [
  '#11121B',
  '#663E66',
  '#283353',
  '#4A3864',
  '#7D5177',
];
export const DEFAULT_AMBIENT_PALETTE: AmbientPalette = {
  gradient: DEFAULT_PLAYER_COLORS,
  ambient: DEFAULT_AMBIENT_COLORS,
  sourceLuminance: 0.16,
  maxSaturation: 0.35,
  isAchromatic: false,
};
export const EXTRACTION_FALLBACK = '#010203';

type RGB = [number, number, number];
type HSL = [number, number, number];

function clamp(value: number, min: number, max: number): number {
  if (value < min) {
    return min;
  }
  if (value > max) {
    return max;
  }
  return value;
}

function channels(color: string): RGB {
  const hexValue = color.slice(1);
  return [
    parseInt(hexValue.slice(0, 2), 16),
    parseInt(hexValue.slice(2, 4), 16),
    parseInt(hexValue.slice(4, 6), 16),
  ];
}

function hex(rgb: readonly number[]): string {
  return (
    '#' +
    rgb
      .map((value) =>
        Math.round(clamp(value, 0, 255))
          .toString(16)
          .padStart(2, '0'),
      )
      .join('')
  );
}

function valid(color: string | undefined): color is string {
  return !!color && /^#[0-9a-f]{6}$/i.test(color) && color.toLowerCase() !== EXTRACTION_FALLBACK;
}

function relativeLuminance(rgb: readonly number[]): number {
  return rgb.reduce((sum, value, index) => {
    const channel = value / 255;
    const linear = channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
    return sum + linear * [0.2126, 0.7152, 0.0722][index];
  }, 0);
}

function colorDistance(a: RGB, b: RGB): number {
  const dr = a[0] - b[0];
  const dg = a[1] - b[1];
  const db = a[2] - b[2];
  return Math.sqrt(dr * dr + dg * dg + db * db);
}

function rgbToHsl(rgb: RGB): HSL {
  const r = rgb[0] / 255;
  const g = rgb[1] / 255;
  const b = rgb[2] / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const delta = max - min;
  const l = (max + min) / 2;

  if (delta === 0) {
    return [0, 0, l];
  }

  const s = l > 0.5 ? delta / (2 - max - min) : delta / (max + min);
  let h = 0;
  if (max === r) {
    h = (g - b) / delta + (g < b ? 6 : 0);
  } else if (max === g) {
    h = (b - r) / delta + 2;
  } else {
    h = (r - g) / delta + 4;
  }

  return [h * 60, s, l];
}

function hueToRgb(p: number, q: number, tInput: number): number {
  let t = tInput;
  if (t < 0) {
    t += 1;
  }
  if (t > 1) {
    t -= 1;
  }
  if (t < 1 / 6) {
    return p + (q - p) * 6 * t;
  }
  if (t < 1 / 2) {
    return q;
  }
  if (t < 2 / 3) {
    return p + (q - p) * (2 / 3 - t) * 6;
  }
  return p;
}

function hslToRgb(hsl: HSL): RGB {
  const h = ((hsl[0] % 360) + 360) % 360;
  const s = clamp(hsl[1], 0, 1);
  const l = clamp(hsl[2], 0, 1);

  if (s === 0) {
    const gray = l * 255;
    return [gray, gray, gray];
  }

  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  const hn = h / 360;

  return [
    hueToRgb(p, q, hn + 1 / 3) * 255,
    hueToRgb(p, q, hn) * 255,
    hueToRgb(p, q, hn - 1 / 3) * 255,
  ];
}

function mix(from: string, to: string, progress: number): string {
  const a = channels(from);
  const b = channels(to);
  const clamped = clamp(progress, 0, 1);
  return hex([
    a[0] + (b[0] - a[0]) * clamped,
    a[1] + (b[1] - a[1]) * clamped,
    a[2] + (b[2] - a[2]) * clamped,
  ]);
}

export function withAlpha(hexColor: string, alpha: number): string {
  const safe = valid(hexColor) ? hexColor : '#101118';
  const [r, g, b] = channels(safe);
  const clamped = Math.round(clamp(alpha, 0, 1) * 1000) / 1000;
  return `rgba(${r}, ${g}, ${b}, ${clamped})`;
}

function boundLuminance(rgb: RGB, maxLuminance: number): RGB {
  let current: RGB = [rgb[0], rgb[1], rgb[2]];
  let guard = 0;
  while (relativeLuminance(current) > maxLuminance && guard < 48) {
    current = [current[0] * 0.92, current[1] * 0.92, current[2] * 0.92];
    guard += 1;
  }
  return current;
}

function darkTone(color: string, amount: number): string {
  const mixed = channels(mix('#101118', color, amount));
  return hex(boundLuminance(mixed, 0.14));
}

function shapeRoleColor(
  rawColor: string,
  options: {
    targetLightnessMin: number;
    targetLightnessMax: number;
    maxSaturation: number;
    minSaturation?: number;
    hueShift?: number;
    forceAchromatic?: boolean;
  },
): string {
  const hsl = rgbToHsl(channels(rawColor));
  const hue = (hsl[0] + (options.hueShift ?? 0) + 360) % 360;
  let saturation: number;
  if (options.forceAchromatic) {
    saturation = 0;
  } else {
    saturation = clamp(hsl[1], options.minSaturation ?? 0, options.maxSaturation);
  }
  const lightness = clamp(hsl[2], options.targetLightnessMin, options.targetLightnessMax);
  return hex(hslToRgb([hue, saturation, lightness]));
}

function deduplicateSwatches(rawCandidates: readonly (string | undefined)[]): string[] {
  const unique: string[] = [];
  const uniqueRgb: RGB[] = [];

  for (const candidate of rawCandidates) {
    if (!valid(candidate)) {
      continue;
    }
    const rgb = channels(candidate);
    const isDuplicate = uniqueRgb.some((existing) => colorDistance(existing, rgb) < 36);
    if (!isDuplicate) {
      unique.push(candidate.toLowerCase());
      uniqueRgb.push(rgb);
    }
  }

  return unique;
}

function buildAmbientPaletteFromSwatches(
  primaryRaw: string,
  rawCandidates: readonly (string | undefined)[],
): AmbientPalette {
  const candidates = deduplicateSwatches([primaryRaw, ...rawCandidates]);
  if (candidates.length === 0) {
    return DEFAULT_AMBIENT_PALETTE;
  }

  const swatches = candidates.map((color) => {
    const rgb = channels(color);
    return {
      color,
      rgb,
      hsl: rgbToHsl(rgb),
      lum: relativeLuminance(rgb),
    };
  });

  const primarySwatch = swatches[0];
  const maxSaturation = swatches.reduce((best, item) => Math.max(best, item.hsl[1]), 0);
  const strongestChromatic = swatches.reduce((best, item) => {
    if (item.hsl[1] > best.hsl[1]) {
      return item;
    }
    return best;
  }, primarySwatch);
  const avgLum = swatches.reduce((sum, item) => sum + item.lum, 0) / swatches.length;

  // Treat near-grayscale artwork strictly as achromatic so we never invent artificial hues.
  const isAchromatic =
    primarySwatch.hsl[1] < 0.08 &&
    maxSaturation < 0.14 &&
    (swatches[1]?.hsl[1] ?? 0) < 0.08;

  if (isAchromatic) {
    const baseDeep = shapeRoleColor(primarySwatch.color, {
      targetLightnessMin: 0.05,
      targetLightnessMax: 0.085,
      maxSaturation: 0,
      forceAchromatic: true,
    });
    const primary = shapeRoleColor(primarySwatch.color, {
      targetLightnessMin: 0.16,
      targetLightnessMax: 0.28,
      maxSaturation: 0,
      forceAchromatic: true,
    });
    const secondary = shapeRoleColor(swatches[1]?.color ?? primarySwatch.color, {
      targetLightnessMin: 0.12,
      targetLightnessMax: 0.24,
      maxSaturation: 0,
      forceAchromatic: true,
    });
    const accent = shapeRoleColor(swatches[2]?.color ?? secondary, {
      targetLightnessMin: 0.18,
      targetLightnessMax: 0.30,
      maxSaturation: 0,
      forceAchromatic: true,
    });
    const glow = shapeRoleColor(swatches[swatches.length - 1]?.color ?? primary, {
      targetLightnessMin: 0.26,
      targetLightnessMax: 0.38,
      maxSaturation: 0,
      forceAchromatic: true,
    });

    return {
      gradient: createArtworkGradient(primarySwatch.color, swatches[1]?.color ?? primarySwatch.color),
      ambient: [baseDeep, primary, secondary, accent, glow],
      sourceLuminance: avgLum,
      maxSaturation,
      isAchromatic: true,
    };
  }

  // Pick a distinct chromatic secondary swatch first; otherwise shift hue gently for depth.
  const primaryCandidate =
    primarySwatch.hsl[1] >= 0.08 ? primarySwatch : strongestChromatic;
  const distinctSecondary = swatches.find(
    (item) =>
      item.color !== primaryCandidate.color &&
      colorDistance(item.rgb, primaryCandidate.rgb) >= 48,
  );
  const distinctAccent = swatches.find(
    (item) =>
      item.color !== primaryCandidate.color &&
      item.color !== distinctSecondary?.color &&
      colorDistance(item.rgb, primaryCandidate.rgb) >= 42 &&
      (!distinctSecondary || colorDistance(item.rgb, distinctSecondary.rgb) >= 42),
  );
  const fallbackSecondary = distinctSecondary ?? swatches[1] ?? primaryCandidate;
  const fallbackAccent = distinctAccent ?? swatches[2] ?? fallbackSecondary;
  const isMonochromatic = !distinctSecondary && maxSaturation < 0.72;

  const baseDeep = shapeRoleColor(primaryCandidate.color, {
    targetLightnessMin: 0.055,
    targetLightnessMax: 0.10,
    maxSaturation: 0.42,
    minSaturation: 0.12,
  });
  const primary = shapeRoleColor(primaryCandidate.color, {
    targetLightnessMin: 0.22,
    targetLightnessMax: 0.40,
    maxSaturation: 0.72,
  });
  const secondary = shapeRoleColor(fallbackSecondary.color, {
    targetLightnessMin: 0.18,
    targetLightnessMax: 0.36,
    maxSaturation: 0.68,
    hueShift: distinctSecondary ? 0 : 12,
  });
  const accent = shapeRoleColor(fallbackAccent.color, {
    targetLightnessMin: 0.24,
    targetLightnessMax: 0.44,
    maxSaturation: 0.78,
    hueShift: distinctAccent || isMonochromatic ? -8 : 0,
  });
  const glowSource = strongestChromatic.hsl[1] >= 0.18 ? strongestChromatic : primaryCandidate;
  const glow = shapeRoleColor(glowSource.color, {
    targetLightnessMin: 0.32,
    targetLightnessMax: 0.50,
    maxSaturation: 0.76,
    hueShift: distinctSecondary ? 0 : 8,
  });

  return {
    gradient: createArtworkGradient(
      primarySwatch.color,
      valid(fallbackSecondary.color) ? fallbackSecondary.color : primarySwatch.color,
    ),
    ambient: [baseDeep, primary, secondary, accent, glow],
    sourceLuminance: avgLum,
    maxSaturation,
    isAchromatic: false,
  };
}

export function createArtworkGradient(primary: string, secondary: string): GradientColors {
  if (!valid(primary) || !valid(secondary)) {
    return DEFAULT_PLAYER_COLORS;
  }
  return [darkTone(primary, 0.64), darkTone(secondary, 0.46), darkTone(primary, 0.16)];
}

export function createAmbientPalette(primary: string, secondary: string): AmbientPalette {
  if (!valid(primary) || !valid(secondary)) {
    return DEFAULT_AMBIENT_PALETTE;
  }
  return buildAmbientPaletteFromSwatches(primary, [primary, secondary]);
}

export function customAmbientPalette(color: string): AmbientPalette {
  if (!valid(color)) {
    return DEFAULT_AMBIENT_PALETTE;
  }
  const hsl = rgbToHsl(channels(color));
  if (hsl[1] < 0.06) {
    return buildAmbientPaletteFromSwatches(color, [color]);
  }
  const baseDeep = shapeRoleColor(color, {
    targetLightnessMin: 0.05,
    targetLightnessMax: 0.09,
    maxSaturation: 0.40,
  });
  const primary = shapeRoleColor(color, {
    targetLightnessMin: 0.18,
    targetLightnessMax: 0.32,
    maxSaturation: 0.62,
  });
  const secondary = shapeRoleColor(color, {
    targetLightnessMin: 0.14,
    targetLightnessMax: 0.28,
    maxSaturation: 0.54,
    hueShift: 10,
  });
  const accent = shapeRoleColor(color, {
    targetLightnessMin: 0.22,
    targetLightnessMax: 0.36,
    maxSaturation: 0.62,
    hueShift: -10,
  });
  const glow = shapeRoleColor(color, {
    targetLightnessMin: 0.28,
    targetLightnessMax: 0.42,
    maxSaturation: 0.60,
  });
  const gradient: GradientColors = [
    mix('#0C0D12', color, 0.36),
    mix('#0C0D12', color, 0.23),
    '#0C0D12',
  ];
  return {
    gradient,
    ambient: [baseDeep, primary, secondary, accent, glow],
    sourceLuminance: relativeLuminance(channels(color)),
    maxSaturation: hsl[1],
    isAchromatic: false,
  };
}

export function gradientFromImageColors(result: ImageColorsResult): GradientColors {
  const primary = result.platform === 'ios' ? result.background : result.dominant;
  const secondary =
    result.platform === 'ios'
      ? [result.secondary, result.primary, primary].find(valid)
      : [result.vibrant, result.muted, primary].find(valid);
  return createArtworkGradient(valid(primary) ? primary : (secondary ?? ''), secondary ?? '');
}

export function ambientFromImageColors(result: ImageColorsResult): AmbientPalette {
  if (result.platform === 'ios') {
    const candidates = [result.background, result.primary, result.secondary, result.detail];
    const primary = candidates.find(valid);
    return primary ? buildAmbientPaletteFromSwatches(primary, candidates) : DEFAULT_AMBIENT_PALETTE;
  }

  if (result.platform === 'android') {
    const candidates = [
      result.dominant,
      result.vibrant,
      result.lightVibrant,
      result.darkVibrant,
      result.muted,
      result.darkMuted,
      result.average,
      result.lightMuted,
    ];
    const primary = candidates.find(valid);
    return primary ? buildAmbientPaletteFromSwatches(primary, candidates) : DEFAULT_AMBIENT_PALETTE;
  }

  const candidates = [
    result.dominant,
    result.vibrant,
    result.lightVibrant,
    result.darkVibrant,
    result.muted,
    result.darkMuted,
    result.lightMuted,
  ];
  const primary = candidates.find(valid);
  return primary ? buildAmbientPaletteFromSwatches(primary, candidates) : DEFAULT_AMBIENT_PALETTE;
}

function adjustTone(
  color: string,
  brightnessScale: number,
  saturationScale: number,
  isAchromatic: boolean,
  maxLuminance: number,
): string {
  const hsl = rgbToHsl(channels(color));
  const saturation = isAchromatic ? 0 : clamp(hsl[1] * saturationScale, 0, 0.85);
  const lightness = clamp(hsl[2] * brightnessScale, 0.04, 0.62);
  const rgb = boundLuminance(hslToRgb([hsl[0], saturation, lightness]), maxLuminance);
  return hex(rgb);
}

/**
 * Derive GPU-ready colors, blur radii, and adaptive readability scrims for a given
 * palette and user preference settings without crushing dark covers or washing out bright ones.
 */
export function tuneAmbientPalette(
  palette: AmbientPalette,
  options: AmbientTuneOptions,
): TunedAmbientColors {
  const brightnessNorm = clamp(options.brightness, 0, 100) / 100;
  const intensityNorm = clamp(options.intensity, 0, 100) / 100;
  const blurNorm = clamp(options.blurStrength, 0, 100) / 100;

  const brightnessScale = 0.62 + brightnessNorm * 0.72;
  const saturationScale = palette.isAchromatic ? 0 : 0.4 + intensityNorm * 0.88;
  const [rawDeep, rawPrimary, rawSecondary, rawAccent, rawGlow] = palette.ambient;

  const baseDeep = adjustTone(rawDeep, brightnessScale * 0.86, saturationScale, palette.isAchromatic, 0.07);
  const baseMid = adjustTone(rawSecondary, brightnessScale * 0.88, saturationScale, palette.isAchromatic, 0.14);
  const baseTop = adjustTone(rawPrimary, brightnessScale * 0.96, saturationScale, palette.isAchromatic, 0.18);

  const washPrimary = adjustTone(rawPrimary, brightnessScale, saturationScale * 1.05, palette.isAchromatic, 0.24);
  const washSecondary = adjustTone(rawSecondary, brightnessScale, saturationScale, palette.isAchromatic, 0.20);
  const washAccent = adjustTone(rawAccent, brightnessScale * 1.04, saturationScale * 1.08, palette.isAchromatic, 0.24);
  const washGlow = adjustTone(rawGlow, brightnessScale * 1.08, saturationScale * 1.05, palette.isAchromatic, 0.30);

  const cloudPrimaryOpacity = clamp(0.24 + intensityNorm * 0.34, 0.18, 0.62);
  const cloudSecondaryOpacity = clamp(0.18 + intensityNorm * 0.28, 0.14, 0.48);

  const primaryBlurAndroid = Math.round(28 + blurNorm * 52);
  const secondaryBlurAndroid = Math.round(40 + blurNorm * 54);
  const primaryBlurIos = Math.round(45 + blurNorm * 75);
  const secondaryBlurIos = Math.round(60 + blurNorm * 80);

  // Bright covers and higher brightness settings receive stronger tinted contrast protection.
  const brightCoverFactor = clamp((palette.sourceLuminance - 0.18) / 0.55, 0, 1);
  const brightBoost = brightCoverFactor * 0.22 + brightnessNorm * 0.08;
  const scrimColor = mix('#0A0B10', baseDeep, 0.25);

  return {
    baseTop,
    baseMid,
    baseDeep,
    washPrimary,
    washSecondary,
    washAccent,
    washGlow,
    cloudPrimaryOpacity,
    cloudSecondaryOpacity,
    primaryBlurAndroid,
    secondaryBlurAndroid,
    primaryBlurIos,
    secondaryBlurIos,
    scrimColor,
    scrimTopAlpha: clamp(0.18 + brightBoost * 0.55, 0.16, 0.42),
    scrimMidAlpha: clamp(0.12 + brightBoost * 0.5, 0.10, 0.36),
    scrimBottomAlpha: clamp(0.42 + brightBoost * 0.62, 0.36, 0.68),
    lyricsScrimAlpha: clamp(0.18 + brightBoost * 0.55, 0.16, 0.44),
  };
}
