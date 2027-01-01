export const PLAYER_BACKGROUND_MODES = ['default', 'ambient', 'dynamic'] as const;
export type PlayerBackgroundMode = (typeof PLAYER_BACKGROUND_MODES)[number];

export const PLAYER_BACKGROUND_MODE_LABELS: Record<PlayerBackgroundMode, string> = {
  default: '기본',
  ambient: '앰비언트',
  dynamic: '다이내믹',
};

export type PlayerBackgroundPreferences = {
  mode: PlayerBackgroundMode;
  brightness: number;
  intensity: number;
  blurStrength: number;
  pauseOnLowPower: boolean;
};

export const DEFAULT_PLAYER_BACKGROUND_PREFERENCES: PlayerBackgroundPreferences = {
  mode: 'dynamic',
  brightness: 50,
  intensity: 70,
  blurStrength: 75,
  pauseOnLowPower: true,
};

function parsePercent(value: unknown, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new Error('배경 세부 수치가 올바르지 않습니다.');
  }
  const rounded = Math.round(value);
  if (rounded < 0 || rounded > 100) {
    return fallback;
  }
  return rounded;
}

export function isPlayerBackgroundMode(value: unknown): value is PlayerBackgroundMode {
  return value === 'default' || value === 'ambient' || value === 'dynamic';
}

export function parsePlayerBackgroundPreferences(value: unknown): PlayerBackgroundPreferences {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('재생 화면 배경 설정이 올바르지 않습니다.');
  }
  const raw = value as Record<string, unknown>;
  if (!isPlayerBackgroundMode(raw.mode)) {
    throw new Error('재생 화면 배경 모드가 올바르지 않습니다.');
  }
  if (typeof raw.pauseOnLowPower !== 'boolean') {
    throw new Error('저전력 모드 배경 설정이 올바르지 않습니다.');
  }

  return {
    mode: raw.mode,
    brightness: parsePercent(raw.brightness, DEFAULT_PLAYER_BACKGROUND_PREFERENCES.brightness),
    intensity: parsePercent(raw.intensity, DEFAULT_PLAYER_BACKGROUND_PREFERENCES.intensity),
    blurStrength: parsePercent(raw.blurStrength, DEFAULT_PLAYER_BACKGROUND_PREFERENCES.blurStrength),
    pauseOnLowPower: raw.pauseOnLowPower,
  };
}
