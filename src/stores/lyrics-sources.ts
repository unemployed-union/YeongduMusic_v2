import { clearDiscovery } from '@/services/lyrics/discovery-cache';
import { create } from 'zustand';
import {
  createPreferencePersistence,
  type PreferenceStatus,
} from '@/services/preferences/persistence';
import {
  defaultDiscovery,
  parseDiscovery,
  type DiscoveryOptions,
  type DiscoveryId,
} from '@/services/lyrics/discovery-options';

type State = PreferenceStatus & {
  options: DiscoveryOptions;
  revision: number;
  refresh: () => void;
  status: Partial<Record<DiscoveryId, string>>;
  report: (id: DiscoveryId, status: string) => void;
  load: (force?: boolean) => Promise<void>;
  save: (value: DiscoveryOptions) => Promise<void>;
};
export const useLyricsSources = create<State>((set, get) => {
  const persistence = createPreferencePersistence({
    key: 'yeongdumusic-lyrics-sources-v1',
    defaultValue: defaultDiscovery,
    parse: parseDiscovery,
    getStatus: get,
    getValue: () => get().options,
    setStatus: set,
    setValue: (options, status) => set({ options, ...status }),
    messages: {
      load: '가사 소스 설정을 불러오지 못했습니다.',
      save: '가사 소스 설정을 저장하지 못했습니다.',
      blocked: '설정을 다시 불러와 주세요.',
    },
  });
  return {
    ...persistence.initial,
    options: defaultDiscovery,
    revision: 0,
    refresh: () => set((state) => ({ revision: state.revision + 1 })),
    status: {},
    report: (id, status) => set((state) => ({ status: { ...state.status, [id]: status } })),
    load: persistence.load,
    save: async (value) => {
      const reactivated = get().options.disabled.filter((id) => !value.disabled.includes(id));
      for (const id of reactivated) {
        await clearDiscovery(true, id).catch(() => get().report(id, '검색 기록 초기화 실패'));
      }
      await persistence.save(() => value);
      if (reactivated.length) {
        get().refresh();
      }
    },
  };
});
