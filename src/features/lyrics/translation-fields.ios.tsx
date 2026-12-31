import { Button } from '@expo/ui/swift-ui';
import { disabled as unavailable } from '@expo/ui/swift-ui/modifiers';
import type { ComponentProps } from 'react';
import type { Action as ActionType } from './translation-fields';

export {
  SettingsPicker as Choice,
  SettingsNote as Note,
  SettingsToggle as Toggle,
} from '@/features/settings/ios/controls';
export { SettingsField as KeyField } from '@/features/settings/ios/field';

export function Action({
  label,
  onPress,
  disabled,
  destructive,
}: ComponentProps<typeof ActionType>) {
  return (
    <Button
      label={label}
      onPress={onPress}
      role={destructive ? 'destructive' : undefined}
      modifiers={[unavailable(!!disabled)]}
    />
  );
}
