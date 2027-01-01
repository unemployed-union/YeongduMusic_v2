import { useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { addLowPowerModeListener, isLowPowerModeEnabledAsync } from 'expo-battery';

export function useLowPowerMode(enabled: boolean): boolean {
  const [lowPower, setLowPower] = useState(false);

  useEffect(() => {
    if (!enabled) {
      return;
    }

    let mounted = true;
    let revision = 0;
    const listener = addLowPowerModeListener(({ lowPowerMode }) => {
      revision++;
      setLowPower(lowPowerMode);
    });
    const refresh = () => {
      const request = ++revision;
      void isLowPowerModeEnabledAsync()
        .catch(() => false)
        .then((active) => {
          if (mounted && revision === request) {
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
      listener.remove();
      subscription.remove();
    };
  }, [enabled]);

  return enabled && lowPower;
}
