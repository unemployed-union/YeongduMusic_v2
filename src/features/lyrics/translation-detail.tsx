import { useEffect, useRef, useState } from 'react';
import { AppState, Linking, Platform } from 'react-native';
import {
  SettingsPage,
  SettingsSection,
  SettingsNativeContent,
} from '@/features/settings/settings-ui';
import { useLyricsTranslationStore } from '@/stores/lyrics-translation';
import { changeKey } from '@/services/lyrics/translation-api';
import { translationStats } from '@/services/lyrics/translation-cache';
import { deleteTranslations } from '@/services/lyrics/translation-service';
import { translationProvider } from '@/services/lyrics/translation-providers';
import {
  providerNames,
  qualities,
  priceDate,
  resolveModel,
  modelInfo,
  type AiProvider,
  type Engine,
  type ProviderId,
} from '@/services/lyrics/translation-models';
import { confirmAction } from './translation-consent';
import { Action, Choice, KeyField, Note, Toggle } from './translation-fields';
import { LyricsTranslationSettings } from './translation-settings';

const links = {
  openai: 'https://platform.openai.com/api-keys',
  gemini: 'https://aistudio.google.com/apikey',
};

function Connection({ engine, provider }: { engine: Engine; provider: AiProvider }) {
  const [draft, setDraft] = useState('');
  const [visible, setVisible] = useState(false);
  const [status, setStatus] = useState('연결 테스트 전');
  const [busy, setBusy] = useState(false);
  const request = useRef<AbortController | null>(null);
  const name = providerNames[provider];
  const { model } = resolveModel(engine);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state !== 'active') {
        setVisible(false);
        setDraft('');
      }
    });
    return () => {
      subscription.remove();
      request.current?.abort();
    };
  }, []);
  useEffect(() => {
    if (!draft) {
      return;
    }
    const timer = setTimeout(() => {
      setVisible(false);
      setDraft('');
    }, 120000);
    return () => clearTimeout(timer);
  }, [draft]);

  async function run(action: 'save' | 'test' | 'delete') {
    if (request.current) {
      return;
    }
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setVisible(false);
    try {
      if (action === 'test') {
        setStatus('저장된 키로 모델 정보 확인 중…');
        await translationProvider(engine).test?.(controller.signal);
        setStatus('인증 및 모델 정보 조회 성공 · ' + model);
      } else {
        if (
          action === 'delete' &&
          !(await confirmAction(
            name + ' 연결 해제',
            '이 기기에서 저장된 키를 삭제합니다. 번역 캐시는 유지됩니다.',
            '삭제',
            true,
          ))
        ) {
          return;
        }
        if (controller.signal.aborted) {
          return;
        }
        await changeKey(provider, action === 'save' ? draft.trim() : null);
        setDraft('');
        setStatus(
          action === 'save' ? '키 저장 완료 · 연결 테스트 전' : '키 삭제 완료 · 연결 해제됨',
        );
      }
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'API 연결 정보를 확인해 주세요.');
    } finally {
      request.current = null;
      setBusy(false);
    }
  }

  return (
    <SettingsSection title={name + ' 연결'} nativeContent>
      <Note>
        개인 API 사용료는 ChatGPT·Gemini 구독과 별도로 청구될 수 있습니다. 제공사는 서버 보관을
        권장합니다. 이 앱은 기기에서 직접 연결하며 SecureStore로도 실행 중 키 추출을 완전히 막을 수
        없습니다.
      </Note>
      <Action
        label={name + ' API 키 발급 페이지 열기'}
        onPress={() => {
          void Linking.openURL(links[provider]).catch(() =>
            setStatus('발급 페이지를 열지 못했습니다.'),
          );
        }}
      />
      <KeyField
        label={name + ' 새 API 키'}
        value={draft}
        onChange={(text) => {
          if (!text) {
            setVisible(false);
          }
          setDraft(text);
        }}
        secure={!visible}
        disabled={busy}
      />
      <Toggle
        label="입력 중인 키 보기"
        value={visible}
        disabled={busy || !draft}
        onChange={setVisible}
      />
      <Action
        label="키 저장 또는 교체"
        disabled={busy || !draft.trim()}
        onPress={() => void run('save')}
      />
      <Action
        label="저장된 키로 연결 테스트"
        disabled={busy || !!draft}
        onPress={() => void run('test')}
      />
      <Note>{status}</Note>
      <Note>
        모델 정보만 조회합니다. 실제 번역 권한과 잔여 한도는 생성 요청 때 확인됩니다. 저장한 키는
        다시 표시하지 않습니다.
      </Note>
      <Action
        label="키 삭제 및 연결 해제"
        disabled={busy}
        destructive
        onPress={() => void run('delete')}
      />
    </SettingsSection>
  );
}

function Statistics({ provider }: { provider: ProviderId }) {
  const [stats, setStats] = useState<Awaited<ReturnType<typeof translationStats>>>();
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    let active = true;
    translationStats(provider)
      .then((value) => {
        if (active) {
          setStats(value);
          setError('');
        }
      })
      .catch(() => {
        if (active) {
          setError('번역 캐시를 읽지 못했습니다.');
        }
      });
    return () => {
      active = false;
    };
  }, [provider, revision]);

  async function clear(all: boolean) {
    const name = all ? '모든 서비스' : providerNames[provider];
    if (
      !(await confirmAction(
        name + ' 번역 삭제',
        '저장된 원문 사본과 번역만 삭제합니다. 다시 번역하면 비용이 발생할 수 있습니다.',
        '삭제',
        true,
      ))
    ) {
      return;
    }
    try {
      await deleteTranslations(all ? {} : { provider });
      useLyricsTranslationStore.getState().invalidateCache();
      setRevision((value) => value + 1);
    } catch {
      setError('번역 캐시를 삭제하지 못했습니다.');
    }
  }
  const usage = stats?.usage;
  return (
    <SettingsSection title={providerNames[provider] + ' 사용량 및 캐시'} nativeContent>
      {stats && (
        <Note>{`저장된 번역 ${stats.count}개 · 원문 포함 ${(stats.bytes / 1024).toFixed(1)} KB\n번역 ${usage?.requests ?? 0}회 · 캐시 적중 ${usage?.hits ?? 0}회`}</Note>
      )}
      {provider !== 'mymemory' && (
        <Note>{`입력 ${usage?.input ?? 0} · 출력 ${usage?.output ?? 0} 토큰 (추론 ${usage?.reasoning ?? 0} 포함)\n예상 비용 US$ ${(usage?.usd ?? 0).toFixed(6)}\n이 기기에서 받은 API 응답 기준입니다. ${priceDate} 표준 단가로 계산하며 할인·무료 한도와 실제 청구액은 다를 수 있습니다.`}</Note>
      )}
      {!!error && <Note>{error}</Note>}
      <Action label="사용량 새로고침" onPress={() => setRevision((value) => value + 1)} />
      <Action
        label={providerNames[provider] + ' 번역 캐시 삭제'}
        destructive
        disabled={!stats?.count}
        onPress={() => void clear(false)}
      />
      <Action label="전체 번역 캐시 삭제" destructive onPress={() => void clear(true)} />
    </SettingsSection>
  );
}

function choices<T extends string>(labels: Record<T, string>) {
  return (Object.keys(labels) as T[]).map((value) => ({ value, label: labels[value] }));
}

export function TranslationDetail() {
  const state = useLyricsTranslationStore();
  const { engine, configure } = state;
  const { provider, quality } = engine;
  const disabled = !state.ready || state.loading || state.saving || state.loadError;
  const choice = resolveModel(engine);
  const ai = provider !== 'mymemory';
  const native = Platform.OS !== 'web';
  function update(patch: Partial<Engine>) {
    void configure({ ...engine, ...patch }).catch(() => {});
  }

  return (
    <SettingsPage>
      <SettingsSection title="번역 서비스" nativeContent>
        <Choice
          label="서비스"
          value={provider}
          disabled={disabled}
          options={choices(providerNames).filter((entry) => native || entry.value === 'mymemory')}
          onChange={(value) => update({ provider: value })}
        />
        {ai && native && (
          <Toggle
            label="원문 언어 자동 감지"
            value={engine.detect}
            disabled={disabled}
            onChange={(detect) => update({ detect })}
          />
        )}
      </SettingsSection>
      <SettingsSection title="표시 및 언어" nativeContent>
        <LyricsTranslationSettings />
      </SettingsSection>
      {ai && native && (
        <SettingsSection title="번역 품질" nativeContent>
          <Choice
            label="품질"
            value={quality}
            disabled={disabled}
            options={choices(qualities)}
            onChange={(value) => update({ quality: value })}
          />
          {quality === 'custom' && (
            <>
              <Choice
                label="모델 ID"
                value={choice.model}
                disabled={disabled}
                options={translationProvider(engine).models.map(({ id }) => ({
                  value: id,
                  label: id,
                }))}
                onChange={(model) => update({ [provider]: { model, effort: choice.effort } })}
              />
              <Choice
                label="추론 수준"
                value={choice.effort}
                disabled={disabled}
                options={modelInfo(provider, choice).levels.map((value) => ({
                  value,
                  label: value,
                }))}
                onChange={(effort) => update({ [provider]: { model: choice.model, effort } })}
              />
            </>
          )}
          <Note>
            {choice.model +
              ' · ' +
              choice.effort +
              '\n빠른 번역은 비용과 속도를 우선합니다. 추론 수준이 높으면 시간과 비용이 늘어날 수 있습니다.'}
          </Note>
        </SettingsSection>
      )}
      {ai && native && (
        <SettingsNativeContent>
          <Connection key={provider + choice.model} engine={engine} provider={provider} />
        </SettingsNativeContent>
      )}
      {native ? (
        <SettingsNativeContent>
          <Statistics key={provider} provider={provider} />
        </SettingsNativeContent>
      ) : (
        <SettingsSection title="기기 지원" nativeContent>
          <Note>개인 API 키와 영구 번역 캐시는 Android 및 iOS 앱에서 지원합니다.</Note>
        </SettingsSection>
      )}
    </SettingsPage>
  );
}
