import { useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { requireOptionalNativeModule } from 'expo';

type OptionalBatteryModule = {
  getPowerStateAsync?: () => Promise<{ lowPowerMode?: boolean }>;
  isLowPowerModeEnabledAsync?: () => Promise<boolean>;
};

async function readLowPowerMode(): Promise<boolean> {
  const battery = requireOptionalNativeModule<OptionalBatteryModule>('ExpoBattery');
  if (!battery) {
    return false;
  }

  try {
    if (typeof battery.isLowPowerModeEnabledAsync === 'function') {
      return Boolean(await battery.isLowPowerModeEnabledAsync());
    }
    if (typeof battery.getPowerStateAsync === 'function') {
      const state = await battery.getPowerStateAsync();
      return Boolean(state?.lowPowerMode);
    }
  } catch {
    return false;
  }

  return false;
}

/**
 * Checks OS low-power mode when an optional native battery module is present.
 * Falls back cleanly to false without adding native dependencies.
 */
export function useLowPowerMode(enabled: boolean): boolean {
  const [lowPower, setLowPower] = useState(false);

  useEffect(() => {
    if (!enabled) {
      return;
    }

    let mounted = true;
    const refresh = () => {
      void readLowPowerMode().then((active) => {
        if (mounted) {
          setLowPower(active);
        }
      });
    };

    refresh();
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        refresh();
      }
    });

    return () => {
      mounted = false;
      subscription.remove();
    };
  }, [enabled]);

  return enabled && lowPower;
}
