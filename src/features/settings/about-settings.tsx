import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Constants from 'expo-constants';
import Ionicons from '@expo/vector-icons/Ionicons';
import { Text } from '@/components/text';
import { ToastNotice } from '@/components/toast-notice';
import { resolveAppBrandName } from '@/components/sidebar-header';
import { useColors } from '@/theme/tokens';
import {
  SETTINGS_MENU_ICON_INSET,
  settingsMenuStyles,
  useSettingsMenuIconStyle,
} from './settings-menu-layout';
import {
  SettingsLink,
  SettingsNativeContent,
  SettingsPage,
  SettingsSection,
} from './settings-ui';
import { VersionSettings } from './version-settings';

function InfoRow({
  label,
  value,
  icon,
}: {
  label: string;
  value: string;
  icon: React.ComponentProps<typeof Ionicons>['name'];
}) {
  const colors = useColors();
  const iconStyle = useSettingsMenuIconStyle(colors.tint);
  return (
    <View style={styles.row}>
      <View style={iconStyle}>
        <Ionicons name={icon} size={23} color={colors.tint} />
      </View>
      <View style={styles.copy}>
        <Text style={[styles.label, { color: colors.text }]}>{label}</Text>
        <Text style={[styles.value, { color: colors.muted }]}>{value}</Text>
      </View>
    </View>
  );
}

export function AboutSettings() {
  const [toast, setToast] = useState<{ message: string } | null>(null);
  useEffect(() => {
    if (!toast) {
      return;
    }
    const timer = setTimeout(() => setToast(null), 3500);
    return () => clearTimeout(timer);
  }, [toast]);

  const rawAppVersion: unknown = Constants.expoConfig?.version;
  const appVersion =
    typeof rawAppVersion === 'string' && rawAppVersion.trim() ? rawAppVersion.trim() : null;

  return (
    <SettingsPage overlay={toast && <ToastNotice message={toast.message} />}>
      <SettingsSection
        title="앱 정보"
        description="현재 설치된 앱의 버전과 빌드 정보를 확인할 수 있습니다."
      >
        <InfoRow label="앱 이름" value={resolveAppBrandName()} icon="musical-notes-outline" />
        {appVersion ? <InfoRow label="앱 버전" value={appVersion} icon="pricetag-outline" /> : null}
        <SettingsNativeContent>
          <VersionSettings onToast={(message) => setToast({ message })} />
        </SettingsNativeContent>
      </SettingsSection>
      <SettingsSection
        title="법적 고지"
        description="이 앱에 포함된 오픈소스의 저작권 고지와 라이선스 전문을 확인할 수 있습니다."
      >
        <SettingsLink
          title="오픈소스 라이선스"
          description="포함된 오픈소스 저작권 고지 및 라이선스 전문"
          icon="document-text-outline"
          href="/settings/licenses"
        />
      </SettingsSection>
    </SettingsPage>
  );
}

const styles = StyleSheet.create({
  row: { ...settingsMenuStyles.row, paddingRight: SETTINGS_MENU_ICON_INSET },
  copy: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 18, minHeight: 38 },
  label: { flex: 1, fontSize: 16, fontWeight: '600' },
  value: { fontSize: 14, flexShrink: 1 },
});
