import { create } from 'zustand';
import {
  createPreferencePersistence,
  type PreferenceStatus,
} from '@/services/preferences/persistence';
import { defaults, type Preferences } from '@/services/loudness/gain';

type State = PreferenceStatus & {
  preferences: Preferences;
  status: string;
  load: (force?: boolean) => Promise<void>;
  update: (changes: Partial<Preferences>) => void;
};

export const useLoudness = create<State>((set, get) => {
  const persistence = createPreferencePersistence<Preferences>({
    key: 'yeongdumusic-loudness-v1',
    defaultValue: defaults,
    parse(value) {
      const data = value as Preferences;
      if (
        !data ||
        typeof data.enabled !== 'boolean' ||
        typeof data.wifiOnly !== 'boolean' ||
        !['auto', 'track', 'album'].includes(data.mode) ||
        ![-23, -18, -14].includes(data.target)
      ) {
        throw new Error('음량 설정이 올바르지 않습니다.');
      }
      return data;
    },
    getStatus: get,
    getValue: () => get().preferences,
    setValue: (preferences, status) => set({ preferences, ...status }),
    setStatus: (status) => set(status),
    messages: {
      load: '음량 설정을 불러오지 못했습니다.',
      save: '음량 설정을 저장하지 못했습니다.',
      blocked: '음량 설정을 먼저 다시 불러와 주세요.',
    },
  });
  return {
    ...persistence.initial,
    preferences: defaults,
    status: '',
    load: persistence.load,
    update: (changes) => {
      void persistence.save((current) => ({ ...current, ...changes })).catch(() => {});
    },
  };
});
