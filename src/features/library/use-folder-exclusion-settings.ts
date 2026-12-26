import { useMemo, useState } from 'react';
import { Platform } from 'react-native';
import { Directory } from 'expo-file-system';
import { buildFolderTree, visibleFolderRows } from '@/features/hidden-music/folder-tree';
import { availableLocalFolders, localFolderKey } from '@/services/local-music/folders';
import { useFolderExclusionStore } from '@/stores/folder-exclusions';
import { useLocalMusicStore } from '@/stores/local-music';

const EMPTY_ROWS: ReturnType<typeof visibleFolderRows> = [];

export function useFolderExclusionSettings() {
  const exclusionFolders = useFolderExclusionStore((state) => state.folders);
  const exclusionReady = useFolderExclusionStore((state) => state.ready);
  const exclusionLoading = useFolderExclusionStore((state) => state.loading);
  const exclusionSaving = useFolderExclusionStore((state) => state.saving);
  const exclusionError = useFolderExclusionStore((state) => state.error);
  const setFolders = useFolderExclusionStore((state) => state.setFolders);
  const loadExclusions = useFolderExclusionStore((state) => state.load);
  const allSongs = useLocalMusicStore((state) => state.allSongs);
  const localBusy = useLocalMusicStore((state) => state.busy);
  const localProcessed = useLocalMusicStore((state) => state.processed);
  const localError = useLocalMusicStore((state) => state.error);
  const importFiles = useLocalMusicStore((state) => state.importFiles);
  const [open, setOpen] = useState(false);
  const [picking, setPicking] = useState(false);
  const [pendingPick, setPendingPick] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [term, setTerm] = useState('');
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
  const selected = useMemo(() => new Set(exclusionFolders), [exclusionFolders]);
  const folders = useMemo(
    () => (open ? availableLocalFolders(allSongs) : []),
    [open, allSongs],
  );
  const tree = useMemo(
    () => (open ? buildFolderTree(folders, exclusionFolders) : []),
    [open, folders, exclusionFolders],
  );
  const rows = useMemo(
    () => (open ? visibleFolderRows(tree, expanded, selected, term) : EMPTY_ROWS),
    [open, tree, expanded, selected, term],
  );
  const busy = exclusionLoading || exclusionSaving || localBusy || picking;
  const disabled = busy || !exclusionReady;
  const unknown = useMemo(
    () =>
      open
        ? allSongs.filter((song) => song.source === 'local' && !song.local.originalFolders?.length)
            .length
        : 0,
    [open, allSongs],
  );
  const exclusions = useMemo(
    () => ({
      folders: exclusionFolders,
      ready: exclusionReady,
      loading: exclusionLoading,
      saving: exclusionSaving,
      error: exclusionError,
      setFolders,
      load: loadExclusions,
    }),
    [
      exclusionFolders,
      exclusionReady,
      exclusionLoading,
      exclusionSaving,
      exclusionError,
      setFolders,
      loadExclusions,
    ],
  );
  const local = useMemo(
    () => ({
      allSongs,
      busy: localBusy,
      processed: localProcessed,
      error: localError,
      importFiles,
    }),
    [allSongs, localBusy, localProcessed, localError, importFiles],
  );
  async function save(next: string[]) {
    setMessage(null);
    try {
      await setFolders(next);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : '제외 폴더를 저장하지 못했습니다.');
    }
  }
  async function pickFolder() {
    setPicking(true);
    setMessage(null);
    try {
      const directory = await Directory.pickDirectoryAsync();
      if (directory) {
        await save([...useFolderExclusionStore.getState().folders, localFolderKey(directory.uri)]);
      }
    } catch (error) {
      const code = (error as { code?: string } | null)?.code ?? '';
      if (!/^ERR_(FILE_PICKING|PICKER)_CANCELLED$/.test(code)) {
        setMessage(error instanceof Error ? error.message : '폴더를 선택하지 못했습니다.');
      }
    } finally {
      setPicking(false);
      setOpen(true);
    }
  }
  function startPick() {
    setOpen(false);
    if (Platform.OS === 'ios') {
      setPendingPick(true);
    } else {
      void pickFolder();
    }
  }
  return {
    exclusions,
    local,
    open,
    setOpen,
    picking,
    pendingPick,
    setPendingPick,
    message,
    term,
    setTerm,
    expanded,
    setExpanded,
    selected,
    rows,
    busy,
    disabled,
    unknown,
    save,
    pickFolder,
    startPick,
  };
}
