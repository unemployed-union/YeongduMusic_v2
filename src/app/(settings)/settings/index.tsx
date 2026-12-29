import { isIosSystemSettingsAvailable } from '@/features/settings/ios-system-settings';
import { IosSystemSettingsLink } from '@/features/settings/ios-system-settings-link';
import {
  SETTINGS_GROUPS,
  visibleSettingsCategories,
} from '@/features/settings/settings-navigation';
import { SettingsLink, SettingsPage, SettingsSection } from '@/features/settings/settings-ui';
import { useHiddenFeatureAccess } from '@/stores/hidden-feature-access';

export default function SettingsScreen() {
  const showOther = useHiddenFeatureAccess((state) => state.ready && state.enabled);
  const categories = visibleSettingsCategories({
    hiddenEnabled: showOther,
    iosSystemSettings: isIosSystemSettingsAvailable,
  });

  return (
    <SettingsPage overview>
      {SETTINGS_GROUPS.flatMap((group) => {
        const items = categories.filter((item) => item.group === group.id);
        if (items.length === 0) {
          return [];
        }

        const section = (
          <SettingsSection
            key={group.id}
            title={group.title}
            description={group.description}
          >
            {items.map((item) => {
              const description =
                isIosSystemSettingsAvailable && item.iosDescription
                  ? item.iosDescription
                  : item.description;
              return (
                <SettingsLink
                  key={item.path}
                  title={item.title}
                  description={description}
                  icon={item.icon}
                  href={item.href}
                />
              );
            })}
          </SettingsSection>
        );

        if (group.id === 'connection' && isIosSystemSettingsAvailable) {
          return [
            section,
            <SettingsSection
              key="ios-system-settings"
              title="iOS 설정"
              description="설정 앱에서 이 앱의 기본 동작을 변경할 수 있습니다."
              nativeContent
            >
              <IosSystemSettingsLink />
            </SettingsSection>,
          ];
        }

        return [section];
      })}
    </SettingsPage>
  );
}
