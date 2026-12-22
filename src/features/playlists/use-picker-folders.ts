import { useEffect, useMemo, useRef, useState } from 'react';
import { createSerialQueue } from '@/services/async/serial-queue';
import { readPreference, writePreference } from '@/services/preferences/storage';
import { useFolderExclusionStore } from '@/stores/folder-exclusions';
import type { FolderNode } from '@/features/hidden-music/folder-tree';
import type { Song } from '@/types/music';
import { folderCatalog, selectedCounts, supportsFolders, toggleFolder } from './folder-catalog';
import type { PickerView } from './picker-folders';

const viewKey = 'yeongdumusic-playlist-picker-view-v1';
const preferences = createSerialQueue();

export function usePickerFolders(
  songs: Song[],
  saved: ReadonlySet<string>,
  selected: Set<string>,
  eligible: Song[],
  setSelected: (next: Set<string>) => void,
) {
  const excluded = useFolderExclusionStore((state) => state.folders);
  const [view, setView] = useState<PickerView>('songs');
  const [opened, setOpened] = useState(false);
  const [path, setPath] = useState('');
  const [progress, setProgress] = useState<string | null>(null);
  const job = useRef<AbortController | null>(null);
  const changed = useRef(false);

  useEffect(() => {
    let active = true;
    void preferences.run(() => readPreference(viewKey)).then((value) => {
      if (active && !changed.current && value === 'folders') {
        setView('folders');
        setOpened(true);
      }
    }).catch(() => {
      // A failed preference read must not block song selection.
    });
    return () => {
      active = false;
    };
  }, []);

  function changeView(next: PickerView) {
    if (job.current) {
      return;
    }
    changed.current = true;
    setView(next);
    if (next === 'folders') {
      setOpened(true);
    }
    void preferences.run(() => writePreference(viewKey, next)).catch(() => {
      // Keep the chosen view for this session even if storage is unavailable.
    });
  }

  const supported = useMemo(() => supportsFolders(songs, excluded), [songs, excluded]);
  const catalog = useMemo(() => {
    if (opened && supported) {
      return folderCatalog(songs, saved, excluded);
    }
    return null;
  }, [opened, supported, songs, saved, excluded]);
  const browsing = view === 'folders' && !!catalog;
  const folder = catalog?.index.get(path);
  const counts = useMemo(() => {
    if (browsing && catalog) {
      return selectedCounts(catalog, eligible);
    }
    return new Map<string, number>();
  }, [catalog, browsing, eligible]);

  useEffect(() => {
    return () => {
      job.current?.abort();
    };
  }, [catalog, path, view]);

  async function toggle(node: FolderNode, recursive: boolean, remove: boolean) {
    if (!catalog || job.current) {
      return;
    }
    const controller = new AbortController();
    job.current = controller;
    const report = (count: number) => {
      setProgress(`${node.name} · ${count}곡 ${remove ? '해제' : '선택'} 중…`);
    };
    report(0);
    try {
      const next = await toggleFolder(
        catalog, node, recursive, remove, selected, saved, controller.signal, report,
      );
      if (next && !controller.signal.aborted) {
        setSelected(next);
      }
    } finally {
      if (job.current === controller) {
        job.current = null;
        setProgress(null);
      }
    }
  }

  return {
    supported, browsing, catalog, folder, counts, changeView, setPath, toggle, progress,
    cancel: () => job.current?.abort(),
  };
}
