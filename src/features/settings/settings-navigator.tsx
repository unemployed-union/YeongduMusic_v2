import { Stack, router, useNavigation } from 'expo-router';
import { useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useColors } from '@/theme/tokens';
import { workspaceLayout } from '@/theme/layout';
import { SettingsWorkspace } from './settings-workspace';
import { SETTINGS_SCREENS } from './settings-screens';
import { normalizeSettingsRouteName } from './settings-navigation';

/** Keep Android headers, transitions, and persistent tablet Master-Detail workspace. */
export function SettingsNavigator() {
  const rootNavigation = useNavigation('/');
  const colors = useColors();
  const { width, height, fontScale } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const tablet = workspaceLayout(width - insets.left - insets.right, height, fontScale).expanded;

  function exitSettings() {
    const state = rootNavigation.getState();
    if (state && state.index > 0) {
      rootNavigation.dispatch({ type: 'POP', payload: { count: 1 }, target: state.key });
      return;
    }
    router.replace('/(tabs)/(library)');
  }

  return (
    <Stack
      layout={({ children, state }) => {
        const activeRoute = state.routes[state.index];
        const previousRoute = state.index > 0 ? state.routes[state.index - 1] : undefined;
        return (
          <SettingsWorkspace
            routeName={normalizeSettingsRouteName(activeRoute?.name)}
            previousRouteName={
              previousRoute ? normalizeSettingsRouteName(previousRoute.name) : undefined
            }
            onExitSettings={exitSettings}
          >
            {children}
          </SettingsWorkspace>
        );
      }}
      screenOptions={{
        headerShown: !tablet,
        headerTintColor: colors.tint,
        headerStyle: { backgroundColor: colors.background },
        contentStyle: { backgroundColor: colors.background },
        animation: tablet ? 'none' : 'slide_from_right',
        ...(tablet && { gestureEnabled: false }),
      }}
    >
      {SETTINGS_SCREENS.map((screen) => (
        <Stack.Screen
          key={screen.name}
          name={screen.name}
          options={{ title: screen.title, headerBackTitle: screen.backTitle }}
        />
      ))}
    </Stack>
  );
}
