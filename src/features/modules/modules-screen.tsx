import { useEffect, useState } from 'react';
import { ActivityIndicator, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import { File } from 'expo-file-system';
import { router } from 'expo-router';
import Ionicons from '@expo/vector-icons/Ionicons';
import {
  SDK_VERSION,
  type ModulePermissions,
  type ModuleType,
  type PlatformTarget,
} from '@yeongdumusic/provider-sdk';
import { Text } from '@/components/text';
import { TextInput } from '@/components/text-input';
import { AnimatedSwitch } from '@/components/animated-switch';
import { SettingsPage, SettingsSection } from '@/features/settings/settings-ui';
import { PlaylistSheet } from '@/features/playlists/dialogs';
import {
  useModuleStore,
  type ModuleInspectionResult,
} from '@/services/modules/module-manager';
import { getPlatformModulePolicy } from '@/services/modules/js-runtime';
import { musicProviders, isBuiltInProvider } from '@/services/music-providers/registry';
import { useColors } from '@/theme/tokens';
import { foregroundColor } from '@/theme/appearance';

const TYPE_LABELS: Record<ModuleType, string> = {
  declarative: 'JSON 선언형',
  javascript: 'JavaScript',
  'external-adapter': '외부 어댑터',
};

function summarizePermissions(permissions: ModulePermissions): string[] {
  const list: string[] = [];
  if (permissions.network?.allowedHosts?.length) {
    list.push(`네트워크 허용 호스트: ${permissions.network.allowedHosts.join(', ')}`);
  }
  if (permissions.network?.allowLocalNetwork) {
    list.push('로컬/내부망(NAS) 서버 접근');
  }
  if (permissions.network?.allowHttp) {
    list.push('비암호화 HTTP 연결 허용');
  }
  if (permissions.auth) {
    list.push('모듈 전용 인증 정보 사용');
  }
  if (permissions.storage) {
    list.push('모듈 전용 격리 저장소');
  }
  if (permissions.libraryRead) {
    list.push('음악 목록 조회');
  }
  if (permissions.playback) {
    list.push('음악 재생 소스 제공');
  }
  if (permissions.download) {
    list.push('음악 다운로드');
  }
  if (permissions.filePicker) {
    list.push('제한된 파일 선택기');
  }
  return list;
}

export function ModulesScreen() {
  const colors = useColors();
  const primaryText = foregroundColor(colors.tint);
  const ready = useModuleStore((state) => state.ready);
  const modulesMap = useModuleStore((state) => state.modules);
  const instancesMap = useModuleStore((state) => state.instances);
  const bootstrap = useModuleStore((state) => state.bootstrap);
  const inspectPackageBytes = useModuleStore((state) => state.inspectPackageBytes);
  const inspectJsonModuleText = useModuleStore((state) => state.inspectJsonModuleText);
  const inspectPackageUrl = useModuleStore((state) => state.inspectPackageUrl);
  const installModule = useModuleStore((state) => state.installModule);
  const setModuleEnabled = useModuleStore((state) => state.setModuleEnabled);

  const [urlOpen, setUrlOpen] = useState(false);
  const [urlInput, setUrlInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [pending, setPending] = useState<ModuleInspectionResult | null>(null);

  useEffect(() => {
    if (!ready) {
      void bootstrap();
    }
  }, [ready, bootstrap]);

  let platformTarget: PlatformTarget | 'web' = 'web';
  if (Platform.OS === 'ios') {
    platformTarget = 'ios';
  } else if (Platform.OS === 'android') {
    platformTarget = 'android';
  }
  const policy = getPlatformModulePolicy(platformTarget);
  const modules = Object.values(modulesMap);
  const instances = Object.values(instancesMap);
  const builtIns = musicProviders.filter((provider) => isBuiltInProvider(provider.id));

  async function importLocalFile() {
    setError(null);
    setNotice(null);
    try {
      const picked = await DocumentPicker.getDocumentAsync({
        copyToCacheDirectory: true,
        multiple: false,
      });
      if (picked.canceled || !picked.assets[0]) {
        return;
      }
      setBusy(true);
      const asset = picked.assets[0];
      const file = new File(asset.uri);
      const nameLower = (asset.name ?? '').toLowerCase();
      if (nameLower.endsWith('.json')) {
        const text = await file.text();
        setPending(inspectJsonModuleText(text, asset.name || 'local-json'));
      } else {
        const buffer = await file.arrayBuffer();
        setPending(inspectPackageBytes(new Uint8Array(buffer), asset.name || 'local-package'));
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '모듈 파일을 검증하지 못했습니다.');
    } finally {
      setBusy(false);
    }
  }

  async function importFromUrl() {
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      const result = await inspectPackageUrl(urlInput);
      setUrlOpen(false);
      setUrlInput('');
      setPending(result);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '원격 모듈을 가져오지 못했습니다.');
    } finally {
      setBusy(false);
    }
  }

  async function confirmInstall() {
    if (!pending) {
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const record = await installModule(pending.pkg, pending.pkg.manifest.permissions);
      setPending(null);
      setNotice(`${record.manifest.name} (${record.manifest.version}) 모듈을 설치했습니다.`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '모듈을 설치하지 못했습니다.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <SettingsPage
      overlay={
        <>
          {urlOpen && (
            <PlaylistSheet wide title="HTTPS URL로 모듈 가져오기" onClose={() => setUrlOpen(false)}>
              <View style={styles.modalBody}>
                <Text style={[styles.hint, { color: colors.muted }]}>
                  신뢰할 수 있는 HTTPS 주소의 `.ydmodule` 또는 선언형 `.json` 모듈을 내려받아 검증합니다.
                  자동 실행되지 않으며, 권한 승인 후 설치됩니다.
                </Text>
                <TextInput
                  accessibilityLabel="모듈 HTTPS URL"
                  placeholder="https://example.com/my-provider.ydmodule"
                  placeholderTextColor={colors.muted}
                  value={urlInput}
                  onChangeText={setUrlInput}
                  autoCapitalize="none"
                  autoCorrect={false}
                  keyboardType="url"
                  style={[
                    styles.input,
                    { color: colors.text, backgroundColor: colors.background, borderColor: colors.separator },
                  ]}
                />
                <Pressable
                  accessibilityRole="button"
                  disabled={busy || !urlInput.trim()}
                  onPress={() => void importFromUrl()}
                  style={[
                    styles.primaryButton,
                    { backgroundColor: colors.tint, opacity: busy || !urlInput.trim() ? 0.5 : 1 },
                  ]}
                >
                  {busy ? (
                    <ActivityIndicator color={primaryText} />
                  ) : (
                    <Text style={[styles.primaryText, { color: primaryText }]}>다운로드 및 검증</Text>
                  )}
                </Pressable>
              </View>
            </PlaylistSheet>
          )}
          {pending && (
            <PlaylistSheet
              wide
              title={pending.existing ? '모듈 업데이트 및 권한 확인' : '모듈 설치 및 권한 승인'}
              onClose={() => {
                if (!busy) {
                  setPending(null);
                }
              }}
            >
              <ScrollView contentContainerStyle={styles.modalBody}>
                <Text style={[styles.moduleTitle, { color: colors.text }]}>
                  {pending.pkg.manifest.name} · v{pending.pkg.manifest.version}
                </Text>
                <Text style={[styles.hint, { color: colors.muted }]}>
                  ID: {pending.pkg.manifest.id} · 유형: {TYPE_LABELS[pending.pkg.manifest.type]} ·
                  제작자: {pending.pkg.manifest.author}
                </Text>
                <Text style={[styles.hint, { color: colors.muted }]}>
                  출처: {pending.pkg.sourceOrigin}
                </Text>
                <Text style={[styles.hint, { color: colors.muted }]}>
                  SHA-256: {pending.pkg.sha256.slice(0, 24)}… ·{' '}
                  {pending.pkg.signatureStatus.verified ? '서명 검증됨' : '서명 미검증'}
                </Text>
                {!pending.platformSupported && (
                  <Text style={[styles.warning, { color: colors.tint }]}>
                    {pending.platformReason ?? '현재 플랫폼에서 이 모듈 형식을 실행할 수 없습니다.'}
                  </Text>
                )}
                {pending.permissionDiff.changed && (
                  <View style={[styles.diffBox, { borderColor: colors.tint }]}>
                    <Text style={[styles.label, { color: colors.tint }]}>
                      추가된 권한 (재승인 필요)
                    </Text>
                    {pending.permissionDiff.added.map((line) => (
                      <Text key={line} style={[styles.hint, { color: colors.text }]}>
                        • {line}
                      </Text>
                    ))}
                  </View>
                )}
                <Text style={[styles.label, { color: colors.text }]}>요청 권한</Text>
                {summarizePermissions(pending.pkg.manifest.permissions).map((line) => (
                  <Text key={line} style={[styles.hint, { color: colors.muted }]}>
                    • {line}
                  </Text>
                ))}
                <Pressable
                  accessibilityRole="button"
                  disabled={busy || !pending.platformSupported}
                  onPress={() => void confirmInstall()}
                  style={[
                    styles.primaryButton,
                    {
                      backgroundColor: colors.tint,
                      opacity: busy || !pending.platformSupported ? 0.5 : 1,
                    },
                  ]}
                >
                  {busy ? (
                    <ActivityIndicator color={primaryText} />
                  ) : (
                    <Text style={[styles.primaryText, { color: primaryText }]}>
                      {pending.existing ? '권한 승인 및 업데이트' : '권한 승인 및 설치'}
                    </Text>
                  )}
                </Pressable>
              </ScrollView>
            </PlaylistSheet>
          )}
        </>
      }
    >
      <SettingsSection
        title="런타임 지원 상태"
        description={`현재 앱 Provider SDK v${SDK_VERSION}. 모듈 추가·업데이트는 앱 재빌드 없이 수행됩니다.`}
      >
        <View style={styles.card}>
          <Text style={[styles.hint, { color: colors.text }]}>
            JSON 선언형 모듈: {policy.declarative.supported ? '동적 설치 지원' : '미지원'}
          </Text>
          <Text style={[styles.hint, { color: colors.text }]}>
            외부 Provider 어댑터: {policy['external-adapter'].supported ? '동적 연결 지원' : '미지원'}
          </Text>
          <Text style={[styles.hint, { color: policy.javascript.supported ? colors.text : colors.muted }]}>
            JavaScript 동적 모듈:{' '}
            {policy.javascript.supported
              ? `지원 (${policy.javascript.engine})`
              : '제한됨'}
          </Text>
          {policy.javascript.reason ? (
            <Text style={[styles.hint, { color: colors.muted }]}>{policy.javascript.reason}</Text>
          ) : null}
        </View>
      </SettingsSection>

      <SettingsSection title="모듈 설치">
        <View style={styles.actions}>
          <Pressable
            accessibilityRole="button"
            disabled={busy}
            onPress={() => void importLocalFile()}
            style={[styles.primaryButton, { backgroundColor: colors.tint }]}
          >
            <Ionicons name="document-outline" size={18} color={primaryText} />
            <Text style={[styles.primaryText, { color: primaryText }]}>
              로컬 파일 (.ydmodule / .json)
            </Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            disabled={busy}
            onPress={() => setUrlOpen(true)}
            style={[
              styles.secondaryButton,
              { borderColor: colors.separator, backgroundColor: colors.surface },
            ]}
          >
            <Ionicons name="link-outline" size={18} color={colors.tint} />
            <Text style={{ color: colors.tint, fontWeight: '700' }}>HTTPS URL로 가져오기</Text>
          </Pressable>
        </View>
        {error ? <Text style={[styles.feedback, { color: colors.tint }]}>{error}</Text> : null}
        {notice ? <Text style={[styles.feedback, { color: colors.text }]}>{notice}</Text> : null}
      </SettingsSection>

      <SettingsSection
        title={`설치된 사용자 모듈 (${modules.length})`}
        description="모듈을 눌러 인스턴스 연결, 설정 입력, 업데이트, 제거를 수행할 수 있습니다."
      >
        {modules.length === 0 ? (
          <View style={styles.card}>
            <Text style={[styles.hint, { color: colors.muted }]}>
              아직 설치된 사용자 모듈이 없습니다.
            </Text>
          </View>
        ) : (
          modules.map((mod) => {
            const count = instances.filter((inst) => inst.moduleId === mod.manifest.id).length;
            return (
              <Pressable
                key={mod.manifest.id}
                accessibilityRole="button"
                onPress={() =>
                  router.push({
                    pathname: '/settings/modules/[id]',
                    params: { id: mod.manifest.id },
                  })
                }
                style={styles.moduleRow}
              >
                <Ionicons name="extension-puzzle-outline" size={24} color={colors.tint} />
                <View style={styles.moduleCopy}>
                  <Text style={[styles.moduleTitle, { color: colors.text }]}>
                    {mod.manifest.name}
                  </Text>
                  <Text style={[styles.hint, { color: colors.muted }]}>
                    {TYPE_LABELS[mod.manifest.type]} · v{mod.manifest.version} · {mod.manifest.author}
                  </Text>
                  <Text style={[styles.hint, { color: colors.muted }]}>
                    SDK {mod.manifest.sdkVersion} · 연결 인스턴스 {count}개
                  </Text>
                </View>
                <AnimatedSwitch
                  accessibilityLabel={`${mod.manifest.name} 활성화`}
                  value={mod.enabled}
                  onValueChange={(next) => void setModuleEnabled(mod.manifest.id, next)}
                />
              </Pressable>
            );
          })
        )}
      </SettingsSection>

      <SettingsSection title={`내장 Provider (${builtIns.length})`}>
        {builtIns.map((provider) => (
          <View key={provider.id} style={styles.builtInRow}>
            <Ionicons name="checkmark-circle-outline" size={20} color={colors.muted} />
            <View style={styles.moduleCopy}>
              <Text style={[styles.label, { color: colors.text }]}>{provider.name}</Text>
              <Text style={[styles.hint, { color: colors.muted }]}>ID: {provider.id}</Text>
            </View>
          </View>
        ))}
      </SettingsSection>
    </SettingsPage>
  );
}

const styles = StyleSheet.create({
  card: { padding: 16, gap: 6 },
  actions: { padding: 16, gap: 10 },
  feedback: { paddingHorizontal: 16, paddingBottom: 14, fontSize: 13, lineHeight: 19 },
  moduleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 14,
  },
  builtInRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  moduleCopy: { flex: 1, gap: 2 },
  moduleTitle: { fontSize: 16, fontWeight: '700' },
  label: { fontSize: 14, fontWeight: '700' },
  hint: { fontSize: 12, lineHeight: 18 },
  warning: { fontSize: 13, lineHeight: 19, fontWeight: '600' },
  diffBox: { borderWidth: 1, borderRadius: 12, padding: 12, gap: 4 },
  modalBody: { padding: 22, gap: 12 },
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
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 16,
  },
  secondaryButton: {
    minHeight: 46,
    borderRadius: 12,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 16,
  },
  primaryText: { fontSize: 14, fontWeight: '700' },
});
