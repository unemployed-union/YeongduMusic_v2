import type { Href } from 'expo-router';
import { create } from 'zustand';
import {
  DEFAULT_SETTINGS_CATEGORY_PATH,
  resolveSettingsCategoryPath,
  selectedSettingsPath,
} from './settings-navigation';

type SettingsNavigationState = {
  lastCategoryPath: string;
  rememberRoute: (routeName: string) => void;
  reset: () => void;
};

export const useSettingsNavigationState = create<SettingsNavigationState>((set, get) => ({
  lastCategoryPath: DEFAULT_SETTINGS_CATEGORY_PATH,
  rememberRoute: (routeName) => {
    const matched = selectedSettingsPath(routeName);
    if (!matched) {
      return;
    }
    if (get().lastCategoryPath === matched) {
      return;
    }
    set({ lastCategoryPath: matched });
  },
  reset: () => {
    set({ lastCategoryPath: DEFAULT_SETTINGS_CATEGORY_PATH });
  },
}));

export function getInitialTabletSettingsHref(options: {
  hiddenEnabled: boolean;
  iosSystemSettings: boolean;
}): Href {
  const lastPath = useSettingsNavigationState.getState().lastCategoryPath;
  const resolved = resolveSettingsCategoryPath(lastPath, options);
  return ('/' + resolved) as Href;
}
