export const PLAYER_BACKGROUND_MODES = ['default', 'ambient', 'dynamic'] as const;
export type PlayerBackgroundMode = (typeof PLAYER_BACKGROUND_MODES)[number];

export const PLAYER_BACKGROUND_MODE_LABELS: Record<PlayerBackgroundMode, string> = {
  default: '기본',
  ambient: '앰비언트',
  dynamic: '다이내믹',
};

export const ALBUM_BACKGROUND_MODES = [...PLAYER_BACKGROUND_MODES, 'blur', 'solid'] as const;
export type BackgroundMode = (typeof ALBUM_BACKGROUND_MODES)[number];
export const BACKGROUND_LABELS = {
  ...PLAYER_BACKGROUND_MODE_LABELS,
  blur: '앨범아트 블러',
  solid: '단색',
};
export type BackgroundOptions = {
  mode: BackgroundMode;
  brightness: number;
  intensity: number;
  blurStrength: number;
  pauseOnLowPower: boolean;
  motion?: number;
};

export type AlbumBackgroundPreferences = BackgroundOptions & { linked: boolean };
export type PlayerBackgroundPreferences = BackgroundOptions & {
  mode: PlayerBackgroundMode;
  album?: AlbumBackgroundPreferences;
};

export const DEFAULT_PLAYER_BACKGROUND_PREFERENCES: PlayerBackgroundPreferences = {
  mode: 'dynamic',
  brightness: 50,
  intensity: 70,
  blurStrength: 75,
  pauseOnLowPower: true,
};

export const DEFAULT_ALBUM_BACKGROUND: AlbumBackgroundPreferences = {
  ...DEFAULT_PLAYER_BACKGROUND_PREFERENCES,
  mode: 'default',
  linked: false,
};
export function albumBackground(preferences: PlayerBackgroundPreferences): BackgroundOptions {
  const album = preferences.album ?? DEFAULT_ALBUM_BACKGROUND;
  return album.linked ? preferences : album;
}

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

function parseControls(raw: Record<string, unknown>) {
  if (typeof raw.pauseOnLowPower !== 'boolean') {
    throw new Error('저전력 모드 배경 설정이 올바르지 않습니다.');
  }
  return {
    brightness: parsePercent(raw.brightness, 50),
    intensity: parsePercent(raw.intensity, 70),
    blurStrength: parsePercent(raw.blurStrength, 75),
    pauseOnLowPower: raw.pauseOnLowPower,
    ...(raw.motion === undefined ? {} : { motion: parsePercent(raw.motion, 50) }),
  };
}
function parseAlbum(value: unknown): AlbumBackgroundPreferences {
  const raw = value as AlbumBackgroundPreferences;
  if (!raw || !ALBUM_BACKGROUND_MODES.includes(raw.mode) || typeof raw.linked !== 'boolean') {
    throw new Error('앨범 화면 배경 설정이 올바르지 않습니다.');
  }
  return { ...parseControls(raw), mode: raw.mode, linked: raw.linked };
}
export function parsePlayerBackgroundPreferences(value: unknown): PlayerBackgroundPreferences {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('재생 화면 배경 설정이 올바르지 않습니다.');
  }
  const raw = value as Record<string, unknown>;
  if (!isPlayerBackgroundMode(raw.mode)) {
    throw new Error('재생 화면 배경 모드가 올바르지 않습니다.');
  }
  return {
    ...(raw.album === undefined ? {} : { album: parseAlbum(raw.album) }),
    mode: raw.mode,
    ...parseControls(raw),
  };
}
