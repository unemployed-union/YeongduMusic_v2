import type { ComponentProps } from 'react';
import type { Href } from 'expo-router';
import type Ionicons from '@expo/vector-icons/Ionicons';
import { LAYOUT_MAX_WIDTH } from '@/theme/layout';

export type SettingsNavGroup = 'connection' | 'app' | 'backup' | 'info';

export const DEFAULT_SETTINGS_CATEGORY_PATH = 'settings/playback' as const;

export type SettingsCategoryItem = {
  title: string;
  description?: string;
  iosDescription?: string;
  icon: ComponentProps<typeof Ionicons>['name'];
  path: string;
  href: Href;
  group: SettingsNavGroup;
  matches?: string[];
  hidden?: boolean;
  hideOnIosSystemSettings?: boolean;
};

export type SettingsCategoryGroup = {
  id: SettingsNavGroup;
  title: string;
  description?: string;
};

export const SETTINGS_GROUPS: SettingsCategoryGroup[] = [
  {
    id: 'connection',
    title: '연결',
    description: '음악이 저장된 서비스에 연결하고 확장 모듈을 관리할 수 있습니다.',
  },
  {
    id: 'app',
    title: '앱 설정',
    description: '앱의 모양과 메뉴 구성을 변경할 수 있습니다.',
  },
  {
    id: 'backup',
    title: '백업 및 복구',
    description: '설정과 플레이리스트를 파일로 저장하거나 저장한 파일에서 복원할 수 있습니다.',
  },
  {
    id: 'info',
    title: '정보',
  },
];

export const SETTINGS_NAV_GROUP_LABELS: Record<SettingsNavGroup, string> = {
  connection: '연결',
  app: '앱 설정',
  backup: '백업 및 복구',
  info: '정보',
};

export const SETTINGS_NAVIGATION: SettingsCategoryItem[] = [
  {
    title: '클라우드 연결',
    description: 'Synology · Google Drive · S3',
    icon: 'cloud-outline',
    path: 'settings/cloud',
    href: '/settings/cloud',
    group: 'connection',
  },
  {
    title: '확장 모듈',
    description: '모듈 설치, 권한 승인, 업데이트 및 Provider 관리',
    icon: 'extension-puzzle-outline',
    path: 'settings/modules',
    href: '/settings/modules',
    group: 'connection',
  },
  {
    title: '재생 및 화면',
    description: '화면 모드 · 스트리밍 음질 · 앨범아트 · 이퀄라이저',
    iosDescription: '색상 · 재생 화면 메뉴 · 가사 번역',
    icon: 'musical-notes-outline',
    path: 'settings/playback',
    href: '/settings/playback',
    matches: ['settings/colors', 'settings/player-menu', 'settings/translation', 'settings/lyrics'],
    group: 'app',
  },
  {
    title: '햅틱 피드백',
    description: '동작별 켜기·끄기 및 강도 조절',
    icon: 'phone-portrait-outline',
    path: 'settings/haptics',
    href: '/settings/haptics',
    hideOnIosSystemSettings: true,
    group: 'app',
  },
  {
    title: '하단 메뉴',
    description: '보관함 · 플레이리스트 · 검색 순서 및 표시',
    icon: 'reorder-three-outline',
    path: 'settings/bottom-menu',
    href: '/settings/bottom-menu',
    group: 'app',
  },
  {
    title: '보관함 설정',
    description: '메뉴 순서 및 표시 · 앨범 · 좋아요 버튼 · 기기 폴더',
    icon: 'options-outline',
    path: 'settings/library',
    href: '/settings/library',
    group: 'app',
  },
  {
    title: '기타',
    icon: 'ellipsis-horizontal-circle-outline',
    path: 'settings/other',
    href: '/settings/other',
    matches: ['settings/quick-hide-preset', 'hidden-music', 'hidden-playlists'],
    hidden: true,
    group: 'app',
  },
  {
    title: '설정 백업 및 복구',
    description: '파일로 저장 · 백업 파일 가져오기',
    icon: 'save-outline',
    path: 'settings/backup',
    href: '/settings/backup',
    group: 'backup',
  },
  {
    title: '플레이리스트 백업 및 복구',
    description: '목록과 곡 순서 저장 · 백업 파일 가져오기',
    icon: 'copy-outline',
    path: 'settings/playlist-backup',
    href: '/settings/playlist-backup',
    group: 'backup',
  },
  {
    title: '앱 정보',
    description: '앱 버전 · 빌드 정보 · 오픈소스 라이선스',
    icon: 'information-circle-outline',
    path: 'settings/about',
    href: '/settings/about',
    matches: ['settings/licenses'],
    group: 'info',
  },
];

const SETTINGS_ROUTE_TITLES: Record<string, string> = {
  settings: '설정',
  'settings/about': '앱 정보',
  'settings/licenses': '오픈소스 라이선스',
  'settings/colors': '색상 설정',
  'settings/lyrics': '가사 소스',
  'settings/translation': '가사 번역',
  'settings/player-menu': '재생 화면 메뉴',
  'settings/cloud/synology': 'Synology',
  'settings/cloud/google-drive': 'Google Drive',
  'settings/cloud/s3': 'S3 호환 저장소 (베타)',
  'settings/cloud/mybox': '네이버 MYBOX',
  'settings/cloud/jellyfin': 'Jellyfin (베타)',
  'settings/modules': '확장 모듈',
  'settings/modules/[id]': '모듈 설정',
  'settings/quick-hide-preset': '빠른 숨기기 대상',
  'hidden-music': '음악 숨기기',
  'hidden-playlists': '플레이리스트 숨기기',
};

export function settingsContentMaxWidth(_route?: string): number {
  return LAYOUT_MAX_WIDTH.reading;
}

export function normalizeSettingsRouteName(name?: string): string {
  if (!name || name === 'settings/index') {
    return 'settings';
  }
  if (name.endsWith('/index')) {
    return name.slice(0, -'/index'.length);
  }
  return name;
}

export function visibleSettingsCategories(options: {
  hiddenEnabled: boolean;
  iosSystemSettings: boolean;
}): SettingsCategoryItem[] {
  return SETTINGS_NAVIGATION.filter((item) => {
    if (item.hidden && !options.hiddenEnabled) {
      return false;
    }
    if (item.hideOnIosSystemSettings && options.iosSystemSettings) {
      return false;
    }
    return true;
  });
}

export function selectedSettingsPath(route: string): string | undefined {
  const normalized = normalizeSettingsRouteName(route);
  return SETTINGS_NAVIGATION.find((item) => {
    const candidates = [item.path, ...(item.matches ?? [])];
    return candidates.some((path) => {
      if (normalized === path) {
        return true;
      }
      return normalized.startsWith(path + '/');
    });
  })?.path;
}

export function resolveSettingsCategoryPath(
  candidate: string | null | undefined,
  options: { hiddenEnabled: boolean; iosSystemSettings: boolean },
): string {
  const visible = visibleSettingsCategories(options);
  if (candidate) {
    const matched = selectedSettingsPath(candidate);
    if (matched && visible.some((item) => item.path === matched)) {
      return matched;
    }
  }

  const hasDefault = visible.some((item) => item.path === DEFAULT_SETTINGS_CATEGORY_PATH);
  if (hasDefault) {
    return DEFAULT_SETTINGS_CATEGORY_PATH;
  }
  return visible[0]?.path ?? DEFAULT_SETTINGS_CATEGORY_PATH;
}

export function isSettingsSubRoute(route: string): boolean {
  const normalized = normalizeSettingsRouteName(route);
  if (normalized === 'settings') {
    return false;
  }
  const matched = selectedSettingsPath(normalized);
  if (!matched) {
    return false;
  }
  return matched !== normalized;
}

export function parentSettingsCategoryPath(route: string): string | undefined {
  if (!isSettingsSubRoute(route)) {
    return undefined;
  }
  return selectedSettingsPath(route);
}

export function settingsScreenTitle(route: string): string {
  const normalized = normalizeSettingsRouteName(route);
  const direct = SETTINGS_ROUTE_TITLES[normalized];
  if (direct) {
    return direct;
  }
  const selected = selectedSettingsPath(normalized);
  return SETTINGS_NAVIGATION.find((item) => item.path === selected)?.title ?? '설정';
}
