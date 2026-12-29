import { applyMetadataLibrary, type MetadataPatches } from '@/features/metadata/rules';
import { applyArtworkLibrary, type ArtworkPatches } from '@/features/artwork/rules';
import type { MusicSourceFilter, Page, Song } from '@/types/music';

export type DeviceLibraries = Partial<
  Record<Exclude<MusicSourceFilter, 'all' | 'nas'>, readonly Song[]>
>;
export type LibraryEdits = {
  metadata: MetadataPatches;
  artwork: ArtworkPatches;
  scope: string | null;
  artworkBaseUri: string;
};

type Preparation = {
  libraries: DeviceLibraries;
  source: MusicSourceFilter;
  includeNas: boolean;
  nasOnly: boolean;
  edits: LibraryEdits;
  stale: boolean;
  accountKey: string;
};

// Cache a few active source views per Query page (e.g. 'nas' and 'all' for Favorites)
// so mounted tabs do not evict one another. Old pages remain weak keys and are GC'd naturally.
const preparations = new WeakMap<
  Page<Song>,
  Map<string, { input: Preparation; result: Page<Song> }>
>();

export function prepareSongLibrary(library: Page<Song>, input: Preparation): Page<Song> {
  const slotKey = `${input.source}:${input.includeNas ? 1 : 0}:${input.nasOnly ? 1 : 0}`;
  let slots = preparations.get(library);
  const previous = slots?.get(slotKey);
  if (previous) {
    const before = previous.input;
    const keys = Object.keys(input.libraries) as (keyof DeviceLibraries)[];
    const beforeKeys = Object.keys(before.libraries);
    const sameLibraries =
      keys.length === beforeKeys.length &&
      keys.every((key, index) =>
        key === beforeKeys[index] && input.libraries[key] === before.libraries[key],
      );
    const sameEdits =
      input.edits.metadata === before.edits.metadata &&
      input.edits.artwork === before.edits.artwork &&
      input.edits.scope === before.edits.scope &&
      input.edits.artworkBaseUri === before.edits.artworkBaseUri;
    if (
      sameLibraries &&
      sameEdits &&
      input.accountKey === before.accountKey &&
      input.source === before.source &&
      input.includeNas === before.includeNas &&
      input.nasOnly === before.nasOnly &&
      input.stale === before.stale
    ) {
      return previous.result;
    }
  }

  const combined = input.nasOnly
    ? library
    : combineSongLibraries(library, input.libraries, input.source, input.includeNas);
  const result = applyLibraryEdits(
    !input.nasOnly && input.stale ? { ...combined, stale: true } : combined,
    input.edits,
  );
  if (!slots) {
    slots = new Map();
    preparations.set(library, slots);
  }
  if (slots.size >= 8 && !slots.has(slotKey)) {
    const oldest = slots.keys().next().value;
    if (oldest !== undefined) {
      slots.delete(oldest);
    }
  }
  slots.set(slotKey, { input, result });
  return result;
}

export function combineSongLibraries(
  nas: Page<Song>,
  libraries: DeviceLibraries,
  source: MusicSourceFilter,
  includeNas: boolean,
): Page<Song> {
  if (source === 'nas') {
    return nas;
  }
  const items = includeNas ? [...nas.items] : [];
  for (const kind of Object.keys(libraries) as (keyof DeviceLibraries)[]) {
    if (source === 'all' || source === kind) {
      items.push(...(libraries[kind] ?? []));
    }
  }
  return { ...nas, items, total: items.length };
}

export function applyLibraryEdits(library: Page<Song>, edits: LibraryEdits): Page<Song> {
  return applyArtworkLibrary(
    applyMetadataLibrary(library, edits.metadata, edits.scope),
    edits.artwork,
    edits.scope,
    edits.artworkBaseUri,
  );
}
