import { Alert } from 'react-native';
import { useLoudness } from '@/stores/loudness';
import { normalization } from '@/services/loudness/runtime';
import { analyzer } from '@/services/loudness/source';

export const modes = [
  { value: 'auto', label: '자동' },
  { value: 'track', label: '곡 기준' },
  { value: 'album', label: '앨범 기준' },
] as const;

export const targets = [
  { value: '-23', label: '조용하게 · -23 LUFS' },
  { value: '-18', label: '표준 · -18 LUFS' },
  { value: '-14', label: '크게 · -14 LUFS' },
] as const;

export function useLoudnessSettings() {
  const state = useLoudness();
  const disabled = !state.ready || state.saving || state.loading || state.loadError;
  const notes = [
    '큰 소리만 줄이며 조용한 곡은 증폭하지 않습니다.',
    '자동은 앨범 순서대로 들을 때만 앨범 기준을 사용합니다. 앨범 정보가 없으면 곡 기준을 사용합니다.',
    analyzer
      ? '원격 음원은 태그만 확인합니다. 기기에 저장된 곡은 앱 사용 중에 분석하고 다음 재생부터 적용합니다.'
      : '이 빌드에서는 음량 태그만 지원합니다. Wi-Fi 확인과 파일 분석에는 새 앱 빌드가 필요합니다.',
  ];
  function clear() {
    Alert.alert(
      '음량 분석 데이터 삭제',
      '저장한 음량 정보만 지웁니다. 음악 파일은 그대로 유지됩니다.',
      [
        { text: '취소', style: 'cancel' },
        {
          text: '삭제',
          style: 'destructive',
          onPress: () => {
            void normalization.clear().then(
              () => Alert.alert('음량 분석 데이터를 삭제했습니다.'),
              () => Alert.alert('음량 분석 데이터를 삭제하지 못했습니다.'),
            );
          },
        },
      ],
    );
  }
  return {
    ...state,
    disabled,
    notes: notes.join('\n'),
    native: !!analyzer,
    clear,
    selectTarget(value: string) {
      const target = Number(value);
      if (target === -23 || target === -18 || target === -14) {
        state.update({ target });
      }
    },
  };
}
