const assert = require('node:assert/strict');
const { loadSource } = require('./test-source-loader.cjs');

const jsx = (type, props) => ({ type, props });
const nodes = (tree) => {
  if (Array.isArray(tree)) {
    return tree.flatMap(nodes);
  }
  if (tree && typeof tree === 'object') {
    return [tree, ...nodes(tree.props?.children)];
  }
  return [];
};
const flatten = (style) => Object.assign({}, ...[style].flat(Infinity).filter(Boolean));
const findByLabel = (tree, label) =>
  nodes(tree).find((node) => node.props?.accessibilityLabel === label);

const layout = loadSource('src/theme/layout.ts');
const safe = { top: 24, bottom: 20, left: 0, right: 0 };

// 1. Window size classes across the full device matrix.
const sizeCases = [
  [390, 'compact'],
  [540, 'compact'],
  [599, 'compact'],
  [600, 'medium'],
  [759, 'medium'],
  [760, 'expanded'],
  [800, 'expanded'],
  [1024, 'expanded'],
  [1199, 'expanded'],
  [1200, 'large'],
  [1280, 'large'],
  [1366, 'large'],
  [1920, 'large'],
];
for (const [width, expected] of sizeCases) {
  assert.equal(layout.windowSizeClass(width), expected, `sizeClass(${width})`);
}

// 2. Workspace, album/song grid, playlist grid, mini-player, and sheet geometry.
assert.equal(layout.workspaceLayout(390, 844).sizeClass, 'compact');
assert.equal(layout.workspaceLayout(390, 844).expanded, false);
assert.equal(layout.workspaceLayout(800, 1280).expanded, true);
assert.equal(layout.workspaceLayout(1280, 800).expanded, true);
assert.equal(layout.workspaceLayout(1280, 800).sizeClass, 'large');

// Phone album/song grid stays unchanged.
const phoneAlbums = layout.libraryGrid(390, true, false, 22);
assert.equal(phoneAlbums.columns, 2);
assert.equal(phoneAlbums.gap, 8);
assert.equal(layout.libraryGrid(390, false, false, 22).columns, 1);

// Galaxy Tab S10+ portrait (800x1280) & landscape (1280x800).
const tabS10PortraitPage = layout.workspaceLayout(800, 1280).contentWidth - 48;
const tabS10PortraitAlbums = layout.libraryGrid(tabS10PortraitPage, true, true, 22);
assert.equal(tabS10PortraitAlbums.columns, 3, 'Galaxy Tab S10+ portrait shows 3 album columns');
assert(tabS10PortraitAlbums.itemWidth >= 145 && tabS10PortraitAlbums.itemWidth <= 190);

const tabS10LandscapePage = layout.workspaceLayout(1280, 800).contentWidth - 48;
const tabS10LandscapeAlbums = layout.libraryGrid(tabS10LandscapePage, true, true, 22);
assert.equal(tabS10LandscapeAlbums.columns, 5, 'Galaxy Tab S10+ landscape shows 5 album columns');
assert(tabS10LandscapeAlbums.itemWidth >= 160 && tabS10LandscapeAlbums.itemWidth <= 200);

// 13" iPad Pro portrait (1024x1366) & landscape (1366x1024).
const ipadProPortraitPage = layout.workspaceLayout(1024, 1366).contentWidth - 48;
assert.equal(layout.libraryGrid(ipadProPortraitPage, true, true, 22).columns, 4);
const ipadProLandscapePage = layout.workspaceLayout(1366, 1024).contentWidth - 48;
const ipadProLandscapeAlbums = layout.libraryGrid(ipadProLandscapePage, true, true, 22);
assert(ipadProLandscapeAlbums.columns >= 5 && ipadProLandscapeAlbums.columns <= 6);

// DeX / ultra-wide (1920x1080) caps library width.
const dexPage = Math.min(layout.LAYOUT_MAX_WIDTH.library, layout.workspaceLayout(1920, 1080).contentWidth) - 48;
const dexAlbums = layout.libraryGrid(dexPage, true, true, 22);
assert(dexAlbums.columns >= 5 && dexAlbums.columns <= 6);

// Playlist grid columns.
assert.equal(layout.playlistGrid(390).columns, 1);
assert.equal(layout.playlistGrid(600).columns, 1);
assert.equal(layout.playlistGrid(700).columns, 2);
assert.equal(layout.playlistGrid(1032).columns, 3);

// Mini-player expanded threshold.
assert.equal(layout.miniPlayerLayout(390).expanded, false);
assert.equal(layout.miniPlayerLayout(592).expanded, true);
assert.equal(layout.miniPlayerLayout(1032).width, layout.LAYOUT_MAX_WIDTH.miniPlayer);

// Sheet layout.
assert.equal(layout.sheetLayout(390, 844).centered, false);
assert.equal(layout.sheetLayout(390, 844).maxWidth, undefined);
assert.equal(layout.sheetLayout(800, 1280).centered, true);
assert.equal(layout.sheetLayout(800, 1280).maxWidth, layout.LAYOUT_MAX_WIDTH.sheet);
assert.equal(layout.sheetLayout(1280, 800, true).maxWidth, layout.LAYOUT_MAX_WIDTH.wideSheet);
assert.equal(layout.sheetLayout(800, 1280, true).pickerHeight, 640);

// 3. Player layout bounds across device matrix.
const portraitTabPlayer = layout.playerLayout(800, 1280, safe, 1);
assert.equal(portraitTabPlayer.split, false);
assert(portraitTabPlayer.primaryWidth <= 480);
assert(portraitTabPlayer.artworkSize <= 400);

const tabS10LandscapePlayer = layout.playerLayout(1280, 800, safe, 1);
assert.equal(tabS10LandscapePlayer.split, true);
assert(tabS10LandscapePlayer.primaryWidth <= 440);
assert(tabS10LandscapePlayer.artworkSize <= 360);
assert(tabS10LandscapePlayer.stageArtworkSize >= 320 && tabS10LandscapePlayer.stageArtworkSize <= 400);

const ipad13LandscapePlayer = layout.playerLayout(1366, 1024, safe, 1);
assert.equal(ipad13LandscapePlayer.split, true);
assert(ipad13LandscapePlayer.contentWidth <= layout.LAYOUT_MAX_WIDTH.playerContent);
assert(ipad13LandscapePlayer.artworkSize <= 360);

const dexPlayer = layout.playerLayout(1920, 1080, safe, 1);
assert.equal(dexPlayer.split, true);
assert.equal(dexPlayer.contentWidth, layout.LAYOUT_MAX_WIDTH.playerContent);
assert(dexPlayer.artworkSize <= 360);

// Large font scale shrinks artwork and disables detail split.
assert(
  layout.playerLayout(1280, 800, safe, 2).artworkSize <
    layout.playerLayout(1280, 800, safe, 1).artworkSize,
);
assert.equal(layout.detailSplitLayout(1032, 800, 1).split, true);
assert.equal(layout.detailSplitLayout(1032, 800, 1.6).split, false);
assert.equal(layout.detailSplitLayout(390, 844, 1).split, false);

// 4. MiniPlayerContent expanded tablet controls & MiniPlayer progress bar isolation.
const commands = [];
const firstSong = { id: 'one', title: 'Track 1', artist: 'Artist 1', duration: 200 };
const colors = {
  text: '#FFFFFF',
  muted: '#AAAAAA',
  chromeMuted: '#999999',
  chromeBorder: '#666666',
  tint: '#FF5C80',
  miniControl: '#333333',
  surface: '#1B1C23',
  mini: 'rgba(55,32,52,0.40)',
  separator: '#31313A',
};
const playbackState = {
  queue: [firstSong],
  index: 0,
  playing: true,
  buffering: false,
  position: 50,
  duration: 200,
};
const usePlaybackStore = (selector) => selector(playbackState);
usePlaybackStore.getState = () => playbackState;

const miniBase = {
  react: { useMemo: (fn) => fn() },
  'react/jsx-runtime': { jsx, jsxs: jsx },
  'react-native': {
    View: 'View',
    Pressable: 'Button',
    ActivityIndicator: 'Spinner',
    Platform: { OS: 'android' },
    StyleSheet: { create: (value) => value, hairlineWidth: 1, absoluteFill: {} },
  },
  '@expo/vector-icons/Ionicons': { __esModule: true, default: 'Icon' },
  'react-native-gesture-handler': {
    GestureDetector: 'Gesture',
    Gesture: {
      Pan: () => {
        const gesture = {};
        for (const key of ['enabled', 'activeOffsetY', 'failOffsetY', 'failOffsetX', 'runOnJS']) {
          gesture[key] = () => gesture;
        }
        gesture.onEnd = () => gesture;
        return gesture;
      },
    },
  },
  'expo-router': { router: { push: (target) => commands.push(['push', target]) } },
  './text': { Text: 'Text' },
  './artwork': { Artwork: 'Artwork' },
  './playback-glyph': { PlaybackGlyph: 'Glyph' },
  './marquee-text': { MarqueeText: 'Marquee' },
  '@/theme/typography': { japaneseMetadataLocale: () => undefined },
  '@/services/haptics': { playHaptic() {} },
  '@/stores/playback': { usePlaybackStore },
  '@/stores/player-background': {
    usePlayerBackgroundStore: {
      getState: () => ({ selectArtwork: (song) => commands.push(['artwork', song.id]) }),
    },
  },
  '@/services/playback/controller': {
    togglePlayback: () => commands.push(['toggle']),
    previous: async () => commands.push(['previous']),
    next: async () => commands.push(['next']),
  },
};
const { MiniPlayerContent } = loadSource('src/components/mini-player-content.tsx', miniBase);
const expandedMini = MiniPlayerContent({
  song: firstSong,
  playing: true,
  buffering: false,
  active: true,
  colors,
  glassSupported: false,
  glassEnabled: false,
  expanded: true,
});
assert(findByLabel(expandedMini, '이전 곡'));
assert(findByLabel(expandedMini, '일시정지'));
assert(findByLabel(expandedMini, '다음 곡'));
assert(findByLabel(expandedMini, '재생 대기열'));
findByLabel(expandedMini, '이전 곡').props.onPress();
findByLabel(expandedMini, '다음 곡').props.onPress();
findByLabel(expandedMini, '재생 대기열').props.onPress();
assert.deepEqual(commands, [
  ['previous'],
  ['next'],
  ['artwork', 'one'],
  ['push', { pathname: '/player', params: { panel: 'queue' } }],
]);

// Phone standalone mini-player remains unchanged.
const compactMini = MiniPlayerContent({
  song: firstSong,
  playing: true,
  buffering: false,
  active: true,
  colors,
  glassSupported: false,
  glassEnabled: false,
  expanded: false,
});
assert(!findByLabel(compactMini, '이전 곡'));
assert(!findByLabel(compactMini, '다음 곡'));
assert(!findByLabel(compactMini, '재생 대기열'));

// MiniPlayer shell renders bottom progress bar only when expanded.
const { MiniPlayer } = loadSource('src/components/mini-player.tsx', {
  ...miniBase,
  './mini-player-content': { MiniPlayerContent },
  'expo-blur': { BlurView: 'BlurView' },
  'react-native-reanimated': {
    __esModule: true,
    default: { View: 'AnimatedView' },
    FadeInDown: { duration: () => ({}) },
    SlideInDown: { duration: () => ({}) },
    useReducedMotion: () => true,
  },
  '@/theme/tokens': { useAppColorScheme: () => 'dark' },
  '@/theme/use-player-colors': { useMiniPlayerColors: () => colors },
  '@/stores/blur-preferences': { useBlurIntensity: () => 0 },
  '@/features/playback/use-playback-visibility': { usePlaybackVisibility: () => true },
  '@/theme/liquid-glass': { useLiquidGlass: () => ({ supported: false, enabled: false, reduceTransparency: false }) },
  './glass-backdrop': { GlassBackdrop: 'GlassBackdrop' },
  'react-native-safe-area-context': { useSafeAreaInsets: () => safe },
});
const expandedShell = MiniPlayer({ blurTarget: { current: null }, expanded: true });
const progressNode = nodes(expandedShell).find((node) => node.type?.name === 'MiniPlayerProgressBar');
assert(progressNode, 'Expanded tablet mini-player mounts the isolated progress bar');
const progressTree = progressNode.type(progressNode.props);
assert.equal(flatten(nodes(progressTree)[1].props.style).width, '25%');
const compactShell = MiniPlayer({ blurTarget: { current: null }, expanded: false });
assert(!nodes(compactShell).some((node) => node.type?.name === 'MiniPlayerProgressBar'));

// 5. PlayerScreen focused landscape stage mode & transport controls cap.
const transport = loadSource('src/features/playback/player-transport-controls.tsx', {
  'react/jsx-runtime': { jsx, jsxs: jsx },
  'react-native': {
    ActivityIndicator: 'Spinner',
    Platform: { OS: 'android' },
    Pressable: 'Button',
    StyleSheet: { create: (value) => value },
    View: 'View',
  },
  '@expo/vector-icons/Ionicons': { __esModule: true, default: 'Icon' },
  '@/components/text': { Text: 'Text' },
  '@/components/playback-glyph': { PlaybackGlyph: 'Glyph' },
  '@/components/glass-backdrop': { GlassBackdrop: 'GlassBackdrop' },
  '@/services/playback/controller': { next() {}, previous() {}, togglePlayback() {} },
  '@/services/haptics': { playHaptic() {} },
}).PlayerTransportControls;
const transportTree = transport({
  width: 600,
  playing: true,
  buffering: false,
  shuffle: false,
  repeat: 'off',
  colors: { accent: '#FFFFFF', onAccent: '#000000' },
  glass: { enabled: false },
  onToggleShuffle() {},
  onCycleRepeat() {},
});
assert.equal(flatten(transportTree.props.style).maxWidth, 380);

let playerDims = { width: 1280, height: 800, fontScale: 1 };
let cursor = 0;
const slots = [];
const playerModules = {
  react: {
    useRef: (initial) => {
      const index = cursor++;
      if (!(index in slots)) {
        slots[index] = { current: initial };
      }
      return slots[index];
    },
    useCallback: (fn) => fn,
    useMemo: (fn) => fn(),
    useState: (initial) => {
      const index = cursor++;
      if (!(index in slots)) {
        slots[index] = initial;
      }
      return [
        slots[index],
        (value) => {
          slots[index] = typeof value === 'function' ? value(slots[index]) : value;
        },
      ];
    },
  },
  'react/jsx-runtime': { jsx, jsxs: jsx },
  'react-native': {
    Alert: { alert() {} },
    BackHandler: { addEventListener: () => ({ remove() {} }) },
    Platform: { OS: 'android' },
    View: 'View',
    Pressable: 'Button',
    ScrollView: 'ScrollView',
    FlatList: 'List',
    ActivityIndicator: 'Spinner',
    StyleSheet: { create: (value) => value, hairlineWidth: 1, absoluteFill: {} },
    useWindowDimensions: () => playerDims,
  },
  'expo-blur': { BlurTargetView: 'BlurTargetView' },
  'react-native-safe-area-context': { useSafeAreaInsets: () => safe },
  'expo-router': { useFocusEffect() {}, router: {} },
  'expo-status-bar': { StatusBar: 'StatusBar' },
  'react-native-reanimated': { __esModule: true, default: { View: 'AnimatedView' } },
  'react-native-gesture-handler': { Gesture: { Race: () => ({}) }, GestureDetector: 'GestureDetector' },
  '@expo/vector-icons/Ionicons': { __esModule: true, default: 'Icon' },
  '@/components/text': { Text: 'Text' },
  '@/components/artwork': { Artwork: 'Artwork' },
  '@/services/music-providers/registry': { providerForSong: () => ({ getState: () => ({ connected: false }) }) },
  '@/features/playback/player-menu': { PlayerMenu: 'PlayerMenu', PlayerMenuLayer: 'PlayerMenuLayer' },
  '@/features/library/album-library': { albumId: () => 'album' },
  '@/features/library/load-song-library': { artistName: (value) => value },
  '@/features/playback/player-background': { PlayerBackground: 'PlayerBackground' },
  '@/features/playback/use-artwork-colors': { useArtworkColors: () => ['#111111', '#222222', '#333333'] },
  '@/features/playback/use-player-dismiss': {
    usePlayerDismiss: () => ({ gesture: {}, animatedStyle: {}, close() {}, ready: {}, closing: { get: () => false } }),
  },
  '@/features/playback/use-artwork-swipe': { useArtworkSwipe: () => ({ gesture: {}, animatedStyle: {} }) },
  '@/services/playback/equalizer': { openSystemEqualizer: async () => {} },
  '@/services/playback/controller': { cancelSectionRepeat() {}, next: async () => {}, playQueue: async () => {}, previous: async () => {} },
  '@/services/playback/section-repeat': { sectionClock: () => '0:00' },
  '@/stores/playback': { usePlaybackStore },
  '@/stores/library-preferences': { useLibraryPreferences: { getState: () => ({ groupAlbumsByTitle: false }) } },
  '@/stores/player-background': { usePlayerBackgroundStore: { getState: () => ({ selectArtwork() {} }) } },
  '@/features/playlists/dialogs': { AddToPlaylistDialog: 'AddToPlaylistDialog' },
  '@/features/lyrics/lyrics-panel': { LyricsPanel: 'LyricsPanel' },
  '@/stores/offline-music': { useOfflineMusicStore: { getState: () => ({}) } },
  '@/features/offline-music/download-status': { DownloadStatus: 'DownloadStatus' },
  '@/features/metadata/metadata-editor': { MetadataEditor: 'MetadataEditor' },
  '@/services/haptics': { playHaptic() {} },
  '@/theme/use-player-colors': { usePlayerAccent: () => ({ accent: '#FFFFFF', highlight: '#FF5C80', onAccent: '#000000', selected: '#FF5C80' }) },
  '@/features/playback/use-playback-visibility': { usePlaybackVisibility: () => true },
  '@/theme/layout': layout,
  '@/theme/liquid-glass': { useLiquidGlass: () => ({ supported: false, enabled: false, reduceTransparency: false }) },
  './player-progress': { PlayerProgress: 'PlayerProgress' },
  './player-transport-controls': { PlayerTransportControls: 'PlayerTransportControls' },
  './player-queue': { PlayerQueue: 'PlayerQueue' },
  './player-song-details': { PlayerSongDetails: 'PlayerSongDetails' },
};
playerModules['./player-screen-styles'] = loadSource('src/features/playback/player-screen-styles.ts', playerModules);
playerModules['./player-header'] = loadSource('src/features/playback/player-header.tsx', playerModules);
const PlayerScreen = loadSource('src/features/playback/player-screen.tsx', playerModules).PlayerScreen;
const expandPlayer = (tree) => {
  if (Array.isArray(tree)) {
    return tree.map(expandPlayer);
  }
  if (!tree || typeof tree !== 'object') {
    return tree;
  }
  if (tree.type === playerModules['./player-header'].PlayerHeader) {
    return expandPlayer(tree.type(tree.props));
  }
  return { ...tree, props: { ...tree.props, children: expandPlayer(tree.props?.children) } };
};
const renderPlayer = (props = {}) => {
  cursor = 0;
  return expandPlayer(PlayerScreen(props));
};
let playerTree = renderPlayer();
assert.equal(nodes(playerTree).filter((node) => node.type === 'LyricsPanel').length, 1);
assert.equal(nodes(playerTree).filter((node) => node.type === 'Artwork').length, 1);
findByLabel(playerTree, '가사 보기').props.onPress();
playerTree = renderPlayer();
assert.equal(nodes(playerTree).filter((node) => node.type === 'LyricsPanel').length, 0, 'Focused stage hides the secondary panel');
assert.equal(nodes(playerTree).filter((node) => node.type === 'Artwork').length, 1);
assert.equal(
  nodes(playerTree).find((node) => node.type === 'Artwork').props.size,
  layout.playerLayout(1280, 800, safe, 1).stageArtworkSize,
);
findByLabel(playerTree, '대기열').props.onPress();
playerTree = renderPlayer();
assert.equal(nodes(playerTree).filter((node) => node.type === 'PlayerQueue').length, 1);

// 6. PlaylistSheet centered modal on tablets vs full-width bottom sheet on phone.
let sheetDims = { width: 800, height: 1280, fontScale: 1 };
const { PlaylistSheet } = loadSource('src/features/playlists/dialogs.tsx', {
  react: { useState: (initial) => [initial, () => {}] },
  'react/jsx-runtime': { jsx, jsxs: jsx },
  'react-native': {
    ActivityIndicator: 'Spinner',
    KeyboardAvoidingView: 'KeyboardAvoidingView',
    Modal: 'Modal',
    Platform: { OS: 'android' },
    Pressable: 'Button',
    ScrollView: 'ScrollView',
    StyleSheet: { create: (value) => value, hairlineWidth: 1, absoluteFill: {} },
    View: 'View',
    useWindowDimensions: () => sheetDims,
  },
  '@/components/scroll-edge-fade': { ScrollEdgeFade: 'ScrollEdgeFade' },
  '@/components/text-input': { TextInput: 'TextInput' },
  '@/components/text': { Text: 'Text' },
  'react-native-safe-area-context': { useSafeAreaInsets: () => ({ left: 0, right: 0, bottom: 20 }) },
  '@expo/vector-icons/Ionicons': { __esModule: true, default: 'Icon' },
  '@/services/playback/controller': { enqueue: async () => {} },
  './rules': { visiblePlaylists: () => [] },
  '@/stores/playlists': { usePlaylistStore: () => ({}) },
  '@/stores/hidden-music': { useHiddenMusicStore: () => ({}) },
  '@/features/hidden-music/rules': { hiddenMatcher: () => () => false },
  '@/theme/tokens': { useColors: () => colors },
  '@/theme/appearance': { foregroundColor: () => '#FFFFFF' },
  '@/theme/liquid-glass': { useLiquidGlass: () => ({ supported: false, enabled: false, reduceTransparency: false }) },
  '@/theme/layout': layout,
  '@/components/glass-backdrop': { GlassBackdrop: 'GlassBackdrop' },
  '@react-native-masked-view/masked-view': { __esModule: true, default: 'MaskedView' },
  'expo-linear-gradient': { LinearGradient: 'LinearGradient' },
});
const tabletSheet = PlaylistSheet({ title: '테스트', wide: true, onClose() {}, children: jsx('View', {}) });
const tabletModalBox = nodes(tabletSheet).find((node) => node.props?.accessibilityViewIsModal);
assert.equal(flatten(tabletModalBox.props.style).maxWidth, layout.LAYOUT_MAX_WIDTH.wideSheet);
assert.equal(flatten(nodes(tabletSheet).find((node) => node.type === 'KeyboardAvoidingView').props.style).justifyContent, 'center');

sheetDims = { width: 390, height: 844, fontScale: 1 };
const phoneSheet = PlaylistSheet({ title: '테스트', wide: true, onClose() {}, children: jsx('View', {}) });
const phoneModalBox = nodes(phoneSheet).find((node) => node.props?.accessibilityViewIsModal);
assert.equal(flatten(phoneModalBox.props.style).maxWidth, undefined);

console.log(
  'PASS: window size classes, Galaxy Tab S10+ / iPad Pro / DeX grids, playlist columns, mini-player expanded controls & progress bar, focused landscape player stage, transport cap, and centered tablet sheets. Native rendering is mocked.',
);
