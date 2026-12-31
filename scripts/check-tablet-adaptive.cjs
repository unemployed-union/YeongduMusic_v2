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
const phonePortraitPlayer = layout.playerLayout(390, 844, safe, 1);
assert.equal(phonePortraitPlayer.split, false);
assert.equal(phonePortraitPlayer.tabletScale, false);
assert.equal(phonePortraitPlayer.controlsMaxWidth, layout.LAYOUT_MAX_WIDTH.playerControls);

const portraitTabPlayer = layout.playerLayout(800, 1280, safe, 1);
assert.equal(portraitTabPlayer.split, false);
assert.equal(portraitTabPlayer.tabletScale, false);
assert(portraitTabPlayer.primaryWidth <= 480);
assert(portraitTabPlayer.artworkSize <= 400);

// Real Galaxy Tab S10+ landscape (2800x1752 @ 280dpi -> 1600x1001dp, top inset 34dp, bottom 0dp).
const tabS10RealInsets = { top: 34, bottom: 0, left: 0, right: 0 };
const tabS10RealPlayer = layout.playerLayout(1600, 1001, tabS10RealInsets, 1);
assert.equal(tabS10RealPlayer.split, true);
assert.equal(tabS10RealPlayer.tabletScale, true);
assert.equal(tabS10RealPlayer.contentWidth, layout.LAYOUT_MAX_WIDTH.playerContent);
assert.equal(tabS10RealPlayer.toolbarTopInset, 12);
assert.equal(tabS10RealPlayer.bodyTopPadding, 26);
assert.equal(tabS10RealPlayer.bodyBottomPadding, 82);
assert.equal(
  tabS10RealPlayer.toolbarTopInset + 44 + tabS10RealPlayer.bodyTopPadding,
  tabS10RealPlayer.bodyBottomPadding,
  'Safe Area top margin (toolbar + bodyTopPadding) equals bottom margin',
);
assert.equal(tabS10RealPlayer.sharedContentHeight, 803);
assert.equal(tabS10RealPlayer.gap, 96);
assert.equal(tabS10RealPlayer.artworkSize, 549);
assert.equal(tabS10RealPlayer.primaryPaneWidth, tabS10RealPlayer.primaryColumnWidth);
assert.equal(tabS10RealPlayer.primaryColumnWidth, tabS10RealPlayer.artworkSize);
assert.equal(
  tabS10RealPlayer.splitGroupWidth,
  tabS10RealPlayer.primaryColumnWidth + tabS10RealPlayer.gap + tabS10RealPlayer.secondaryPaneWidth,
);
assert.equal(
  (1600 - tabS10RealPlayer.splitGroupWidth) / 2,
  137.5,
  'Galaxy Tab S10+ horizontal outer margins are symmetric',
);
assert.equal(tabS10RealPlayer.secondaryVerticalInset, tabS10RealPlayer.bodyBottomPadding);
assert(tabS10RealPlayer.controlsMaxWidth <= layout.LAYOUT_MAX_WIDTH.playerControlsTablet);

// Full tablet landscape matrix preserves Safe Area vertical and horizontal symmetry.
for (const [w, h, ins] of [
  [1400, 876, safe],
  [1280, 800, safe],
  [1194, 834, safe],
  [1366, 1024, safe],
  [1920, 1080, safe],
  [960, 600, safe],
  [760, 560, safe],
  [1600, 1001, { top: 34, bottom: 0, left: 44, right: 0 }],
]) {
  const res = layout.playerLayout(w, h, ins, 1);
  assert.equal(res.split, true, `${w}x${h} should split`);
  assert.equal(
    res.splitGroupWidth,
    res.primaryColumnWidth + res.gap + res.secondaryPaneWidth,
    `${w}x${h} splitGroupWidth must equal exact visible sum`,
  );
  assert(res.splitGroupWidth <= res.contentWidth, `${w}x${h} splitGroupWidth fits contentWidth`);
  if (h - ins.top - ins.bottom >= 640) {
    assert.equal(
      res.toolbarTopInset + 44 + res.bodyTopPadding,
      res.bodyBottomPadding,
      `${w}x${h} Safe Area vertical margins must match`,
    );
    assert(res.sharedContentHeight > 0 && res.artworkSize >= 320, `${w}x${h} artwork=${res.artworkSize}`);
  }
}

const tabS10LandscapePlayer = layout.playerLayout(1280, 800, safe, 1);
assert.equal(tabS10LandscapePlayer.split, true);
assert.equal(tabS10LandscapePlayer.tabletScale, true);
assert.equal(tabS10LandscapePlayer.primaryColumnWidth <= layout.LAYOUT_MAX_WIDTH.playerPrimarySplit, true);
assert(tabS10LandscapePlayer.artworkSize >= 350 && tabS10LandscapePlayer.artworkSize <= 600);
assert(tabS10LandscapePlayer.stageArtworkSize >= 380 && tabS10LandscapePlayer.stageArtworkSize <= 560);

const tabS10ScaledPlayer = layout.playerLayout(1400, 876, safe, 1);
assert.equal(tabS10ScaledPlayer.split, true);
assert.equal(tabS10ScaledPlayer.tabletScale, true);
assert(tabS10ScaledPlayer.artworkSize >= 420 && tabS10ScaledPlayer.artworkSize <= 600);

const ipad11LandscapePlayer = layout.playerLayout(1194, 834, safe, 1);
assert.equal(ipad11LandscapePlayer.split, true);
assert(ipad11LandscapePlayer.artworkSize >= 380 && ipad11LandscapePlayer.artworkSize <= 600);

const ipad13LandscapePlayer = layout.playerLayout(1366, 1024, safe, 1);
assert.equal(ipad13LandscapePlayer.split, true);
assert.equal(ipad13LandscapePlayer.contentWidth <= layout.LAYOUT_MAX_WIDTH.playerContent, true);
assert(ipad13LandscapePlayer.artworkSize >= 500 && ipad13LandscapePlayer.artworkSize <= 600);

const smallTabLandscapePlayer = layout.playerLayout(960, 600, safe, 1);
assert.equal(smallTabLandscapePlayer.split, true);
assert.equal(smallTabLandscapePlayer.tabletScale, false);
assert(smallTabLandscapePlayer.artworkSize >= 200);

const splitScreenLandscapePlayer = layout.playerLayout(760, 560, safe, 1);
assert.equal(splitScreenLandscapePlayer.split, true);
assert.equal(splitScreenLandscapePlayer.tabletScale, false);
assert(splitScreenLandscapePlayer.artworkSize >= 150);

const phoneLandscapePlayer = layout.playerLayout(844, 390, { top: 0, bottom: 21, left: 47, right: 47 }, 1);
assert.equal(phoneLandscapePlayer.split, true);
assert.equal(phoneLandscapePlayer.compact, true);
assert(phoneLandscapePlayer.sharedContentHeight > 0 && phoneLandscapePlayer.artworkSize >= 96);

const dexPlayer = layout.playerLayout(1920, 1080, safe, 1);
assert.equal(dexPlayer.split, true);
assert.equal(dexPlayer.contentWidth, layout.LAYOUT_MAX_WIDTH.playerContent);
assert.equal(dexPlayer.artworkSize, layout.LAYOUT_MAX_WIDTH.playerPrimarySplit);

// Large font scale shrinks artwork and disables detail split.
assert(
  layout.playerLayout(1280, 800, safe, 2).artworkSize <
    layout.playerLayout(1280, 800, safe, 1).artworkSize,
);
assert.equal(layout.playerLayout(1600, 1001, tabS10RealInsets, 1.5).tabletScale, false);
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
const tabletTransportTree = transport({
  width: 560,
  playing: true,
  buffering: false,
  shuffle: false,
  repeat: 'off',
  colors: { accent: '#FFFFFF', onAccent: '#000000' },
  glass: { enabled: false },
  split: true,
  tabletScale: true,
  maxWidth: 480,
  onToggleShuffle() {},
  onCycleRepeat() {},
});
assert.equal(flatten(tabletTransportTree.props.style).maxWidth, 480);
const tabletPlayButton = findByLabel(tabletTransportTree, '일시정지');
assert.equal(flatten(tabletPlayButton.props.style).width, 76);
assert.equal(flatten(tabletPlayButton.props.style).height, 76);
assert.equal(flatten(tabletPlayButton.props.style).flexShrink, 0);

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
const tabS10Layout = layout.playerLayout(1280, 800, safe, 1);
const bodyNode = nodes(playerTree).find(
  (node) =>
    flatten(node.props?.style).flexDirection === 'row' &&
    flatten(node.props?.style).paddingTop === tabS10Layout.bodyTopPadding &&
    flatten(node.props?.style).paddingBottom === tabS10Layout.bodyBottomPadding,
);
assert(bodyNode, 'Split body applies toolbar-aware symmetric Safe Area margins');
assert.equal(
  flatten(bodyNode.props.style).width,
  tabS10Layout.splitGroupWidth,
  'Split body sizes to exact visible splitGroupWidth for symmetric horizontal margins',
);
const lyricsNode = nodes(playerTree).find((node) => node.type === 'LyricsPanel');
assert(lyricsNode, 'Split landscape renders LyricsPanel');
assert.equal(lyricsNode.props.split, true);
assert.equal(lyricsNode.props.verticalInset, undefined, 'Split LyricsPanel delegates outer inset to body');
const leftPaneNode = nodes(playerTree).find(
  (node) => flatten(node.props?.style).width === tabS10Layout.primaryPaneWidth && node.props?.children?.type === 'View',
);
assert(leftPaneNode, 'Normal tablet left pane renders a plain View without clipping ScrollView');
const leftColumnNode = nodes(leftPaneNode).find(
  (node) =>
    flatten(node.props?.style).width === tabS10Layout.primaryColumnWidth &&
    flatten(node.props?.style).justifyContent === 'space-between',
);
assert(leftColumnNode, 'Left column anchors art top and controls bottom via space-between');
assert.equal(nodes(playerTree).filter((node) => node.type === 'Artwork').length, 1);
// Compact landscape falls back to ScrollView to prevent overflow.
playerDims = { width: 844, height: 390, fontScale: 1 };
const compactLandscapeTree = renderPlayer();
const compactLeftPane = nodes(compactLandscapeTree).find(
  (node) =>
    flatten(node.props?.style).width === layout.playerLayout(844, 390, safe, 1).primaryPaneWidth &&
    node.props?.children?.type === 'ScrollView',
);
assert(compactLeftPane, 'Compact landscape wraps left column in ScrollView');
playerDims = { width: 1280, height: 800, fontScale: 1 };
playerTree = renderPlayer();
findByLabel(playerTree, '가사 보기').props.onPress();
playerTree = renderPlayer();
assert.equal(nodes(playerTree).filter((node) => node.type === 'LyricsPanel').length, 0, 'Focused stage hides the secondary panel');
assert.equal(nodes(playerTree).filter((node) => node.type === 'Artwork').length, 1);
assert.equal(
  nodes(playerTree).find((node) => node.type === 'Artwork').props.size,
  tabS10Layout.stageArtworkSize,
);
const focusedBodyNode = nodes(playerTree).find(
  (node) =>
    flatten(node.props?.style).flexDirection === 'row' &&
    flatten(node.props?.style).width === tabS10Layout.contentWidth,
);
assert(focusedBodyNode, 'Focused stage uses full contentWidth');
findByLabel(playerTree, '대기열').props.onPress();
playerTree = renderPlayer();
const queueNode = nodes(playerTree).find((node) => node.type === 'PlayerQueue');
assert(queueNode, 'Split landscape renders PlayerQueue');
assert.equal(queueNode.props.split, true);
assert.equal(queueNode.props.verticalInset, undefined, 'Split PlayerQueue delegates outer inset to body');

// LyricsPanel symmetric vertical inset verification.
const { LyricsPanel } = loadSource('src/features/lyrics/lyrics-panel.tsx', {
  react: {
    memo: (fn) => fn,
    useCallback: (fn) => fn,
    useEffect() {},
    useMemo: (fn) => fn(),
    useRef: (initial) => ({ current: initial }),
    useState: (initial) => [initial, () => {}],
  },
  'react/jsx-runtime': { jsx, jsxs: jsx },
  'react-native': {
    ActivityIndicator: 'Spinner',
    FlatList: 'FlatList',
    Pressable: 'Button',
    StyleSheet: { create: (value) => value },
    View: 'View',
  },
  'react-native-reanimated': {
    createAnimatedComponent: (comp) => comp,
    Easing: { inOut: () => ({}), quad: {} },
    useAnimatedStyle: () => ({}),
    useSharedValue: (v) => ({ get: () => v, set() {} }),
    withTiming: (v) => v,
  },
  '@expo/vector-icons/Ionicons': { __esModule: true, default: 'Icon' },
  '@/components/text': { Text: 'Text' },
  '@/theme/typography': { japaneseMetadataLocale: () => undefined },
  './lyrics-edge-fade': { LyricsEdgeFade: 'LyricsEdgeFade' },
  './use-active-lyric-index': { useActiveLyricIndex: () => 0 },
  './use-lyric-scroll': {
    useLyricScroll: () => ({
      listRef: { current: null },
      following: true,
      resume() {},
      CellRenderer: 'CellRenderer',
      onScroll() {},
      onLayout() {},
      onContentSizeChange() {},
      onScrollBeginDrag() {},
      onScrollToIndexFailed() {},
    }),
  },
  './use-lyrics': {
    useLyrics: () => ({
      isPending: false,
      isFetching: false,
      isError: false,
      isRefetchError: false,
      data: { kind: 'synced', provider: 'lrclib', lines: [{ id: '1', time: 0, text: 'line' }] },
      refetch: async () => {},
    }),
  },
  './use-lyrics-translation': {
    useLyricsTranslation: () => ({ enabled: false, shown: false }),
  },
  './lyrics-translation-controls': { LyricsTranslationControls: 'LyricsTranslationControls' },
  './lyrics-timing-controls': { LyricsTimingControls: 'LyricsTimingControls' },
  './lyrics-search': { LyricsSearch: 'LyricsSearch' },
  '@/services/lyrics/discovery-options': { providerLabels: { lrclib: 'LRCLIB', nas: 'Synology NAS' } },
  './lyrics-source-control': { LyricsSourceControl: 'LyricsSourceControl' },
  '@/services/music-providers/registry': { providerForSong: () => ({}) },
  './use-lyric-timing': { useLyricTiming: () => ({ key: 't', offsetMs: 0 }) },
  './timing': { lyricPlaybackTime: (t) => t },
  '@/services/haptics': { playHaptic() {} },
  '@/stores/playback': { usePlaybackStore },
  '@/services/playback/controller': { seek: async () => {} },
});
const lyricsPanelTree = LyricsPanel({
  song: firstSong,
  source: 'auto',
  onSourceChange() {},
  split: true,
  largeText: true,
  maxWidth: 680,
});
assert.equal(flatten(lyricsPanelTree.props.style).paddingTop, 0);
assert.equal(flatten(lyricsPanelTree.props.style).paddingBottom, 0);
assert.equal(flatten(lyricsPanelTree.props.style).maxWidth, 680);
const portraitLyricsPanelTree = LyricsPanel({
  song: firstSong,
  source: 'auto',
  onSourceChange() {},
  split: false,
  verticalInset: 24,
  maxWidth: 620,
});
assert.equal(flatten(portraitLyricsPanelTree.props.style).paddingTop, 24);
assert.equal(flatten(portraitLyricsPanelTree.props.style).paddingBottom, 24);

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
