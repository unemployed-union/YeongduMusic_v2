import { buildFolderTree, type FolderNode } from '@/features/hidden-music/folder-tree';
import { indexFolderTree, parentFolderPath } from '@/features/hidden-music/folder-navigation';
import { normalizeFolder } from '@/features/hidden-music/rules';
import { folderExcluded } from '@/services/local-music/folders';
import { fallbackMusicSourceLabel } from '@/services/music-source';
import type { Song } from '@/types/music';

// Song.id is the playlist's canonical ID. Remote providers namespace it by source
// and account, and NAS escapes IDs with reserved provider prefixes.
export function pickerKey(song: Song): string {
  return (song.source ?? 'nas') + ':' + song.id;
}

function directories(song: Song, excluded: readonly string[]): string[] {
  const source = song.source ?? 'nas';
  const root = fallbackMusicSourceLabel(source);
  if (song.source === 'local') {
    return (song.local.originalFolders ?? [])
      .filter((folder) => !folderExcluded(folder, excluded))
      .map((folder) => normalizeFolder(root + '/' + folder));
  }
  // Drive document names are not paths. Only use metadata with real parents.
  if (song.source === 'drive' || song.source === 'jellyfin') {
    return [];
  }
  const file = song.source === 's3' ? song.s3.key : song.path;
  if (!file || (!file.includes('/') && !file.includes('\\') && source === 'nas')) {
    return [];
  }
  return [parentFolderPath(normalizeFolder(root + '/' + file))];
}

export function supportsFolders(songs: readonly Song[], excluded: readonly string[]) {
  return songs.some((song) => directories(song, excluded).length > 0);
}

function countParents(counts: Map<string, number>, paths: readonly string[]) {
  // A deduplicated local song may have several original folders under one parent.
  const counted = new Set<string>();
  for (const path of paths) {
    let current = path;
    while (current && !counted.has(current)) {
      counted.add(current);
      counts.set(current, (counts.get(current) ?? 0) + 1);
      current = parentFolderPath(current);
    }
  }
}

export function folderCatalog(
  songs: readonly Song[],
  saved: ReadonlySet<string>,
  excluded: readonly string[],
) {
  const direct = new Map<string, Song[]>();
  const counts = new Map<string, number>();
  const locations = new Map<string, string[]>();
  for (const song of songs) {
    const paths = [...new Set(directories(song, excluded))];
    const key = pickerKey(song);
    if (!paths.length || locations.has(key)) {
      continue;
    }
    locations.set(key, paths);
    for (const path of paths) {
      const rows = direct.get(path) ?? [];
      rows.push(song);
      direct.set(path, rows);
    }
    if (!saved.has(song.id)) {
      countParents(counts, paths);
    }
  }
  const tree = buildFolderTree(
    Array.from(counts, ([path, count]) => ({ path, count })),
    [...direct.keys()],
  );
  return { tree, index: indexFolderTree(tree), direct, locations };
}

export type FolderCatalog = ReturnType<typeof folderCatalog>;

export function selectedCounts(catalog: FolderCatalog, selected: readonly Song[]) {
  const counts = new Map<string, number>();
  for (const song of selected) {
    const paths = catalog.locations.get(pickerKey(song));
    if (paths) {
      countParents(counts, paths);
    }
  }
  return counts;
}

export function checkState(count: number, total: number): boolean | 'mixed' {
  if (!count) {
    return false;
  }
  return count === total ? true : 'mixed';
}

export async function toggleFolder(
  catalog: FolderCatalog,
  folder: FolderNode,
  recursive: boolean,
  remove: boolean,
  selected: ReadonlySet<string>,
  saved: ReadonlySet<string>,
  signal: AbortSignal,
  progress: (processed: number) => void,
) {
  const next = new Set(selected);
  const pending = [folder];
  let work = 0;
  while (pending.length) {
    const node = pending.pop()!;
    if (recursive) {
      for (const child of node.children) {
        pending.push(child);
      }
    }
    for (const song of catalog.direct.get(node.path) ?? []) {
      if (!saved.has(song.id)) {
        const key = pickerKey(song);
        if (remove) {
          next.delete(key);
        } else {
          next.add(key);
        }
      }
      work++;
      if (work % 250 === 0) {
        progress(Math.abs(next.size - selected.size));
        await new Promise<void>((resolve) => setTimeout(resolve, 8));
        if (signal.aborted) {
          return null;
        }
      }
    }
  }
  return signal.aborted ? null : next;
}
