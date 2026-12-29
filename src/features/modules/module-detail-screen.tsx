import { useState } from 'react';
import { ActivityIndicator, Alert, Pressable, StyleSheet, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { validateSettingValues } from '@yeongdumusic/provider-sdk';
import { Text } from '@/components/text';
import { TextInput } from '@/components/text-input';
import { AnimatedSwitch } from '@/components/animated-switch';
import { SettingsPage, SettingsSection } from '@/features/settings/settings-ui';
import { useModuleStore } from '@/services/modules/module-manager';
import { DynamicSettingsForm } from './dynamic-settings-form';
import { useColors } from '@/theme/tokens';
import { foregroundColor } from '@/theme/appearance';

export function ModuleDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const colors = useColors();
  const primaryText = foregroundColor(colors.tint);
  const mod = useModuleStore((state) => (id ? state.modules[id] : undefined));
  const instances = useModuleStore((state) =>
    Object.values(state.instances).filter((inst) => inst.moduleId === id),
  );
  const runtimeStates = useModuleStore((state) => state.runtimeStates);
  const setModuleEnabled = useModuleStore((state) => state.setModuleEnabled);
  const rollbackModule = useModuleStore((state) => state.rollbackModule);
  const uninstallModule = useModuleStore((state) => state.uninstallModule);
  const createInstance = useModuleStore((state) => state.createInstance);
  const removeInstance = useModuleStore((state) => state.removeInstance);
  const testInstanceConnection = useModuleStore((state) => state.testInstanceConnection);
  const refreshInstance = useModuleStore((state) => state.refreshInstance);

  const [name, setName] = useState('');
  const [values, setValues] = useState<Record<string, string | number | boolean>>({});
  const [secrets, setSecrets] = useState<Record<string, string>>({});
  const [allowHttp, setAllowHttp] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (!mod) {
    return (
      <SettingsPage>
        <SettingsSection title="모듈">
          <View style={styles.card}>
            <Text style={{ color: colors.muted }}>모듈을 찾을 수 없습니다.</Text>
            <Pressable onPress={() => router.back()}>
              <Text style={{ color: colors.tint }}>목록으로 돌아가기</Text>
            </Pressable>
          </View>
        </SettingsSection>
      </SettingsPage>
    );
  }

  async function addInstance() {
    if (!mod) {
      return;
    }
    const secretKeys = new Set(Object.keys(secrets).filter((k) => secrets[k]));
    const check = validateSettingValues(mod.manifest.settings, values, secretKeys);
    setErrors(check.errors);
    if (!check.valid) {
      return;
    }
    setBusy(true);
    setError(null);
    setFeedback(null);
    try {
      const created = await createInstance({
        moduleId: mod.manifest.id,
        name: name || mod.manifest.name,
        settings: values,
        secrets,
        allowHttpForApprovedServer: allowHttp,
      });
      setName('');
      setValues({});
      setSecrets({});
      setFeedback(`'${created.name}' 인스턴스를 추가했습니다.`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '인스턴스를 추가하지 못했습니다.');
    } finally {
      setBusy(false);
    }
  }

  function confirmUninstall() {
    if (!mod) {
      return;
    }
    Alert.alert(
      '모듈 제거',
      `${mod.manifest.name} 모듈을 제거할까요? 기존 플레이리스트와 좋아요 데이터는 삭제되지 않고 보관됩니다.`,
      [
        { text: '취소', style: 'cancel' },
        {
          text: '제거',
          style: 'destructive',
          onPress: () => {
            void uninstallModule(mod.manifest.id).then(() => router.back());
          },
        },
      ],
    );
  }

  return (
    <SettingsPage>
      <SettingsSection title="모듈 정보">
        <View style={styles.card}>
          <Text style={[styles.title, { color: colors.text }]}>{mod.manifest.name}</Text>
          <Text style={[styles.hint, { color: colors.muted }]}>
            {mod.manifest.description}
          </Text>
          <Text style={[styles.hint, { color: colors.muted }]}>
            ID: {mod.manifest.id} · v{mod.manifest.version} · SDK {mod.manifest.sdkVersion}
          </Text>
          <Text style={[styles.hint, { color: colors.muted }]}>
            SHA-256: {mod.sha256.slice(0, 24)}…
          </Text>
          <View style={styles.rowBetween}>
            <Text style={[styles.label, { color: colors.text }]}>모듈 활성화</Text>
            <AnimatedSwitch
              accessibilityLabel="모듈 활성화"
              value={mod.enabled}
              onValueChange={(next) => void setModuleEnabled(mod.manifest.id, next)}
            />
          </View>
          {mod.previousVersion && (
            <Pressable
              accessibilityRole="button"
              disabled={busy}
              onPress={() => {
                void rollbackModule(mod.manifest.id)
                  .then(() => setFeedback(`이전 버전(v${mod.previousVersion!.manifest.version})으로 복구했습니다.`))
                  .catch((cause) => setError(cause instanceof Error ? cause.message : '복구 실패'));
              }}
              style={[styles.secondaryButton, { borderColor: colors.separator }]}
            >
              <Text style={{ color: colors.tint, fontWeight: '600' }}>
                이전 버전(v{mod.previousVersion.manifest.version})으로 복구
              </Text>
            </Pressable>
          )}
        </View>
      </SettingsSection>

      <SettingsSection
        title={`연결된 인스턴스 (${instances.length})`}
        description="같은 모듈로 여러 서버 또는 계정을 동시에 연결할 수 있습니다."
      >
        {instances.length === 0 ? (
          <View style={styles.card}>
            <Text style={[styles.hint, { color: colors.muted }]}>연결된 인스턴스가 없습니다.</Text>
          </View>
        ) : (
          instances.map((inst) => {
            const rt = runtimeStates[inst.instanceId];
            return (
              <View key={inst.instanceId} style={styles.card}>
                <Text style={[styles.label, { color: colors.text }]}>{inst.name}</Text>
                <Text style={[styles.hint, { color: colors.muted }]}>
                  ID: module:{inst.instanceId} · 곡 {rt?.songs.length ?? 0}곡
                </Text>
                {rt?.error ? (
                  <Text style={[styles.hint, { color: colors.tint }]}>{rt.error}</Text>
                ) : null}
                <View style={styles.buttonRow}>
                  <Pressable
                    accessibilityRole="button"
                    disabled={busy}
                    onPress={() => {
                      setBusy(true);
                      setError(null);
                      void testInstanceConnection(inst.instanceId)
                        .then(setFeedback)
                        .catch((cause) =>
                          setError(cause instanceof Error ? cause.message : '연결 테스트 실패'),
                        )
                        .finally(() => setBusy(false));
                    }}
                    style={[styles.smallButton, { borderColor: colors.separator }]}
                  >
                    <Text style={{ color: colors.tint, fontWeight: '600' }}>연결 확인</Text>
                  </Pressable>
                  <Pressable
                    accessibilityRole="button"
                    disabled={busy}
                    onPress={() => {
                      setBusy(true);
                      setError(null);
                      void refreshInstance(inst.instanceId)
                        .then(() => setFeedback(`'${inst.name}' 음악 목록을 갱신했습니다.`))
                        .catch((cause) =>
                          setError(cause instanceof Error ? cause.message : '목록 갱신 실패'),
                        )
                        .finally(() => setBusy(false));
                    }}
                    style={[styles.smallButton, { borderColor: colors.separator }]}
                  >
                    <Text style={{ color: colors.tint, fontWeight: '600' }}>목록 갱신</Text>
                  </Pressable>
                  <Pressable
                    accessibilityRole="button"
                    disabled={busy}
                    onPress={() => void removeInstance(inst.instanceId)}
                    style={[styles.smallButton, { borderColor: colors.separator }]}
                  >
                    <Text style={{ color: colors.muted }}>제거</Text>
                  </Pressable>
                </View>
              </View>
            );
          })
        )}
      </SettingsSection>

      <SettingsSection
        title="새 인스턴스 추가"
        description="설정 화면은 모듈의 manifest 스키마를 기반으로 영두뮤직이 직접 생성합니다."
      >
        <View style={styles.card}>
          <Text style={[styles.label, { color: colors.text }]}>표시 이름</Text>
          <TextInput
            accessibilityLabel="인스턴스 표시 이름"
            value={name}
            onChangeText={setName}
            placeholder={mod.manifest.name}
            placeholderTextColor={colors.muted}
            style={[
              styles.input,
              { color: colors.text, backgroundColor: colors.background, borderColor: colors.separator },
            ]}
          />
          <DynamicSettingsForm
            schema={mod.manifest.settings}
            values={values}
            secrets={secrets}
            errors={errors}
            disabled={busy}
            onChangeValue={(key, value) => setValues((prev) => ({ ...prev, [key]: value }))}
            onChangeSecret={(key, value) => setSecrets((prev) => ({ ...prev, [key]: value }))}
          />
          {mod.manifest.permissions.network?.allowHttp && (
            <View style={styles.rowBetween}>
              <Text style={[styles.hint, { color: colors.muted, flex: 1 }]}>
                승인된 서버에 HTTP 연결 허용
              </Text>
              <AnimatedSwitch
                accessibilityLabel="승인된 서버 HTTP 연결 허용"
                value={allowHttp}
                onValueChange={setAllowHttp}
              />
            </View>
          )}
          {error ? <Text style={[styles.hint, { color: colors.tint }]}>{error}</Text> : null}
          {feedback ? <Text style={[styles.hint, { color: colors.text }]}>{feedback}</Text> : null}
          <Pressable
            accessibilityRole="button"
            disabled={busy}
            onPress={() => void addInstance()}
            style={[styles.primaryButton, { backgroundColor: colors.tint, opacity: busy ? 0.5 : 1 }]}
          >
            {busy ? (
              <ActivityIndicator color={primaryText} />
            ) : (
              <Text style={[styles.primaryText, { color: primaryText }]}>인스턴스 저장</Text>
            )}
          </Pressable>
        </View>
      </SettingsSection>

      <SettingsSection title="관리">
        <View style={styles.card}>
          <Pressable
            accessibilityRole="button"
            disabled={busy}
            onPress={confirmUninstall}
            style={[styles.secondaryButton, { borderColor: colors.tint }]}
          >
            <Text style={{ color: colors.tint, fontWeight: '700' }}>모듈 제거</Text>
          </Pressable>
        </View>
      </SettingsSection>
    </SettingsPage>
  );
}

const styles = StyleSheet.create({
  card: { padding: 16, gap: 10 },
  title: { fontSize: 18, fontWeight: '800' },
  label: { fontSize: 14, fontWeight: '600' },
  hint: { fontSize: 12, lineHeight: 18 },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  buttonRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  smallButton: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  input: {
    minHeight: 46,
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 14,
    fontSize: 15,
  },
  primaryButton: {
    minHeight: 46,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondaryButton: {
    minHeight: 44,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryText: { fontSize: 14, fontWeight: '700' },
});
