import { MusicSourceTrigger } from './music-source-trigger';
import { useRef, useState, type ReactNode } from 'react';
import { ActivityIndicator, Platform, Pressable, StyleSheet, View } from 'react-native';
import { Text } from '@/components/text';
import { router, type Href } from 'expo-router';
import { MusicSourceMenuContent } from './music-source-menu-content';
import { MusicSourceSheet } from './music-source-sheet';
import { useS3Store } from '@/stores/s3';
import { useMyboxStore } from '@/stores/mybox';
import { fallbackMusicSourceLabel } from '@/services/music-source';
import { useGoogleDriveStore } from '@/stores/google-drive';
import { useDriveDocumentsStore } from '@/stores/drive-documents';
import { useLocalMusicStore } from '@/stores/local-music';
import { useAuthStore } from '@/stores/auth';
import { useColors } from '@/theme/tokens';
import { DownloadStatus } from '@/features/offline-music/download-status';
import { useOfflineMusicStore } from '@/stores/offline-music';
import type { ImportKind } from '@/services/local-music/storage';
import { useMusicSources } from './use-music-sources';

import { useJellyfinStore } from '@/stores/jellyfin';
import { musicProvider } from '@/services/music-providers/registry';
import { refreshStoredLibrary } from '@/services/music-providers/library-tasks';

const labelForSource = fallbackMusicSourceLabel;

function DriveSourceBanner() {
  const colors = useColors();
  const loading = useGoogleDriveStore((state) => state.loading);
  const error = useGoogleDriveStore((state) => state.error);
  const documentsError = useDriveDocumentsStore((state) => state.error);
  return (
    <View style={{ gap: 8 }}>
      {loading && <ActivityIndicator color={colors.tint} />}
      <Pressable
        accessibilityRole="button"
        onPress={() => router.push('/settings/cloud/google-drive')}
      >
        <Text style={{ color: colors.tint }}>Google Drive 음원 선택·관리</Text>
      </Pressable>
      {documentsError && (
        <Text style={{ color: colors.tint, fontSize: 12 }}>{documentsError}</Text>
      )}
      {error && <Text style={{ color: colors.tint, fontSize: 12 }}>{error}</Text>}
    </View>
  );
}

function S3SourceBanner() {
  const colors = useColors();
  const loading = useS3Store((state) => state.loading);
  const connected = useS3Store((state) => !!state.connection);
  const error = useS3Store((state) => state.error);
  return (
    <View style={{ gap: 8 }}>
      {loading && <ActivityIndicator color={colors.tint} />}
      {!connected && (
        <Pressable accessibilityRole="button" onPress={() => router.push('/settings/cloud/s3')}>
          <Text style={{ color: colors.tint }}>S3 연결하기</Text>
        </Pressable>
      )}
      {error && (
        <Pressable
          accessibilityRole="button"
          onPress={() => void refreshStoredLibrary(musicProvider('s3')).catch(() => {})}
        >
          <Text style={{ color: colors.tint, fontSize: 12 }}>{error} · 다시 시도</Text>
        </Pressable>
      )}
    </View>
  );
}

function MyboxSourceBanner() {
  const colors = useColors();
  const loading = useMyboxStore((state) => state.busy || state.loading);
  const connected = useMyboxStore((state) => !!state.connection);
  const error = useMyboxStore((state) => state.error);
  return (
    <View style={{ gap: 8 }}>
      {loading && <ActivityIndicator color={colors.tint} />}
      {!connected && (
        <Pressable
          accessibilityRole="button"
          onPress={() => router.push('/settings/cloud/mybox')}
        >
          <Text style={{ color: colors.tint }}>MYBOX 연결하기</Text>
        </Pressable>
      )}
      {error && (
        <Text accessibilityRole="alert" style={{ color: colors.tint, fontSize: 12 }}>
          {error}
        </Text>
      )}
    </View>
  );
}

function JellyfinSourceBanner() {
  const colors = useColors();
  const loading = useJellyfinStore((state) => state.busy || state.loading);
  const connected = useJellyfinStore((state) => !!state.connection);
  const error = useJellyfinStore((state) => state.error);
  return (
    <View style={{ gap: 8 }}>
      {loading && <ActivityIndicator color={colors.tint} />}
      {!connected && (
        <Pressable
          accessibilityRole="button"
          onPress={() => router.push('/settings/cloud/jellyfin')}
        >
          <Text style={{ color: colors.tint }}>Jellyfin 연결하기</Text>
        </Pressable>
      )}
      {error && (
        <Pressable
          accessibilityRole="button"
          onPress={() => void refreshStoredLibrary(musicProvider('jellyfin')).catch(() => {})}
        >
          <Text accessibilityRole="alert" style={{ color: colors.tint, fontSize: 12 }}>
            {error} · 다시 시도
          </Text>
        </Pressable>
      )}
    </View>
  );
}

export function LocalMusicControls({
  sortControl,
  menuLabel,
  contentInset = 22,
}: {
  sortControl?: ReactNode;
  menuLabel?: string;
  contentInset?: number;
}) {
  const colors = useColors();
  const source = useLocalMusicStore((state) => state.source);
  const busy = useLocalMusicStore((state) => state.busy);
  const processed = useLocalMusicStore((state) => state.processed);
  const hasLocalSongs = useLocalMusicStore((state) => state.songs.length > 0);
  const message = useLocalMusicStore((state) => state.message);
  const error = useLocalMusicStore((state) => state.error);
  const setSource = useLocalMusicStore((state) => state.setSource);
  const importFiles = useLocalMusicStore((state) => state.importFiles);
  const loadLocal = useLocalMusicStore((state) => state.load);
  const sources = useMusicSources();
  const storing = useOfflineMusicStore((state) => state.busy);
  const mode = useAuthStore((state) => state.mode);
  const notice = useAuthStore((state) => state.notice);
  const [open, setOpen] = useState(false);
  const pendingAction = useRef<
    { kind: 'route'; href: Href } | { kind: 'import'; source: ImportKind } | null
  >(null);

  function openConnection(href: Href) {
    setOpen(false);
    if (Platform.OS === 'ios') {
      pendingAction.current = { kind: 'route', href };
    } else {
      router.push(href);
    }
  }
  // Wait for the native sheet to close before presenting a system permission/file picker on iOS.
  function startImport(kind: ImportKind) {
    setOpen(false);
    if (Platform.OS === 'ios') {
      pendingAction.current = { kind: 'import', source: kind };
    } else {
      void importFiles(kind);
    }
  }
  return (
    <View style={[styles.container, { paddingHorizontal: contentInset }]}>
      <View style={[styles.controlsRow, Platform.OS === 'ios' && styles.nativeControlsRow]}>
        <MusicSourceTrigger
          selected={source}
          label={menuLabel ?? labelForSource(source)}
          busy={busy}
          onPress={() => setOpen(true)}
        />
        {sortControl}
      </View>
      {busy && !storing && (
        <Text accessibilityLiveRegion="polite" style={{ color: colors.muted, fontSize: 12 }}>
          음악 가져오는 중 · {processed}개 확인
        </Text>
      )}
      {(source === 'local' || source === 'all') && !hasLocalSongs && !busy && (
        <Pressable onPress={() => setOpen(true)}>
          <Text style={{ color: colors.muted, fontSize: 12 }}>
            음악 소스 메뉴에서 기기 음악을 가져오세요.
          </Text>
        </Pressable>
      )}
      {source === 'drive' && <DriveSourceBanner />}
      {source === 's3' && <S3SourceBanner />}
      <DownloadStatus />
      {source === 'mybox' && <MyboxSourceBanner />}
      {source === 'jellyfin' && <JellyfinSourceBanner />}
      {notice && <Text style={{ color: colors.tint, fontSize: 12 }}>{notice}</Text>}
      {message && <Text style={{ color: colors.muted, fontSize: 12 }}>{message}</Text>}
      {error && (
        <Pressable accessibilityRole="button" onPress={() => setOpen(true)}>
          <Text numberOfLines={3} style={{ color: colors.tint, fontSize: 12 }}>
            {error} · 메뉴에서 다시 가져오기
          </Text>
        </Pressable>
      )}
      <MusicSourceSheet
        title="음악 소스"
        glassSurface
        visible={open}
        onClose={() => setOpen(false)}
        onDismiss={() => {
          const action = pendingAction.current;
          pendingAction.current = null;
          if (action?.kind === 'route') {
            router.push(action.href);
          } else if (action?.kind === 'import') {
            void importFiles(action.source);
          }
        }}
      >
        <MusicSourceMenuContent
          sources={sources}
          selected={source}
          busy={busy}
          error={error}
          setup={mode === 'setup'}
          onSelect={(nextSource) => {
            setSource(nextSource);
            setOpen(false);
          }}
          onOpenConnection={openConnection}
          onImport={startImport}
          onReload={() => {
            setOpen(false);
            void loadLocal();
          }}
        />
      </MusicSourceSheet>
    </View>
  );
}
const styles = StyleSheet.create({
  controlsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  nativeControlsRow: { minHeight: 44 },
  container: { gap: 8, marginBottom: 8 },
});
