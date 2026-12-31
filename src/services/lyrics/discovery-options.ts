import type { LyricsProvider } from '@/types/lyrics';

export type DiscoveryId = Exclude<LyricsProvider, 'demo'>;
export const providerLabels = {
  custom: '직접 등록',
  sidecar: '인접 가사 파일',
  embedded: '음원 내장 가사',
  nas: 'Synology NAS',
  lrclib: 'LRCLIB',
  demo: '데모 가사',
};
export const policies = { quick: '빠른 조회', synced: '싱크 우선', manual: '수동 검색' };
export type DiscoveryOptions = {
  policy: keyof typeof policies;
  order: DiscoveryId[];
  disabled: DiscoveryId[];
};
export const defaultDiscovery: DiscoveryOptions = {
  policy: 'synced',
  order: ['custom', 'sidecar', 'embedded', 'nas', 'lrclib'],
  disabled: [],
};
export function parseDiscovery(raw: unknown): DiscoveryOptions {
  const data = raw as DiscoveryOptions;
  const valid = (ids: DiscoveryId[]) =>
    Array.isArray(ids) &&
    ids.every((id) => defaultDiscovery.order.includes(id)) &&
    new Set(ids).size === ids.length;
  if (
    !data ||
    typeof data.policy !== 'string' ||
    !Object.hasOwn(policies, data.policy) ||
    !valid(data.order) ||
    !valid(data.disabled)
  ) {
    throw new Error('가사 소스 설정을 확인해 주세요.');
  }
  const order = [...new Set<DiscoveryId>(['custom', ...data.order, ...defaultDiscovery.order])];
  return { policy: data.policy, order, disabled: [...data.disabled] };
}
