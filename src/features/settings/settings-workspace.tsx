import { useEffect, type ReactNode } from 'react';
import { BackHandler, Platform, StyleSheet, View, useWindowDimensions } from 'react-native';
import { router, useIsFocused, type Href } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useColors } from '@/theme/tokens';
import { workspaceLayout } from '@/theme/layout';
import { useHiddenFeatureAccess } from '@/stores/hidden-feature-access';
import { playHaptic } from '@/services/haptics';
import { ContentTitleBar } from '@/components/content-title-bar';
import { ContentTransition } from '@/components/content-transition';
import { isIosSystemSettingsAvailable } from './ios-system-settings';
import {
  isSettingsSubRoute,
  normalizeSettingsRouteName,
  parentSettingsCategoryPath,
  selectedSettingsPath,
  settingsContentMaxWidth,
  settingsScreenTitle,
} from './settings-navigation';
import {
  getInitialTabletSettingsHref,
  useSettingsNavigationState,
} from './settings-navigation-state';
import { SettingsSidebar } from './settings-sidebar';

/** Keep the routed screen in the same child slot when the sidebar appears. */
export function SettingsWorkspace({
  routeName,
  previousRouteName,
  onExitSettings,
  children,
}: {
  routeName: string;
  previousRouteName?: string;
  onExitSettings?: () => void;
  children: ReactNode;
}) {
  const { width, height, fontScale } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const colors = useColors();
  const focused = useIsFocused();
  const layout = workspaceLayout(width - insets.left - insets.right, height, fontScale);
  const enabled = useHiddenFeatureAccess((state) => state.ready && state.enabled);
  const normalizedRoute = normalizeSettingsRouteName(routeName);
  const normalizedPrevious = previousRouteName
    ? normalizeSettingsRouteName(previousRouteName)
    : undefined;
  const selected = selectedSettingsPath(normalizedRoute);
  const isSettings =
    normalizedRoute === 'settings' ||
    normalizedRoute.startsWith('settings/') ||
    normalizedRoute === 'hidden-music' ||
    normalizedRoute === 'hidden-playlists';
  const expanded = isSettings && layout.expanded;
  const isSubRoute = isSettingsSubRoute(normalizedRoute);
  const title = settingsScreenTitle(normalizedRoute);
  const titleMaxWidth = settingsContentMaxWidth(normalizedRoute);
  const redirectTarget =
    expanded && normalizedRoute === 'settings'
      ? getInitialTabletSettingsHref({
          hiddenEnabled: enabled,
          iosSystemSettings: isIosSystemSettingsAvailable,
        })
      : null;

  useEffect(() => {
    if (redirectTarget) {
      router.replace(redirectTarget);
    }
  }, [redirectTarget]);

  useEffect(() => {
    if (expanded && normalizedRoute !== 'settings') {
      useSettingsNavigationState.getState().rememberRoute(normalizedRoute);
    }
  }, [expanded, normalizedRoute]);

  const handleExitSettings = () => {
    if (onExitSettings) {
      onExitSettings();
      return;
    }
    if (router.canGoBack()) {
      router.back();
      return;
    }
    router.replace('/(tabs)/(library)');
  };

  const handleSelectCategory = (path: string) => {
    if (normalizedRoute === path) {
      return;
    }
    playHaptic('selection');
    if (isSubRoute && normalizedPrevious === path) {
      router.back();
      return;
    }
    router.replace(('/' + path) as Href);
  };

  const handleDetailBack = () => {
    playHaptic('menu');
    if (normalizedPrevious && normalizedPrevious !== 'settings') {
      router.back();
      return;
    }
    const parent = parentSettingsCategoryPath(normalizedRoute);
    if (parent) {
      router.replace(('/' + parent) as Href);
      return;
    }
    handleExitSettings();
  };

  useEffect(() => {
    if (Platform.OS !== 'android' || !expanded || !focused) {
      return;
    }
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (isSubRoute && normalizedPrevious && normalizedPrevious !== 'settings') {
        return false;
      }
      if (onExitSettings) {
        onExitSettings();
      } else if (router.canGoBack()) {
        router.back();
      } else {
        router.replace('/(tabs)/(library)');
      }
      return true;
    });
    return () => {
      subscription.remove();
    };
  }, [expanded, focused, isSubRoute, normalizedPrevious, onExitSettings]);

  return (
    <View
      style={[
        styles.frame,
        { backgroundColor: colors.background },
        isSettings && { paddingLeft: insets.left, paddingRight: insets.right },
      ]}
    >
      {expanded && (
        <SettingsSidebar
          width={layout.sidebarWidth}
          selectedPath={selected}
          routeName={normalizedRoute}
          hiddenEnabled={enabled}
          iosSystemSettings={isIosSystemSettingsAvailable}
          onSelectCategory={handleSelectCategory}
          onExitSettings={handleExitSettings}
        />
      )}
      <ContentTransition enabled={expanded} transitionKey={normalizedRoute}>
        {expanded && (
          <ContentTitleBar
            title={title}
            maxWidth={titleMaxWidth}
            onBack={isSubRoute ? handleDetailBack : undefined}
          />
        )}
        {children}
      </ContentTransition>
    </View>
  );
}

const styles = StyleSheet.create({
  frame: { flex: 1, flexDirection: 'row' },
});
