import { parseTranslationPreferences, type TranslationPreferences } from '@/features/lyrics/translation-preferences';
import { parseProfile } from '@/features/hidden-music/rules';
import { parsePlaylists } from '@/features/playlists/rules';
import { localFolderKey } from '@/services/local-music/folders';
import type { HiddenMusicProfile } from '@/types/hidden-music';
import type { PlaylistProfile } from '@/types/playlists';
import type { StreamingQuality } from '@/types/music';
import type { QuickHideMode } from '@/stores/hidden-feature-access';
import { parseMenuLayout, type MenuLayout } from './menu-layout';
import { parseThemeMode, type ThemeMode } from '@/theme/mode';
import {
  parseDetailPreferences,
  type LibraryDetailPreferences,
} from '@/features/library/detail-preferences';
import { parseHapticPreferences, type HapticPreferences } from '@/features/haptics/preferences';
import {
  parseFavoriteDisplay,
  type FavoriteDisplayPreferences,
} from '@/features/favorites/display-preferences';
import { parseBlurPreferences, type BlurPreferences } from './blur-preferences';
import { parseAppearance, type AppearancePreferences } from '@/theme/appearance';
import {
  parsePlayerBackgroundPreferences,
  type PlayerBackgroundPreferences,
} from './player-background-preferences';

export const MAX_BACKUP_BYTES = 2 * 1024 * 1024;
export type SettingsBackup = {
  format: 'yeongdu-music-settings';
  version: 1;
  exportedAt: string;
  preferences: {
    hideArtwork: boolean;
    includeFolderAlbums: boolean;
    quality: StreamingQuality;
    excludedFolders: string[];
    groupAlbumsByTitle?: boolean;
    playOnSeek?: boolean;
    menus?: MenuLayout;
    translation?: TranslationPreferences;
    themeMode?: ThemeMode;
    libraryDetails?: LibraryDetailPreferences;
    haptics?: HapticPreferences;
    favoriteDisplay?: FavoriteDisplayPreferences;
    blurEnabled?: boolean;
    blur?: BlurPreferences;
    appearance?: AppearancePreferences;
    playerBackground?: PlayerBackgroundPreferences;
  };
  account?: {
    scope: string;
    hidden: HiddenMusicProfile;
    playlists: PlaylistProfile;
    access: { enabled: boolean; quickHideMode: QuickHideMode };
  };
};

function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('설정 백업 파일 형식이 올바르지 않습니다.');
  }
  return value as Record<string, unknown>;
}
function bool(value: unknown): boolean {
  if (typeof value !== 'boolean') {
    throw new Error('백업의 설정 값이 올바르지 않습니다.');
  }
  return value;
}
export function checkBackupSize(text: string) {
  let bytes = 0;
  for (const char of text) {
    const code = char.codePointAt(0)!;
    let characterBytes: number;
    if (code < 128) {
      characterBytes = 1;
    } else if (code < 2048) {
      characterBytes = 2;
    } else if (code < 65536) {
      characterBytes = 3;
    } else {
      characterBytes = 4;
    }
    bytes += characterBytes;
    if (bytes > MAX_BACKUP_BYTES) {
      throw new Error('백업 파일은 2MB 이하만 사용할 수 있습니다.');
    }
  }
}
/** Rebuild the supported fields; never import credentials or arbitrary storage keys. */
export function parseSettingsBackup(text: string): SettingsBackup {
  checkBackupSize(text);
  let raw: unknown;
  try {
    raw = JSON.parse(text.replace(/^\uFEFF/, ''));
  } catch {
    throw new Error('백업 파일을 읽을 수 없습니다. JSON 설정 백업을 선택해 주세요.');
  }
  const value = object(raw);
  if (value.format !== 'yeongdu-music-settings') {
    throw new Error('이 앱에서 만든 설정 백업 파일을 선택해 주세요.');
  }
  if (value.version !== 1) {
    throw new Error('지원하지 않는 백업 버전입니다. 앱을 업데이트한 후 다시 시도해 주세요.');
  }
  if (typeof value.exportedAt !== 'string' || !Number.isFinite(Date.parse(value.exportedAt))) {
    throw new Error('백업 날짜가 올바르지 않습니다.');
  }
  const preferences = object(value.preferences);
  if (preferences.quality !== 'original' && preferences.quality !== 'mp3') {
    throw new Error('백업의 음질 설정이 올바르지 않습니다.');
  }
  const folders = preferences.excludedFolders;
  if (
    !Array.isArray(folders) ||
    folders.length > 200 ||
    folders.some((folder) => typeof folder !== 'string' || !folder.trim() || folder.length > 4096)
  ) {
    throw new Error('백업의 제외 폴더 설정이 올바르지 않습니다.');
  }
  const result: SettingsBackup = {
    format: 'yeongdu-music-settings',
    version: 1,
    exportedAt: value.exportedAt,
    preferences: {
      hideArtwork: bool(preferences.hideArtwork),
      includeFolderAlbums: bool(preferences.includeFolderAlbums),
      quality: preferences.quality,
      excludedFolders: [...new Set((folders as string[]).map(localFolderKey))],
    },
  };
  if (preferences.menus !== undefined) {
    result.preferences.menus = parseMenuLayout(preferences.menus);
  }
  if (preferences.playOnSeek !== undefined) {
    result.preferences.playOnSeek = bool(preferences.playOnSeek);
  }
  if (preferences.groupAlbumsByTitle !== undefined) {
    result.preferences.groupAlbumsByTitle = bool(preferences.groupAlbumsByTitle);
  }
  if (preferences.translation !== undefined) {
    result.preferences.translation = parseTranslationPreferences(preferences.translation);
  }
  if (preferences.themeMode !== undefined) {
    result.preferences.themeMode = parseThemeMode(preferences.themeMode);
  }
  if (preferences.libraryDetails !== undefined) {
    result.preferences.libraryDetails = parseDetailPreferences(preferences.libraryDetails);
  }
  if (preferences.haptics !== undefined) {
    result.preferences.haptics = parseHapticPreferences(preferences.haptics);
  }
  if (preferences.favoriteDisplay !== undefined) {
    result.preferences.favoriteDisplay = parseFavoriteDisplay(preferences.favoriteDisplay);
  }
  if (preferences.blurEnabled !== undefined) {
    result.preferences.blurEnabled = bool(preferences.blurEnabled);
  }
  if (preferences.appearance !== undefined) {
    result.preferences.appearance = parseAppearance(preferences.appearance);
  }
  if (preferences.playerBackground !== undefined) {
    result.preferences.playerBackground = parsePlayerBackgroundPreferences(
      preferences.playerBackground,
    );
  }
  if (preferences.blur !== undefined) {
    result.preferences.blur = parseBlurPreferences(preferences.blur);
    if (
      result.preferences.blurEnabled !== undefined &&
      result.preferences.blurEnabled !== result.preferences.blur.enabled
    ) {
      throw new Error('백업의 블러 전체 설정이 일치하지 않습니다.');
    }
  }
  if (value.account !== undefined) {
    const account = object(value.account);
    const access = object(account.access);
    if (typeof account.scope !== 'string' || !account.scope || account.scope.length > 4096) {
      throw new Error('백업의 계정 정보를 확인할 수 없습니다.');
    }
    if (
      access.quickHideMode !== 'off' &&
      access.quickHideMode !== 'all' &&
      access.quickHideMode !== 'preset'
    ) {
      throw new Error('백업의 빠른 숨기기 설정이 올바르지 않습니다.');
    }
    result.account = {
      scope: account.scope,
      hidden: parseProfile(JSON.stringify(account.hidden)),
      playlists: parsePlaylists(JSON.stringify(account.playlists)),
      access: { enabled: bool(access.enabled), quickHideMode: access.quickHideMode },
    };
  }
  return result;
}

export function serializeSettingsBackup(backup: SettingsBackup): string {
  const clean = parseSettingsBackup(JSON.stringify(backup));
  const text = JSON.stringify(clean, null, 2);
  checkBackupSize(text);
  return text;
}
