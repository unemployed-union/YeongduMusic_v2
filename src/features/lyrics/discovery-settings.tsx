import { useEffect, useState } from 'react';
import { SettingsPage, SettingsSection, SettingsLink } from '@/features/settings/settings-ui';
import { clearDiscovery } from '@/services/lyrics/discovery-cache';
import {
  policies,
  providerLabels,
  type DiscoveryOptions,
} from '@/services/lyrics/discovery-options';
import { lyricsAdapters } from '@/services/lyrics/discovery-providers';
import { useLyricsSources } from '@/stores/lyrics-sources';
import { confirmAction } from './translation-consent';
import { Action, Choice, Note, Toggle } from './translation-fields';

const descriptions = {
  quick: '신뢰할 수 있는 일반 또는 싱크 가사를 찾으면 종료합니다.',
  synced: '일반 가사를 먼저 표시하고 싱크 가사를 더 찾습니다. 추가 요청이 발생할 수 있습니다.',
  manual: '자동 모드에서는 직접 선택한 가사만 불러옵니다. 가사 화면의 돋보기를 눌러 검색해 주세요.',
};
type Policy = DiscoveryOptions['policy'];

export function DiscoverySettings() {
  const { options, load, save, status, ready, saving, loading, error, loadError, refresh } =
    useLyricsSources();
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    void load();
  }, [load]);
  const disabled = !ready || loading || saving || loadError || busy;
  function update(change: Partial<DiscoveryOptions>) {
    void save({ ...options, ...change }).catch(() => {
      // Persistence exposes a localized error in the store.
    });
  }
  function moveUp(index: number) {
    const order = [...options.order];
    const [id] = order.splice(index, 1);
    order.splice(index - 1, 0, id);
    update({ order });
  }
  async function clear(missesOnly: boolean) {
    const label = missesOnly ? '검색 실패 기록 초기화' : '가사 검색 캐시 삭제';
    if (!(await confirmAction(label, '직접 선택한 가사와 번역 캐시는 유지됩니다.', '삭제', true))) {
      return;
    }
    setBusy(true);
    try {
      await clearDiscovery(missesOnly);
      refresh();
      setMessage(label + ' 완료');
    } catch {
      setMessage('검색 캐시를 삭제하지 못했습니다.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <SettingsPage>
      <SettingsSection title="가사 조회" nativeContent>
        <Choice
          label="조회 방식"
          value={options.policy}
          disabled={disabled}
          options={(Object.keys(policies) as Policy[]).map((value) => ({
            value,
            label: policies[value],
          }))}
          onChange={(policy) => update({ policy })}
        />
        <Note>{descriptions[options.policy]}</Note>
        <Note>
          활성화한 소스에서 직접 선택한 가사가 항상 우선합니다. 나머지 소스는 아래 순서대로
          확인합니다.
        </Note>
        {!!error && <Note>{error}</Note>}
        {loadError && (
          <Action label="다시 불러오기" onPress={() => void load(true)} disabled={loading} />
        )}
      </SettingsSection>
      {options.order.map((id, index) => {
        const active = !options.disabled.includes(id);
        const adapter = lyricsAdapters[id];
        const label = providerLabels[id];
        const state = status[id] ?? (adapter.network ? '조회 전' : '기기 내 처리');
        return (
          <SettingsSection
            key={id}
            title={id === 'custom' ? '직접 선택' : '우선순위 ' + index}
            nativeContent
          >
            <Toggle
              label={label}
              value={active}
              disabled={disabled}
              onChange={(on) =>
                update({
                  disabled: on
                    ? options.disabled.filter((item) => item !== id)
                    : [...options.disabled, id],
                })
              }
            />
            <Note>{adapter.formats + '\n' + (active ? state : '사용 안 함')}</Note>
            {index > 1 && (
              <Action
                label={label + ' 한 칸 위로'}
                disabled={disabled}
                onPress={() => moveUp(index)}
              />
            )}
          </SettingsSection>
        );
      })}
      <SettingsSection title="연결 관리">
        <SettingsLink
          title="Synology NAS"
          description="계정 및 서버 연결"
          icon="server-outline"
          href="/settings/cloud/synology"
        />
      </SettingsSection>
      <SettingsSection title="검색 캐시" nativeContent>
        <Note>
          검색 결과가 없는 곡은 24시간 동안 다시 찾지 않습니다. LRCLIB 원문은 검색 중 메모리에만
          보관하며, 번역 시 별도로 저장할 수 있습니다.
        </Note>
        <Action
          label="검색 실패 기록 초기화"
          disabled={disabled}
          onPress={() => void clear(true)}
        />
        <Action
          label="가사 검색 캐시 삭제"
          disabled={disabled}
          destructive
          onPress={() => void clear(false)}
        />
        {!!message && <Note>{message}</Note>}
      </SettingsSection>
    </SettingsPage>
  );
}
