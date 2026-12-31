import { Alert, Platform } from 'react-native';
import { readPreference, writePreference } from '@/services/preferences/storage';
import { providerNames, resolveModel, type Engine } from '@/services/lyrics/translation-models';

const disclosures = {
  mymemory: 'MyMemory 무료 번역 서비스로 가사와 선택한 언어를 전송합니다.',
  openai:
    'OpenAI API는 기본적으로 학습에 사용하지 않지만 안전 모니터링을 위해 통상 최대 30일 보관할 수 있습니다.',
  gemini:
    'Gemini 무료 API에서는 제품 개선 및 사람의 검토에 사용될 수 있습니다. 유료 API는 기본적으로 제품 개선에 사용하지 않습니다. 지역과 계정에 따라 달라집니다.',
};

export function confirmAction(title: string, message: string, button: string, destructive = false) {
  if (Platform.OS === 'web') {
    return Promise.resolve(window.confirm(title + '\n' + message));
  }
  return new Promise<boolean>((resolve) => {
    Alert.alert(
      title,
      message,
      [
        { text: '취소', style: 'cancel', onPress: () => resolve(false) },
        {
          text: button,
          style: destructive ? 'destructive' : 'default',
          onPress: () => resolve(true),
        },
      ],
      { cancelable: true, onDismiss: () => resolve(false) },
    );
  });
}

export async function consentToTranslation(engine: Engine, refresh: boolean, online = false) {
  const { provider } = engine;
  if (Platform.OS === 'web' && provider !== 'mymemory') {
    throw new Error('AI 번역은 Android 및 iOS 앱에서 지원합니다.');
  }
  const key = 'lyrics-consent-v1-' + provider;
  if (!online && !refresh && (await readPreference(key).catch(() => null)) === 'yes') {
    return true;
  }
  const service = providerNames[provider];
  const note =
    provider === 'mymemory'
      ? ''
      : service +
        '의 ' +
        resolveModel(engine).model +
        ' 모델로 가사와 언어를 전송합니다. 개인 API 계정에 비용이 발생할 수 있습니다.\n\n';
  const accepted = await confirmAction(
    service + (refresh ? ' · 다시 번역할까요?' : ' · 번역할까요?'),
    note +
      disclosures[provider] +
      (online
        ? '\n\nLRCLIB에서 가져온 이 곡의 가사를 외부로 전송하고 저장할 권한이 있는지 확인해 주세요.'
        : '') +
      '\n\n전송할 권한이 있는 가사만 번역하세요. 원문과 번역은 기기 캐시에 저장됩니다.',
    '동의하고 번역',
  );
  if (accepted && !online) {
    await writePreference(key, 'yes').catch(() => {});
  }
  return accepted;
}
