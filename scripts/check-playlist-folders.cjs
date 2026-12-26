const assert = require('node:assert/strict');
const { loadSource } = require('./test-source-loader.cjs');
const {
  checkState, folderCatalog, pickerKey, selectedCounts, supportsFolders, toggleFolder,
} = loadSource('src/features/playlists/folder-catalog.ts');

const song = (id, path) => ({ id, path, title: 'Same', album: 'Album', artist: 'Artist' });
const saved = song('saved', '/Music/Rock/saved.mp3');
const child = song('child', '/Music/Rock/Live/b.mp3');
const direct = song('direct', '/Music/Rock/a.mp3');
const other = song('other', '/Music/Rockabilly/a.mp3');
const local = {
  ...song('local:1'), source: 'local',
  local: { originalFolders: ['/Music/Rock', '/Music/Live', '/Private'] },
};
const drive = { ...song('drive:a:id', 'name.mp3'), source: 'drive' };
const jellyfin = { ...song('jellyfin:a:id'), source: 'jellyfin' };
const items = [saved, child, direct, other, local, drive, jellyfin];
const excluded = ['/Private'];
const tick = () => new Promise(resolve => setImmediate(resolve));

async function checkCatalog() {
  assert.equal(supportsFolders([drive, jellyfin, song('no-path')], []), false);
  assert.equal(supportsFolders([], []), false);
  const songs = [
    ...items, direct,
    { ...song('s3:1'), source: 's3', s3: { key: 'Records/song.flac' } },
    { ...song('mybox:1', '/Records/song.mp3'), source: 'mybox' },
  ];
  const existing = new Set(['saved']);
  const catalog = folderCatalog(songs, existing, excluded);
  assert.equal(catalog.tree.length, 4);
  assert.equal(catalog.index.has('이 기기 음악/Private'), false);
  assert.equal(catalog.index.get('이 기기 음악/Music').count, 1);
  assert.equal(selectedCounts(catalog, [local]).get('이 기기 음악'), 1);
  assert.equal(catalog.index.get('NAS 음악/Music').count, 3);
  const rock = catalog.index.get('NAS 음악/Music/Rock');
  assert.equal(rock.count, 2);
  assert.equal(checkState(0, 2), false);
  assert.equal(checkState(1, 2), 'mixed');
  assert.equal(checkState(2, 2), true);
  const change = (current, recursive, remove = false) => toggleFolder(
    catalog, rock, recursive, remove, current, existing, new AbortController().signal, () => {},
  );
  const first = await change(new Set([pickerKey(other)]), false);
  assert.deepEqual(first, new Set([pickerKey(other), pickerKey(direct)]));
  const both = await change(first, true);
  assert.deepEqual(both, new Set([...first, pickerKey(child)]));
  assert.deepEqual(await change(both, true), both);
  assert.deepEqual(await change(both, true, true), new Set([pickerKey(other)]));
  assert.deepEqual(await change(both, false, true), new Set([pickerKey(other), pickerKey(child)]));

  const many = Array.from({ length: 10000 }, (_, i) => song(String(i), '/bulk/' + i % 100 + '/a.mp3'));
  const large = folderCatalog(many, new Set(), []);
  const controller = new AbortController();
  const canceled = await toggleFolder(large, large.tree[0], true, false, first, new Set(),
    controller.signal, () => controller.abort());
  assert.equal(canceled, null);
  assert.equal(first.size, 2, 'Cancellation must not mutate the previous selection');
  let progress = 0;
  const all = await toggleFolder(large, large.tree[0], true, false, new Set(), new Set(),
    new AbortController().signal, count => { progress = count; });
  assert.equal(all.size, many.length);
  assert.equal(progress, many.length);
}

// Render the actual picker with synchronous hook slots and mocked native controls.
function fixture(platform, creating = false) {
  const slots = [];
  let cursor = 0;
  const effects = [];
  const react = {
    useState(initial) {
      const slot = cursor++;
      if (!slots[slot]) {
        slots[slot] = { value: typeof initial === 'function' ? initial() : initial };
      }
      return [slots[slot].value, value => {
        slots[slot].value = typeof value === 'function' ? value(slots[slot].value) : value;
      }];
    },
    useRef(value) {
      return react.useState(() => ({ current: value }))[0];
    },
    useDeferredValue(value) {
      return value;
    },
    useMemo(fn, deps) {
      const slot = cursor++;
      if (!slots[slot] || deps.some((value, i) => slots[slot].deps[i] !== value)) {
        slots[slot] = { value: fn(), deps };
      }
      return slots[slot].value;
    },
    useEffect(fn, deps) {
      const slot = cursor++;
      if (!slots[slot] || deps.some((value, i) => slots[slot].deps[i] !== value)) {
        effects.push(() => {
          slots[slot]?.cleanup?.();
          slots[slot] = { deps, cleanup: fn() };
        });
      }
    },
  };
  const jsx = (type, props) => ({ type, props });
  const calls = [];
  const query = { data: { items, total: items.length } };
  let preference;
  const store = {
    busy: false,
    async addSongs(id, ids) {
      calls.push([id, ids]);
      if (calls.length === 1) {
        throw Error('offline');
      }
    },
    async createPreset(name, ids) {
      calls.push([name, ids]);
    },
  };
  const { PlaylistSongPicker } = loadSource('src/features/playlists/song-picker.tsx', {
    react,
    'react/jsx-runtime': { jsx, jsxs: jsx },
    'react-native': {
      View: 'View', Pressable: 'Button', FlatList: 'List', ActivityIndicator: 'Loading',
      Platform: { OS: platform }, StyleSheet: { create: value => value },
      useWindowDimensions: () => ({ height: 800 }),
    },
    '@/features/library/library-segments': { LibrarySegments: 'Segments' },
    '@/components/scroll-edge-fade': { ScrollEdgeFade: 'Fade' },
    '@/components/text': { Text: 'Text' },
    '@/components/text-input': { TextInput: 'Input' },
    '@/components/artwork': { Artwork: 'Artwork' },
    '@expo/vector-icons/Ionicons': { default: 'Icon' },
    '@/features/library/queries': { useSongs: () => query },
    '@/stores/playlists': { usePlaylistStore: () => store },
    '@/stores/folder-exclusions': { useFolderExclusionStore: select => select({ folders: excluded }) },
    '@/services/preferences/storage': {
      readPreference: async () => preference,
      writePreference: async (_, value) => { preference = value; },
    },
    '@/theme/tokens': { useColors: () => ({ tint: '#E53D67' }) },
    './dialogs': { PlaylistSheet: 'Sheet' },
  });
  const target = creating ? { newName: 'New' } : { preset: { id: 'old', songIds: ['saved'] } };
  function render() {
    cursor = 0;
    const result = PlaylistSongPicker({ ...target, onClose() {} });
    while (effects.length) {
      effects.shift()();
    }
    const body = creating ? result : result.props.children;
    const children = body.props.children;
    const list = children.find(node => node?.type === 'Fade').props.children.props;
    return {
      segments: children[0]?.props,
      input: children[1]?.props,
      list,
      header: list.ListHeaderComponent?.props,
      headerButtons() {
        const header = list.ListHeaderComponent;
        const [up, actions] = header.type(header.props).props.children;
        return [up.props, ...actions.props.children.map(button => button.props)];
      },
      folderButtons(item) {
        const row = list.renderItem({ item });
        const [open, check] = row.type(row.props).props.children;
        return { open: open.props, check: check.props };
      },
      row: item => list.renderItem({ item }).props,
      save: children.at(-1).props.onPress,
      children,
    };
  }
  return { render, query, calls, preference: () => preference };
}

async function checkPicker(platform) {
  const { render, query, calls, preference } = fixture(platform);
  assert.equal(render().row(saved).disabled, true);
  render().row(direct).onPress();
  render().input.onChangeText('no matches');
  assert.equal(render().list.data.length, 0);
  render().segments.onChange('folders');
  await tick();
  assert.equal(preference(), 'folders');
  const root = render().list.data.find(item => item.path === 'NAS 음악');
  render().folderButtons(root).open.onPress();
  render().folderButtons(render().list.data[0]).open.onPress();
  const rock = render().list.data.find(item => item.name === 'Rock');
  const buttons = render().folderButtons(rock);
  assert.equal(buttons.open.accessibilityRole, 'button');
  assert.equal(buttons.check.accessibilityRole, 'checkbox');
  assert.equal(buttons.check.accessibilityState.checked, 'mixed');
  buttons.open.onPress();
  assert.equal(render().header.directSelected, 1);
  assert.equal(render().header.count, 1);
  const [, directOnly, recursive] = render().headerButtons();
  assert.equal(directOnly.accessibilityState.checked, true);
  assert.equal(recursive.accessibilityState.checked, 'mixed');
  await directOnly.onPress();
  assert.equal(render().header.count, 0);
  await render().headerButtons()[1].onPress();
  assert.equal(render().header.count, 1);
  render().folderButtons(render().list.data[0]).open.onPress();
  render().row(child).onPress();
  render().headerButtons()[0].onPress();
  render().headerButtons()[0].onPress();
  const folder = render().list.data.find(item => item.name === 'Rock');
  const row = render().row(folder);
  assert.equal(row.count, 2);
  await render().folderButtons(folder).check.onPress();
  assert.equal(render().row(folder).count, 0);
  await render().folderButtons(folder).check.onPress();
  render().segments.onChange('songs');
  assert.equal(render().input.value, 'no matches');
  render().input.onChangeText('');
  query.data = { items: [direct, drive] };
  assert.equal(render().row(direct).accessibilityState.checked, true);
  assert.match(JSON.stringify(render().children), /목록에 없는 선택곡/);
  render().save();
  assert.equal(calls.length, 0);
  assert.deepEqual(render().list.data, [direct]);
  render().children[0].props.onPress();
  query.data = { items: [...items, song('new', '/added/c.mp3')] };
  assert.equal(render().row(child).accessibilityState.checked, true);
  query.refetch = async () => { throw Error('network'); };
  await render().list.onRefresh();
  assert.ok(render().children.some(node => node?.props?.children === 'network'));
  query.refetch = async () => {};
  await render().list.onRefresh();
  const save = render().save;
  save();
  save();
  await tick();
  assert.deepEqual(calls, [['old', ['child', 'direct']]]);
  assert.equal(render().row(child).accessibilityState.checked, true);
  render().save();
  await tick();
  assert.deepEqual(calls[1], calls[0]);
  query.data = { items: [drive, jellyfin] };
  assert.equal(render().segments, undefined);
  assert.equal(render().list.data.length, 2);

  const fresh = fixture(platform, true);
  fresh.query.data = { items: Array.from({ length: 100 }, (_, i) => song(String(i), '/Music/a.mp3')) };
  fresh.render().segments.onChange('folders');
  const tree = fresh.render().list.data[0];
  await fresh.render().row(tree).onToggle(tree, true, false);
  fresh.render().save();
  assert.equal(fresh.calls.length, 0, 'Review before bulk creation');
  assert.equal(fresh.render().list.data.length, 100);
  fresh.render().save();
  await tick();
  assert.deepEqual(fresh.calls, [['New', fresh.query.data.items.map(item => item.id)]]);
}

async function main() {
  await checkCatalog();
  await checkPicker('android');
  await checkPicker('ios');
  console.log('PASS: provider paths, partial selection, 10k songs, cancellation, view/search/refresh, retry, review, creation and append. Native UI mocked.');
}
main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
